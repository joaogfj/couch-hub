// Controle (Gamepad API, layout Xbox) + teclado → ações. Navegação espacial:
// o foco vai para o elemento [data-nav] mais próximo na direção pedida.

import { createSignal } from "solid-js";

export type Action =
  | "up" | "down" | "left" | "right"
  | "accept" | "back" | "x" | "y" | "lb" | "rb" | "menu" | "view";

type Handler = (a: Action) => boolean | void;
const handlers: Handler[] = [];

/** Registra um handler; o mais recente roda primeiro. Retornar true consome a ação. */
export function onAction(fn: Handler) {
  handlers.unshift(fn);
  return () => {
    const i = handlers.indexOf(fn);
    if (i >= 0) handlers.splice(i, 1);
  };
}

function dispatch(a: Action) {
  document.body.classList.add("pad-mode");
  for (const h of [...handlers]) if (h(a) === true) return;
  if (a === "up" || a === "down" || a === "left" || a === "right") move(a);
  else if (a === "accept") {
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body) el.click();
    else move("down"); // nada focado (ex.: depois de um clique no fundo): foca o primeiro item
  }
}

// ---------- Navegação espacial ----------

const memory = new Map<string, HTMLElement>();

document.addEventListener("focusin", (e) => {
  const el = e.target as HTMLElement;
  const g = el.closest<HTMLElement>("[data-nav-group]")?.dataset.navGroup;
  if (g) memory.set(g, el);
});

/** Modais marcam [data-nav-scope]; o mais recente prende o foco. */
function scope(): HTMLElement {
  const all = document.querySelectorAll<HTMLElement>("[data-nav-scope]");
  return all[all.length - 1] ?? document.body;
}

function focusables(): HTMLElement[] {
  return [...scope().querySelectorAll<HTMLElement>("[data-nav]")].filter(
    (el) => !el.hasAttribute("disabled") && el.offsetParent !== null,
  );
}

export function focusFirst(selector = "[data-nav]") {
  const el = scope().querySelector<HTMLElement>(selector);
  if (el) focusEl(el);
}

export function focusEl(el: HTMLElement) {
  el.focus({ preventScroll: true });
  reveal(el);
}

function move(dir: "up" | "down" | "left" | "right") {
  const all = focusables();
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !all.includes(cur)) {
    if (all[0]) focusEl(all[0]);
    return;
  }
  const r = cur.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const horizontal = dir === "left" || dir === "right";

  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of all) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const ex = b.left + b.width / 2;
    const ey = b.top + b.height / 2;
    let primary: number;
    let cross: number;
    if (dir === "right") { primary = b.left - r.right; cross = Math.abs(ey - cy); if (ex <= cx + 1) continue; }
    else if (dir === "left") { primary = r.left - b.right; cross = Math.abs(ey - cy); if (ex >= cx - 1) continue; }
    else if (dir === "down") { primary = b.top - r.bottom; cross = Math.abs(ex - cx); if (ey <= cy + 1) continue; }
    else { primary = r.top - b.bottom; cross = Math.abs(ex - cx); if (ey >= cy - 1) continue; }
    const score = Math.max(primary, -r.width / 2) + cross * (horizontal ? 4 : 0.7);
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (!best) return;

  // Entrando numa fileira: volta para o item que estava focado nela.
  const fromGroup = cur.closest<HTMLElement>("[data-nav-group]")?.dataset.navGroup;
  const toGroup = best.closest<HTMLElement>("[data-nav-group]")?.dataset.navGroup;
  if (toGroup && toGroup !== fromGroup) {
    const remembered = memory.get(toGroup);
    if (remembered?.isConnected && all.includes(remembered)) best = remembered;
  }
  focusEl(best);
}

/** Rola fileiras horizontais e a página até o elemento ficar visível. */
function reveal(el: HTMLElement) {
  const row = el.closest<HTMLElement>("[data-scroll-x]");
  if (row) {
    const target = el.offsetLeft - parseFloat(getComputedStyle(row).paddingLeft || "0");
    row.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
  }
  const page = el.closest<HTMLElement>("[data-scroll-y]");
  if (page) {
    const anchor = el.closest<HTMLElement>("[data-row]") ?? el;
    const pr = page.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const mode = page.dataset.scrollY;
    if (mode === "row") {
      page.scrollTo({ top: page.scrollTop + ar.top - pr.top, behavior: "smooth" });
    } else if (ar.top < pr.top + 40 || ar.bottom > pr.bottom - 40) {
      page.scrollTo({ top: page.scrollTop + ar.top - pr.top - pr.height / 3, behavior: "smooth" });
    }
  }
}

