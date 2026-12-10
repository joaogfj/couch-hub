// Cor personalizada: matiz, saturação e brilho em barras que o controle ajusta
// com ←/→ (segurar acelera), o mouse arrasta, e um campo para colar o hex.
import { createSignal, For, onCleanup } from "solid-js";
import { onAction } from "../../input";

type Hsv = { h: number; s: number; v: number };

export function hexToHsv(hex: string): Hsv {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: max ? (d / max) * 100 : 0, v: max * 100 };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (k: number) => {
    const kk = (k + h / 60) % 6;
    const c = (v / 100) * (1 - (s / 100) * Math.max(0, Math.min(kk, 4 - kk, 1)));
    return Math.round(c * 255).toString(16).padStart(2, "0");
  };
  return `#${f(5)}${f(3)}${f(1)}`;
}

type Channel = { key: keyof Hsv; label: string; max: number; step: number; track: (c: Hsv) => string };

const CHANNELS: Channel[] = [
  {
    key: "h", label: "Matiz", max: 359, step: 3,
    track: () => "linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)",
  },
  {
    key: "s", label: "Saturação", max: 100, step: 2,
    track: (c) => `linear-gradient(90deg, ${hsvToHex({ ...c, s: 0 })}, ${hsvToHex({ ...c, s: 100 })})`,
  },
  {
    key: "v", label: "Brilho", max: 100, step: 2,
    // Abaixo de 35% a cor some no fundo escuro: a barra começa aí.
    track: (c) => `linear-gradient(90deg, ${hsvToHex({ ...c, v: 35 })}, ${hsvToHex({ ...c, v: 100 })})`,
  },
];
const MIN: Partial<Record<keyof Hsv, number>> = { v: 35 };

export default function ColorPicker(props: { value: string; onPreview: (hex: string) => void; onCommit: (hex: string) => void }) {
  const [hsv, setHsv] = createSignal(hexToHsv(props.value));
  const [hex, setHex] = createSignal(props.value);
  let timer: number | undefined;

  const set = (patch: Partial<Hsv>) => {
    const next = { ...hsv(), ...patch };
    for (const k of Object.keys(MIN) as (keyof Hsv)[]) next[k] = Math.max(MIN[k]!, next[k]);
    setHsv(next);
    const h = hsvToHex(next);
    setHex(h);
    props.onPreview(h); // ao vivo, sem gravar
    clearTimeout(timer);
    timer = window.setTimeout(() => props.onCommit(h), 350); // grava quando parar de mexer
  };

  onCleanup(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
      props.onCommit(hex());
    }
  });

  // ←/→ numa barra focada mudam o valor em vez de mover o foco.
  onCleanup(
    onAction((a) => {
      if (a !== "left" && a !== "right") return;
      const el = document.activeElement as HTMLElement | null;
      const ch = CHANNELS.find((c) => c.key === el?.dataset.channel);
      if (!ch) return;
      const cur = hsv()[ch.key];
      const delta = a === "left" ? -ch.step : ch.step;
      const val = ch.key === "h" ? (cur + delta + 360) % 360 : Math.min(ch.max, Math.max(0, cur + delta));
      set({ [ch.key]: val });
      return true;
    }),
  );

  const drag = (ch: Channel, e: PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    el.focus();
    el.setPointerCapture(e.pointerId);
    const at = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      set({ [ch.key]: t * ch.max });
    };
    at(e);
    el.onpointermove = at;
    el.onpointerup = () => (el.onpointermove = el.onpointerup = null);
  };

  return (
    <div class="color-picker">
      <div class="cp-side">
        <div class="cp-preview" style={{ background: hex() }} />
        <label class="field cp-hex">
          <input
            type="text"
            maxLength={7}
            spellcheck={false}
            value={hex()}
            data-nav
            onChange={(e) => {
              let v = e.currentTarget.value.trim().toLowerCase();
              if (!v.startsWith("#")) v = `#${v}`;
              if (/^#[0-9a-f]{3}$/.test(v)) v = `#${[...v.slice(1)].map((c) => c + c).join("")}`;
              if (/^#[0-9a-f]{6}$/.test(v)) set(hexToHsv(v));
              else e.currentTarget.value = hex();
            }}
          />
        </label>
      </div>
      <div class="cp-sliders">
        <For each={CHANNELS}>
          {(ch) => (
            <div class="cp-row" data-row>
              <small>{ch.label}</small>
              <div
                class="cp-slider"
                role="slider"
                tabIndex={0}
                aria-label={ch.label}
                aria-valuemin={0}
                aria-valuemax={ch.max}
                aria-valuenow={Math.round(hsv()[ch.key])}
                data-nav
                data-channel={ch.key}
                style={{ background: ch.track(hsv()) }}
                onPointerDown={(e) => drag(ch, e)}
              >
                <i
                  class="cp-knob"
                  style={{ left: `${(hsv()[ch.key] / ch.max) * 100}%`, background: hex() }}
                />
              </div>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}
