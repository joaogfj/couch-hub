//! Biblioteca da Steam: jogos instalados (appmanifest), histórico local
//! (localconfig.vdf) e, com chave da Web API, todos os jogos da conta.

use crate::models::Game;
use crate::vdf::{self, Vdf};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use winreg::enums::HKEY_CURRENT_USER;
use winreg::RegKey;

const STEAMID64_BASE: u64 = 76561197960265728;

// StateFlags do appmanifest.
const FULLY_INSTALLED: u32 = 4;
/// UpdateRunning | UpdateStarted | Downloading | Staging | Committing | Preallocating
const BUSY: u32 = 256 | 1024 | 1_048_576 | 2_097_152 | 4_194_304 | 524_288;

/// Apps que não são jogos e aparecem como instalados.
const NOT_GAMES: &[u32] = &[228980, 431960, 1070560, 1391110, 1493710, 1628350, 2180100, 250820];

pub fn root() -> Option<PathBuf> {
    let from_reg = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam")
        .and_then(|k| k.get_value::<String, _>("SteamPath"))
        .ok()
        .map(|p| PathBuf::from(p.replace('/', "\\")));
    from_reg
        .filter(|p| p.exists())
        .or_else(|| {
            let p = PathBuf::from(r"C:\Program Files (x86)\Steam");
            p.exists().then_some(p)
        })
}

fn read_vdf(path: &Path) -> Option<Vdf> {
    let bytes = std::fs::read(path).ok()?;
    Some(vdf::parse(&String::from_utf8_lossy(&bytes)))
}

pub fn libraries(root: &Path) -> Vec<PathBuf> {
    let mut libs = vec![root.to_path_buf()];
    if let Some(v) = read_vdf(&root.join(r"steamapps\libraryfolders.vdf")) {
        if let Some(folders) = v.get("libraryfolders") {
            for (_, lib) in folders.entries() {
                if let Some(p) = lib.str("path") {
                    let p = PathBuf::from(p.replace("\\\\", "\\"));
                    if !libs.iter().any(|l| l.eq(&p)) {
                        libs.push(p);
                    }
                }
            }
        }
    }
    libs
}

/// SteamID64 do usuário logado mais recente.
pub fn current_steam_id(root: &Path) -> Option<u64> {
    let v = read_vdf(&root.join(r"config\loginusers.vdf"))?;
    let users = v.get("users")?.entries();
    users
        .iter()
        .find(|(_, u)| u.str("MostRecent") == Some("1"))
        .or_else(|| users.first())
        .and_then(|(id, _)| id.parse().ok())
}

struct LocalStats {
    last_played: Option<i64>,
    playtime_min: Option<u64>,
}

fn local_stats(root: &Path, steam_id: u64) -> HashMap<u32, LocalStats> {
    let account = steam_id.saturating_sub(STEAMID64_BASE);
    let path = root.join(format!(r"userdata\{account}\config\localconfig.vdf"));
    let mut out = HashMap::new();
    let Some(v) = read_vdf(&path) else { return out };
    let Some(apps) = v.path(&["UserLocalConfigStore", "Software", "Valve", "Steam", "apps"]) else {
        return out;
    };
    for (id, app) in apps.entries() {
        if let Ok(id) = id.parse::<u32>() {
            out.insert(
                id,
                LocalStats {
                    last_played: app.num("LastPlayed").filter(|t: &i64| *t > 0),
                    playtime_min: app.num("Playtime"),
                },
            );
        }
    }
    out
}

/// A Steam às vezes grava nomes com UTF-8 codificado duas vezes ("Call of DutyÂ®").
fn fix_mojibake(s: &str) -> String {
    if !s.contains(['Â', 'Ã']) || s.chars().any(|c| c as u32 > 0xFF) {
        return s.to_string();
    }
    let bytes: Vec<u8> = s.chars().map(|c| c as u32 as u8).collect();
    String::from_utf8(bytes).unwrap_or_else(|_| s.to_string())
}

#[cfg(test)]
pub fn fix_mojibake_for_test(s: &str) -> String {
    fix_mojibake(s)
}

fn base_game(app_id: u32, title: &str) -> Game {
    let mut g = Game::new("steam", &app_id.to_string(), &fix_mojibake(title));
    g.steam_app_id = Some(app_id);
    g.launch = format!("steam://rungameid/{app_id}");
    g.install_uri = Some(format!("steam://install/{app_id}"));
    g
}

