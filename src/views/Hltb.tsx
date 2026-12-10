// "Quanto tempo leva" pelo HowLongToBeat. Qualquer falha (site mudou, sem
// internet, jogo não encontrado) só esconde o painel.
import { createResource, Show } from "solid-js";
import { api } from "../api";

const hours = (h?: number | null) => {
  if (!h) return "—";
  if (h < 1) return `${Math.round(h * 60)} min`;
  return `${h.toLocaleString("pt-BR", { maximumFractionDigits: h < 10 ? 1 : 0 })} h`;
};

export default function HltbPanel(props: { title?: string; year?: number | null; playtimeMin?: number }) {
  const [times] = createResource(
    () => (props.title ? ([props.title, props.year ?? undefined] as const) : undefined),
    ([title, year]) => api.hltb(title, year).catch(() => null),
  );
  // Quanto da história principal o tempo jogado cobre.
  const progress = () => {
    const main = times()?.main;
    const played = (props.playtimeMin ?? 0) / 60;
    return main && played > 0 ? Math.min(1, played / main) : null;
  };

  return (
    <Show when={times()}>
      {(t) => (
        <div class="hltb">
          <h3>Quanto tempo leva</h3>
          <div class="hltb-times">
            <div>
              <b>{hours(t().main)}</b>
              <span>História</span>
            </div>
            <div>
              <b>{hours(t().extra)}</b>
              <span>História + extras</span>
            </div>
            <div>
              <b>{hours(t().complete)}</b>
              <span>100%</span>
            </div>
          </div>
          <Show when={progress()}>
            {(p) => (
              <div class="hltb-progress">
                <div class="hltb-bar">
                  <div style={{ width: `${p() * 100}%` }} />
                </div>
                <span>
                  {p() >= 1
                    ? "Você já jogou mais que a média para terminar a história"
                    : `Você jogou ${hours((props.playtimeMin ?? 0) / 60)} de ~${hours(t().main)} da história`}
                </span>
              </div>
            )}
          </Show>
          <small class="hltb-credit">Dados: HowLongToBeat</small>
        </div>
      )}
    </Show>
  );
}
