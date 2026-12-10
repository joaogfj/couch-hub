//! Armazenamento: discos (espaço livre/total), tamanho das pastas dos jogos
//! que a loja não informa, destinos de instalação e desinstalação.

use crate::settings::data_dir;
use crate::{bring_to_front, err, find_game, steam, steam_libraries_contain, AppState, Res};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};
use windows_sys::Win32::Storage::FileSystem::{
    GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
};
use windows_sys::Win32::UI::Shell::ShellExecuteW;

const DRIVE_REMOVABLE: u32 = 2;
const DRIVE_FIXED: u32 = 3;
const SW_SHOWNORMAL: i32 = 1;

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

// ---------- Discos ----------

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Drive {
    /// "C:"
    letter: String,
    label: String,
    total: u64,
    free: u64,
}

/// (total, livre) do volume onde fica `path` (qualquer pasta serve).
fn space(path: &str) -> Option<(u64, u64)> {
    let p = wide(path);
    let (mut avail, mut total, mut free) = (0u64, 0u64, 0u64);
    // SAFETY: ponteiros válidos durante a chamada; `p` termina em 0.
    let ok = unsafe { GetDiskFreeSpaceExW(p.as_ptr(), &mut avail, &mut total, &mut free) };
    (ok != 0 && total > 0).then_some((total, avail))
}

fn volume_label(root: &str) -> String {
    let p = wide(root);
    let mut buf = [0u16; 261];
    // SAFETY: buffer com o tamanho informado; os demais ponteiros podem ser nulos.
    let ok = unsafe {
        GetVolumeInformationW(
            p.as_ptr(),
            buf.as_mut_ptr(),
            buf.len() as u32,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            0,
        )
    };
    if ok == 0 {
        return String::new();
    }
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len])
}

/// Discos locais e removíveis com mídia (leitores vazios ficam de fora).
fn drives() -> Vec<Drive> {
    // SAFETY: sem argumentos.
    let mask = unsafe { GetLogicalDrives() };
    let mut out = Vec::new();
    for i in 0..26u8 {
        if mask & (1 << i) == 0 {
            continue;
        }
        let letter = format!("{}:", (b'A' + i) as char);
        let root = format!("{letter}\\");
        let w = wide(&root);
        // SAFETY: `w` termina em 0.
        let kind = unsafe { GetDriveTypeW(w.as_ptr()) };
        if kind != DRIVE_FIXED && kind != DRIVE_REMOVABLE {
            continue;
        }
        if let Some((total, free)) = space(&root) {
            out.push(Drive { label: volume_label(&root), letter, total, free });
        }
    }
    out
}

fn drive_letter(path: &str) -> Option<String> {
    let mut c = path.chars();
    match (c.next(), c.next()) {
        (Some(l), Some(':')) if l.is_ascii_alphabetic() => Some(format!("{}:", l.to_ascii_uppercase())),
        _ => None,
    }
}

#[tauri::command]
pub fn storage_drives() -> Vec<Drive> {
    drives()
}

// ---------- Tamanho das pastas (GOG e afins) ----------

#[derive(Deserialize)]
pub struct SizeReq {
    id: String,
    dir: String,
}

#[derive(Serialize, Deserialize)]
struct CachedSize {
    dir: String,
    bytes: u64,
    at: u64,
}

/// Recalcula depois disso (o jogo pode ter atualizado).
const SIZE_MAX_AGE: u64 = 3 * 86400;
static SIZING: AtomicBool = AtomicBool::new(false);

fn sizes_file() -> PathBuf {
    data_dir().join("sizes.json")
}

fn load_sizes() -> HashMap<String, CachedSize> {
    std::fs::read_to_string(sizes_file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Soma os arquivos sem seguir junções/links (evita contar coisa de fora ou entrar em loop).
fn dir_size(root: &Path) -> u64 {
    let mut total = 0;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() {
                stack.push(e.path());
            } else if ft.is_file() {
                total += e.metadata().map(|m| m.len()).unwrap_or(0);
            }
        }
    }
    total
}

