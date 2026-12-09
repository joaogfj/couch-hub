import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { games, push, setFeatured, switchTab } from "../store";
import { GameCard } from "../ui";
import { focusFirst, onAction } from "../input";

const FILTERS = [
  { id: "all", label: "Todos" },
  { id: "installed", label: "Instalados" },
  { id: "missing", label: "Não instalados" },
  { id: "steam", label: "Steam" },
  { id: "epic", label: "Epic" },
  { id: "gog", label: "GOG" },
] as const;
type FilterId = (typeof FILTERS)[number]["id"];

const SORTS = [
  { id: "az", label: "A–Z" },
  { id: "recent", label: "Jogados recentemente" },
  { id: "playtime", label: "Mais jogados" },
] as const;

// Mantidos entre visitas à tela.
const [filter, setFilter] = createSignal<FilterId>("all");
const [sort, setSort] = createSignal(0);

/** Abre a Biblioteca já no filtro e na ordem certos (card "Ver mais" da tela inicial). */
export function openLibrary(f: FilterId, sortId: (typeof SORTS)[number]["id"] = "az") {
  setFilter(f);
  setSort(SORTS.findIndex((s) => s.id === sortId));
  switchTab("library");
}

export default function Library() {
  const list = createMemo(() => {
    const f = filter();
    let l = games.filter((g) =>
      f === "all" ? true
      : f === "installed" ? g.installed
      : f === "missing" ? !g.installed
      : g.source === f,
    );
    const s = SORTS[sort()].id;
    if (s === "recent") l = l.slice().sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0));
    if (s === "playtime") l = l.slice().sort((a, b) => (b.playtimeMin ?? 0) - (a.playtimeMin ?? 0));
    return l;
  });

  onMount(() => requestAnimationFrame(() => focusFirst(".grid [data-nav]")));
  // Y troca a ordenação
  onCleanup(
    onAction((a) => {
      if (a === "y") {
        setSort((s) => (s + 1) % SORTS.length);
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
            <Show when={!["steam", "epic", "gog"].includes(f.id) || games.some((g) => g.source === f.id)}>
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
