import { createEffect, createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import type { Game, Meta } from "./api";
import { meta, featured, gameById, toasts } from "./store";
import { gameStatus, SOURCE_LABEL } from "./format";

// ---------- Capa ----------

export function GameCard(props: {
  game: Game;
  onSelect: () => void;
  onFocus?: () => void;
  size?: "md" | "lg";
}) {
  const m = () => (props.game.steamAppId ? meta[props.game.steamAppId] : undefined);
  const [stage, setStage] = createSignal(0); // 0 capa vertical, 1 header, 2 texto
  // Jogo da Epic usa a capa da própria Epic; os outros, a da Steam.
  const src = () => {
    const mm = m();
    const own = props.game.cover ?? undefined;
    if (stage() === 0 && props.game.source !== "steam" && own) return own;
    if (stage() === 0 && mm?.capsule) return mm.capsule;
    if (stage() === 0 && own) return own;
    if (stage() <= 1 && mm?.header) return mm.header;
    return undefined;
  };
  createEffect(() => {
    m();
    setStage(0);
  });

  return (
    <button
      class="card"
      classList={{ lg: props.size === "lg", uninstalled: !props.game.installed, wide: stage() === 1 }}
      data-nav
      onClick={props.onSelect}
      onFocus={props.onFocus}
      aria-label={props.game.title}
    >
      <div class="card-art">
        <Show when={src()} fallback={<div class="card-fallback"><span>{props.game.title}</span></div>}>
          <img
            src={src()}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setStage((s) => s + 1)}
          />
        </Show>
        <Show when={props.game.busy}>
          <div class="card-progress" classList={{ indeterminate: gameStatus(props.game).pct === undefined }}>
            <div style={{ width: `${gameStatus(props.game).pct ?? 30}%` }} />
          </div>
        </Show>
        <div class="card-badges">
          <Show when={props.game.source !== "steam"}>
            <span class={`badge src-${props.game.source}`}>{SOURCE_LABEL[props.game.source]}</span>
          </Show>
          <Show when={!props.game.installed && !props.game.busy}>
            <span class="badge dl" title="Não instalado">↓</span>
          </Show>
        </div>
      </div>
      <div class="card-title">{props.game.title}</div>
    </button>
  );
}

// ---------- Fundo (arte + trailer) ----------

// Pausa o vídeo de fundo com o trailer aberto ou com a janela escondida (jogo rodando).
const [trailerOpen, setTrailerOpen] = createSignal(false);
const [pageVisible, setPageVisible] = createSignal(!document.hidden);
document.addEventListener("visibilitychange", () => setPageVisible(!document.hidden));

type HlsLike = { destroy(): void };
async function attachHls(el: HTMLVideoElement, src: string): Promise<HlsLike | undefined> {
  if (el.canPlayType("application/vnd.apple.mpegurl")) {
    el.src = src;
    return;
  }
  const { default: Hls } = await import("hls.js/dist/hls.light.mjs");
  const h = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 20 });
  // Começa direto na maior qualidade que cabe na tela, sem passar pelo 360p.
  h.on(Hls.Events.MANIFEST_PARSED, (_e: unknown, d: { levels: { height: number }[] }) => {
    const max = screen.height * devicePixelRatio;
    let best = 0;
    d.levels.forEach((l, i) => { if (l.height <= max && l.height >= d.levels[best].height) best = i; });
    h.startLevel = best;
  });
  h.loadSource(src);
  h.attachMedia(el);
  return h;
}

function BackdropVideo(props: { hls?: string; mp4?: string; onFail: () => void }) {
  let el!: HTMLVideoElement;
  let hls: HlsLike | undefined;
  let dead = false;
  queueMicrotask(async () => {
    if (props.hls) hls = await attachHls(el, props.hls).catch(() => undefined);
    else if (props.mp4) el.src = props.mp4;
    if (dead) hls?.destroy();
    el.play().catch(() => {});
  });
  onCleanup(() => { dead = true; hls?.destroy(); el.removeAttribute("src"); el.load(); });
  return (
    <video
      ref={el}
      class="backdrop-video"
      muted
      loop
      playsinline
      // Pula a abertura com logos de produtora.
      onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.duration > 45) v.currentTime = v.duration * 0.12; }}
      onPlaying={(e) => e.currentTarget.classList.add("on")}
      onError={props.onFail}
    />
  );
}