/// Devolve o que já está no cache e calcula o resto numa thread; quando
/// termina emite "storage-sizes" com { id: bytes }.
#[tauri::command]
pub fn folder_sizes(app: AppHandle, items: Vec<SizeReq>) -> HashMap<String, u64> {
    let cache = load_sizes();
    let t = now();
    let mut out = HashMap::new();
    let mut todo = Vec::new();
    for it in items {
        match cache.get(&it.id) {
            Some(c) if c.dir == it.dir => {
                out.insert(it.id.clone(), c.bytes);
                if t.saturating_sub(c.at) > SIZE_MAX_AGE {
                    todo.push(it);
                }
            }
            _ => todo.push(it),
        }
    }
    if !todo.is_empty() && !SIZING.swap(true, Ordering::SeqCst) {
        std::thread::spawn(move || {
            let mut done = HashMap::new();
            for it in todo.into_iter().filter(|it| Path::new(&it.dir).is_dir()) {
                done.insert(it.id.clone(), (it.dir.clone(), dir_size(Path::new(&it.dir))));
            }
            // Relê o cache: outra chamada pode ter mexido enquanto calculava.
            let mut cache = load_sizes();
            let t = now();
            for (id, (dir, bytes)) in &done {
                cache.insert(id.clone(), CachedSize { dir: dir.clone(), bytes: *bytes, at: t });
            }
            let _ = std::fs::write(sizes_file(), serde_json::to_string(&cache).unwrap_or_default());
            SIZING.store(false, Ordering::SeqCst);
            let map: HashMap<String, u64> = done.into_iter().map(|(id, (_, b))| (id, b)).collect();
            let _ = app.emit("storage-sizes", map);
        });
    }
    out
}

// ---------- Onde instalar ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    path: String,
    letter: String,
    label: String,
    total: u64,
    free: u64,
}

/// Steam: as bibliotecas cadastradas. Epic/GOG: os discos (o launcher pede a
/// pasta na própria janela de instalação).
#[tauri::command]
pub fn install_targets(source: String) -> Vec<Target> {
    if source == "steam" {
        let Some(root) = steam::root() else { return vec![] };
        let mut seen = Vec::<String>::new();
        let mut out = Vec::new();
        for lib in steam::libraries(&root) {
            let path = lib.to_string_lossy().to_string();
            let key = path.to_lowercase().trim_end_matches('\\').to_string();
            if seen.contains(&key) || !lib.is_dir() {
                continue;
            }
            seen.push(key);
            let Some((total, free)) = space(&path) else { continue };
            let letter = drive_letter(&path).unwrap_or_default();
            let label = volume_label(&format!("{letter}\\"));
            out.push(Target { path, letter, label, total, free });
        }
        return out;
    }
    drives()
        .into_iter()
        .filter(|d| d.free > 0)
        .map(|d| Target { path: format!("{}\\", d.letter), letter: d.letter, label: d.label, total: d.total, free: d.free })
        .collect()
}

/// Abre Ajustes › Armazenamento da Steam, onde se adiciona uma biblioteca nova.
#[tauri::command]
pub fn open_steam_storage() -> Res<()> {
    // Rota confirmada no cliente atual (steamui: "settings/storage" → Settings.Storage).
    tauri_plugin_opener::open_url("steam://settings/storage", None::<&str>).map_err(err)
}

// ---------- Desinstalar ----------

/// Desinstalador do próprio jogo (Inno Setup: unins000.exe, unins001.exe…).
fn inno_uninstaller(dir: &str) -> Option<PathBuf> {
    let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            let n = p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_lowercase();
            n.starts_with("unins") && n.ends_with(".exe")
        })
        .collect();
    found.sort();
    found.into_iter().next()
}

