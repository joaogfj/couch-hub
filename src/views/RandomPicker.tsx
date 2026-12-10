import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { mdiDiceMultiple } from "@mdi/js";
import type { Game } from "../api";
import { games, meta, push } from "../store";
import { focusEl, focusFirst, onAction } from "../input";
import { Glyph } from "../ui";
import { SOURCE_LABEL } from "../format";

// "Me surpreenda": sorteia um jogo com uma fita de capas que desacelera até parar nele.

const [open, setOpen] = createSignal(false);
export const openPicker = () => setOpen(true);
export const pickerOpen = open;

type Pool = "installed" | "all" | "unplayed";
const POOLS: { id: Pool; label: string }[] = [
  { id: "installed", label: "Instalados" },
  { id: "all", label: "Toda a biblioteca" },
  { id: "unplayed", label: "Nunca jogados" },
];
// Mantido entre aberturas.
const [pool, setPool] = createSignal<Pool>("installed");

const inPool = (p: Pool) =>
  games.filter((g) => (p === "installed" ? g.installed : p === "unplayed" ? !g.lastPlayed && !g.playtimeMin : true));

const LENGTH = 30;
const WIN = 25; // posição do sorteado na fita: dá umas 23 capas de giro
const REST = 2; // posição da fita parada
const SPIN_MS = 1500;
const pick = <T,>(l: readonly T[]) => l[Math.floor(Math.random() * l.length)];

export function DiceIcon() {
  return (
    <svg viewBox="0 0 24 24" class="dice-icon" aria-hidden="true" fill="currentColor">
      <path d={mdiDiceMultiple} />
    </svg>
  );
}

/** Card da tela inicial que abre o sorteio. */
export function SurpriseCard() {
  return (
    <button class="card more surprise" data-nav onClick={openPicker}>
      <div class="card-art more-art">
        <DiceIcon />
        <b>Me surpreenda</b>
        <span>Sortear um jogo</span>
      </div>
    </button>
  );
}

export default function RandomPicker() {
  return (
    <Show when={open()}>
      <Picker onClose={() => setOpen(false)} />
    </Show>
  );
}

function Picker(props: { onClose: () => void }) {
  const [phase, setPhase] = createSignal<"idle" | "spin" | "done">("idle");
  const [strip, setStrip] = createSignal<Game[]>([]);
  const [pos, setPos] = createSignal(REST);
  const [moving, setMoving] = createSignal(false);
  const [winner, setWinner] = createSignal<Game>();
  const lastFocus = document.activeElement as HTMLElement | null;
  let timer: number | undefined;
  onCleanup(() => clearTimeout(timer));

  const fill = (l: Game[], at?: number, g?: Game) =>
    Array.from({ length: LENGTH }, (_, i) => (i === at && g ? g : pick(l)));

  // Parado: a fita mostra uma amostra do filtro escolhido.
  const preview = () => {
    const l = inPool(pool());
    setMoving(false);
    setPos(REST);
    setStrip(l.length ? fill(l) : []);
  };
  onMount(() => {
    preview();
    requestAnimationFrame(() => focusFirst(".rp [data-spin]"));
  });

  const choosePool = (p: Pool) => {
    setPool(p);
    setPhase("idle");
    setWinner(undefined);
    preview();
  };

  const spin = () => {
    const l = inPool(pool());
    if (!l.length) return;
    // Sortear de novo não repete o mesmo jogo (se houver outro).
    let g = pick(l);
    if (l.length > 1) while (g.id === winner()?.id) g = pick(l);
    setWinner(g);
    setPhase("spin");
    setMoving(false);
    setPos(REST);
    setStrip(fill(l, WIN, g));
    // Dois quadros: a fita é desenhada parada antes de a transição começar.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setMoving(true);
        setPos(WIN);
      }),
    );
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    timer = window.setTimeout(() => {
      setPhase("done");
      requestAnimationFrame(() => focusFirst(".rp [data-go]"));
    }, reduced ? 50 : SPIN_MS + 100);
  };

  const close = () => {
    props.onClose();
    if (lastFocus?.isConnected) focusEl(lastFocus);
  };
  const go = () => {
    const g = winner();
    props.onClose();
    if (g) push({ name: "details", id: g.id });
  };

  onCleanup(
    onAction((a) => {
      if (a === "back") return close(), true;
      // Girando, nada além de fechar; e nada vaza para a tela de trás.
      if (phase() === "spin") return true;
      if (a === "lb" || a === "rb" || a === "menu" || a === "x" || a === "y" || a === "view") return true;
    }),
  );

  const art = (g: Game) => {
    const m = g.steamAppId ? meta[g.steamAppId] : undefined;
    if (g.source !== "steam" && g.cover) return g.cover;
    return m?.capsule ?? g.cover ?? m?.header ?? undefined;
  };
  const count = () => inPool(pool()).length;

  return (
    <div class="modal-backdrop rp-backdrop">
      <div class="rp" data-nav-scope>
        <h2>
          <DiceIcon /> Me surpreenda
        </h2>

        <div class="rp-window" classList={{ done: phase() === "done" }}>
          <div class="rp-track" classList={{ moving: moving() }} style={{ "--pos": pos(), "--spin": `${SPIN_MS}ms` }}>
            <For each={strip()}>
              {(g, i) => (
                <div class="rp-cover" classList={{ win: phase() === "done" && i() === WIN }}>
                  <Show when={art(g)} fallback={<span>{g.title}</span>}>
                    <img src={art(g)} alt="" decoding="async" onError={(e) => e.currentTarget.remove()} />
                  </Show>
                </div>
              )}
            </For>
          </div>
          <div class="rp-marker" />
        </div>

        <div class="rp-result">
          <Show
            when={phase() === "done" && winner()}
            fallback={
              <p class="modal-text">
                {phase() === "spin" ? "Sorteando…" : count() ? `${count()} jogos no sorteio` : "Nenhum jogo nesse filtro."}
              </p>
            }
          >
            {(g) => (
              <>
                <b>{g().title}</b>
                <span>
                  {SOURCE_LABEL[g().source]} · {g().installed ? "Instalado" : "Não instalado"}
                </span>
              </>
            )}
          </Show>
        </div>

        <Show when={phase() !== "spin"}>
          <div class="rp-options" data-nav-group="rp-pools">
            <For each={POOLS}>
              {(p) => (
                <button class="chip" classList={{ active: pool() === p.id }} data-nav onClick={() => choosePool(p.id)}>
                  {p.label}
                </button>
              )}
            </For>
          </div>
          <div class="modal-actions">
            <Show
              when={phase() === "done"}
              fallback={
                <button class="btn primary" data-nav data-spin disabled={!count()} onClick={spin}>
                  <Glyph b="A" /> Sortear
                </button>
              }
            >
              <button class="btn primary" data-nav data-go onClick={go}>
                <Glyph b="A" /> Ver jogo
              </button>
              <button class="btn" data-nav onClick={spin}>
                Sortear de novo
              </button>
            </Show>
            <button class="btn" data-nav onClick={close}>
              <Glyph b="B" /> Fechar
            </button>
          </div>
        </Show>
      </div>
    </div>
  );
}
