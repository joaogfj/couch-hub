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
    closed_exes: Vec<String>,
    previous_power_scheme: Option<String>,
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
        if let Some(exe) = procs.iter().find_map(|p| p.exe()) {
            let exe = exe.to_string_lossy().to_string();
            if !state.closed_exes.contains(&exe) {
                state.closed_exes.push(exe);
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
    if cfg.restore_on_exit {
        for exe in &state.closed_exes {
            let _ = Command::new(exe).creation_flags(DETACHED).spawn();
        }
    }
    save_state(&State::default());
}

pub fn is_active() -> bool {
    load_state().active
}
