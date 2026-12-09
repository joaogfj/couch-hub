use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// Pasta de dados do app (%APPDATA%\couch-hub). Não depende do Tauri para que
/// `--exit-console` funcione sem abrir janela.
pub fn data_dir() -> PathBuf {
    let dir = dirs::config_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("couch-hub");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KillEntry {
    /// Nome do processo sem ".exe".
    pub process: String,
    pub label: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub steam_api_key: String,
    pub steam_id: String,
    pub kill_list: Vec<KillEntry>,
    pub shutdown_wsl: bool,
    pub high_performance_power: bool,
    pub restore_on_exit: bool,
    pub trailer_sound: bool,
}

fn k(process: &str, label: &str, enabled: bool) -> KillEntry {
    KillEntry { process: process.into(), label: label.into(), enabled }
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            steam_api_key: String::new(),
            steam_id: String::new(),
            kill_list: vec![
                k("Discord", "Discord", true),
                k("firefox", "Firefox", true),
                k("chrome", "Google Chrome", true),
                k("msedge", "Microsoft Edge", true),
                k("opera", "Opera", true),
                k("brave", "Brave", true),
                k("Spotify", "Spotify", true),
                k("ms-teams", "Teams", true),
                k("slack", "Slack", true),
                k("WhatsApp", "WhatsApp", true),
                k("Telegram", "Telegram", true),
                k("Code", "VS Code", true),
                k("Docker Desktop", "Docker Desktop", true),
                k("com.docker.backend", "Docker (backend)", true),
                k("wallpaper64", "Wallpaper Engine", true),
                k("RiotClientServices", "Riot Client", true),
                k("OneDrive", "OneDrive", true),
                k("EpicGamesLauncher", "Epic Games Launcher (fica aberto à toa)", false),
                k("claude", "Claude", false),
            ],
            shutdown_wsl: true,
            high_performance_power: true,
            restore_on_exit: false,
            trailer_sound: false,
        }
    }
}

fn path() -> PathBuf {
    data_dir().join("settings.json")
}

pub fn load() -> Settings {
    std::fs::read_to_string(path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save(s: &Settings) -> anyhow::Result<()> {
    std::fs::write(path(), serde_json::to_string_pretty(s)?)?;
    Ok(())
}
