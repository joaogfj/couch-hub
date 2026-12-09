import { createEffect, createMemo, For, Show } from "solid-js";
import type { Game } from "../api";
import { downloading, featured, games, gameById, installed, loading, meta, notInstalled, push, recent, setFeatured } from "../store";
import { GameCard, GameLogo, MoreCard, Row } from "../ui";
import { openLibrary } from "./Library";
import { gameStatus, lastPlayed, playtime, SOURCE_LABEL } from "../format";
import { focusFirst } from "../input";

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

  // Abre já com o último jogo em destaque e focado, pronto para o controle.
  createEffect(() => {
    const first = recent()[0] ?? installedSorted()[0] ?? games[0];
    if (!first) return;
    if (!featured()) setFeatured(first.id);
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
      onFocus={() => setFeatured(g.id)}
      onSelect={() => push({ name: "details", id: g.id })}
    />
  );

  return (
    <div class="home">
      <div class="hero-info">
        <Show when={focusedGame()} keyed>
          {(g) => (
            <div class="hero-text fade-in">
              <GameLogo game={g} />
              <div class="hero-meta">
                <span class={`pill ${gameStatus(g).kind}`}>{gameStatus(g).label}</span>
                <span>{SOURCE_LABEL[g.source]}{g.shared ? " · Família" : ""}</span>
                <Show when={playtime(g.playtimeMin)}>{(t) => <span>{t()}</span>}</Show>
                <Show when={lastPlayed(g.lastPlayed)}>{(t) => <span>{t()}</span>}</Show>
              </div>
              <Show when={m()?.description}>
                <p class="hero-desc">{m()!.description}</p>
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
