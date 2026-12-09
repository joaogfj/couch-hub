//! Epic Games: instalados pelos manifests do launcher e jogos da conta pelo
//! cache de catálogo (catcache.bin), que o launcher mantém atualizado.

use crate::models::Game;
use base64::Engine;
use serde_json::Value;
use std::path::PathBuf;

fn data_root() -> PathBuf {
    let pd = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
    PathBuf::from(pd).join(r"Epic\EpicGamesLauncher\Data")
}

fn uri(ns: &str, catalog: &str, app: &str, action: &str) -> String {
    format!("com.epicgames.launcher://apps/{ns}%3A{catalog}%3A{app}?action={action}&silent=true")
}

pub fn scan() -> Vec<Game> {
    let root = data_root();
    let mut games: Vec<Game> = Vec::new();

    // Instalados
    if let Ok(dir) = std::fs::read_dir(root.join("Manifests")) {
        for e in dir.flatten() {
            if e.path().extension().and_then(|x| x.to_str()) != Some("item") {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(e.path()) else { continue };
            let Ok(m) = serde_json::from_str::<Value>(&text) else { continue };
            let s = |k: &str| m.get(k).and_then(Value::as_str).unwrap_or("").to_string();
            let cats = m.get("AppCategories").map(|c| c.to_string()).unwrap_or_default();
            if !cats.contains("games") || m.get("bIsIncompleteInstall").and_then(Value::as_bool) == Some(true) {
                continue;
            }
            let (app, ns, cat) = (s("AppName"), s("CatalogNamespace"), s("CatalogItemId"));
            let mut g = Game::new("epic", &app, &s("DisplayName"));
            g.installed = true;
            g.install_dir = Some(s("InstallLocation"));
            g.size_bytes = m.get("InstallSize").and_then(Value::as_u64);
            g.launch = uri(&ns, &cat, &app, "launch");
            g.install_uri = Some(uri(&ns, &cat, &app, "install"));
            games.push(g);
        }
    }

    // Todos da conta
    if let Ok(raw) = std::fs::read(root.join(r"Catalog\catcache.bin")) {
        let raw: Vec<u8> = raw.into_iter().filter(|b| !b.is_ascii_whitespace()).collect();
        if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(raw) {
            if let Ok(Value::Array(items)) = serde_json::from_slice::<Value>(&bytes) {
                for it in items {
                    let is_game = it
                        .get("categories")
                        .and_then(Value::as_array)
                        .is_some_and(|c| c.iter().any(|c| c.get("path").and_then(Value::as_str) == Some("games")));
                    // Jogos base trazem mainGameItem vazio; DLCs apontam para o jogo principal.
                    let is_dlc = it.pointer("/mainGameItem/id").and_then(Value::as_str).is_some_and(|s| !s.is_empty());
                    let cats = it.get("categories").map(|c| c.to_string()).unwrap_or_default();
                    if !is_game || is_dlc || cats.contains("addons") {
                        continue;
                    }
                    let title = it.get("title").and_then(Value::as_str).unwrap_or("");
                    let ns = it.get("namespace").and_then(Value::as_str).unwrap_or("");
                    let cat = it.get("id").and_then(Value::as_str).unwrap_or("");
                    let app = it
                        .pointer("/releaseInfo/0/appId")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let lower = title.to_lowercase();
                    let is_test = ["beta", "public testing", "test server", "playtest", "legacy mode"].iter().any(|w| lower.contains(w));
                    if title.is_empty() || app.is_empty() || is_test {
                        continue;
                    }
                    let img = |kind: &str| {
                        it.get("keyImages").and_then(Value::as_array).and_then(|imgs| {
                            imgs.iter()
                                .find(|i| i.get("type").and_then(Value::as_str) == Some(kind))
                                .and_then(|i| i.get("url")?.as_str().map(String::from))
                        })
                    };
                    if let Some(g) = games.iter_mut().find(|g| g.id == format!("epic:{app}")) {
                        g.cover = g.cover.take().or_else(|| img("DieselGameBoxTall"));
                        g.hero = g.hero.take().or_else(|| img("DieselGameBox"));
                        continue;
                    }
                    let mut g = Game::new("epic", app, title);
                    g.cover = img("DieselGameBoxTall");
                    g.hero = img("DieselGameBox");
                    g.launch = uri(ns, cat, app, "launch");
                    g.install_uri = Some(uri(ns, cat, app, "install"));
                    games.push(g);
                }
            }
        }
    }
    games
}
