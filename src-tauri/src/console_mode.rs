//! Modo console: fecha tudo que come RAM/CPU em segundo plano (Discord,
//! navegadores, WSL…), coloca o Windows em alto desempenho e, ao sair,
//! desfaz o que foi pedido nas configurações.

use crate::settings::{self, data_dir, Settings};
use serde::{Deserialize, Serialize};
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::time::Duration;
use sysinfo::{ProcessesToUpdate, System};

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

fn base_name(p: &sysinfo::Process) -> String {
    let n = p.name().to_string_lossy().to_string();
    n.strip_suffix(".exe").or(n.strip_suffix(".EXE")).unwrap_or(&n).to_string()
}

pub fn enter(cfg: &Settings) -> Report {
    let mut state = load_state();
    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);

    let targets: Vec<_> = cfg
        .kill_list
        .iter()
        .filter(|k| k.enabled && !PROTECTED.iter().any(|p| p.eq_ignore_ascii_case(&k.process)))
        .collect();

    let mut closed = Vec::new();
    let mut freed: u64 = 0;
    for t in &targets {
        let procs: Vec<_> = sys
            .processes()
            .values()
            .filter(|p| base_name(p).eq_ignore_ascii_case(&t.process))
            .collect();
        if procs.is_empty() {
            continue;
        }
        freed += procs.iter().map(|p| p.memory()).sum::<u64>();
        // Guarda só os processos "raiz" (o pai não é outro app da lista), com os
        // argumentos: o Claude Pessoal e o OpenBot Pessoal usam --user-data-dir.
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
        // Primeiro pede para fechar (navegadores salvam a sessão)...
        run_hidden("taskkill", &["/IM", &format!("{}.exe", t.process), "/T"]);
        closed.push(t.label.clone());
    }

    // WSL: só desliga se estiver rodando algo.
    let mut wsl_stopped = false;
    if cfg.shutdown_wsl {
        let running = sys.processes().values().any(|p| {
            let n = base_name(p).to_lowercase();
            n == "vmmemwsl" || n == "wslservice" || n == "wslhost"
        });
        if running {
            freed += sys
                .processes()
                .values()
                .filter(|p| base_name(p).eq_ignore_ascii_case("vmmemWSL"))
                .map(|p| p.memory())
                .sum::<u64>();
            run_hidden("wsl.exe", &["--shutdown"]);
            wsl_stopped = true;
            closed.push("WSL".into());
        }
    }

    // ...e força quem continuar aberto (Discord, por exemplo, vai para a bandeja).
    if !targets.is_empty() {
        std::thread::sleep(Duration::from_millis(2500));
        sys.refresh_processes(ProcessesToUpdate::All, true);
        for t in &targets {
            if sys.processes().values().any(|p| base_name(p).eq_ignore_ascii_case(&t.process)) {
                run_hidden("taskkill", &["/F", "/IM", &format!("{}.exe", t.process), "/T"]);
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
    Report { closed, freed_mb: freed / 1024 / 1024, wsl_stopped }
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
