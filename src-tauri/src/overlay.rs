//! Menu rápido dentro do jogo. Enquanto um jogo aberto pela hub roda, uma thread
//! lê o XInput (os 4 controles, a cada ~60 ms) e, no atalho, traz a hub por cima
//! do jogo com o menu "Voltar ao jogo / Fechar jogo / Ir para a Couch Hub".
//!
//! Atalho principal: View (Back) + Menu (Start) segurados ~0,6 s. Funciona com
//! qualquer controle XInput, inclusive DualSense pela Steam Input ou DS4Windows.
//! Bônus: botão Guide (Xbox) segurado ~0,4 s, que só existe na função não
//! documentada XInputGetStateEx (ordinal 100). Com a Steam aberta ela costuma
//! pegar o Guide para o overlay dela, por isso o combo é o atalho principal.
//!
//! Jogos em tela cheia exclusiva podem minimizar quando a hub pega o foco; o
//! "Voltar ao jogo" restaura a janela.

use crate::models::Game;
use crate::settings;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use windows_sys::Win32::Foundation::{HWND, LPARAM};
use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
use windows_sys::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, EnumWindows, GetForegroundWindow, GetWindow, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    PostMessageW, SetForegroundWindow, ShowWindow, GW_OWNER, SW_RESTORE, WM_CLOSE,
};

const GUIDE_HOLD_MS: u64 = 400;
const COMBO_HOLD_MS: u64 = 600;
const POLL: Duration = Duration::from_millis(60);

const BTN_START: u16 = 0x0010;
const BTN_BACK: u16 = 0x0020;
const BTN_GUIDE: u16 = 0x0400;

// ---------- Atalho (máquina de estados, sem Windows para dar para testar) ----------

/// Conta quanto tempo cada atalho está segurado. Dispara uma vez; só arma de
/// novo depois de soltar tudo (segurar não abre o menu em loop).
#[derive(Debug, Default)]
pub struct Trigger {
    guide_enabled: bool,
    guide_since: Option<u64>,
    combo_since: Option<u64>,
    fired: bool,
}

impl Trigger {
    pub fn new(guide_enabled: bool) -> Self {
        Trigger { guide_enabled, ..Default::default() }
    }

    /// `buttons`: OU dos botões de todos os controles. Retorna true no instante do disparo.
    pub fn update(&mut self, now_ms: u64, buttons: u16) -> bool {
        let guide = self.guide_enabled && buttons & BTN_GUIDE != 0;
        let combo = buttons & (BTN_BACK | BTN_START) == BTN_BACK | BTN_START;
        if !guide && !combo {
            *self = Trigger::new(self.guide_enabled);
            return false;
        }
        self.guide_since = if guide { Some(self.guide_since.unwrap_or(now_ms)) } else { None };
        self.combo_since = if combo { Some(self.combo_since.unwrap_or(now_ms)) } else { None };
        if self.fired {
            return false;
        }
        let held = |since: Option<u64>, need: u64| since.is_some_and(|s| now_ms.saturating_sub(s) >= need);
        if held(self.guide_since, GUIDE_HOLD_MS) || held(self.combo_since, COMBO_HOLD_MS) {
            self.fired = true;
            return true;
        }
        false
    }
}

// ---------- XInput ----------

#[repr(C)]
#[derive(Default)]
struct XInputState {
    packet: u32,
    buttons: u16,
    left_trigger: u8,
    right_trigger: u8,
    thumbs: [i16; 4],
}

type GetState = unsafe extern "system" fn(u32, *mut XInputState) -> u32;

