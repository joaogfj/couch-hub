//! Capas, fundos, trailers e descrição pela API pública da loja da Steam
//! (sem chave). Jogos de outras lojas são casados pelo nome com um app da Steam.

use crate::models::{LangSupport, Meta, Reviews};
use crate::settings::data_dir;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;

const IMG: &str = "https://shared.akamai.steamstatic.com/store_item_assets/";
const VID: &str = "https://video.akamai.steamstatic.com/store_trailers/";

/// Sobe quando o formato de `Meta` ganha campos: entradas antigas são rebuscadas.
const META_VERSION: u32 = 2;

/// Tags que não são gênero (modos de jogo, trilha sonora, conteúdo adulto).
const SKIP_TAGS: &[u64] = &[
    128, 1685, 1756, 1775, 3841, 3843, 3859, 4182, 4345, 4508, 4840, 6650, 6730, 7368, 7481, 7948, 10816, 12095,
    17770, 40500,
];

/// Português do Brasil e de Portugal (reserva) no enum ELanguage da Steam.
const LANG_PTBR: u64 = 22;
const LANG_PT: u64 = 11;

#[derive(Default)]
pub struct MetaCache {
    pub meta: Mutex<HashMap<u32, Meta>>,
    pub matches: Mutex<HashMap<String, Option<u32>>>,
    /// Nomes das tags da loja (id -> nome em PT-BR).
    pub tags: Mutex<HashMap<u32, String>>,
}

