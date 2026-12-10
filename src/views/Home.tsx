import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import type { Game, Settings } from "../api";
import {
  downloading, featured, games, gameById, installed, loading, meta, notInstalled, profile, push, recent, setFeatured, settings,
  toast, updateSettings as update,
} from "../store";
import { GameCard, GameLogo, MoreCard, Row } from "../ui";
import { openLibrary, sortGames, sortLabel } from "./Library";
import { SurpriseCard } from "./RandomPicker";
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
    return id ? (games.find((g) => g.id === id) ?? gameById(id)) : undefined;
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
                <span class="feat-item">
                  {(g.copies ?? [g.id]).map((id) => SOURCE_LABEL[gameById(id)?.source ?? g.source]).join(" + ")}
                  {g.shared ? " · Família" : ""}
                </span>
                <Show when={playtime(g.playtimeMin)}>{(t) => <span class="feat-item">{t()}</span>}</Show>
                <Show when={lastPlayed(g.lastPlayed)}>{(t) => <span class="feat-item">{t()}</span>}</Show>
                <HeroFacts meta={m()} />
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
          <Show when={played().length}>
            <Row id="recent" title="Continue jogando">
              <For each={cap(played())}>{card("recent")}</For>
              <Show when={cap(played()).length < played().length}>
                <MoreCard size="lg" total={played().length} onSelect={() => openLibrary("all", "recent")} />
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
          <Show when={games.length}>
            <Row id="surprise" title="Sem ideia do que jogar?">
              <SurpriseCard />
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
