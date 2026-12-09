use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    /// "steam:730", "epic:<appName>", "gog:<id>"
    pub id: String,
    pub source: String,
    pub title: String,
    pub installed: bool,
    pub install_dir: Option<String>,
    pub size_bytes: Option<u64>,
    /// Unix seconds.
    pub last_played: Option<i64>,
    pub playtime_min: Option<u64>,
    /// App da Steam usado para capas/trailers (o próprio, ou achado pelo nome).
    pub steam_app_id: Option<u32>,
    /// A loja está baixando ou atualizando o jogo agora.
    pub busy: bool,
    /// 0..1 quando a loja informa o progresso.
    pub download_progress: Option<f32>,
    /// URI de protocolo ou caminho de executável.
    pub launch: String,
    pub launch_dir: Option<String>,
    pub install_uri: Option<String>,
    /// Capa e fundo da própria loja, para quando não há app da Steam correspondente.
    pub cover: Option<String>,
    pub hero: Option<String>,
    /// Emprestado pela Família Steam (não é da sua conta).
    #[serde(default)]
    pub shared: bool,
}

impl Game {
    pub fn new(source: &str, key: &str, title: &str) -> Self {
        Game {
            id: format!("{source}:{key}"),
            source: source.into(),
            title: title.trim().into(),
            installed: false,
            install_dir: None,
            size_bytes: None,
            last_played: None,
            playtime_min: None,
            steam_app_id: None,
            busy: false,
            download_progress: None,
            launch: String::new(),
            launch_dir: None,
            install_uri: None,
            cover: None,
            hero: None,
            shared: false,
        }
    }
}

/// Arte e informações vindas da loja da Steam.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    pub app_id: u32,
    pub name: String,
    pub description: String,
    pub developers: Vec<String>,
    pub release: Option<i64>,
    pub capsule: Option<String>,
    pub hero: Option<String>,
    pub header: Option<String>,
    pub logo: Option<String>,
    pub micro_trailer: Option<String>,
    pub trailer: Option<String>,
    pub trailer_poster: Option<String>,
    pub screenshots: Vec<String>,
    /// Tipo na loja da Steam (0 = jogo; DLC, trilha sonora etc. são outros).
    #[serde(default)]
    pub kind: Option<u32>,
}