fn load<T: serde::de::DeserializeOwned + Default>(file: &str) -> T {
    std::fs::read_to_string(data_dir().join(file))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

impl MetaCache {
    pub fn load() -> Self {
        let mut meta: HashMap<u32, Meta> = load("meta-cache.json");
        meta.retain(|_, m| m.version >= META_VERSION);
        MetaCache {
            meta: Mutex::new(meta),
            matches: Mutex::new(load("title-matches.json")),
            tags: Mutex::new(load("steam-tags.json")),
        }
    }

    pub fn persist(&self) {
        if let Ok(m) = self.tags.lock() {
            if !m.is_empty() {
                let _ = std::fs::write(data_dir().join("steam-tags.json"), serde_json::to_string(&*m).unwrap_or_default());
            }
        }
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

fn id_list(it: &Value, p: &str) -> Vec<u64> {
    it.pointer(p)
        .and_then(Value::as_array)
        .map(|l| l.iter().filter_map(Value::as_u64).collect())
        .unwrap_or_default()
}

/// Modos de jogo a partir das categorias da loja (os locais primeiro: é um app de sofá).
fn player_modes(it: &Value) -> Vec<String> {
    let players = id_list(it, "/categories/supported_player_categoryids");
    let features = id_list(it, "/categories/feature_categoryids");
    let has = |id: u64| players.contains(&id);
    let mut out = Vec::new();
    let mut add = |cond: bool, code: &str| {
        if cond {
            out.push(code.to_string());
        }
    };
    add(has(2), "single");
    add(has(39), "local-coop");
    add(has(24), "split-screen");
    add(has(37), "local-pvp");
    add(has(38), "online-coop");
    add(has(36), "online-pvp");
    add(has(47) || has(48), "lan");
    add(has(20), "mmo");
    let specific = [20, 24, 36, 37, 38, 39, 47, 48].iter().any(|&id| has(id));
    add(has(9) && !has(38) && !has(39), "coop");
    add(has(1) && !specific && !has(9), "multi");
    add(features.contains(&44), "remote-play-together");
    out
}

fn genres(it: &Value, tags: &HashMap<u32, String>) -> Vec<String> {
    id_list(it, "/tagids")
        .into_iter()
        .filter(|id| !SKIP_TAGS.contains(id))
        .filter_map(|id| tags.get(&(id as u32)).cloned())
        .take(4)
        .collect()
}

fn parse_item(it: &Value, tags: &HashMap<u32, String>) -> Option<Meta> {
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

    let controller = it.get("categories").map(|_| {
        let c = id_list(it, "/categories/controller_categoryids");
        if c.contains(&28) {
            "full"
        } else if c.contains(&18) {
            "partial"
        } else {
            "none"
        }
        .to_string()
    });
    let pads = id_list(it, "/categories/controller_categoryids");
    let deck = match it.pointer("/platforms/steam_deck_compat_category").and_then(Value::as_u64) {
        Some(3) => Some("verified".to_string()),
        Some(2) => Some("playable".to_string()),
        Some(1) => Some("unsupported".to_string()),
        _ => None,
    };
    let reviews = it.pointer("/reviews/summary_filtered").and_then(|r| {
        let count = r.get("review_count")?.as_u64().filter(|&n| n > 0)?;
        Some(Reviews {
            label: r.get("review_score_label")?.as_str()?.to_string(),
            percent: r.get("percent_positive")?.as_u64()? as u32,
            count,
        })
    });
    let age_rating = s("/game_rating/rating")
        .map(|r| r.trim().to_uppercase())
        .filter(|r| !r.is_empty());
    let age_descriptors = it
        .pointer("/game_rating/descriptors")
        .and_then(Value::as_array)
        .map(|l| l.iter().filter_map(|d| d.as_str().map(|d| d.trim().to_string())).filter(|d| !d.is_empty()).collect())
        .unwrap_or_default();
    let ptbr = it
        .get("supported_languages")
        .and_then(Value::as_array)
        .filter(|l| !l.is_empty())
        .map(|l| {
            let lang = |id: u64| l.iter().find(|x| x.get("elanguage").and_then(Value::as_u64) == Some(id));
            let pt = lang(LANG_PTBR).or_else(|| lang(LANG_PT));
            let flag = |k: &str| pt.and_then(|x| x.get(k)?.as_bool()).unwrap_or(false);
            LangSupport { interface: flag("supported"), audio: flag("full_audio"), subtitles: flag("subtitles") }
        });

    Some(Meta {
        version: META_VERSION,
        genres: genres(it, tags),
        controller,
        playstation: pads.contains(&55) || pads.contains(&57),
        deck,
        players: player_modes(it),
        reviews,
        age_rating,
        age_descriptors,
        ptbr,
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
    // Busca tudo primeiro; os nomes das tags só são conhecidos depois.
    let mut batches: Vec<(&[u32], Vec<Value>)> = Vec::new();
    for chunk in missing.chunks(40) {
        let ids_json: Vec<Value> = chunk.iter().map(|id| serde_json::json!({ "appid": id })).collect();
        let input = serde_json::json!({
            "ids": ids_json,
            "context": { "language": "brazilian", "country_code": "BR" },
            "data_request": {
                "include_assets": true, "include_basic_info": true, "include_trailers": true,
                "include_screenshots": true, "include_release": true, "include_tag_count": 12,
                "include_ratings": true, "include_platforms": true, "include_reviews": true,
                "include_supported_languages": true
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
        batches.push((chunk, items));
    }

    let unknown_tag = {
        let tags = cache.tags.lock().unwrap();
        batches
            .iter()
            .flat_map(|(_, items)| items.iter().flat_map(|it| id_list(it, "/tagids")))
            .any(|id| !tags.contains_key(&(id as u32)))
    };
    if unknown_tag {
        if let Some(fetched) = fetch_tag_names(client).await {
            cache.tags.lock().unwrap().extend(fetched);
        }
    }

    let tags = cache.tags.lock().unwrap().clone();
    let mut fresh = Vec::new();
    let mut m = cache.meta.lock().unwrap();
    for (chunk, items) in &batches {
        for it in items {
            if let Some(meta) = parse_item(it, &tags) {
                m.insert(meta.app_id, meta.clone());
                fresh.push(meta);
            }
        }
        // Apps sem dados (removidos da loja) ficam marcados para não buscar de novo.
        for id in chunk.iter() {
            m.entry(*id).or_insert_with(|| Meta { app_id: *id, version: META_VERSION, ..Default::default() });
        }
    }
    drop(m);
    if !missing.is_empty() {
        cache.persist();
    }
    fresh
}

/// Lista de tags da loja com nomes em PT-BR (guardada em steam-tags.json).
async fn fetch_tag_names(client: &reqwest::Client) -> Option<HashMap<u32, String>> {
    let body: Value = client
        .get("https://api.steampowered.com/IStoreService/GetTagList/v1/")
        .query(&[("language", "brazilian")])
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    Some(parse_tag_list(&body))
}

fn parse_tag_list(body: &Value) -> HashMap<u32, String> {
    body.pointer("/response/tags")
        .and_then(Value::as_array)
        .map(|l| {
            l.iter()
                .filter_map(|t| Some((t.get("tagid")?.as_u64()? as u32, t.get("name")?.as_str()?.to_string())))
                .collect()
        })
        .unwrap_or_default()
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

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> (Vec<Meta>, HashMap<u32, String>) {
        let body: Value = serde_json::from_str(include_str!("../testdata/store-items.json")).unwrap();
        let tags = parse_tag_list(&serde_json::from_str(include_str!("../testdata/tag-list.json")).unwrap());
        let items = body.pointer("/response/store_items").unwrap().as_array().unwrap();
        (items.iter().filter_map(|it| parse_item(it, &tags)).collect(), tags)
    }

    #[test]
    fn le_informacoes_da_loja() {
        let (metas, tags) = sample();
        assert!(!tags.is_empty());
        let by = |id: u32| metas.iter().find(|m| m.app_id == id).unwrap();

        let overcooked = by(728880);
        assert_eq!(overcooked.version, META_VERSION);
        assert_eq!(overcooked.controller.as_deref(), Some("full"));
        assert_eq!(overcooked.deck.as_deref(), Some("verified"));
        for mode in ["single", "local-coop", "split-screen", "online-coop", "remote-play-together"] {
            assert!(overcooked.players.iter().any(|p| p == mode), "{mode} em {:?}", overcooked.players);
        }
        assert!(!overcooked.players.iter().any(|p| p == "multi" || p == "coop"));
        assert!(!overcooked.genres.is_empty() && overcooked.genres.len() <= 4);
        assert!(overcooked.reviews.as_ref().is_some_and(|r| r.percent > 50 && r.count > 0 && !r.label.is_empty()));
        assert!(overcooked.age_rating.is_some());
        assert!(overcooked.ptbr.as_ref().is_some_and(|l| l.interface));

        // CS2 não declara suporte a controle.
        let cs2 = by(730);
        assert_eq!(cs2.controller.as_deref(), Some("none"));
        assert!(!cs2.genres.iter().any(|g| g == "Multijogador"));

        let hades = by(1145360);
        assert_eq!(hades.players, vec!["single".to_string()]);
        assert_eq!(hades.genres.first().map(String::as_str), Some("Roguelike de Ação"));
    }

    #[test]
    fn cache_antigo_continua_carregando() {
        let old = r#"{"appId":1,"name":"x","description":"","developers":[],"screenshots":[]}"#;
        let m: Meta = serde_json::from_str(old).unwrap();
        assert_eq!(m.version, 0);
        assert!(m.genres.is_empty() && m.controller.is_none());
    }
}
