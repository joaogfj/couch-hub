import { createEffect, createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import { siEpicgames, siSteam } from "simple-icons";
import { mdiAccountGroup } from "@mdi/js";
import { Portal } from "solid-js/web";
import { onAction, padKind, type PadKind } from "./input";
import type { Game, Meta } from "./api";
import { meta, featured, gameById, toasts, settings } from "./store";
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

/** Logo da loja (Simple Icons) para identificar de onde é o jogo. */
export function SourceIcon(props: { source: string }) {
  const path = () => (props.source === "steam" ? siSteam.path : props.source === "epic" ? siEpicgames.path : null);
  return (
    <Show when={path()} fallback={<span class="src-letter">{props.source.slice(0, 1).toUpperCase()}</span>}>
      <svg viewBox="0 0 24 24" class="src-icon" aria-hidden="true" fill="currentColor">
        <path d={path()!} />
      </svg>
    </Show>
  );
}

/** Jogo emprestado pela Família Steam (Material Design Icons). */
export function FamilyIcon() {
  return (
    <svg viewBox="0 0 24 24" class="src-icon" aria-hidden="true" fill="currentColor">
      <path d={mdiAccountGroup} />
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

/**
 * Fundo neutro da abertura (nenhum jogo em destaque): manchas de luz na cor principal
 * que derivam devagar. Só transform/opacity; para quando a janela some ou um jogo ocupa o fundo.
 */
function Ambient(props: { on: boolean }) {
  return (
    <div class="ambient" classList={{ on: props.on, paused: !props.on || !pageVisible() }}>
      <div class="ambient-blob b1" />
      <div class="ambient-blob b2" />
      <div class="ambient-blob b3" />
      <div class="ambient-wave w1" />
      <div class="ambient-wave w2" />
    </div>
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
      <Ambient on={!featured()} />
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
// Símbolos do DualSense da Tabler Icons (playstation-x/circle/square/triangle), sem o anel externo:
// o círculo de fundo é desenhado no mesmo SVG.
const SHAPE: Record<string, () => JSX.Element> = {
  A: () => <path d="M8.5 8.5l7 7M8.5 15.5l7 -7" />,
  B: () => <path d="M7.5 12a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0" />,
  X: () => <path d="M8 9a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1l0 -6" />,
  Y: () => <path d="M7.5 15h9l-4.5 -8l-4.5 8" />,
};
const CLASS: Record<string, string> = { A: "cross", B: "circle", X: "square", Y: "triangle" };
const LABEL: Record<string, string> = { LB: "L1", RB: "R1", "☰": "OPTIONS", "⧉": "CREATE" };

/** Estilo dos ícones: o escolhido em Ajustes ou, no "Automático", o do controle em uso. */
export const buttonStyle = (): PadKind => {
  const s = settings()?.buttonStyle;
  return s === "playstation" || s === "xbox" ? s : (padKind() ?? "playstation");
};

export function Glyph(props: { b: "A" | "B" | "X" | "Y" | "LB" | "RB" | "☰" | "⧉" }) {
  const face = () => props.b in SHAPE;
  const round = () => props.b === "☰" || props.b === "⧉";
  // Xbox: letra colorida no círculo escuro; LB/RB; Menu (☰) e View (⧉) redondos.
  return (
    <Show
      when={buttonStyle() === "xbox"}
      fallback={
        <Show
          when={face()}
          fallback={<span class={`glyph ${round() ? "ps-pill" : "ps-shoulder"}`}>{LABEL[props.b]}</span>}
        >
          <span class={`glyph ps-${CLASS[props.b]}`}>
            {/* Círculo e símbolo no mesmo SVG: alinhados em qualquer escala de tela. */}
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle class="glyph-bg" cx="12" cy="12" r="12" />
              {SHAPE[props.b]()}
            </svg>
          </span>
        </Show>
      }
    >
      <Show when={face()} fallback={<span class={`glyph ${round() ? "xb-round" : "xb-shoulder"}`}>{props.b}</span>}>
        <span class={`glyph xb-face xb-${props.b.toLowerCase()}`}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle class="glyph-bg" cx="12" cy="12" r="12" />
            <text x="12" y="12.6" text-anchor="middle" dominant-baseline="central">{props.b}</text>
          </svg>
        </span>
      </Show>
    </Show>
  );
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
  const [now, setNow] = createSignal(new Date());
  const i = setInterval(() => setNow(new Date()), 10_000);
  onCleanup(() => clearInterval(i));
  // 24h ("21:05") ou 12h ("9:05 PM"), conforme Ajustes > Aparência.
  const text = () => {
    const d = now();
    const mm = String(d.getMinutes()).padStart(2, "0");
    if (settings()?.clockFormat !== "12h") return `${String(d.getHours()).padStart(2, "0")}:${mm}`;
    const h = d.getHours();
    return `${h % 12 || 12}:${mm} ${h < 12 ? "AM" : "PM"}`;
  };
  return <span class="clock">{text()}</span>;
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

/** `sort`: ordem atual da fileira, mostrada no título (Y troca quando o foco está nela). */
export function Row(props: { id: string; title: string; children: JSX.Element; count?: number; sort?: string }) {
  return (
    <section class="row" data-row data-row-id={props.id}>
      <h2>
        {props.title}
        <Show when={props.count}>
          <span class="row-count">{props.count}</span>
        </Show>
        <Show when={props.sort}>
          <span class="row-sort">
            · {props.sort} <Glyph b="Y" />
          </span>
        </Show>
      </h2>
      <div class="row-track" data-scroll-x data-nav-group={props.id}>
        {props.children}
      </div>
    </section>
  );
}

// Alguns "logos" da Steam são uma imagem quadrada com fundo branco, não um logotipo
// recortado. Olha os cantos num canvas pequeno: se forem opacos, usa o nome em texto.
const logoVerdict = new Map<string, boolean>(); // url → é um logo recortado (fundo transparente)
function isCutoutLogo(img: HTMLImageElement): boolean {
  const cached = logoVerdict.get(img.src);
  if (cached !== undefined) return cached;
  let ok = true;
  try {
    const w = 48;
    const h = Math.max(8, Math.round((w * img.naturalHeight) / Math.max(1, img.naturalWidth)));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const alpha = (x: number, y: number) => d[(y * w + x) * 4 + 3];
    // Moldura de 2px: se quase toda for opaca, a imagem é um bloco (com fundo).
    let opaque = 0;
    let total = 0;
    for (let x = 0; x < w; x++) for (const y of [0, 1, h - 2, h - 1]) { total++; if (alpha(x, y) > 220) opaque++; }
    for (let y = 2; y < h - 2; y++) for (const x of [0, 1, w - 2, w - 1]) { total++; if (alpha(x, y) > 220) opaque++; }
    ok = opaque / total < 0.6;
  } catch {
    /* sem CORS (canvas "sujo"): mostra o logo assim mesmo */
  }
  logoVerdict.set(img.src, ok);
  return ok;
}

/** Logo do jogo sem moldura; se não existir ou não for recortado, o nome em tipografia grande. */
export function GameLogo(props: { game: Game; class?: string }) {
  const m = () => (props.game.steamAppId ? meta[props.game.steamAppId] : undefined);
  // pending: carregando/avaliando (invisível) · ok: logo · text: nome em texto
  const [state, setState] = createSignal<"pending" | "ok" | "text">("pending");
  createEffect(() => {
    const url = m()?.logo;
    const known = url ? logoVerdict.get(url) : undefined;
    setState(!url || known === false ? "text" : known ? "ok" : "pending");
  });
  return (
    <Show
      when={m()?.logo && state() !== "text"}
      fallback={<h1 class={`logo-text ${props.class ?? ""}`}>{props.game.title}</h1>}
    >
      <img
        class={`logo-img ${props.class ?? ""}`}
        classList={{ pending: state() === "pending" }}
        src={m()!.logo}
        alt={props.game.title}
        crossOrigin="anonymous"
        decoding="async"
        onLoad={(e) => setState(isCutoutLogo(e.currentTarget) ? "ok" : "text")}
        onError={() => setState("text")}
      />
    </Show>
  );
}
