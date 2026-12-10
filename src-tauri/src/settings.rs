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
    /// Reabrir ao sair do modo console o que estava aberto antes.
    pub reopen_on_exit: bool,
    /// Ligar o Foco ("Não incomodar") do Windows no modo console.
    pub mute_notifications: bool,
    pub trailer_sound: bool,
    /// Abrir sempre em tela cheia e no modo console.
    pub console_on_startup: bool,

    // ---------- Aparência ----------
    /// Cor principal (hex, ex.: "#2f7dff").
    pub accent_color: String,
    /// Família de fonte da interface ("system" = padrão).
    pub font: String,
    /// "24h" ou "12h".
    pub clock_format: String,
    /// Ícones dos botões do controle: "auto", "playstation", "xbox".
    pub button_style: String,
    /// Animação de abertura ao iniciar o app.
    pub startup_animation: bool,
    /// Foto de perfil escolhida pelo usuário (data URL), no lugar do avatar da Steam.
    pub custom_avatar: Option<String>,
    /// Nome exibido no lugar do nome da Steam (vazio = usar o da Steam).
    pub display_name: String,

    // ---------- Tela inicial ----------
    /// Máximo de jogos em cada fileira da tela inicial antes do "Ver todos".
    pub home_row_limit: u32,
    /// Ordem da fileira "Instalados": "recent", "playtime", "alpha", "size".
    pub home_installed_sort: String,
    /// Ordem da fileira "Na sua biblioteca": "recent", "playtime", "alpha".
    pub home_library_sort: String,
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
                k("EpicGamesLauncher", "Epic Games Launcher", false),
            ],
            shutdown_wsl: true,
            high_performance_power: true,
            reopen_on_exit: true,
            mute_notifications: true,
            trailer_sound: false,
            console_on_startup: true,
            accent_color: "#2f7dff".into(),
            font: "system".into(),
            clock_format: "24h".into(),
            button_style: "auto".into(),
            startup_animation: true,
            custom_avatar: None,
            display_name: String::new(),
            home_row_limit: 12,
            home_installed_sort: "recent".into(),
            home_library_sort: "playtime".into(),
        }
    }
}

fn path() -> PathBuf {
    data_dir().join("settings.json")
}

pub fn load() -> Settings {
    let mut s: Settings = std::fs::read_to_string(path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    // Itens novos da lista padrão aparecem também para quem já salvou ajustes.
    for d in Settings::default().kill_list {
        if !s.kill_list.iter().any(|k| k.process.eq_ignore_ascii_case(&d.process)) {
            s.kill_list.push(d);
        }
    }
    s
}

pub fn save(s: &Settings) -> anyhow::Result<()> {
    std::fs::write(path(), serde_json::to_string_pretty(s)?)?;
    Ok(())
}
