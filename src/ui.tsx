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
  const src = () => {
    const mm = m();
    if (!mm) return undefined;
    if (stage() === 0 && mm.capsule) return mm.capsule;
    if (stage() <= 1 && mm.header) return mm.header;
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

// ---------- Fundo (arte + microtrailer) ----------

export function Backdrop() {
  const m = (): Meta | undefined => {
    const id = featured();
    const g = id ? gameById(id) : undefined;
    return g?.steamAppId ? meta[g.steamAppId] : undefined;
  };
  const [layers, setLayers] = createSignal<{ key: number; src: string }[]>([]);
  const [video, setVideo] = createSignal<string | undefined>();
  let key = 0;
  let timer: number | undefined;

  createEffect(() => {
    const mm = m();
    const src = mm?.hero ?? mm?.header ?? mm?.screenshots[0];
    setVideo(undefined);
    clearTimeout(timer);
    if (!src) return;
    if (layers().at(-1)?.src !== src) {
      const k = ++key;
      setLayers((l) => [...l.slice(-1), { key: k, src }]);
    }
    // Só toca o microtrailer se o jogador ficar parado no jogo.
    if (mm?.microTrailer) {
      const url = mm.microTrailer;
      timer = window.setTimeout(() => setVideo(url), 1600);
    }
  });
  onCleanup(() => clearTimeout(timer));

  return (
    <div class="backdrop" aria-hidden="true">
      <For each={layers()}>{(l) => <img class="backdrop-img" src={l.src} alt="" decoding="async" />}</For>
      <Show when={video()} keyed>
        {(url) => (
          <video
            class="backdrop-video"
            src={url}
            autoplay
            muted
            loop
            playsinline
            onPlaying={(e) => e.currentTarget.classList.add("on")}
            onError={() => setVideo(undefined)}
          />
        )}
      </Show>
      <div class="backdrop-shade" />
    </div>
  );
}

// ---------- Trailer em tela cheia (HLS) ----------

export function TrailerPlayer(props: { src: string; poster?: string; onClose: () => void }) {
  let el!: HTMLVideoElement;
  let hls: { destroy(): void } | undefined;

  const start = async () => {
    el.muted = false;
    if (el.canPlayType("application/vnd.apple.mpegurl")) {
      el.src = props.src;
    } else {
      const { default: Hls } = await import("hls.js/dist/hls.light.mjs");
      const h = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 20 });
      h.loadSource(props.src);
      h.attachMedia(el);
      hls = h;
    }
    el.play().catch(() => {
      el.muted = true;
      el.play();
    });
  };
  queueMicrotask(start);
  onCleanup(() => hls?.destroy());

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
const PS: Record<string, [string, string]> = {
  A: ["✕", "cross"], B: ["○", "circle"], X: ["□", "square"], Y: ["△", "triangle"],
  LB: ["L1", "shoulder"], RB: ["R1", "shoulder"], "☰": ["OPTIONS", "pill"], "⧉": ["CREATE", "pill"],
};
export function Glyph(props: { b: "A" | "B" | "X" | "Y" | "LB" | "RB" | "☰" | "⧉" }) {
  return <span class={`glyph ps-${PS[props.b][1]}`}>{PS[props.b][0]}</span>;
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
