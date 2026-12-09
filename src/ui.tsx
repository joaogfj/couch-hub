import { createEffect, createSignal, For, Match, onCleanup, Show, Switch, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import { onAction } from "./input";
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
        <div class="card-icons">
          <span class="icon-badge" title={SOURCE_LABEL[props.game.source]}>
            <SourceIcon source={props.game.source} />
          </span>
          <Show when={props.game.shared}>
            <span class="icon-badge" title="Da Família Steam">
              <FamilyIcon />
            </span>
          </Show>
        </div>
        <div class="card-badges">
          <Show when={!props.game.installed && !props.game.busy}>
            <span class="badge dl" title="Não instalado">↓</span>
          </Show>
        </div>
      </div>
      <div class="card-title">{props.game.title}</div>
    </button>
  );
}

/** Ícone da loja (desenho simplificado, só para identificar de onde é o jogo). */
export function SourceIcon(props: { source: string }) {
  return (
    <Switch fallback={<span class="src-letter">{props.source.slice(0, 1).toUpperCase()}</span>}>
      <Match when={props.source === "steam"}>
        <svg viewBox="0 0 24 24" class="src-icon" aria-hidden="true">
          <circle cx="12" cy="12" r="10.5" fill="currentColor" />
          <circle cx="15.6" cy="8.9" r="3.4" fill="none" stroke="#0b0e14" stroke-width="1.6" />
          <circle cx="15.6" cy="8.9" r="1.5" fill="#0b0e14" />
          <path d="M3.2 13.6l5.4 2.2" stroke="#0b0e14" stroke-width="1.6" stroke-linecap="round" />
          <circle cx="9.3" cy="16.4" r="2.3" fill="none" stroke="#0b0e14" stroke-width="1.5" />
          <path d="M10.9 14.7l2.8-3.4" stroke="#0b0e14" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </Match>
      <Match when={props.source === "epic"}>
        <svg viewBox="0 0 24 24" class="src-icon" aria-hidden="true">
          <path d="M4.5 2.5h15v14.2L12 21.5l-7.5-4.8z" fill="currentColor" />
          <text x="12" y="12.6" text-anchor="middle" font-size="6.4" font-weight="900" fill="#0b0e14" font-family="Segoe UI, sans-serif">EPIC</text>
          <path d="M7 18.3h10" stroke="#0b0e14" stroke-width="1.2" />
        </svg>
      </Match>
    </Switch>
  );
}

/** Duas pessoas: jogo emprestado pela Família Steam. */
export function FamilyIcon() {
  return (
    <svg viewBox="0 0 24 24" class="src-icon" aria-hidden="true" fill="currentColor">
      <circle cx="8.5" cy="7.5" r="3.2" />
      <path d="M2.5 19.5c0-3.6 2.7-6.2 6-6.2s6 2.6 6 6.2z" />
      <circle cx="16.5" cy="8.8" r="2.6" opacity="0.8" />
      <path d="M15.6 13.6c3.2-.4 6 1.9 6 5.9h-5.4c0-2.3-.2-4.2-.6-5.9z" opacity="0.8" />
    </svg>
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
  A: () => <path d="M4.5 4.5l11 11M15.5 4.5l-11 11" />,
  B: () => <circle cx="10" cy="10" r="6.3" />,
  X: () => <rect x="4.2" y="4.2" width="11.6" height="11.6" rx="1" />,
  Y: () => <path d="M10 3.2l7.2 12.4H2.8z" />,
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

/** Imagens em carrossel: a do centro grande, as vizinhas menores dos lados. */
export function Carousel(props: { images: string[]; start: number; onClose: (index: number) => void }) {
  const n = props.images.length;
  const [i, setI] = createSignal(props.start);
  const go = (d: number) => setI((x) => (x + d + n) % n);
  // Distância circular até a imagem atual (-1 esquerda, 0 centro, 1 direita).
  const offset = (k: number) => {
    let d = k - i();
    if (d > n / 2) d -= n;
    if (d < -n / 2) d += n;
    return d;
  };
  onCleanup(
    onAction((a) => {
      if (a === "left" || a === "lb") go(-1);
      else if (a === "right" || a === "rb") go(1);
      else if (a === "back") props.onClose(i());
      return true; // nada vaza para a tela de trás
    }),
  );
  let lastWheel = 0;
  return (
    <Portal>
      <div
        class="carousel"
        data-nav-scope
        onWheel={(e) => {
          const now = Date.now();
          if (now - lastWheel < 250) return;
          lastWheel = now;
          go(Math.sign(e.deltaY || e.deltaX));
        }}
      >
        <For each={props.images}>
          {(src, k) => (
            <img
              class="slide"
              classList={{ center: offset(k()) === 0, near: Math.abs(offset(k())) === 1 }}
              style={{ "--off": Math.max(-2, Math.min(2, offset(k()))) }}
              src={src}
              alt=""
              onClick={() => offset(k()) !== 0 && go(offset(k()))}
            />
          )}
        </For>
        <button class="car-nav prev" aria-label="Anterior" onClick={() => go(-1)}>‹</button>
        <button class="car-nav next" aria-label="Próxima" onClick={() => go(1)}>›</button>
        <div class="car-foot">
          <span>{i() + 1} / {n}</span>
          <button class="hint" onClick={() => props.onClose(i())}>
            <Glyph b="B" /> Fechar
          </button>
        </div>
      </div>
    </Portal>
  );
}

/** Último card de uma fileira: leva à Biblioteca com o filtro certo. */
export function MoreCard(props: { total: number; onSelect: () => void }) {
  return (
    <button class="card more" data-nav onClick={props.onSelect}>
      <div class="card-art more-art">
        <span class="more-arrow">→</span>
        <b>Ver todos</b>
        <span>{props.total} jogos</span>
      </div>
    </button>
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
