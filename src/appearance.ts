// Aparência: cor principal e fonte viram variáveis CSS no <html>; o resto do CSS deriva delas.
import type { Settings } from "./api";

export const DEFAULT_ACCENT = "#2f7dff";

/** Cores da paleta de Ajustes (a primeira é a padrão). */
export const ACCENTS = [
  { color: DEFAULT_ACCENT, label: "Azul" },
  { color: "#14b8c7", label: "Ciano" },
  { color: "#1fbf6a", label: "Verde" },
  { color: "#f5b014", label: "Âmbar" },
  { color: "#ff6a2b", label: "Laranja" },
  { color: "#ff3d6e", label: "Rosa" },
  { color: "#8b5cff", label: "Roxo" },
  { color: "#8d99ae", label: "Grafite" },
] as const;

/** Fontes que já vêm no Windows: funcionam sem internet. */
export const FONTS = [
  { id: "system", label: "Padrão", family: '"Segoe UI Variable Display", "Segoe UI"' },
  { id: "Bahnschrift", label: "Bahnschrift", family: "Bahnschrift" },
  { id: "Segoe UI", label: "Segoe UI", family: '"Segoe UI"' },
  { id: "Trebuchet MS", label: "Trebuchet", family: '"Trebuchet MS"' },
  { id: "Verdana", label: "Verdana", family: "Verdana" },
] as const;

export const fontFamily = (id: string) =>
  `${FONTS.find((f) => f.id === id)?.family ?? FONTS[0].family}, system-ui, sans-serif`;

/** Texto escuro sobre cores claras (âmbar, ciano), branco sobre as escuras. */
function onAccent(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  if (Number.isNaN(n) || hex.length !== 7) return "#fff";
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#0b0c0f" : "#fff";
}

/** Aplica cor e fonte ao vivo. As demais cores (--blue-hi etc.) saem do CSS com color-mix. */
export function applyAppearance(s: Settings | null) {
  const root = document.documentElement.style;
  const accent = /^#[0-9a-f]{6}$/i.test(s?.accentColor ?? "") ? s!.accentColor : DEFAULT_ACCENT;
  root.setProperty("--blue", accent);
  root.setProperty("--on-accent", onAccent(accent));
  root.setProperty("--font", fontFamily(s?.font ?? "system"));
}

/** Recorta a imagem no centro (quadrado) e reduz para 256px. Retorna um data URL leve. */
export async function squareAvatar(file: File, size = 256): Promise<string> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  bmp.close();
  return canvas.toDataURL("image/webp", 0.9);
}