// ---------- Teclado ----------

const keys: Record<string, Action> = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  Enter: "accept", " ": "accept", Escape: "back", Backspace: "back",
  x: "x", y: "y", q: "lb", e: "rb", F1: "menu", Tab: "view",
};

window.addEventListener("keydown", (e) => {
  const typing = (e.target as HTMLElement)?.tagName === "INPUT";
  // Num campo de texto, só setas verticais, Esc e F1 saem do campo; o resto é digitação.
  if (typing && !["ArrowUp", "ArrowDown", "Escape", "F1"].includes(e.key)) return;
  const a = keys[e.key];
  if (!a) return;
  e.preventDefault();
  dispatch(a);
});

window.addEventListener("mousemove", () => document.body.classList.remove("pad-mode"));

// ---------- Controle ----------

const BUTTONS: [number, Action][] = [
  [0, "accept"], [1, "back"], [2, "x"], [3, "y"], [4, "lb"], [5, "rb"],
  [8, "view"], [9, "menu"], [12, "up"], [13, "down"], [14, "left"], [15, "right"],
];
/** Tipo do controle em uso (ícones dos botões no modo "Automático"). */
export type PadKind = "playstation" | "xbox";
export const [padKind, setPadKind] = createSignal<PadKind | null>(null);
let lastPadId = "";
function detectPad(id: string) {
  if (id === lastPadId) return;
  lastPadId = id;
  // DualSense/DualShock (vendor 054c da Sony); o resto (XInput, 8BitDo etc.) segue o padrão Xbox.
  setPadKind(/054c|dualsense|dualshock|playstation|wireless controller/i.test(id) ? "playstation" : "xbox");
}

const REPEATABLE = new Set<Action>(["up", "down", "left", "right"]);
const held = new Map<Action, number>(); // ação → próximo disparo (ms)
let polling = false;

function poll(now: number) {
  const pads = navigator.getGamepads?.() ?? [];
  const active = new Set<Action>();
  for (const p of pads) {
    if (!p) continue;
    for (const [i, a] of BUTTONS) if (p.buttons[i]?.pressed) { active.add(a); detectPad(p.id); }
    const [x = 0, y = 0] = p.axes;
    if (x < -0.55) active.add("left");
    if (x > 0.55) active.add("right");
    if (y < -0.55) active.add("up");
    if (y > 0.55) active.add("down");
  }
  for (const a of active) {
    const next = held.get(a);
    if (next === undefined) {
      held.set(a, now + 360);
      dispatch(a);
    } else if (REPEATABLE.has(a) && now >= next) {
      held.set(a, now + 95);
      dispatch(a);
    }
  }
  for (const a of [...held.keys()]) if (!active.has(a)) held.delete(a);

  // Sem controle conectado ou janela escondida (jogo rodando): para de gastar CPU.
  if (document.hidden || !pads.some(Boolean)) { polling = false; held.clear(); return; }
  requestAnimationFrame(poll);
}

function startPolling() {
  if (polling) return;
  polling = true;
  requestAnimationFrame(poll);
}

window.addEventListener("gamepadconnected", (e) => {
  detectPad(e.gamepad.id);
  startPolling();
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) startPolling(); });
startPolling();

// ---------- Mouse ----------

// As telas usam overflow: hidden (o controle rola por código); a roda do mouse
// rola o que estiver embaixo do cursor. Shift ou roda lateral = fileira para o lado.
window.addEventListener(
  "wheel",
  (e) => {
    const t = e.target as HTMLElement;
    if (t.closest(".carousel, .menu-backdrop")) return;
    document.body.classList.remove("pad-mode");
    const sideways = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const row = t.closest<HTMLElement>("[data-scroll-x]");
    if (sideways && row) {
      row.scrollBy({ left: e.deltaX || e.deltaY });
      e.preventDefault();
      return;
    }
    const page =
      t.closest<HTMLElement>("[data-scroll-y]") ?? document.querySelector<HTMLElement>(".stage [data-scroll-y]");
    if (page) {
      page.scrollBy({ top: e.deltaY });
      e.preventDefault();
    }
  },
  { passive: false },
);