/// ShellExecute (e não Command) porque o desinstalador costuma pedir admin (UAC).
fn shell_run(exe: &Path, args: &str) -> Res<()> {
    let verb = wide("open");
    let file = wide(&exe.to_string_lossy());
    let params = wide(args);
    let dir = exe.parent().map(|d| wide(&d.to_string_lossy()));
    // SAFETY: todas as strings terminam em 0 e vivem até o fim da chamada.
    let r = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            file.as_ptr(),
            params.as_ptr(),
            dir.as_ref().map_or(std::ptr::null(), |d| d.as_ptr()),
            SW_SHOWNORMAL,
        )
    };
    // Acima de 32 = sucesso; o resto é código de erro (ex.: UAC recusado).
    if r as isize > 32 {
        Ok(())
    } else {
        Err("A desinstalação foi cancelada".into())
    }
}

fn epic_manifest_exists(app_name: &str) -> bool {
    let pd = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
    let dir = PathBuf::from(pd).join(r"Epic\EpicGamesLauncher\Data\Manifests");
    let Ok(rd) = std::fs::read_dir(dir) else { return false };
    rd.flatten().any(|e| {
        e.path().extension().and_then(|x| x.to_str()) == Some("item")
            && std::fs::read_to_string(e.path())
                .ok()
                .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
                .is_some_and(|m| m.get("AppName").and_then(|v| v.as_str()) == Some(app_name))
    })
}

/// Fica de olho até o jogo sumir do disco; aí atualiza a biblioteca e volta para a hub.
fn watch_removal(app: AppHandle, gone: impl Fn() -> bool + Send + 'static) {
    std::thread::spawn(move || {
        let start = Instant::now();
        // Folga para o usuário confirmar na loja e a remoção terminar.
        while start.elapsed() < Duration::from_secs(20 * 60) {
            std::thread::sleep(Duration::from_secs(3));
            if gone() {
                let _ = app.emit("library-stale", ());
                bring_to_front(&app);
                return;
            }
        }
    });
}

/// Devolve como foi feito, para a interface explicar o próximo passo:
/// "steam" (janela da Steam), "uninstaller" (desinstalador do jogo),
/// "epic" / "galaxy" (abre o launcher; lá não há atalho para desinstalar).
#[tauri::command]
pub fn uninstall_game(app: AppHandle, state: State<'_, AppState>, id: String) -> Res<String> {
    let game = find_game(&state, &id)?;
    if !game.installed {
        return Err("Esse jogo não está instalado".into());
    }
    let key = id.split_once(':').map(|(_, k)| k.to_string()).unwrap_or_default();
    match game.source.as_str() {
        "steam" => {
            let app_id = game.steam_app_id.ok_or("Jogo da Steam sem appid")?;
            tauri_plugin_opener::open_url(format!("steam://uninstall/{app_id}"), None::<&str>).map_err(err)?;
            if let Some(root) = steam::root() {
                let manifest = format!("appmanifest_{app_id}.acf");
                watch_removal(app, move || !steam_libraries_contain(&root, &manifest));
            }
            Ok("steam".into())
        }
        "epic" => {
            // A Epic não tem URI de desinstalar; abre a biblioteca dela e espera o manifest sumir.
            tauri_plugin_opener::open_url("com.epicgames.launcher://store/library", None::<&str>).map_err(err)?;
            watch_removal(app, move || !epic_manifest_exists(&key));
            Ok("epic".into())
        }
        "gog" => {
            let exe = PathBuf::from(&game.launch);
            let dir = game.install_dir.clone().unwrap_or_default();
            let mode = match inno_uninstaller(&dir) {
                // /SILENT pula a pergunta "tem certeza?" (já confirmamos na hub) mas mostra o progresso.
                Some(unins) => shell_run(&unins, "/SILENT").map(|_| "uninstaller")?,
                None => {
                    tauri_plugin_opener::open_url(format!("goggalaxy://openGameView/{key}"), None::<&str>).map_err(err)?;
                    "galaxy"
                }
            };
            watch_removal(app, move || !exe.exists());
            Ok(mode.into())
        }
        _ => Err("Loja desconhecida".into()),
    }
}