/// XInputGetStateEx (com Guide) se existir; senão XInputGetState comum.
fn xinput() -> Option<GetState> {
    static F: OnceLock<Option<GetState>> = OnceLock::new();
    *F.get_or_init(|| unsafe {
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        for dll in ["xinput1_4.dll", "xinput1_3.dll"] {
            let h = LoadLibraryW(wide(dll).as_ptr());
            if h.is_null() {
                continue;
            }
            // Ordinal 100 = XInputGetStateEx (não tem nome exportado).
            if let Some(f) = GetProcAddress(h, 100usize as *const u8) {
                return Some(std::mem::transmute::<unsafe extern "system" fn() -> isize, GetState>(f));
            }
            if let Some(f) = GetProcAddress(h, c"XInputGetState".as_ptr() as *const u8) {
                return Some(std::mem::transmute::<unsafe extern "system" fn() -> isize, GetState>(f));
            }
        }
        let h = LoadLibraryW(wide("xinput9_1_0.dll").as_ptr());
        if h.is_null() {
            return None;
        }
        GetProcAddress(h, c"XInputGetState".as_ptr() as *const u8)
            .map(|f| std::mem::transmute::<unsafe extern "system" fn() -> isize, GetState>(f))
    })
}

/// Botões apertados em qualquer um dos 4 controles.
fn pressed(get: GetState) -> u16 {
    (0..4).fold(0, |acc, i| {
        let mut s = XInputState::default();
        // 0 = ERROR_SUCCESS; controle desconectado devolve erro.
        if unsafe { get(i, &mut s) } == 0 {
            acc | s.buttons
        } else {
            acc
        }
    })
}

// ---------- Sessão (jogo rodando) ----------

#[derive(Clone)]
struct Session {
    id: String,
    title: String,
    install_dir: Option<PathBuf>,
    /// Unix ms, para o tempo de sessão no menu.
    started_at: u64,
    /// Janela que estava na frente ao abrir o menu (para voltar a ela).
    game_hwnd: Option<isize>,
}

static SESSION: Mutex<Option<Session>> = Mutex::new(None);
/// Cada start/stop troca a geração; a thread antiga percebe e termina.
static GENERATION: AtomicU64 = AtomicU64::new(0);
static MENU_OPEN: AtomicBool = AtomicBool::new(false);

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn hub_hwnd(app: &AppHandle) -> Option<isize> {
    app.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|h| h.0 as isize)
}

/// Chamado por watch_game quando o jogo começa a rodar.
pub fn start(app: &AppHandle, game: &Game) {
    let gen = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let cfg = settings::load();
    *SESSION.lock().unwrap() = Some(Session {
        id: game.id.clone(),
        title: game.title.clone(),
        install_dir: game.install_dir.as_deref().filter(|d| !d.is_empty()).map(PathBuf::from),
        started_at: now_ms(),
        game_hwnd: None,
    });
    MENU_OPEN.store(false, Ordering::SeqCst);
    if !cfg.overlay_enabled {
        return;
    }
    let Some(get) = xinput() else {
        eprintln!("XInput indisponível: menu dentro do jogo desligado");
        return;
    };
    let guide = cfg.overlay_trigger != "combo";
    let app = app.clone();
    std::thread::spawn(move || {
        let mut trig = Trigger::new(guide);
        let t0 = Instant::now();
        while GENERATION.load(Ordering::SeqCst) == gen {
            let fired = trig.update(t0.elapsed().as_millis() as u64, pressed(get));
            // Com o menu aberto ou a hub já na frente, o atalho não faz nada
            // (na hub, Back/Start já têm função própria).
            if fired && !MENU_OPEN.load(Ordering::SeqCst) {
                let fg = unsafe { GetForegroundWindow() } as isize;
                if Some(fg) != hub_hwnd(&app) {
                    open_menu(&app, fg);
                }
            }
            std::thread::sleep(POLL);
        }
    });
}

/// Chamado por watch_game quando o jogo fecha.
pub fn stop(app: &AppHandle) {
    GENERATION.fetch_add(1, Ordering::SeqCst);
    *SESSION.lock().unwrap() = None;
    if MENU_OPEN.swap(false, Ordering::SeqCst) {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.set_always_on_top(false);
        }
        let _ = app.emit("ingame-menu-close", ());
    }
}