/// Jogos instalados ou baixando, lidos direto do disco (rápido, sem rede).
pub fn scan_local() -> (Vec<Game>, Option<u64>) {
    let Some(root) = root() else { return (vec![], None) };
    let steam_id = current_steam_id(&root);
    let stats = steam_id.map(|id| local_stats(&root, id)).unwrap_or_default();
    let mut games = Vec::new();

    for lib in libraries(&root) {
        let apps = lib.join("steamapps");
        let Ok(dir) = std::fs::read_dir(&apps) else { continue };
        for entry in dir.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !(name.starts_with("appmanifest_") && name.ends_with(".acf")) {
                continue;
            }
            let Some(v) = read_vdf(&entry.path()) else { continue };
            let Some(app) = v.get("AppState") else { continue };
            let Some(app_id) = app.num::<u32>("appid") else { continue };
            if NOT_GAMES.contains(&app_id) {
                continue;
            }
            let title = app.str("name").unwrap_or("?");
            if title.starts_with("Steamworks") || title.starts_with("Proton") || title.starts_with("Steam Linux Runtime") {
                continue;
            }
            let mut g = base_game(app_id, title);
            let flags: u32 = app.num("StateFlags").unwrap_or(0);
            let dir = app.str("installdir").map(|d| apps.join("common").join(d));
            g.size_bytes = app.num("SizeOnDisk").filter(|s: &u64| *s > 0);
            // 4 = instalado. Jogo com atualização pendente (2) continua jogável.
            g.installed = flags & FULLY_INSTALLED != 0
                || (g.size_bytes.is_some() && dir.as_ref().is_some_and(|d| d.exists()));
            g.install_dir = dir.map(|d| d.to_string_lossy().into());
            // Só conta como "baixando" se a Steam estiver mexendo no jogo agora.
            if flags & BUSY != 0 {
                g.busy = true;
                let n = |k: &str| app.num::<u64>(k).unwrap_or(0);
                let total = n("BytesToDownload") + n("BytesToStage");
                let done = n("BytesDownloaded") + n("BytesStaged");
                if total > 0 && done < total {
                    g.download_progress = Some(done as f32 / total as f32);
                }
            }
            if let Some(s) = stats.get(&app_id) {
                g.last_played = s.last_played;
                g.playtime_min = s.playtime_min;
            }
            if g.last_played.is_none() {
                g.last_played = app.num("LastPlayed").filter(|t: &i64| *t > 0);
            }
            games.push(g);
        }
    }
    (games, steam_id)
}

#[derive(serde::Deserialize)]
struct OwnedResp {
    response: OwnedInner,
}
#[derive(serde::Deserialize)]
struct OwnedInner {
    #[serde(default)]
    games: Vec<OwnedGame>,
}
#[derive(serde::Deserialize)]
struct OwnedGame {
    appid: u32,
    #[serde(default)]
    name: String,
    #[serde(default)]
    playtime_forever: u64,
    #[serde(default)]
    rtime_last_played: i64,
}

/// Todos os jogos da conta (precisa de chave da Steam Web API).
pub async fn owned_games(client: &reqwest::Client, key: &str, steam_id: u64) -> anyhow::Result<Vec<Game>> {
    let url = format!(
        "https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key={key}&steamid={steam_id}&include_appinfo=1&include_played_free_games=1"
    );
    let resp: OwnedResp = client.get(url).send().await?.error_for_status()?.json().await?;
    Ok(resp
        .response
        .games
        .into_iter()
        .filter(|o| !NOT_GAMES.contains(&o.appid))
        .map(|o| {
            let mut g = base_game(o.appid, &o.name);
            g.playtime_min = (o.playtime_forever > 0).then_some(o.playtime_forever);
            g.last_played = (o.rtime_last_played > 0).then_some(o.rtime_last_played);
            g
        })
        .collect())
}

/// Appid do jogo da Steam rodando agora (0 = nenhum).
pub fn running_app_id() -> u32 {
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam")
        .and_then(|k| k.get_value::<u32, _>("RunningAppID"))
        .unwrap_or(0)
}

// ---------- Perfil e conta (sem chave da Web API) ----------

