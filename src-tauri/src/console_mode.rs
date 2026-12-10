//! Modo console: fecha tudo que come RAM/CPU em segundo plano (Discord,
//! navegadores, WSL…), coloca o Windows em alto desempenho e, ao sair,
//! desfaz o que foi pedido nas configurações.

use crate::settings::{self, data_dir, KillEntry, LaunchEntry, Settings};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
use std::time::Duration;
use sysinfo::{Pid, Process, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

const NO_WINDOW: u32 = 0x0800_0000;
const DETACHED: u32 = 0x0000_0008;
/// GUID padrão do plano "Alto desempenho" (alias SCHEME_MIN do powercfg).
const HIGH_PERFORMANCE: &str = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";

/// Nunca fechados, mesmo que alguém coloque na lista.
const PROTECTED: &[&str] = &[
    "couch-hub", "sunshine", "steam", "steamwebhelper", "steamservice", "explorer", "dwm",
    "csrss", "winlogon", "services", "lsass", "svchost", "msedgewebview2", "audiodg",
];

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct State {
    active: bool,
    /// Linha de comando (programa + argumentos) de cada app fechado, para reabrir igual.
    #[serde(default)]
    relaunch: Vec<Vec<String>>,
    previous_power_scheme: Option<String>,
    #[serde(default)]
    focus_started: bool,
    /// .exe abertos pela lista "ao entrar" que devem ser fechados ao sair.
    #[serde(default)]
    started: Vec<String>,
}

/// API oficial de Foco do Windows 11 (liga o "Não incomodar").
fn focus(on: bool) -> bool {
    // Se o Foco já estava ligado pelo usuário, não mexe (nem desliga depois).
    let action = if on {
        "if ($m.IsFocusActive) { 'ja' } else { $m.TryStartFocusSession([DateTimeOffset]::Now.AddHours(12)) | Out-Null; 'ok' }"
    } else {
        "$m.DeactivateFocus(); 'ok'"
    };
    let script = format!(
        "$null = [Windows.UI.Shell.FocusSessionManager,Windows.UI.Shell,ContentType=WindowsRuntime]; \
         if (-not [Windows.UI.Shell.FocusSessionManager]::IsSupported) {{ 'no'; exit }}; \
         $m = [Windows.UI.Shell.FocusSessionManager]::GetDefault(); {action}"
    );
    run_hidden("powershell", &["-NoProfile", "-NonInteractive", "-Command", &script])
        .is_some_and(|o| o.trim() == "ok")
}

fn state_path() -> std::path::PathBuf {
    data_dir().join("console-state.json")
}

fn load_state() -> State {
    std::fs::read_to_string(state_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_state(s: &State) {
    let _ = std::fs::write(state_path(), serde_json::to_string_pretty(s).unwrap_or_default());
}

fn run_hidden(program: &str, args: &[&str]) -> Option<String> {
    Command::new(program)
        .args(args)
        .creation_flags(NO_WINDOW)
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub closed: Vec<String>,
    pub freed_mb: u64,
    pub wsl_stopped: bool,
}

fn base_name(p: &Process) -> String {
    let n = p.name().to_string_lossy().to_string();
    n.strip_suffix(".exe").or(n.strip_suffix(".EXE")).unwrap_or(&n).to_string()
}

// ---------- Leitura dos processos e travas de segurança ----------

/// Atualiza a lista de processos. `with_cmd` lê também a linha de comando
/// (necessária para reabrir os apps do mesmo jeito; mais lenta).
fn refresh(sys: &mut System, with_cmd: bool) {
    let mut kind = ProcessRefreshKind::nothing()
        .with_memory()
        .with_exe(UpdateKind::OnlyIfNotSet)
        .with_user(UpdateKind::OnlyIfNotSet);
    if with_cmd {
        kind = kind.with_cmd(UpdateKind::OnlyIfNotSet);
    }
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
}

fn snapshot(with_cmd: bool) -> System {
    let mut sys = System::new();
    refresh(&mut sys, with_cmd);
    sys
}

fn is_protected(process: &str) -> bool {
    PROTECTED.iter().any(|p| p.eq_ignore_ascii_case(process))
}

/// Programas dentro da pasta do Windows nunca são fechados nem listados.
fn is_system_exe(exe: &Path) -> bool {
    let win = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    let win = format!("{}\\", win.trim_end_matches('\\').to_lowercase());
    exe.to_string_lossy().to_lowercase().starts_with(&win)
}

/// A própria hub e quem a abriu (terminal, Sunshine…): ficam de fora sempre,
/// senão fechar a "árvore" de um app levaria a hub junto.
fn keep_alive(sys: &System) -> HashSet<Pid> {
    let mut set = HashSet::new();
    let mut cur = sysinfo::get_current_pid().ok();
    while let Some(pid) = cur {
        if !set.insert(pid) {
            break;
        }
        cur = sys.process(pid).and_then(|p| p.parent());
    }
    set
}

/// Mesmo app? Igual ao caminho salvo ou, para apps que atualizam numa pasta
/// com a versão (Discord\app-1.0.9\Discord.exe), o mesmo .exe dentro da mesma pasta-mãe.
fn same_app(running: &Path, saved: &str) -> bool {
    let r = running.to_string_lossy().to_lowercase();
    let s = saved.trim().to_lowercase();
    if r == s {
        return true;
    }
    let (rp, sp) = (Path::new(&r), Path::new(&s));
    if rp.file_name() != sp.file_name() {
        return false;
    }
    let grand = |p: &Path| {
        p.parent()
            .and_then(Path::parent)
            // Pasta genérica demais (C:\Tools, C:\Program Files) não vale.
            .filter(|g| g.components().filter(|c| matches!(c, std::path::Component::Normal(_))).count() >= 2)
            .map(|g| g.to_path_buf())
    };
    matches!((grand(rp), grand(sp)), (Some(a), Some(b)) if a == b)
}

/// Processos que uma entrada da lista fecharia agora.
fn targets_of<'a>(sys: &'a System, k: &KillEntry, keep: &HashSet<Pid>) -> Vec<&'a Process> {
    if is_protected(&k.process) {
        return Vec::new();
    }
    let saved = k.exe.as_deref().filter(|e| !e.trim().is_empty());
    sys.processes()
        .values()
        .filter(|p| {
            base_name(p).eq_ignore_ascii_case(&k.process)
                && !keep.contains(&p.pid())
                && !p.exe().is_some_and(is_system_exe)
                // Com caminho salvo, só o app daquele caminho (dois "python" diferentes, por exemplo).
                && saved.is_none_or(|s| p.exe().is_some_and(|e| same_app(e, s)))
        })
        .collect()
}

fn kill(pids: &[Pid], force: bool) {
    if pids.is_empty() {
        return;
    }
    let mut args: Vec<String> = Vec::new();
    if force {
        args.push("/F".into());
    }
    for p in pids {
        args.push("/PID".into());
        args.push(p.to_string());
    }
    args.push("/T".into());
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    run_hidden("taskkill", &refs);
}

fn mb(bytes: u64) -> u64 {
    bytes / 1024 / 1024
}

fn wsl_memory(sys: &System) -> Option<u64> {
    let procs: Vec<_> = sys
        .processes()
        .values()
        .filter(|p| base_name(p).eq_ignore_ascii_case("vmmemWSL"))
        .collect();
    (!procs.is_empty()).then(|| procs.iter().map(|p| p.memory()).sum())
}

fn is_exe(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe"))
}

/// Abre um programa da lista "ao entrar"/"ao sair".
fn launch(l: &LaunchEntry) -> bool {
    let path = Path::new(l.path.trim());
    let mut cmd = if is_exe(path) {
        let mut c = Command::new(path);
        c.creation_flags(DETACHED);
        c
    } else {
        // .bat, .cmd, atalhos…: o Windows decide como abrir.
        let mut c = Command::new("cmd");
        c.raw_arg(format!("/C start \"\" \"{}\"", path.display()));
        c.creation_flags(NO_WINDOW);
        c
    };
    if !l.args.trim().is_empty() {
        cmd.raw_arg(l.args.trim());
    }
    if let Some(dir) = path.parent().filter(|d| d.is_dir()) {
        cmd.current_dir(dir);
    }
    cmd.spawn().is_ok()
}

// ---------- Entrar / sair ----------

pub fn enter(cfg: &Settings) -> Report {
    let mut state = load_state();
    let mut sys = snapshot(true);
    let keep = keep_alive(&sys);

    let targets: Vec<&KillEntry> = cfg
        .kill_list
        .iter()
        .filter(|k| k.enabled && !is_protected(&k.process))
        .collect();

    let mut closed = Vec::new();
    let mut freed: u64 = 0;
    for t in &targets {
        let procs = targets_of(&sys, t, &keep);
        if procs.is_empty() {
            continue;
        }
        freed += procs.iter().map(|p| p.memory()).sum::<u64>();
        // Guarda só os processos "raiz" (o pai não é outro app da lista), com os
        // argumentos (apps com vários perfis usam --user-data-dir, por exemplo).
        if t.reopen {
            for p in &procs {
                let parent = p.parent().and_then(|pp| sys.process(pp)).map(base_name).unwrap_or_default();
                let parent_targeted = targets.iter().any(|t| t.process.eq_ignore_ascii_case(&parent));
                let cmd: Vec<String> = p.cmd().iter().map(|a| a.to_string_lossy().to_string()).collect();
                let is_child = cmd.iter().any(|a| a.starts_with("--type="));
                if parent_targeted || is_child || cmd.is_empty() {
                    continue;
                }
                if !state.relaunch.contains(&cmd) {
                    state.relaunch.push(cmd);
                }
            }
        }
        // Primeiro pede para fechar (navegadores salvam a sessão)...
        let pids: Vec<Pid> = procs.iter().map(|p| p.pid()).collect();
        kill(&pids, false);
        closed.push(t.label.clone());
    }
    let any_closed = !closed.is_empty();

    // WSL: só desliga se estiver rodando algo.
    let mut wsl_stopped = false;
    if cfg.shutdown_wsl {
        let running = sys.processes().values().any(|p| {
            let n = base_name(p).to_lowercase();
            n == "vmmemwsl" || n == "wslservice" || n == "wslhost"
        });
        if running {
            freed += wsl_memory(&sys).unwrap_or(0);
            run_hidden("wsl.exe", &["--shutdown"]);
            wsl_stopped = true;
            closed.push("WSL".into());
        }
    }

    // ...e força quem continuar aberto (Discord, por exemplo, vai para a bandeja).
    if any_closed {
        std::thread::sleep(Duration::from_millis(2500));
        refresh(&mut sys, false);
        for t in &targets {
            let pids: Vec<Pid> = targets_of(&sys, t, &keep).iter().map(|p| p.pid()).collect();
            kill(&pids, true);
        }
    }

    // Programas para abrir (depois de fechar, para não fechar o que acabou de abrir).
    if !state.active {
        for l in cfg.launch_on_enter.iter().filter(|l| l.enabled && !l.path.trim().is_empty()) {
            if launch(l) && l.close_on_exit && is_exe(Path::new(l.path.trim())) {
                state.started.push(l.path.trim().to_string());
            }
        }
    }

    if cfg.high_performance_power && state.previous_power_scheme.is_none() {
        let out = run_hidden("powercfg", &["/getactivescheme"]).unwrap_or_default();
        let guid = out
            .split_whitespace()
            .find(|w| w.len() == 36 && w.matches('-').count() == 4)
            .map(String::from);
        if guid.as_deref() != Some(HIGH_PERFORMANCE) {
            state.previous_power_scheme = guid;
            run_hidden("powercfg", &["/setactive", "SCHEME_MIN"]);
        }
    }

    if cfg.mute_notifications && !state.active && focus(true) {
        state.focus_started = true;
    }

    state.active = true;
    save_state(&state);
    Report { closed, freed_mb: mb(freed), wsl_stopped }
}

/// Fecha os programas abertos pela lista "ao entrar" marcados com "fechar ao sair".
fn close_started(started: &[String]) {
    if started.is_empty() {
        return;
    }
    let mut sys = snapshot(false);
    let keep = keep_alive(&sys);
    let find = |sys: &System| -> Vec<Pid> {
        sys.processes()
            .values()
            .filter(|p| {
                !keep.contains(&p.pid())
                    && !is_protected(&base_name(p))
                    && p.exe().is_some_and(|e| {
                        !is_system_exe(e) && started.iter().any(|s| e.to_string_lossy().eq_ignore_ascii_case(s))
                    })
            })
            .map(|p| p.pid())
            .collect()
    };
    let pids = find(&sys);
    if pids.is_empty() {
        return;
    }
    kill(&pids, false);
    std::thread::sleep(Duration::from_millis(1500));
    refresh(&mut sys, false);
    kill(&find(&sys), true);
}

/// Desfaz o modo console. Também é chamado por `couch-hub.exe --exit-console`
/// quando o Sunshine encerra a transmissão.
pub fn exit() {
    let cfg = settings::load();
    let state = load_state();
    if !state.active {
        return;
    }
    if let Some(guid) = &state.previous_power_scheme {
        run_hidden("powercfg", &["/setactive", guid]);
    }
    if state.focus_started {
        focus(false);
    }
    close_started(&state.started);
    if cfg.reopen_on_exit {
        for cmd in &state.relaunch {
            if let Some((prog, args)) = cmd.split_first() {
                if Command::new(prog).args(args).creation_flags(DETACHED).spawn().is_err() {
                    if let Some(aumid) = store_app_id(prog) {
                        let _ = Command::new("explorer.exe").arg(format!(r"shell:AppsFolder\{aumid}")).spawn();
                    }
                }
            }
        }
    }
    for l in cfg.launch_on_exit.iter().filter(|l| l.enabled && !l.path.trim().is_empty()) {
        launch(l);
    }
    save_state(&State::default());
}

/// Apps da Microsoft Store não abrem pelo .exe dentro de WindowsApps:
/// monta o id "Pacote_editor!App" a partir da pasta e do AppxManifest.xml.
fn store_app_id(exe: &str) -> Option<String> {
    let lower = exe.to_lowercase();
    let at = lower.find(r"\windowsapps\")? + r"\windowsapps\".len();
    let folder = exe[at..].split('\\').next()?;
    let name = folder.split('_').next()?;
    let publisher = folder.rsplit("__").next()?;
    let manifest = std::fs::read_to_string(std::path::Path::new(&exe[..at]).join(folder).join("AppxManifest.xml")).ok()?;
    let i = manifest.find("<Application ")?;
    let rest = &manifest[i..];
    let id_at = rest.find("Id=\"")? + 4;
    let app = &rest[id_at..id_at + rest[id_at..].find('"')?];
    Some(format!("{name}_{publisher}!{app}"))
}

pub fn is_active() -> bool {
    load_state().active
}

// ---------- Ajustes: apps abertos, uso de memória, escolher programa ----------

/// App aberto agora (ou escolhido pelo "Procurar…"), para adicionar às listas.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub process: String,
    pub exe: Option<String>,
    pub label: String,
    pub memory_mb: u64,
}

/// Nome amigável dos programas (a "Descrição" do .exe), numa chamada só do PowerShell.
/// Chave: caminho em minúsculas.
fn describe(paths: &[String]) -> HashMap<String, String> {
    if paths.is_empty() {
        return HashMap::new();
    }
    let list = paths.iter().map(|p| format!("'{}'", p.replace('\'', "''"))).collect::<Vec<_>>().join(",");
    // Sem aspas duplas: o PowerShell 5 se perde com elas na linha de comando.
    let script = format!(
        "[Console]::OutputEncoding = [Text.Encoding]::UTF8; \
         foreach ($p in @({list})) {{ $d = ''; \
         try {{ $v = (Get-Item -LiteralPath $p).VersionInfo; $d = $v.FileDescription; if (-not $d) {{ $d = $v.ProductName }} }} catch {{}}; \
         $p + '|' + $d }}"
    );
    let out = run_hidden("powershell", &["-NoProfile", "-NonInteractive", "-Command", &script]).unwrap_or_default();
    out.lines()
        .filter_map(|l| {
            let (p, d) = l.trim_end().rsplit_once('|')?;
            let d = d.trim();
            (!d.is_empty()).then(|| (p.to_lowercase(), d.to_string()))
        })
        .collect()
}

/// Apps do usuário abertos agora, agrupados por .exe, os que mais gastam memória primeiro.
/// Ficam de fora os protegidos, os do Windows, os de outros usuários/serviços e a própria hub.
pub fn running_apps() -> Vec<AppInfo> {
    let sys = snapshot(false);
    let keep = keep_alive(&sys);
    let me = sysinfo::get_current_pid().ok().and_then(|p| sys.process(p)).and_then(|p| p.user_id().cloned());

    // .exe (minúsculas) → (processo, caminho, memória)
    let mut groups: HashMap<String, (String, String, u64)> = HashMap::new();
    for p in sys.processes().values() {
        // Sem caminho = sem acesso: processo do sistema ou de outro usuário.
        let Some(exe) = p.exe() else { continue };
        let name = base_name(p);
        if keep.contains(&p.pid()) || is_protected(&name) || is_system_exe(exe) {
            continue;
        }
        if p.session_id().is_none_or(|s| s.as_u32() == 0) {
            continue; // serviços
        }
        if let (Some(me), Some(u)) = (&me, p.user_id()) {
            if me != u {
                continue;
            }
        }
        let path = exe.to_string_lossy().to_string();
        let g = groups.entry(path.to_lowercase()).or_insert_with(|| (name, path, 0));
        g.2 += p.memory();
    }

    let mut apps: Vec<_> = groups.into_values().collect();
    apps.sort_by(|a, b| b.2.cmp(&a.2));
    apps.truncate(60);
    let labels = describe(&apps.iter().map(|a| a.1.clone()).collect::<Vec<_>>());
    apps.into_iter()
        .map(|(process, exe, mem)| AppInfo {
            label: labels.get(&exe.to_lowercase()).cloned().unwrap_or_else(|| process.clone()),
            process,
            exe: Some(exe),
            memory_mb: mb(mem),
        })
        .collect()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    /// Memória (MB) de cada entrada da lista, na mesma ordem; None = não está aberto.
    pub entries: Vec<Option<u64>>,
    pub wsl_mb: Option<u64>,
}

pub fn usage(list: &[KillEntry]) -> Usage {
    let sys = snapshot(false);
    let keep = keep_alive(&sys);
    Usage {
        entries: list
            .iter()
            .map(|k| {
                let procs = targets_of(&sys, k, &keep);
                (!procs.is_empty()).then(|| mb(procs.iter().map(|p| p.memory()).sum()))
            })
            .collect(),
        wsl_mb: wsl_memory(&sys).map(mb),
    }
}

#[tauri::command]
pub async fn console_running_apps() -> Result<Vec<AppInfo>, String> {
    tauri::async_runtime::spawn_blocking(running_apps).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn console_usage(list: Vec<KillEntry>) -> Result<Usage, String> {
    tauri::async_runtime::spawn_blocking(move || usage(&list)).await.map_err(|e| e.to_string())
}

/// Lista padrão, para o "Restaurar padrões".
#[tauri::command]
pub fn console_defaults() -> Vec<KillEntry> {
    Settings::default().kill_list
}

/// Janela do Windows para escolher um programa. `launch` = lista de abrir
/// (aceita também .bat, .cmd e atalhos); senão, lista de fechar (só .exe).
#[tauri::command]
pub async fn console_pick_file(app: tauri::AppHandle, launch: bool) -> Result<Option<AppInfo>, String> {
    use tauri::Manager;
    use tauri_plugin_dialog::DialogExt;

    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut d = app.dialog().file();
        d = if launch {
            d.set_title("Escolha o programa para abrir").add_filter("Programas", &["exe", "bat", "cmd", "lnk"])
        } else {
            d.set_title("Escolha o programa para fechar").add_filter("Programas", &["exe"])
        };
        if let Some(w) = app.get_webview_window("main") {
            d = d.set_parent(&w);
        }
        d.blocking_pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
    let process = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    if !launch && (is_protected(&process) || is_system_exe(&path) || !is_exe(&path)) {
        return Err("Esse programa é do Windows, da Steam/Sunshine ou da própria Couch Hub e não pode ser fechado.".into());
    }
    let exe = path.to_string_lossy().to_string();
    let label = tauri::async_runtime::spawn_blocking({
        let exe = exe.clone();
        move || describe(std::slice::from_ref(&exe)).remove(&exe.to_lowercase())
    })
    .await
    .ok()
    .flatten()
    .unwrap_or_else(|| process.clone());
    Ok(Some(AppInfo { process, exe: Some(exe), label, memory_mb: 0 }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mesmo_app_em_pasta_de_versao() {
        let saved = r"C:\Users\ana\AppData\Local\Discord\app-1.0.9\Discord.exe";
        assert!(same_app(Path::new(saved), saved));
        assert!(same_app(Path::new(r"c:\users\ana\appdata\local\discord\app-1.0.10\Discord.exe"), saved));
        // Outro .exe na mesma pasta não é o mesmo app.
        assert!(!same_app(Path::new(r"C:\Users\ana\AppData\Local\Discord\app-1.0.10\Update.exe"), saved));
        // Pasta genérica: dois "python" diferentes não se confundem.
        assert!(!same_app(Path::new(r"C:\Tools\b\python.exe"), r"C:\Tools\a\python.exe"));
    }

    #[test]
    fn protegidos_e_windows() {
        assert!(is_protected("Steam") && is_protected("explorer"));
        assert!(!is_protected("Discord"));
        assert!(is_system_exe(Path::new(r"C:\Windows\System32\notepad.exe")));
        assert!(!is_system_exe(Path::new(r"C:\WindowsApps\x.exe")));
    }

    /// Só lê processos (não fecha nada): a hub (o próprio teste) nunca aparece.
    #[test]
    fn lista_apps_sem_a_propria_hub() {
        let me = std::env::current_exe().unwrap().to_string_lossy().to_lowercase();
        assert!(running_apps().iter().all(|a| a.exe.as_deref().map(str::to_lowercase) != Some(me.clone())));
    }
}
