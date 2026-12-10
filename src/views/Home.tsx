import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import type { Game } from "../api";
import {
  downloading, featured, games, gameById, installed, loading, meta, notInstalled, profile, push, recent, setFeatured, settings,
} from "../store";
import { GameCard, GameLogo, MoreCard, Row } from "../ui";
import { openLibrary } from "./Library";
import { gameStatus, lastPlayed, playtime, SOURCE_LABEL } from "../format";
import { focusFirst, onAction } from "../input";

export default function Home() {
  const focusedGame = () => {
    const id = featured();
    return id ? gameById(id) : undefined;
  };
  const m = () => {
    const g = focusedGame();
    return g?.steamAppId ? meta[g.steamAppId] : undefined;
  };

  // Não instalados: os mais jogados primeiro, para a fileira ser útil.
  const library = createMemo(() =>
    notInstalled()
      .slice()
      .sort((a, b) => (b.playtimeMin ?? 0) - (a.playtimeMin ?? 0))
      .slice(0, 40),
  );
  const installedSorted = createMemo(() =>
    installed()
      .slice()
      .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0)),
  );

  // O foco inicial é programático e não muda o destaque: a tela abre neutra (saudação e fundo
  // ambiente). Um jogo só vira destaque quando o jogador navega de fato pelas fileiras.
  let navigated = false;
  onCleanup(
    onAction((a) => {
      if (a === "up" || a === "down" || a === "left" || a === "right") navigated = true;
      return false;
    }),
  );
  const feature = (id: string) => {
    if (navigated) setFeatured(id);
  };

  // Abre com o último jogo focado, pronto para o controle.
  createEffect(() => {
    const first = recent()[0] ?? installedSorted()[0] ?? games[0];
    if (!first) return;
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      focusFirst(`.row[data-row-id="${recent().length ? "recent" : "installed"}"] [data-nav]`);
      if (document.activeElement === document.body) focusFirst(".row [data-nav]");
    });
  });

  const card = (rowId: string) => (g: Game) => (
    <GameCard
      game={g}
      size={rowId === "recent" ? "lg" : "md"}
      onFocus={() => feature(g.id)}
      onSelect={() => push({ name: "details", id: g.id })}
    />
  );

  return (
    <div class="home" onPointerDown={() => (navigated = true)}>
      <div class="hero-info">
        <Show when={focusedGame()} keyed fallback={<Welcome />}>
          {(g) => (
            <div class="hero-text feat fade-in">
              <div class="feat-logo">
                <GameLogo game={g} />
              </div>
              <div class="feat-meta">
                <span class={`pill ${gameStatus(g).kind}`}>{gameStatus(g).label}</span>
                <span class="feat-item">{SOURCE_LABEL[g.source]}{g.shared ? " · Família" : ""}</span>
                <Show when={playtime(g.playtimeMin)}>{(t) => <span class="feat-item">{t()}</span>}</Show>
                <Show when={lastPlayed(g.lastPlayed)}>{(t) => <span class="feat-item">{t()}</span>}</Show>
              </div>
              <Show when={m()?.description}>
                <p class="feat-desc">{m()!.description}</p>
              </Show>
            </div>
          )}
        </Show>
      </div>

      <div class="rows" data-scroll-y="row">
        <Show when={!loading() || recent().length} fallback={<div class="empty">Lendo sua biblioteca…</div>}>
          <Show when={downloading().length}>
            <Row id="downloads" title="Downloads e atualizações">
              <For each={downloading()}>{card("downloads")}</For>
            </Row>
          </Show>
          <Show when={recent().length}>
            <Row id="recent" title="Continue jogando">
              <For each={recent()}>{card("recent")}</For>
            </Row>
          </Show>
          <Show when={installedSorted().length}>
            <Row id="installed" title="Instalados" count={installedSorted().length}>
              <For each={installedSorted()}>{card("installed")}</For>
              <MoreCard total={installedSorted().length} onSelect={() => openLibrary("installed", "recent")} />
            </Row>
          </Show>
          <Show when={library().length}>
            <Row id="library" title="Na sua biblioteca" count={notInstalled().length}>
              <For each={library()}>{card("library")}</For>
              <MoreCard total={notInstalled().length} onSelect={() => openLibrary("missing", "playtime")} />
            </Row>
          </Show>
          <Show when={!recent().length && !installed().length && !notInstalled().length}>
            <div class="empty">
              Nenhum jogo encontrado ainda. Em Ajustes, conecte sua conta da Steam para ver todos os jogos.
            </div>
          </Show>
        </Show>
      </div>
    </div>
  );
}

// ---------- Abertura neutra (nenhum jogo em destaque) ----------

function greeting(h: number) {
  if (h >= 5 && h < 12) return "Bom dia";
  if (h >= 12 && h < 18) return "Boa tarde";
  return "Boa noite";
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Saudação pela hora do dia, com o nome do perfil e um resumo da biblioteca. */
function Welcome() {
  const [now, setNow] = createSignal(new Date());
  const timer = setInterval(() => setNow(new Date()), 60_000);
  onCleanup(() => clearInterval(timer));

  const name = () => settings()?.displayName?.trim() || profile()?.name?.trim() || "";
  const date = () => {
    const s = now().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const last = () => recent()[0];

  return (
    <div class="welcome fade-in">
      <span class="welcome-date">{date()}</span>
      <h1 class="welcome-title">
        {greeting(now().getHours())}
        <Show when={name()}>
          , <span class="welcome-name">{name()}</span>
        </Show>
      </h1>
      <Show when={games.length}>
        <div class="welcome-stats">
          <span class="welcome-stat">
            <b>{installed().length}</b> {installed().length === 1 ? "instalado" : "instalados"}
          </span>
          <span class="welcome-stat">
            <b>{games.length}</b> na biblioteca
          </span>
          <Show when={last()}>
            {(g) => (
              <span class="welcome-stat last">
                Último jogo <b>{g().title}</b>
                <Show when={lastPlayed(g().lastPlayed)}>{(t) => <i>{lowerFirst(t())}</i>}</Show>
              </span>
            )}
          </Show>
        </div>
      </Show>
    </div>
  );
}