/// Nome e foto da conta logada na Steam deste PC, lidos do disco.
pub fn profile() -> Option<(u64, String, Option<String>)> {
    use base64::Engine;
    let root = root()?;
    let id = current_steam_id(&root)?;
    let v = read_vdf(&root.join(r"config\loginusers.vdf"))?;
    let name = v
        .path(&["users", &id.to_string()])
        .and_then(|u| u.str("PersonaName"))
        .map(fix_mojibake)
        .unwrap_or_else(|| "Jogador".into());
    let avatar = std::fs::read(root.join(format!(r"config\avatarcache\{id}.png")))
        .ok()
        .map(|b| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)));
    Some((id, name, avatar))
}

/// Appids de tudo que a conta tem, pela loja logada (cookie salvo do login).
pub async fn owned_appids(client: &reqwest::Client, cookie: &str) -> anyhow::Result<Vec<u32>> {
    let v: serde_json::Value = client
        .get("https://store.steampowered.com/dynamicstore/userdata/")
        .header("Cookie", cookie)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let ids: Vec<u32> = v
        .get("rgOwnedApps")
        .and_then(|a| a.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_u64()).map(|x| x as u32).collect())
        .unwrap_or_default();
    anyhow::ensure!(!ids.is_empty(), "a sessão da Steam expirou");
    Ok(ids)
}

