//! Parser mínimo do formato KeyValues (texto) da Steam: .vdf e .acf.

#[derive(Debug, Clone)]
pub enum Vdf {
    Str(String),
    Obj(Vec<(String, Vdf)>),
}

impl Vdf {
    /// Busca uma chave ignorando maiúsculas/minúsculas (a Steam não é consistente).
    pub fn get(&self, key: &str) -> Option<&Vdf> {
        match self {
            Vdf::Obj(items) => items
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case(key))
                .map(|(_, v)| v),
            Vdf::Str(_) => None,
        }
    }

    pub fn path(&self, keys: &[&str]) -> Option<&Vdf> {
        keys.iter().try_fold(self, |node, k| node.get(k))
    }

    pub fn str(&self, key: &str) -> Option<&str> {
        match self.get(key)? {
            Vdf::Str(s) => Some(s.as_str()),
            Vdf::Obj(_) => None,
        }
    }

    pub fn num<T: std::str::FromStr>(&self, key: &str) -> Option<T> {
        self.str(key)?.parse().ok()
    }

    pub fn entries(&self) -> &[(String, Vdf)] {
        match self {
            Vdf::Obj(items) => items,
            Vdf::Str(_) => &[],
        }
    }
}

pub fn parse(text: &str) -> Vdf {
    let mut chars = text.chars().peekable();
    Vdf::Obj(parse_obj(&mut chars))
}

fn parse_obj(it: &mut std::iter::Peekable<std::str::Chars>) -> Vec<(String, Vdf)> {
    let mut items = Vec::new();
    loop {
        let Some(key) = next_token(it) else { return items };
        match key {
            Token::Close => return items,
            Token::Open => continue,
            Token::Str(k) => match next_token(it) {
                Some(Token::Open) => items.push((k, Vdf::Obj(parse_obj(it)))),
                Some(Token::Str(v)) => items.push((k, Vdf::Str(v))),
                Some(Token::Close) | None => return items,
            },
        }
    }
}

enum Token {
    Str(String),
    Open,
    Close,
}

fn next_token(it: &mut std::iter::Peekable<std::str::Chars>) -> Option<Token> {
    loop {
        let c = *it.peek()?;
        if c.is_whitespace() {
            it.next();
        } else if c == '/' {
            // comentário até o fim da linha
            while let Some(c) = it.next() {
                if c == '\n' {
                    break;
                }
            }
        } else {
            break;
        }
    }
    match it.next()? {
        '{' => Some(Token::Open),
        '}' => Some(Token::Close),
        '"' => {
            let mut s = String::new();
            while let Some(c) = it.next() {
                match c {
                    '"' => break,
                    '\\' => match it.next() {
                        Some('n') => s.push('\n'),
                        Some('t') => s.push('\t'),
                        Some(o) => s.push(o),
                        None => break,
                    },
                    _ => s.push(c),
                }
            }
            Some(Token::Str(s))
        }
        first => {
            let mut s = String::from(first);
            while let Some(&c) = it.peek() {
                if c.is_whitespace() || c == '{' || c == '}' || c == '"' {
                    break;
                }
                s.push(c);
                it.next();
            }
            Some(Token::Str(s))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_nested() {
        let v = parse(
            r#""AppState" { "appid" "730" "name" "Counter-Strike 2" "UserConfig" { "language" "brazilian" } }"#,
        );
        let app = v.get("appstate").unwrap();
        assert_eq!(app.num::<u32>("appid"), Some(730));
        assert_eq!(app.path(&["userconfig"]).unwrap().str("language"), Some("brazilian"));
    }

    #[test]
    fn fixes_double_encoded_names() {
        assert_eq!(crate::steam::fix_mojibake_for_test("Call of DutyÂ®"), "Call of Duty®");
        assert_eq!(crate::steam::fix_mojibake_for_test("Pokémon"), "Pokémon");
    }
}
