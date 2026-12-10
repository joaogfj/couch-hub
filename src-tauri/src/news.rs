//! Novidades do jogo (anúncios e notas de atualização) pela API pública de
//! notícias da Steam. O texto vem em BBCode (às vezes HTML) e é convertido em
//! blocos simples: a interface nunca recebe HTML cru.

use crate::settings::data_dir;
use crate::{err, AppState, Res};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

const MAX_AGE: u64 = 6 * 3600;
const CLAN_IMG: &str = "https://clan.akamai.steamstatic.com/images/";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Block {
    Heading { text: String },
    Paragraph { text: String },
    Item { text: String },
    Image { src: String },
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NewsPost {
    id: String,
    title: String,
    /// Unix, segundos.
    date: i64,
    url: String,
    image: Option<String>,
    excerpt: String,
    blocks: Vec<Block>,
}

#[derive(Serialize, Deserialize, Default)]
struct Cached {
    at: u64,
    posts: Vec<NewsPost>,
}

fn cache_file() -> std::path::PathBuf {
    data_dir().join("news-cache-v2.json")
}

fn load_cache() -> HashMap<u32, Cached> {
    std::fs::read_to_string(cache_file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

#[tauri::command]
pub async fn game_news(state: State<'_, AppState>, app_id: u32) -> Res<Vec<NewsPost>> {
    let cache = load_cache();
    if let Some(c) = cache.get(&app_id) {
        if now().saturating_sub(c.at) < MAX_AGE {
            return Ok(c.posts.clone());
        }
    }
    match fetch(&state.client, app_id).await {
        Ok(posts) => {
            // Relê o cache: outro jogo pode ter sido gravado enquanto baixava.
            let mut cache = load_cache();
            cache.insert(app_id, Cached { at: now(), posts: posts.clone() });
            let _ = std::fs::write(cache_file(), serde_json::to_string(&cache).unwrap_or_default());
            Ok(posts)
        }
        // Sem internet: o que estiver guardado, mesmo velho, é melhor que nada.
        Err(e) => cache.get(&app_id).map(|c| c.posts.clone()).ok_or_else(|| err(e)),
    }
}

async fn fetch(client: &reqwest::Client, app_id: u32) -> anyhow::Result<Vec<NewsPost>> {
    // Primeiro os eventos da loja: vêm em português quando o estúdio traduziu e
    // trazem a imagem de capa de cada post. Se falharem, o feed antigo (inglês).
    match fetch_events(client, app_id).await {
        Ok(posts) if !posts.is_empty() => return Ok(posts),
        _ => {}
    }
    fetch_feed(client, app_id).await
}

async fn fetch_events(client: &reqwest::Client, app_id: u32) -> anyhow::Result<Vec<NewsPost>> {
    let body: Value = client
        .get("https://store.steampowered.com/events/ajaxgetpartnereventspageable/")
        .query(&[
            ("clan_accountid", "0"),
            ("appid", app_id.to_string().as_str()),
            ("offset", "0"),
            ("count", "10"),
            ("l", "brazilian"),
        ])
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    Ok(parse_events(&body, app_id))
}

/// Índice do português do Brasil nas listas "localized_*" da Steam (ELanguage).
const LANG_BRAZILIAN: usize = 22;
/// SteamID64 de um grupo = esta base + o id da conta do grupo (usado nas URLs das imagens).
const CLAN_BASE: u64 = 103582791429521408;

fn parse_events(body: &Value, app_id: u32) -> Vec<NewsPost> {
    let Some(events) = body.get("events").and_then(Value::as_array) else { return vec![] };
    events
        .iter()
        .filter_map(|e| {
            // Só anúncios (eventos de transmissão, torneios etc. não têm texto).
            let a = e.get("announcement_body")?;
            let s = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
            let gid = s(a, "gid");
            let title = Some(s(e, "event_name")).filter(|t| !t.trim().is_empty()).unwrap_or_else(|| s(a, "headline"));
            let blocks = to_blocks(&s(a, "body"));
            let clan = s(e, "clan_steamid").parse::<u64>().ok().map(|id| id.saturating_sub(CLAN_BASE));
            let json: Value = serde_json::from_str(&s(e, "jsondata")).unwrap_or(Value::Null);
            let capsule = json.get("localized_capsule_image").and_then(Value::as_array).and_then(|l| {
                let pick = |i: usize| l.get(i).and_then(Value::as_str).filter(|h| !h.is_empty());
                pick(LANG_BRAZILIAN).or_else(|| pick(0))
            });
            let image = match (clan, capsule) {
                (Some(c), Some(h)) => Some(format!("{CLAN_IMG}{c}/{h}")),
                _ => blocks.iter().find_map(|b| match b {
                    Block::Image { src } => Some(src.clone()),
                    _ => None,
                }),
            };
            Some(NewsPost {
                excerpt: excerpt(&blocks),
                id: gid.clone(),
                title: decode_entities(title.trim()),
                date: a.get("posttime").and_then(Value::as_i64).or_else(|| e.get("rtime32_start_time")?.as_i64())?,
                url: format!("https://store.steampowered.com/news/app/{app_id}/view/{}", s(e, "gid")),
                image,
                blocks,
            })
        })
        .collect()
}

async fn fetch_feed(client: &reqwest::Client, app_id: u32) -> anyhow::Result<Vec<NewsPost>> {
    // Só os anúncios oficiais: o feed completo mistura matérias de sites (PC Gamer etc.).
    let body: Value = client
        .get("https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/")
        .query(&[
            ("appid", app_id.to_string().as_str()),
            ("count", "10"),
            ("maxlength", "0"),
            ("format", "json"),
            ("feeds", "steam_community_announcements"),
        ])
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    Ok(parse_news(&body))
}

fn parse_news(body: &Value) -> Vec<NewsPost> {
    let Some(items) = body.pointer("/appnews/newsitems").and_then(Value::as_array) else { return vec![] };
    items
        .iter()
        .filter_map(|it| {
            let s = |k: &str| it.get(k).and_then(Value::as_str).unwrap_or("").to_string();
            let blocks = to_blocks(&s("contents"));
            let excerpt = excerpt(&blocks);
            Some(NewsPost {
                id: s("gid"),
                title: decode_entities(s("title").trim()),
                date: it.get("date")?.as_i64()?,
                url: s("url"),
                image: blocks.iter().find_map(|b| match b {
                    Block::Image { src } => Some(src.clone()),
                    _ => None,
                }),
                excerpt,
                blocks,
            })
        })
        .collect()
}

fn excerpt(blocks: &[Block]) -> String {
    let mut out = String::new();
    for b in blocks {
        if let Block::Paragraph { text } | Block::Item { text } = b {
            if !out.is_empty() {
                out.push(' ');
            }
            out.push_str(text);
            if out.chars().count() > 240 {
                break;
            }
        }
    }
    if out.chars().count() > 240 {
        out = out.chars().take(240).collect::<String>().trim_end().to_string() + "…";
    }
    out
}

// ---------- BBCode/HTML → blocos ----------

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Paragraph,
    Heading,
    Item,
}

/// Onde o texto corrido vai parar enquanto lê.
#[derive(PartialEq)]
enum Capture {
    Text,
    /// Dentro de [img]…[/img]: o texto é o endereço.
    Image,
    /// Vídeos, prévias do YouTube, cartões de link: o conteúdo é descartado.
    Skip,
}

struct Builder {
    blocks: Vec<Block>,
    text: String,
    kind: Kind,
    capture: Capture,
    img: String,
}

impl Builder {
    fn flush(&mut self) {
        let text = collapse(&decode_entities(&self.text));
        self.text.clear();
        if text.is_empty() {
            return;
        }
        self.blocks.push(match self.kind {
            Kind::Paragraph => Block::Paragraph { text },
            Kind::Heading => Block::Heading { text },
            Kind::Item => Block::Item { text },
        });
    }

    fn image(&mut self, src: &str) {
        let src = decode_entities(src.trim().trim_matches('"').trim_matches('\''));
        // Só http(s): nada de javascript:, data: etc. na interface.
        if src.starts_with("https://") || src.starts_with("http://") {
            self.flush();
            self.blocks.push(Block::Image { src: src.replacen("http://", "https://", 1) });
        }
    }

    fn tag(&mut self, name: &str, closing: bool, attrs: &str, html: bool) {
        match (name, closing) {
            ("img", false) => match attr(attrs, "src") {
                Some(src) => self.image(&src),
                // BBCode [img]url[/img]; no HTML <img> sem src não há o que mostrar.
                None if html => {}
                None => {
                    self.capture = Capture::Image;
                    self.img.clear();
                }
            },
            ("img", true) => {
                if self.capture == Capture::Image {
                    let src = std::mem::take(&mut self.img);
                    self.capture = Capture::Text;
                    self.image(&src);
                }
            }
            ("video" | "previewyoutube" | "dynamiclink" | "iframe" | "script" | "style", false) => {
                self.flush();
                self.capture = Capture::Skip;
            }
            ("video" | "previewyoutube" | "dynamiclink" | "iframe" | "script" | "style", true) => {
                self.capture = Capture::Text;
            }
            ("h1" | "h2" | "h3" | "h4" | "h5" | "h6", false) => {
                self.flush();
                self.kind = Kind::Heading;
            }
            ("h1" | "h2" | "h3" | "h4" | "h5" | "h6", true) => {
                self.flush();
                self.kind = Kind::Paragraph;
            }
            ("*" | "li", false) => {
                self.flush();
                self.kind = Kind::Item;
            }
            ("*" | "li" | "list" | "olist" | "ul" | "ol", true) | ("list" | "olist" | "ul" | "ol", false) => {
                self.flush();
                self.kind = Kind::Paragraph;
            }
            // Quebras de bloco que mantêm o tipo atual (um [p] dentro de um [*] continua item).
            ("p" | "br" | "hr" | "div" | "quote" | "code" | "table" | "tr" | "blockquote" | "pre", _) => self.flush(),
            ("td" | "th", _) => self.text.push(' '),
            // Negrito, itálico, links etc.: fica só o texto.
            _ => {}
        }
    }

    fn push_text(&mut self, s: &str) {
        match self.capture {
            Capture::Image => self.img.push_str(s),
            Capture::Skip => {}
            Capture::Text => {
                // Posts sem [p] separam parágrafos por linha.
                let mut lines = s.split('\n');
                if let Some(first) = lines.next() {
                    self.text.push_str(first);
                }
                for line in lines {
                    self.flush();
                    if self.kind == Kind::Item {
                        self.kind = Kind::Paragraph;
                    }
                    self.text.push_str(line);
                }
            }
        }
    }
}

const BB_TAGS: &[&str] = &[
    "p", "b", "i", "u", "s", "strike", "spoiler", "noparse", "url", "img", "h1", "h2", "h3", "h4", "h5", "h6", "list",
    "olist", "*", "hr", "br", "quote", "code", "table", "tr", "td", "th", "video", "previewyoutube", "dynamiclink",
    "emoticon", "sup", "sub", "c", "center", "expand",
];

/// Lê `nome=valor` ou `nome="valor"` de um trecho de atributos.
fn attr(attrs: &str, name: &str) -> Option<String> {
    let lower = attrs.to_ascii_lowercase();
    let mut from = 0;
    while let Some(i) = lower[from..].find(name).map(|i| i + from) {
        let before_ok = i == 0 || !lower.as_bytes()[i - 1].is_ascii_alphanumeric();
        let rest = attrs[i + name.len()..].trim_start();
        if before_ok {
            if let Some(v) = rest.strip_prefix('=') {
                let v = v.trim_start();
                let val = match v.chars().next() {
                    Some(q @ ('"' | '\'')) => v[1..].split(q).next().unwrap_or(""),
                    _ => v.split(|c: char| c.is_whitespace() || c == '>' || c == ']').next().unwrap_or(""),
                };
                return Some(val.to_string());
            }
        }
        from = i + name.len();
    }
    None
}

/// Tenta ler uma tag em `s` (que começa com `[` ou `<`): (nome, fechando, atributos, tamanho).
fn read_tag(s: &str) -> Option<(String, bool, String, usize)> {
    let close = if s.starts_with('[') { ']' } else { '>' };
    let end = s[1..].find(close)? + 1;
    // Uma tag não atravessa linhas nem fica enorme; "[2.51]" ou "a < b" continuam texto.
    let inner = &s[1..end];
    if inner.len() > 600 || inner.contains('\n') {
        return None;
    }
    let (closing, body) = match inner.strip_prefix('/') {
        Some(b) => (true, b),
        None => (false, inner),
    };
    let body = body.trim_end_matches('/');
    let name_end = body.find(|c: char| c == '=' || c.is_whitespace()).unwrap_or(body.len());
    let name = body[..name_end].to_ascii_lowercase();
    let known = if close == ']' {
        BB_TAGS.contains(&name.as_str())
    } else {
        !name.is_empty() && name.chars().next().is_some_and(|c| c.is_ascii_alphabetic()) && name.chars().all(|c| c.is_ascii_alphanumeric())
    };
    if !known {
        return None;
    }
    // [url=x] e [previewyoutube=x;full] guardam o valor em "=..."; vira um atributo "src" só no [img=].
    let attrs = body[name_end..].to_string();
    let attrs = if name == "img" && attrs.starts_with('=') { format!("src{attrs}") } else { attrs };
    Some((name, closing, attrs, end + 1))
}

pub fn to_blocks(raw: &str) -> Vec<Block> {
    let src = raw.replace("{STEAM_CLAN_IMAGE}", CLAN_IMG.trim_end_matches('/')).replace("\r\n", "\n");
    let mut b = Builder { blocks: vec![], text: String::new(), kind: Kind::Paragraph, capture: Capture::Text, img: String::new() };
    let mut rest = src.as_str();
    while !rest.is_empty() {
        let next = rest.find(['[', '<']).unwrap_or(rest.len());
        if next > 0 {
            b.push_text(&rest[..next]);
            rest = &rest[next..];
            continue;
        }
        match read_tag(rest) {
            Some((name, closing, attrs, len)) => {
                b.tag(&name, closing, &attrs, rest.starts_with('<'));
                rest = &rest[len..];
            }
            None => {
                b.push_text(&rest[..1]);
                rest = &rest[1..];
            }
        }
    }
    b.flush();
    b.blocks
}

fn collapse(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn decode_entities(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let end = rest.find(';').filter(|&e| e <= 10);
        let decoded = end.and_then(|e| {
            let ent = &rest[1..e];
            let c = match ent {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" | "#39" => Some('\''),
                "nbsp" => Some(' '),
                _ => ent
                    .strip_prefix("#x")
                    .and_then(|h| u32::from_str_radix(h, 16).ok())
                    .or_else(|| ent.strip_prefix('#').and_then(|d| d.parse().ok()))
                    .and_then(char::from_u32),
            }?;
            Some((c, e + 1))
        });
        match decoded {
            Some((c, len)) => {
                out.push(c);
                rest = &rest[len..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(t: &str) -> Block {
        Block::Paragraph { text: t.into() }
    }

    #[test]
    fn bbcode_com_paragrafos_e_listas() {
        let raw = "[p]Patch 2.51 &amp; mais![/p][p][/p][p][b]Gameplay[/b][/p][list][*][p]Faca [i]icônica[/i].[/p][/*][*][p]Outro item[/p][/*][/list][h2]Título[/h2][img]{STEAM_CLAN_IMAGE}/1/abc.png[/img]";
        assert_eq!(
            to_blocks(raw),
            vec![
                p("Patch 2.51 & mais!"),
                p("Gameplay"),
                Block::Item { text: "Faca icônica.".into() },
                Block::Item { text: "Outro item".into() },
                Block::Heading { text: "Título".into() },
                Block::Image { src: "https://clan.akamai.steamstatic.com/images/1/abc.png".into() },
            ]
        );
    }

    #[test]
    fn bbcode_por_linhas_e_lixo() {
        let raw = "[img]https://x.com/a.png[/img]\n\nLinha [url=https://a.b]um[/url] [2.51]\n[list]\n[*] G2 vs NiP\n[*] FUT\n[/list]\nFim < meio\n[previewyoutube=abc;full][/previewyoutube][video webm=\"x\"]nada[/video]<script>alert(1)</script>";
        assert_eq!(
            to_blocks(raw),
            vec![
                Block::Image { src: "https://x.com/a.png".into() },
                p("Linha um [2.51]"),
                Block::Item { text: "G2 vs NiP".into() },
                Block::Item { text: "FUT".into() },
                p("Fim < meio"),
            ]
        );
    }

    #[test]
    fn html_simples() {
        let raw = "<p>Oi&nbsp;<b>todos</b></p><ul><li>um</li></ul><img src=\"https://x.com/i.jpg\"><img src=\"javascript:alert(1)\"><h3>Fim</h3>";
        assert_eq!(
            to_blocks(raw),
            vec![
                p("Oi todos"),
                Block::Item { text: "um".into() },
                Block::Image { src: "https://x.com/i.jpg".into() },
                Block::Heading { text: "Fim".into() },
            ]
        );
    }

    #[test]
    fn le_resposta_da_steam() {
        let body: Value = serde_json::json!({ "appnews": { "newsitems": [
            { "gid": "1", "title": "Patch &amp; notas", "url": "https://s/1", "date": 1700000000,
              "contents": "[img src=\"{STEAM_CLAN_IMAGE}/9/x.jpg\"][/img][p]Texto[/p]" }
        ]}});
        let posts = parse_news(&body);
        assert_eq!(posts.len(), 1);
        assert_eq!(posts[0].title, "Patch & notas");
        assert_eq!(posts[0].image.as_deref(), Some("https://clan.akamai.steamstatic.com/images/9/x.jpg"));
        assert_eq!(posts[0].excerpt, "Texto");
    }

    /// `cargo test --lib -- --ignored news_ao_vivo` (precisa de internet).
    #[test]
    #[ignore]
    fn news_ao_vivo() {
        tauri::async_runtime::block_on(async {
        let client = reqwest::Client::new();
        for id in [730, 1145360, 1091500] {
            let posts = fetch(&client, id).await.unwrap();
            assert!(!posts.is_empty(), "{id} sem notícias");
            for p in &posts {
                assert!(!p.title.is_empty());
                for b in &p.blocks {
                    if let Block::Paragraph { text } | Block::Item { text } | Block::Heading { text } = b {
                        assert!(!text.contains("[/") && !text.contains("{STEAM_CLAN_IMAGE}"), "{id}: {text}");
                    }
                }
            }
            println!("{id}: {} posts, 1º: {} ({} blocos) img={:?}", posts.len(), posts[0].title, posts[0].blocks.len(), posts[0].image);
        }
        });
    }
}
