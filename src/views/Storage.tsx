import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { createStore } from "solid-js/store";
import { api, on, type Drive, type Game } from "../api";
import { installedCopies as installed, meta, push, setFeatured } from "../store";
import { size, SOURCE_LABEL } from "../format";
import { focusEl, focusFirst } from "../input";

// Mantidos entre visitas: tamanhos calculados e o último jogo focado (para voltar
// dos detalhes no mesmo lugar).
const [sizes, setSizes] = createStore<Record<string, number>>({});
let lastFocus: string | undefined;

const letterOf = (dir?: string) => (dir && /^[a-z]:/i.test(dir) ? dir.slice(0, 2).toUpperCase() : undefined);
const sizeOf = (g: Game) => g.sizeBytes ?? sizes[g.id];
const gb = (bytes: number) => size(bytes) ?? "0 GB";
const pct = (n: number, total: number) => (total > 0 ? Math.max(0, Math.min(100, (n / total) * 100)) : 0);

export default function Storage() {
  const [drives, setDrives] = createSignal<Drive[] | null>(null);
  const [sizing, setSizing] = createSignal(false);

  const groups = createMemo(() =>
    (drives() ?? [])
      .map((d) => {
        const list = installed()
          .filter((g) => letterOf(g.installDir) === d.letter)
          .sort((a, b) => (sizeOf(b) ?? 0) - (sizeOf(a) ?? 0));
        const games = list.reduce((s, g) => s + (sizeOf(g) ?? 0), 0);
        return { d, list, games, other: Math.max(0, d.total - d.free - games) };
      })
      .filter((x) => x.list.length),
  );
  const totalGames = () => groups().reduce((s, x) => s + x.games, 0);
  const totalCount = () => groups().reduce((s, x) => s + x.list.length, 0);

  const focusInitial = () =>
    requestAnimationFrame(() => {
      const el = lastFocus && document.querySelector<HTMLElement>(`.storage [data-game-id="${CSS.escape(lastFocus)}"]`);
      if (el) focusEl(el);
      else focusFirst(".storage [data-nav]");
    });

  onMount(async () => {
    // Pastas sem tamanho informado pela loja (GOG, por exemplo) são medidas no backend.
    const missing = installed()
      .filter((g) => g.sizeBytes === undefined && g.installDir)
      .map((g) => ({ id: g.id, dir: g.installDir! }));
    if (missing.length) {
      setSizing(true);
      api
        .folderSizes(missing)
        .then((m) => {
          setSizes(m);
          // Tudo já estava no cache: nada a esperar.
          if (missing.every((x) => x.id in m)) setSizing(false);
        })
        .catch(() => setSizing(false));
    }
    try {
      setDrives(await api.drives());
    } catch {
      setDrives([]);
    }
    focusInitial();
  });

  const unlisten = on<Record<string, number>>("storage-sizes", (m) => {
    setSizes(m);
    setSizing(false);
  });
  onCleanup(() => unlisten.then((f) => f()));

  return (
    <div class="storage" data-scroll-y>
      <header class="storage-head" data-row>
        <h1>Armazenamento</h1>
        <Show when={drives()}>
          <p>
            <b>{gb(totalGames())}</b> em jogos · {totalCount()} {totalCount() === 1 ? "jogo instalado" : "jogos instalados"}
          </p>
        </Show>
      </header>

      <Show when={drives() && !groups().length}>
        <p class="storage-empty">Nenhum jogo instalado encontrado nos discos.</p>
      </Show>

      <For each={groups()}>
        {(grp) => (
          <section class="drive">
            <div class="drive-head" data-row>
              <h2>
                {grp.d.label || "Disco local"} <span>({grp.d.letter})</span>
              </h2>
              <span class="drive-free">
                <b>{gb(grp.d.free)}</b> livres de {gb(grp.d.total)}
              </span>
            </div>
            <div class="drive-bar" aria-hidden="true">
              <i class="seg-games" style={{ width: `${pct(grp.games, grp.d.total)}%` }} />
              <i class="seg-other" style={{ width: `${pct(grp.other, grp.d.total)}%` }} />
            </div>
            <div class="drive-legend">
              <span><i class="dot seg-games" /> Jogos {gb(grp.games)}</span>
              <span><i class="dot seg-other" /> Outros {gb(grp.other)}</span>
              <span><i class="dot seg-free" /> Livre {gb(grp.d.free)}</span>
            </div>
            <div class="st-list" data-nav-group={`drive-${grp.d.letter}`}>
              <For each={grp.list}>
                {(g) => {
                  const art = () => (g.steamAppId ? meta[g.steamAppId]?.header : undefined);
                  const share = () => pct(sizeOf(g) ?? 0, grp.games);
                  return (
                    <button
                      class="st-game"
                      data-nav
                      data-game-id={g.id}
                      onFocus={() => {
                        lastFocus = g.id;
                        setFeatured(g.id);
                      }}
                      onClick={() => push({ name: "details", id: g.id })}
                    >
                      <span class="st-art">
                        <Show when={art()}>
                          <img src={art()} alt="" loading="lazy" decoding="async" onError={(e) => e.currentTarget.remove()} />
                        </Show>
                      </span>
                      <span class="st-name">
                        <b>{g.title}</b>
                        <small>{SOURCE_LABEL[g.source]}</small>
                      </span>
                      <span class="st-share">
                        <i style={{ width: `${share()}%` }} />
                      </span>
                      <span class="st-size">
                        <Show when={sizeOf(g) !== undefined} fallback={sizing() ? "Calculando…" : "—"}>
                          {gb(sizeOf(g)!)}
                          <small>{Math.round(share())}%</small>
                        </Show>
                      </span>
                    </button>
                  );
                }}
              </For>
            </div>
          </section>
        )}
      </For>
    </div>
  );
}