fn open_menu(app: &AppHandle, foreground: isize) {
    let payload = {
        let mut s = SESSION.lock().unwrap();
        let Some(s) = s.as_mut() else { return };
        s.game_hwnd = (foreground != 0).then_some(foreground);
        serde_json::json!({ "id": s.id, "title": s.title, "startedAt": s.started_at })
    };
    MENU_OPEN.store(true, Ordering::SeqCst);
    // Evento antes de mostrar: o menu já está montado quando o controle volta a ser lido na hub.
    let _ = app.emit("ingame-menu", payload);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        // Fica por cima enquanto o menu estiver aberto.
        let _ = w.set_always_on_top(true);
        let _ = w.set_focus();
    }
    if let Some(h) = hub_hwnd(app) {
        force_foreground(h);
    }
}

// ---------- Janelas e processos ----------

/// SetForegroundWindow costuma ser bloqueado para quem não recebeu a última
/// entrada (o controle não conta). Ligar a fila de entrada à da janela da
/// frente libera a troca.
fn force_foreground(hwnd: isize) {
    let hwnd = hwnd as HWND;
    unsafe {
        let fg = GetForegroundWindow();
        let fg_thread = GetWindowThreadProcessId(fg, std::ptr::null_mut());
        let me = GetCurrentThreadId();
        let attached = fg_thread != 0 && fg_thread != me && AttachThreadInput(me, fg_thread, 1) != 0;
        if IsIconic(hwnd) != 0 {
            ShowWindow(hwnd, SW_RESTORE);
        }
        BringWindowToTop(hwnd);
        SetForegroundWindow(hwnd);
        if attached {
            AttachThreadInput(me, fg_thread, 0);
        }
    }
}

/// Processos do jogo: os que rodam da pasta de instalação (como em
/// `is_running`) e todos os filhos deles.
fn game_pids(dir: &std::path::Path) -> HashSet<u32> {
    let mut sys = sysinfo::System::new();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    let mut set: HashSet<u32> = sys
        .processes()
        .iter()
        .filter(|(_, p)| p.exe().is_some_and(|e| e.starts_with(dir)))
        .map(|(pid, _)| pid.as_u32())
        .collect();
    loop {
        let before = set.len();
        for (pid, p) in sys.processes() {
            if p.parent().is_some_and(|pp| set.contains(&pp.as_u32())) {
                set.insert(pid.as_u32());
            }
        }
        if set.len() == before {
            return set;
        }
    }
}

/// Janelas principais (visíveis, sem dono) dos processos dados.
fn windows_of(pids: &HashSet<u32>) -> Vec<isize> {
    struct Ctx<'a> {
        pids: &'a HashSet<u32>,
        out: Vec<isize>,
    }
    unsafe extern "system" fn cb(hwnd: HWND, lp: LPARAM) -> windows_sys::core::BOOL {
        let ctx = &mut *(lp as *mut Ctx);
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if ctx.pids.contains(&pid) && IsWindowVisible(hwnd) != 0 && GetWindow(hwnd, GW_OWNER).is_null() {
            ctx.out.push(hwnd as isize);
        }
        1
    }
    let mut ctx = Ctx { pids, out: Vec::new() };
    unsafe { EnumWindows(Some(cb), &mut ctx as *mut Ctx as LPARAM) };
    ctx.out
}

fn session() -> Result<Session, String> {
    SESSION.lock().unwrap().clone().ok_or_else(|| "Nenhum jogo rodando".to_string())
}

fn release_hub(app: &AppHandle) {
    MENU_OPEN.store(false, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_always_on_top(false);
    }
}

// ---------- Comandos ----------

