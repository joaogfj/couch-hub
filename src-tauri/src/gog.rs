//! GOG: instalados pelo registro do Windows e jogos da conta pelo banco do
//! GOG Galaxy 2.0 (se estiver instalado e logado).

use crate::models::Game;
use std::path::PathBuf;
use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ};
use winreg::RegKey;

pub fn scan() -> Vec<Game> {
    let mut games: Vec<Game> = Vec::new();

    if let Ok(root) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(r"SOFTWARE\WOW6432Node\GOG.com\Games", KEY_READ) {
        for id in root.enum_keys().flatten() {
            let Ok(k) = root.open_subkey(&id) else { continue };
            let get = |n: &str| k.get_value::<String, _>(n).unwrap_or_default();
            let (name, path, exe) = (get("gameName"), get("path"), get("exe"));
            if name.is_empty() || exe.is_empty() {
                continue;
            }
            // DLCs têm "dependsOn" preenchido.
            if !get("dependsOn").is_empty() {
                continue;
            }
            let mut g = Game::new("gog", &id, &name);
            g.installed = PathBuf::from(&exe).exists();
            g.install_dir = Some(path.clone());
            g.launch = exe;
            g.launch_dir = Some(get("workingDir")).filter(|d| !d.is_empty()).or(Some(path));
            g.install_uri = Some(format!("goggalaxy://openGameView/{id}"));
            games.push(g);
        }
    }

    for (id, title) in galaxy_owned().unwrap_or_default() {
        if games.iter().any(|g| g.id == format!("gog:{id}")) {
            continue;
        }
        let mut g = Game::new("gog", &id, &title);
        g.launch = format!("goggalaxy://openGameView/{id}");
        g.install_uri = Some(format!("goggalaxy://openGameView/{id}"));
        games.push(g);
    }
    games
}

fn galaxy_owned() -> anyhow::Result<Vec<(String, String)>> {
    let pd = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
    let db = PathBuf::from(pd).join(r"GOG.com\Galaxy\storage\galaxy-2.0.db");
    if !db.exists() {
        return Ok(vec![]);
    }
    // Copia para não disputar lock com o Galaxy aberto.
    let tmp = std::env::temp_dir().join("couch-hub-galaxy.db");
    std::fs::copy(&db, &tmp)?;
    let conn = rusqlite::Connection::open_with_flags(&tmp, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut stmt = conn.prepare(
        "SELECT lr.releaseKey, gp.value FROM LibraryReleases lr
         JOIN GamePieces gp ON gp.releaseKey = lr.releaseKey
         JOIN GamePieceTypes t ON t.id = gp.gamePieceTypeId AND t.type = 'title'
         WHERE lr.releaseKey LIKE 'gog_%'",
    )?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    let mut out = Vec::new();
    for (key, value) in rows.flatten() {
        let title = serde_json::from_str::<serde_json::Value>(&value)
            .ok()
            .and_then(|v| v.get("title").and_then(|t| t.as_str()).map(String::from));
        if let Some(title) = title {
            out.push((key.trim_start_matches("gog_").to_string(), title));
        }
    }
    Ok(out)
}
