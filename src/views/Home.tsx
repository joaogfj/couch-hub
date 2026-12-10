import { createEffect, createMemo, For, onCleanup, Show } from "solid-js";
import type { Game, Settings } from "../api";
import { downloading, featured, games, gameById, installed, loading, meta, notInstalled, push, recent, setFeatured, settings, toast, updateSettings as update } from "../store";
import { GameCard, GameLogo, MoreCard, Row } from "../ui";
import { openLibrary, sortGames, sortLabel } from "./Library";
import { gameStatus, lastPlayed, playtime, SOURCE_LABEL } from "../format";
import { focusFirst, onAction } from "../input";

type InstalledSort = Settings["homeInstalledSort"];
type LibrarySort = Settings["homeLibrarySort"];
/** Ordens que o Y percorre em cada fileira (a de não instalados não tem tamanho). */
export const INSTALLED_SORTS: InstalledSort[] = ["recent", "playtime", "alpha", "size"];
export const LIBRARY_SORTS: LibrarySort[] = ["recent", "playtime", "alpha"];
const next = <T,>(list: T[], cur: T) => list[(list.indexOf(cur) + 1) % list.length];
import { HeroFacts } from "./GameFacts";

export default function Home() {
  const focusedGame = () => {
    const id = featured();
    return id ? gameById(id) : undefined;
  };
  const m = () => {
    const g = focusedGame();
    return g?.steamAppId ? meta[g.steamAppId] : undefined;
  };

  // ---------- Fileiras: ordem e limite vêm de Ajustes > Tela inicial ----------
  // Poucos jogos por fileira: o "Ver todos" fica a poucos toques de distância.
  const limit = () => settings()?.homeRowLimit ?? 12;
  const cap = (l: Game[]) => (limit() > 0 ? l.slice(0, limit()) : l);
  const installedSort = (): InstalledSort => settings()?.homeInstalledSort ?? "recent";
  const librarySort = (): LibrarySort => settings()?.homeLibrarySort ?? "playtime";
  // "Continue jogando" é sempre pelos mais recentes.
  const played = createMemo(() => sortGames(games.filter((g) => g.lastPlayed), "recent"));
  const installedSorted = createMemo(() => sortGames(installed(), installedSort()));
  const library = createMemo(() => sortGames(notInstalled(), librarySort()));

  // Y numa fileira troca a ordem dela e salva nos ajustes.
  onCleanup(
    onAction((a) => {
      if (a !== "y") return;
      const row = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".row")?.dataset.rowId;
      if (row === "installed") update({ homeInstalledSort: next(INSTALLED_SORTS, installedSort()) });
      else if (row === "library") update({ homeLibrarySort: next(LIBRARY_SORTS, librarySort()) });
      else {
        if (row === "recent") toast("“Continue jogando” fica sempre pelos jogados mais recentemente.");
        return true;
      }
      // A ordem mudou: volta para o começo da fileira.
      requestAnimationFrame(() => focusFirst(`.row[data-row-id="${row}"] [data-nav]`));
      return true;
    }),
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
                <HeroFacts meta={m()} />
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
          <Show when={played().length}>
            <Row id="recent" title="Continue jogando">
              <For each={cap(played())}>{card("recent")}</For>
              <Show when={cap(played()).length < played().length}>
                <MoreCard total={played().length} onSelect={() => openLibrary("all", "recent")} />
              </Show>
            </Row>
          </Show>
          <Show when={installedSorted().length}>
            <Row id="installed" title="Instalados" count={installedSorted().length} sort={sortLabel(installedSort())}>
              <For each={cap(installedSorted())}>{card("installed")}</For>
              <MoreCard total={installedSorted().length} onSelect={() => openLibrary("installed", installedSort())} />
            </Row>
          </Show>
          <Show when={library().length}>
            <Row id="library" title="Na sua biblioteca" count={library().length} sort={sortLabel(librarySort())}>
              <For each={cap(library())}>{card("library")}</For>
              <MoreCard total={library().length} onSelect={() => openLibrary("missing", librarySort())} />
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