/// Monta os jogos da conta a partir dos appids e dos nomes vindos da loja.
pub fn games_from_ids(ids: &[u32], names: &HashMap<u32, String>) -> Vec<Game> {
    let stats = root()
        .and_then(|r| current_steam_id(&r).map(|id| local_stats(&r, id)))
        .unwrap_or_default();
    ids.iter()
        .filter(|id| !NOT_GAMES.contains(id))
        .filter_map(|id| {
            let name = names.get(id)?;
            let mut g = base_game(*id, name);
            if let Some(s) = stats.get(id) {
                g.last_played = s.last_played;
                g.playtime_min = s.playtime_min.filter(|p| *p > 0);
            }
            Some(g)
        })
        .collect()
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Achievement {
    pub name: String,
    pub description: String,
    pub icon: String,
    pub unlocked: bool,
    pub unlocked_at: Option<i64>,
}

/// apiname -> (nome, descrição) em português, do esquema que a Steam guarda
/// em appcache\stats para jogos já abertos neste PC.
fn local_translations(app_id: u32) -> HashMap<String, (String, String)> {
    let mut out = HashMap::new();
    let Some(root) = root() else { return out };
    let Ok(data) = std::fs::read(root.join(format!(r"appcache\stats\UserGameStatsSchema_{app_id}.bin"))) else {
        return out;
    };
    let Some(v) = vdf::parse_binary(&data) else { return out };
    let lang = |node: Option<&Vdf>| -> String {
        match node {
            Some(Vdf::Str(s)) => s.clone(),
            Some(obj) => ["brazilian", "portuguese"]
                .iter()
                .find_map(|l| obj.str(l))
                .unwrap_or("")
                .to_string(),
            None => String::new(),
        }
    };
    for (_, game) in v.entries() {
        let Some(stats) = game.get("stats") else { continue };
        for (_, stat) in stats.entries() {
            let Some(bits) = stat.get("bits") else { continue };
            for (_, bit) in bits.entries() {
                let Some(api) = bit.str("name") else { continue };
                let display = bit.get("display");
                let name = lang(display.and_then(|d| d.get("name")));
                let desc = lang(display.and_then(|d| d.get("desc")));
                if !name.is_empty() || !desc.is_empty() {
                    out.insert(api.to_lowercase(), (name, desc));
                }
            }
        }
    }
    out
}

fn xml_tag(block: &str, tag: &str) -> Option<String> {
    let start = block.find(&format!("<{tag}>"))? + tag.len() + 2;
    let end = start + block[start..].find(&format!("</{tag}>"))?;
    let raw = block[start..end].trim();
    let raw = raw.strip_prefix("<![CDATA[").and_then(|r| r.strip_suffix("]]>")).unwrap_or(raw);
    Some(raw.trim().to_string())
}

/// Conquistas pelo perfil público da comunidade Steam (em português quando existe).
pub async fn achievements(client: &reqwest::Client, steam_id: u64, app_id: u32) -> anyhow::Result<Vec<Achievement>> {
    let url = format!("https://steamcommunity.com/profiles/{steam_id}/stats/{app_id}/achievements/?xml=1&l=brazilian");
    let body = client.get(url).send().await?.error_for_status()?.text().await?;
    anyhow::ensure!(body.contains("<playerstats>"), "perfil privado ou jogo sem conquistas");
    let pt = local_translations(app_id);
    let mut out = Vec::new();
    for chunk in body.split("<achievement").skip(1) {
        let unlocked = chunk.starts_with(" closed=\"1\"");
        let name = xml_tag(chunk, "name").unwrap_or_default();
        if name.is_empty() {
            continue;
        }
        let icon = if unlocked { xml_tag(chunk, "iconClosed") } else { xml_tag(chunk, "iconOpen") };
        let mut description = xml_tag(chunk, "description").unwrap_or_default();
        let mut name = name;
        // Texto em português do cache local da Steam; secretas continuam sem descrição.
        if let Some((n, d)) = xml_tag(chunk, "apiname").and_then(|api| pt.get(&api.to_lowercase())) {
            if !n.is_empty() {
                name = n.clone();
            }
            if !d.is_empty() && (!description.is_empty() || unlocked) {
                description = d.clone();
            }
        }
        out.push(Achievement {
            name,
            description,
            icon: icon.unwrap_or_default(),
            unlocked,
            unlocked_at: xml_tag(chunk, "unlockTimestamp").and_then(|t| t.parse().ok()),
        });
    }
    Ok(out)
}


// ---------- Família Steam ----------

/// Jogos da biblioteca compartilhada da Família Steam (de outros membros),
/// com o nome. Usa o token da Web API que a loja entrega para quem está logado.
pub async fn family_apps(client: &reqwest::Client, cookie: &str, steam_id: u64) -> anyhow::Result<Vec<(u32, String)>> {
    use serde_json::Value;
    // O cookie steamLoginSecure é "<steamid>||<token de acesso>" (codificado em URL).
    let token = cookie
        .split(';')
        .map(str::trim)
        .find_map(|c| c.strip_prefix("steamLoginSecure="))
        .map(|v| v.replace("%7C", "|").replace("%7c", "|"))
        .and_then(|v| v.split_once("||").map(|(_, t)| t.to_string()))
        .filter(|t| !t.is_empty())
        .ok_or_else(|| anyhow::anyhow!("sem token de acesso no login da Steam"))?;

    let group: Value = client
        .get("https://api.steampowered.com/IFamilyGroupsService/GetFamilyGroupForUser/v1/")
        .query(&[("access_token", token.as_str()), ("steamid", &steam_id.to_string())])
        .send()
        .await?
        .json()
        .await?;
    let Some(group_id) = group
        .pointer("/response/family_groupid")
        .and_then(|v| v.as_str().map(String::from).or_else(|| v.as_u64().map(|n| n.to_string())))
        .filter(|g| g != "0")
    else {
        return Ok(vec![]); // não está em nenhuma família
    };

    let shared: Value = client
        .get("https://api.steampowered.com/IFamilyGroupsService/GetSharedLibraryApps/v1/")
        .query(&[
            ("access_token", token.as_str()),
            ("family_groupid", group_id.as_str()),
            ("steamid", &steam_id.to_string()),
            ("include_own", "false"),
            ("include_excluded", "false"),
            ("include_non_games", "false"),
        ])
        .send()
        .await?
        .json()
        .await?;
    let me = steam_id.to_string();
    Ok(shared
        .pointer("/response/apps")
        .and_then(Value::as_array)
        .map(|apps| {
            apps.iter()
                .filter(|a| a.get("exclude_reason").and_then(Value::as_u64).unwrap_or(0) == 0)
                // Só o que é de outro membro (os seus já vêm da sua conta).
                .filter(|a| {
                    !a.get("owner_steamids")
                        .and_then(Value::as_array)
                        .is_some_and(|o| o.iter().any(|x| x.as_str() == Some(&me)))
                })
                .filter_map(|a| {
                    let id = a.get("appid")?.as_u64()? as u32;
                    let name = a.get("name").and_then(Value::as_str).unwrap_or("").to_string();
                    Some((id, name))
                })
                .collect()
        })
        .unwrap_or_default())
}