export function Backdrop() {
  const m = (): Meta | undefined => {
    const id = featured();
    const g = id ? gameById(id) : undefined;
    return g?.steamAppId ? meta[g.steamAppId] : undefined;
  };
  const ownHero = () => {
    const id = featured();
    return (id ? gameById(id)?.hero : undefined) ?? undefined;
  };
  const [layers, setLayers] = createSignal<{ key: number; src: string }[]>([]);
  const [video, setVideo] = createSignal<{ hls?: string; mp4?: string } | undefined>();
  let key = 0;
  let timer: number | undefined;

  createEffect(() => {
    const mm = m();
    const src = mm?.hero ?? mm?.header ?? mm?.screenshots[0] ?? ownHero();
    setVideo(undefined);
    clearTimeout(timer);
    if (!src) return;
    if (layers().at(-1)?.src !== src) {
      const k = ++key;
      setLayers((l) => [...l.slice(-1), { key: k, src }]);
    }
    // Só toca o trailer se o jogador ficar parado no jogo. HLS = até 1080p; o microtrailer é o reserva.
    const v = mm?.trailer ? { hls: mm.trailer } : mm?.microTrailer ? { mp4: mm.microTrailer } : undefined;
    if (v) timer = window.setTimeout(() => setVideo(v), 1600);
  });
  onCleanup(() => clearTimeout(timer));

  return (
    <div class="backdrop" aria-hidden="true">
      <For each={layers()}>{(l) => <img class="backdrop-img" src={l.src} alt="" decoding="async" />}</For>
      <Show when={!trailerOpen() && pageVisible() && video()} keyed>
        {(v) => <BackdropVideo hls={v.hls} mp4={v.mp4} onFail={() => setVideo(undefined)} />}
      </Show>
      <div class="backdrop-shade" />
    </div>
  );
}

// ---------- Trailer em tela cheia (HLS) ----------

export function TrailerPlayer(props: { src: string; poster?: string; onClose: () => void }) {
  let el!: HTMLVideoElement;
  let hls: HlsLike | undefined;
  setTrailerOpen(true);

  const start = async () => {
    el.muted = false;
    hls = await attachHls(el, props.src);
    el.play().catch(() => {
      el.muted = true;
      el.play();
    });
  };
  queueMicrotask(start);
  onCleanup(() => { hls?.destroy(); setTrailerOpen(false); });

  // Portal: fica acima da barra de abas, fora do empilhamento da tela.
  return (
    <Portal>
    <div class="trailer" data-nav-scope>
      <video ref={el} poster={props.poster} playsinline onEnded={props.onClose} />
      <button class="trailer-close" data-nav onClick={props.onClose} ref={(b) => queueMicrotask(() => b.focus())}>
        <Glyph b="B" /> Fechar trailer
      </button>
    </div>
    </Portal>
  );
}

// ---------- Botões do controle ----------

/** Botões no padrão do DualSense (PS5). As chaves seguem a posição Xbox/Gamepad API. */
// Símbolos do DualSense desenhados em SVG: centralizados em qualquer fonte.
const SHAPE: Record<string, () => JSX.Element> = {
  A: () => <path d="M6 6l8 8M14 6l-8 8" />,
  B: () => <circle cx="10" cy="10" r="5" />,
  X: () => <rect x="5.5" y="5.5" width="9" height="9" rx="0.8" />,
  Y: () => <path d="M10 4.8l5.6 9.7H4.4z" />,
};
const CLASS: Record<string, string> = { A: "cross", B: "circle", X: "square", Y: "triangle" };
const LABEL: Record<string, string> = { LB: "L1", RB: "R1", "☰": "OPTIONS", "⧉": "CREATE" };
export function Glyph(props: { b: "A" | "B" | "X" | "Y" | "LB" | "RB" | "☰" | "⧉" }) {
  const shape = SHAPE[props.b];
  if (shape) {
    return (
      <span class={`glyph ps-${CLASS[props.b]}`}>
        <svg viewBox="0 0 20 20" aria-hidden="true">{shape()}</svg>
      </span>
    );
  }
  const pill = props.b === "☰" || props.b === "⧉";
  return <span class={`glyph ${pill ? "ps-pill" : "ps-shoulder"}`}>{LABEL[props.b]}</span>;
}

export function Hints(props: { items: [Parameters<typeof Glyph>[0]["b"], string][] }) {
  return (
    <div class="hints">
      <For each={props.items}>
        {([b, label]) => (
          <span class="hint">
            <Glyph b={b} /> {label}
          </span>
        )}
      </For>
    </div>
  );
}

// ---------- Relógio / avisos ----------

export function Clock() {
  const fmt = () => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const [t, setT] = createSignal(fmt());
  const i = setInterval(() => setT(fmt()), 10_000);
  onCleanup(() => clearInterval(i));
  return <span class="clock">{t()}</span>;
}

export function Toasts() {
  return (
    <div class="toasts">
      <For each={toasts()}>{(t) => <div class="toast">{t.text}</div>}</For>
    </div>
  );
}

export function Row(props: { id: string; title: string; children: JSX.Element; count?: number }) {
  return (
    <section class="row" data-row data-row-id={props.id}>
      <h2>
        {props.title}
        <Show when={props.count}>
          <span class="row-count">{props.count}</span>
        </Show>
      </h2>
      <div class="row-track" data-scroll-x data-nav-group={props.id}>
        {props.children}
      </div>
    </section>
  );
}

/** Logo do jogo; se não existir, o nome em tipografia grande. */
export function GameLogo(props: { game: Game; class?: string }) {
  const m = () => (props.game.steamAppId ? meta[props.game.steamAppId] : undefined);
  const [failed, setFailed] = createSignal(false);
  createEffect(() => {
    m();
    setFailed(false);
  });
  return (
    <Show
      when={m()?.logo && !failed()}
      fallback={<h1 class={`logo-text ${props.class ?? ""}`}>{props.game.title}</h1>}
    >
      <img class={`logo-img ${props.class ?? ""}`} src={m()!.logo} alt={props.game.title} onError={() => setFailed(true)} />
    </Show>
  );
}
