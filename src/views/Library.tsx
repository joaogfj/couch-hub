import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { Game } from "../api";
import { gameById, games, push, setFeatured, switchTab } from "../store";
import { GameCard } from "../ui";
import { focusFirst, onAction } from "../input";
import { openPicker } from "./RandomPicker";

const FILTERS = [
  { id: "all", label: "Todos" },
  { id: "installed", label: "Instalados" },
  { id: "missing", label: "Não instalados" },
  { id: "steam", label: "Steam" },
  { id: "epic", label: "Epic" },
  { id: "gog", label: "GOG" },
] as const;
type FilterId = (typeof FILTERS)[number]["id"];

// Mesmas chaves dos ajustes da tela inicial (homeInstalledSort / homeLibrarySort).
export const SORTS = [
  { id: "alpha", label: "A–Z" },
  { id: "recent", label: "Jogados recentemente" },
  { id: "playtime", label: "Mais jogados" },
  { id: "size", label: "Maior tamanho" },
] as const;
export type SortId = (typeof SORTS)[number]["id"];
export const sortLabel = (id: SortId) => SORTS.find((s) => s.id === id)?.label ?? "";

const byTitle = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });
/** Cópia ordenada da lista. */
export function sortGames(list: readonly Game[], id: SortId): Game[] {
  const l = list.slice();
  if (id === "alpha") return l.sort((a, b) => byTitle.compare(a.title, b.title));
  if (id === "recent") return l.sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0));
  if (id === "playtime") return l.sort((a, b) => (b.playtimeMin ?? 0) - (a.playtimeMin ?? 0));
  return l.sort((a, b) => (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0));
}

// Mantidos entre visitas à tela.
const [filter, setFilter] = createSignal<FilterId>("all");
const [sort, setSort] = createSignal(0);

/** Abre a Biblioteca já no filtro e na ordem certos (card "Ver todos" da tela inicial). */
export function openLibrary(f: FilterId, sortId: SortId = "alpha") {
  setFilter(f);
  setSort(Math.max(0, SORTS.findIndex((s) => s.id === sortId)));
  switchTab("library");
}

export default function Library() {
  const list = createMemo(() => {
    const f = filter();
    const l = games.filter((g) =>
      f === "all" ? true
      : f === "installed" ? g.installed
      : f === "missing" ? !g.installed
      : (g.copies ?? [g.id]).some((id) => gameById(id)?.source === f),
    );
    return sortGames(l, SORTS[sort()].id);
  });

  onMount(() => requestAnimationFrame(() => focusFirst(".grid [data-nav]")));
  // Y troca a ordenação; X sorteia um jogo.
  onCleanup(
    onAction((a) => {
      if (a === "y") {
        setSort((s) => (s + 1) % SORTS.length);
        return true;
      }
      if (a === "x") {
        openPicker();
        return true;
      }
    }),
  );

  return (
    <div class="library" data-scroll-y>
      <div class="filters" data-row data-nav-group="filters">
        <For each={FILTERS}>
          {(f) => (
            // Loja sem nenhum jogo (ex.: GOG não instalado) nem aparece.
            <Show when={!["steam", "epic", "gog"].includes(f.id) || games.some((g) => (g.copies ?? [g.id]).some((id) => gameById(id)?.source === f.id))}>
              <button class="chip" classList={{ active: filter() === f.id }} data-nav onClick={() => setFilter(f.id)}>
                {f.label}
              </button>
            </Show>
          )}
        </For>
        <span class="sort-label">Ordem: {SORTS[sort()].label}</span>
        <span class="lib-count">{list().length} jogos</span>
      </div>
      <div class="grid">
        <For each={list()}>
          {(g) => (
            <GameCard game={g} onFocus={() => setFeatured(g.id)} onSelect={() => push({ name: "details", id: g.id })} />
          )}
        </For>
      </div>
    </div>
  );
}