/// "Voltar ao jogo": esconde a hub (como ao abrir o jogo) e devolve o foco a ele.
#[tauri::command]
pub fn ingame_resume(app: AppHandle) -> Result<(), String> {
    let s = session()?;
    release_hub(&app);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    // A janela que estava na frente ao abrir o menu; sem ela, a primeira do jogo.
    let target = s
        .game_hwnd
        .filter(|&h| unsafe { IsWindowVisible(h as HWND) != 0 || IsIconic(h as HWND) != 0 })
        .or_else(|| s.install_dir.as_deref().and_then(|d| windows_of(&game_pids(d)).into_iter().next()));
    if let Some(h) = target {
        force_foreground(h);
    }
    Ok(())
}

/// "Ir para a Couch Hub": fica na hub (sem ficar por cima); o jogo continua aberto.
#[tauri::command]
pub fn ingame_stay(app: AppHandle) {
    release_hub(&app);
}

/// "Fechar jogo": pede para fechar (WM_CLOSE) e, se em alguns segundos não
/// fechar, encerra os processos. O watch_game percebe o fim e atualiza a hub.
#[tauri::command]
pub fn ingame_close_game(app: AppHandle) -> Result<(), String> {
    // A hub deixa de ficar por cima mesmo se der erro: o usuário fica nela.
    release_hub(&app);
    let s = session()?;
    let dir = s.install_dir.ok_or("Não sei onde esse jogo está instalado para fechá-lo")?;
    let pids = game_pids(&dir);
    if pids.is_empty() {
        return Err("Não achei o processo do jogo".into());
    }
    std::thread::spawn(move || {
        for h in windows_of(&pids) {
            unsafe { PostMessageW(h as HWND, WM_CLOSE, 0, 0) };
        }
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(5) {
            std::thread::sleep(Duration::from_millis(500));
            if game_pids(&dir).is_empty() {
                return;
            }
        }
        let mut sys = sysinfo::System::new();
        sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
        for pid in game_pids(&dir) {
            if let Some(p) = sys.process(sysinfo::Pid::from_u32(pid)) {
                p.kill();
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const COMBO: u16 = BTN_BACK | BTN_START;

    #[test]
    fn combo_precisa_ser_segurado() {
        let mut t = Trigger::new(true);
        assert!(!t.update(0, COMBO));
        assert!(!t.update(540, COMBO));
        assert!(t.update(600, COMBO));
        // Continua segurado: não dispara de novo.
        assert!(!t.update(2000, COMBO));
        // Soltou e apertou de novo: conta do zero.
        assert!(!t.update(2060, 0));
        assert!(!t.update(2120, COMBO));
        assert!(t.update(2720, COMBO));
    }

    #[test]
    fn so_back_ou_so_start_nao_dispara() {
        let mut t = Trigger::new(true);
        for ms in (0..3000).step_by(60) {
            assert!(!t.update(ms, if ms < 1500 { BTN_BACK } else { BTN_START }));
        }
    }

    #[test]
    fn soltar_no_meio_zera_o_tempo() {
        let mut t = Trigger::new(true);
        assert!(!t.update(0, COMBO));
        assert!(!t.update(500, COMBO));
        assert!(!t.update(560, BTN_BACK)); // Start solto
        assert!(!t.update(620, COMBO));
        assert!(!t.update(1100, COMBO));
        assert!(t.update(1220, COMBO));
    }

    #[test]
    fn guide_mais_rapido_e_opcional() {
        let mut t = Trigger::new(true);
        assert!(!t.update(0, BTN_GUIDE));
        assert!(t.update(400, BTN_GUIDE));

        let mut t = Trigger::new(false);
        for ms in (0..2000).step_by(60) {
            assert!(!t.update(ms, BTN_GUIDE | 0x1000));
        }
        // No modo só combo, o combo continua valendo.
        assert!(!t.update(2000, COMBO));
        assert!(t.update(2600, COMBO));
    }

    #[test]
    fn outros_botoes_junto_nao_atrapalham() {
        let mut t = Trigger::new(true);
        assert!(!t.update(0, COMBO | 0x1000));
        assert!(t.update(600, COMBO | 0x2000));
    }
}
