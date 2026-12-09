//! Capas, fundos, trailers e descrição pela API pública da loja da Steam
//! (sem chave). Jogos de outras lojas são casados pelo nome com um app da Steam.

use crate::models::Meta;
use crate::settings::data_dir;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;

const IMG: &str = "https://shared.akamai.steamstatic.com/store_item_assets/";
const VID: &str = "https://video.akamai.steamstatic.com/store_trailers/";

#[derive(Default)]
pub struct MetaCache {
    pub meta: Mutex<HashMap<u32, Meta>>,
    pub matches: Mutex<HashMap<String, Option<u32>>>,
}

fn load<T: serde::de::DeserializeOwned + Default>(file: &str) -> T {
    std::fs::read_to_string(data_dir().join(file))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

impl MetaCache {
    pub fn load() -> Self {
        MetaCache {
            meta: Mutex::new(load("meta-cache.json")),
            matches: Mutex::new(load("title-matches.json")),
        }
    }

    pub fn persist(&self) {
        if let Ok(m) = self.meta.lock() {
            let _ = std::fs::write(data_dir().join("meta-cache.json"), serde_json::to_string(&*m).unwrap_or_default());
        }
        if let Ok(m) = self.matches.lock() {
            let _ = std::fs::write(data_dir().join("title-matches.json"), serde_json::to_string(&*m).unwrap_or_default());
        }
    }
}

fn asset(fmt: &str, file: Option<&str>) -> Option<String> {
    file.map(|f| format!("{IMG}{}", fmt.replace("${FILENAME}", f)))
}

fn parse_item(it: &Value) -> Option<Meta> {
    let app_id = it.get("appid")?.as_u64()? as u32;
    let s = |p: &str| it.pointer(p).and_then(Value::as_str);
    let fmt = s("/assets/asset_url_format").unwrap_or("");
    let a = |k: &str| asset(fmt, s(&format!("/assets/{k}")));

    let trailer = it
        .pointer("/trailers/highlights/0")
        .or_else(|| it.pointer("/trailers/other_trailers/0"));
    let micro = trailer
        .and_then(|t| t.get("microtrailer")?.as_array().cloned())
        .and_then(|list| {
            list.iter()
                .find(|m| m.get("type").and_then(Value::as_str) == Some("video/mp4"))
                .and_then(|m| m.get("filename")?.as_str().map(|f| format!("{VID}{f}")))
        });
    let hls = trailer
        .and_then(|t| t.get("adaptive_trailers")?.as_array().cloned())
        .and_then(|list| {
            list.iter()
                .find(|m| m.get("encoding").and_then(Value::as_str) == Some("hls_h264"))
                .and_then(|m| m.get("cdn_path")?.as_str().map(|f| format!("{VID}{f}")))
        });
    let poster = trailer.and_then(|t| {
        let f = t.get("screenshot_full")?.as_str()?;
        Some(format!("{IMG}steam/apps/{f}"))
    });

    let screenshots = it
        .pointer("/screenshots/all_ages_screenshots")
        .and_then(Value::as_array)
        .map(|l| {
            l.iter()
                .filter_map(|x| x.get("filename")?.as_str().map(|f| format!("{IMG}{f}")))
                .take(8)
                .collect()
        })
        .unwrap_or_default();

    let developers = it
        .pointer("/basic_info/developers")
        .and_then(Value::as_array)
        .map(|l| l.iter().filter_map(|d| d.get("name")?.as_str().map(String::from)).collect())
        .unwrap_or_default();

    Some(Meta {
        app_id,
        name: s("/name").unwrap_or("").into(),
        description: s("/basic_info/short_description").unwrap_or("").into(),
        developers,
        release: it
            .pointer("/release/steam_release_date")
            .or_else(|| it.pointer("/release/original_release_date"))
            .and_then(Value::as_i64),
        capsule: a("library_capsule_2x").or_else(|| a("library_capsule")),
        hero: a("library_hero_2x").or_else(|| a("library_hero")).or_else(|| a("page_background")),
        header: a("header_2x").or_else(|| a("header")),
        logo: Some(format!("{IMG}steam/apps/{app_id}/logo.png")),
        micro_trailer: micro,
        trailer: hls,
        trailer_poster: poster,
        screenshots,
        kind: it.get("type").and_then(Value::as_u64).map(|t| t as u32),
    })
}

/// Busca metadados dos apps que ainda não estão em cache, em lotes.
pub async fn fetch_missing(client: &reqwest::Client, cache: &MetaCache, ids: &[u32]) -> Vec<Meta> {
    let missing: Vec<u32> = {
        let m = cache.meta.lock().unwrap();
        let mut v: Vec<u32> = ids.iter().copied().filter(|id| !m.contains_key(id)).collect();
        v.sort_unstable();
        v.dedup();
        v
    };
    let mut fresh = Vec::new();
    for chunk in missing.chunks(40) {
        let ids_json: Vec<Value> = chunk.iter().map(|id| serde_json::json!({ "appid": id })).collect();
        let input = serde_json::json!({
            "ids": ids_json,
            "context": { "language": "brazilian", "country_code": "BR" },
            "data_request": {
                "include_assets": true, "include_basic_info": true, "include_trailers": true,
                "include_screenshots": true, "include_release": true
            }
        });
        let Ok(resp) = client
            .get("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/")
            .query(&[("input_json", input.to_string())])
            .send()
            .await
        else {
            continue;
        };
        let Ok(body) = resp.json::<Value>().await else { continue };
        let items = body.pointer("/response/store_items").and_then(Value::as_array).cloned().unwrap_or_default();
        let mut m = cache.meta.lock().unwrap();
        for it in &items {
            if let Some(meta) = parse_item(it) {
                m.insert(meta.app_id, meta.clone());
                fresh.push(meta);
            }
        }
        // Apps sem dados (removidos da loja) ficam marcados para não buscar de novo.
        for id in chunk {
            m.entry(*id).or_insert_with(|| Meta { app_id: *id, ..Default::default() });
        }
    }
    if !missing.is_empty() {
        cache.persist();
    }
    fresh
}

pub fn normalize(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect::<String>()
        .replace("goty", "")
        .replace("gameoftheyearedition", "")
        .replace("definitiveedition", "")
}

/// Acha o app da Steam com o mesmo nome (para capas de jogos da Epic/GOG).
pub async fn match_title(client: &reqwest::Client, cache: &MetaCache, title: &str) -> Option<u32> {
    let key = normalize(title);
    if let Some(hit) = cache.matches.lock().unwrap().get(&key) {
        return *hit;
    }
    let found = async {
        let body: Value = client
            .get("https://store.steampowered.com/api/storesearch/")
            .query(&[("term", title), ("l", "english"), ("cc", "US")])
            .send()
            .await
            .ok()?
            .json()
            .await
            .ok()?;
        let items = body.get("items")?.as_array()?;
        items
            .iter()
            .find(|i| i.get("name").and_then(Value::as_str).map(normalize) == Some(key.clone()))
            .or_else(|| {
                items.iter().find(|i| {
                    let n = i.get("name").and_then(Value::as_str).map(normalize).unwrap_or_default();
                    !n.is_empty() && (n.starts_with(&key) || key.starts_with(&n))
                })
            })
            .and_then(|i| i.get("id")?.as_u64())
            .map(|id| id as u32)
    }
    .await;
    cache.matches.lock().unwrap().insert(key, found);
    found
}
