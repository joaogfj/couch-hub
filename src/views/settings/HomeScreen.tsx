// Tela inicial: limite de jogos por fileira e ordem de cada fileira.
import { settings, updateSettings as update } from "../../store";
import { sortLabel } from "../Library";
import { INSTALLED_SORTS, LIBRARY_SORTS } from "../Home";
import { Glyph } from "../../ui";
import { Option, Segmented } from "./controls";

// 0 = sem limite.
const LIMITS = [8, 12, 16, 24, 0].map((n) => ({ value: n, label: n ? String(n) : "Todos" }));

export default function HomeScreen() {
  const s = () => settings()!;
  return (
    <section data-row>
      <h2>Tela inicial</h2>
      <p class="help">
        Na tela inicial, aperte <Glyph b="Y" /> com o foco numa fileira para trocar a ordem dela. "Continue jogando" fica sempre
        pelos jogados mais recentemente.
      </p>
      <Option label="Jogos por fileira" hint="Depois deles vem o “Ver todos”">
        <Segmented id="home-limit" value={s().homeRowLimit} options={LIMITS} onChange={(v) => update({ homeRowLimit: v })} />
      </Option>
      <Option label="Ordem de “Instalados”">
        <Segmented
          id="home-installed-sort"
          value={s().homeInstalledSort}
          options={INSTALLED_SORTS.map((v) => ({ value: v, label: sortLabel(v) }))}
          onChange={(v) => update({ homeInstalledSort: v })}
        />
      </Option>
      <Option label="Ordem de “Na sua biblioteca”">
        <Segmented
          id="home-library-sort"
          value={s().homeLibrarySort}
          options={LIBRARY_SORTS.map((v) => ({ value: v, label: sortLabel(v) }))}
          onChange={(v) => update({ homeLibrarySort: v })}
        />
      </Option>
    </section>
  );
}
