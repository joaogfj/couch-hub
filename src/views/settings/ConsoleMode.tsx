import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { api, type AppInfo, type ConsoleUsage, type KillEntry, type LaunchEntry } from "../../api";
import { settings, toast, updateSettings as update } from "../../store";
import { enterConsole } from "../../console";
import { focusEl, focusFirst, onAction } from "../../input";
import { Glyph } from "../../ui";

type ListName = "kill" | "enter" | "exit";
type Editing = { list: ListName; index: number; field: "label" | "args" };

const LAUNCH_KEY = { enter: "launchOnEnter", exit: "launchOnExit" } as const;

function memory(mb: number) {
  return mb >= 1024 ? `${(mb / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB` : `${mb} MB`;
}

/** "a", "a e b", "a, b e c" (no máximo 4 nomes). */
function names(list: string[]) {
  const shown = list.length > 4 ? [...list.slice(0, 3), `mais ${list.length - 3}`] : list;
  return shown.length <= 1 ? shown.join("") : `${shown.slice(0, -1).join(", ")} e ${shown[shown.length - 1]}`;
}

/** Identidade da lista para a medição de memória (ligar/desligar ou renomear não muda). */
const listKey = (list: KillEntry[]) => list.map((k) => `${k.process}|${k.exe ?? ""}`).join("\n");

const sameExe =(a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export default function ConsoleMode() {
  const s = () => settings()!;
  const [usage, setUsage] = createSignal<(ConsoleUsage & { list: KillEntry[] }) | null>(null);
  const [adding, setAdding] = createSignal<ListName | null>(null);
  const [editing, setEditing] = createSignal<Editing | null>(null);

  // ---------- Memória dos apps da lista (atualiza a cada 5 s) ----------

  let usageBusy = false;
  let usageAgain = false;
  const loadUsage = async () => {
    if (document.hidden || !settings()) return;
    if (usageBusy) return void (usageAgain = true);
    usageBusy = true;
    const list = s().killList;
    try {
      setUsage({ list, ...(await api.consoleUsage(list)) });
    } catch {
      /* segue sem os números */
    } finally {
      usageBusy = false;
      if (usageAgain) {
        usageAgain = false;
        loadUsage();
      }
    }
  };
  createEffect(on(() => listKey(s().killList), () => loadUsage()));
  const timer = setInterval(loadUsage, 5000);
  onCleanup(() => clearInterval(timer));

  /** Números da lista atual (os de antes de remover/adicionar já não batem com os índices). */
  const fresh = () => {
    const u = usage();
    return u && listKey(u.list) === listKey(s().killList) ? u : null;
  };
  /** MB do app; null = não aberto; undefined = ainda medindo. */
  const ramOf = (i: number) => {
    const u = fresh();
    return u ? (u.entries[i] ?? null) : undefined;
  };
  const preview = () => {
    const u = fresh();
    if (!u) return null;
    let mb = 0;
    const apps: string[] = [];
    s().killList.forEach((k, i) => {
      const m = u.entries[i];
      if (k.enabled && m != null) {
        mb += m;
        apps.push(k.label);
      }
    });
    if (s().shutdownWsl && u.wslMb != null) {
      mb += u.wslMb;
      apps.push("WSL");
    }
    return { mb, apps };
  };

  // ---------- Lista de fechar ----------

  const setKill = (list: KillEntry[]) => update({ killList: list });
  const patchKill = (i: number, patch: Partial<KillEntry>) =>
    setKill(s().killList.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  const removeKill = (i: number) => {
    setKill(s().killList.filter((_, j) => j !== i));
    refocus(`kill-${Math.max(0, i - 1)}`, ".cm-add-kill");
  };

  const restoreDefaults = async () => {
    const defaults = await api.consoleDefaults();
    const custom = s().killList.filter((k) => k.custom);
    setKill([...defaults, ...custom.filter((c) => !defaults.some((d) => d.process.toLowerCase() === c.process.toLowerCase()))]);
    toast("Lista padrão restaurada. Os apps que você adicionou continuam lá.");
  };

  // ---------- Listas de abrir ----------

  const launchList = (l: "enter" | "exit") => s()[LAUNCH_KEY[l]] ?? [];
  const setLaunch = (l: "enter" | "exit", list: LaunchEntry[]) => update({ [LAUNCH_KEY[l]]: list });
  const patchLaunch = (l: "enter" | "exit", i: number, patch: Partial<LaunchEntry>) =>
    setLaunch(l, launchList(l).map((e, j) => (j === i ? { ...e, ...patch } : e)));
  const removeLaunch = (l: "enter" | "exit", i: number) => {
    setLaunch(l, launchList(l).filter((_, j) => j !== i));
    refocus(`${l}-${Math.max(0, i - 1)}`, `.cm-add-${l}`);
  };

  // ---------- Adicionar (pelo modal) ----------

  const add = (app: AppInfo) => {
    const list = adding();
    setAdding(null);
    if (list === "kill") {
      const cur = s().killList;
      // Já na lista (mesmo .exe, ou entrada padrão só pelo nome): só liga.
      const i = cur.findIndex((k) =>
        k.exe ? sameExe(k.exe, app.exe) : k.process.toLowerCase() === app.process.toLowerCase(),
      );
      if (i >= 0) {
        patchKill(i, { enabled: true });
        toast(`${cur[i].label} já estava na lista e foi ligado.`);
        refocus(`kill-${i}`);
        return;
      }
      setKill([...cur, { process: app.process, label: app.label, enabled: true, exe: app.exe, custom: true, reopen: true }]);
      refocus(`kill-${cur.length}`);
    } else if (list) {
      const cur = launchList(list);
      if (!app.exe) return;
      setLaunch(list, [...cur, { label: app.label, path: app.exe, args: "", enabled: true, closeOnExit: list === "enter" }]);
      refocus(`${list}-${cur.length}`);
    }
  };

  // ---------- Renomear / argumentos ----------

  const startEdit = (e: Editing) => {
    setEditing(e);
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLInputElement>(".cm-edit input");
      input?.focus();
      input?.select();
    });
  };
  const commit = (value: string) => {
    const e = editing();
    if (!e) return;
    setEditing(null);
    const v = value.trim();
    if (e.list === "kill") {
      if (v) patchKill(e.index, { label: v });
    } else if (e.field === "args") {
      patchLaunch(e.list, e.index, { args: v });
    } else if (v) {
      patchLaunch(e.list, e.index, { label: v });
    }
    refocus(`${e.list}-${e.index}`);
  };
  const cancel = () => {
    const e = editing();
    setEditing(null);
    if (e) refocus(`${e.list}-${e.index}`);
  };
  // Controle: A confirma, B cancela (o teclado usa Enter/Esc no próprio campo).
  onCleanup(
    onAction((a) => {
      if (!editing()) return false;
      const input = document.querySelector<HTMLInputElement>(".cm-edit input");
      if (a === "accept") return commit(input?.value ?? ""), true;
      if (a === "back") return cancel(), true;
      return false;
    }),
  );

  /** Depois de mexer na lista, devolve o foco à linha certa (o DOM é recriado). */
  function refocus(key: string, fallback?: string) {
    requestAnimationFrame(() => {
      const el =
        document.querySelector<HTMLElement>(`[data-cm-key="${key}"]`) ??
        (fallback ? document.querySelector<HTMLElement>(fallback) : null);
      if (el) focusEl(el);
    });
  }

  const isEditing = (list: ListName, i: number) => editing()?.list === list && editing()?.index === i;

  const EditField = (props: { value: string; placeholder: string }) => (
    <div class="cm-edit">
      <input
        value={props.value}
        placeholder={props.placeholder}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(e.currentTarget.value);
        }}
        onBlur={(e) => editing() && commit(e.currentTarget.value)}
      />
      <span class="cm-edit-hint">
        <Glyph b="A" /> Salvar <Glyph b="B" /> Cancelar
      </span>
    </div>
  );

  const LaunchSection = (props: { list: "enter" | "exit"; title: string; help: string }) => (
    <>
      <h3 class="cm-sub">{props.title}</h3>
      <p class="help">{props.help}</p>
      <Show when={launchList(props.list).length}>
        <div class="cm-list" style={{ "--cols": props.list === "enter" ? 4 : 3 }}>
          <For each={launchList(props.list)}>
            {(e, i) => (
              <div class="cm-row" classList={{ off: !e.enabled }}>
                <Show
                  when={!isEditing(props.list, i())}
                  fallback={
                    <EditField
                      value={editing()?.field === "args" ? e.args : e.label}
                      placeholder={editing()?.field === "args" ? "Argumentos (ex.: --minimized)" : "Nome"}
                    />
                  }
                >
                  <button
                    class="toggle cm-main"
                    classList={{ on: e.enabled }}
                    data-nav
                    data-cm-key={`${props.list}-${i()}`}
                    onClick={() => patchLaunch(props.list, i(), { enabled: !e.enabled })}
                  >
                    <span class="switch" />
                    <span class="cm-name">
                      <b>{e.label}</b>
                      <small>
                        {e.path}
                        {e.args ? ` ${e.args}` : ""}
                      </small>
                    </span>
                  </button>
                  <Show when={props.list === "enter"}>
                    <button
                      class="cm-act"
                      classList={{ on: e.closeOnExit }}
                      data-nav
                      onClick={() => patchLaunch("enter", i(), { closeOnExit: !e.closeOnExit })}
                    >
                      {e.closeOnExit ? "Fecha ao sair" : "Fica aberto"}
                    </button>
                  </Show>
                  <button class="cm-act" data-nav onClick={() => startEdit({ list: props.list, index: i(), field: "label" })}>
                    Renomear
                  </button>
                  <button class="cm-act" data-nav onClick={() => startEdit({ list: props.list, index: i(), field: "args" })}>
                    Argumentos
                  </button>
                  <button class="cm-act danger" data-nav onClick={() => removeLaunch(props.list, i())}>
                    Remover
                  </button>
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>
      <div class="actions">
        <button class={`btn cm-add-${props.list}`} data-nav onClick={() => setAdding(props.list)}>
          Adicionar programa
        </button>
      </div>
    </>
  );

  const Opt = (props: { on: boolean; onToggle: () => void; children: string }) => (
    <button class="toggle" classList={{ on: props.on }} data-nav onClick={props.onToggle}>
      <span class="switch" /> {props.children}
    </button>
  );

  return (
    <section data-row class="cm">
      <h2>Modo console</h2>
      <p class="help">
        Ao entrar no modo console, a Couch Hub vai para tela cheia e fecha os apps ligados abaixo para liberar RAM e CPU
        para o jogo. Steam, Sunshine e o Windows nunca são fechados.
      </p>

      <Show when={preview()}>
        {(p) => (
          <div class="cm-preview" classList={{ empty: !p().apps.length }}>
            {p().apps.length
              ? `Agora isso liberaria cerca de ${memory(p().mb)} (${names(p().apps)}).`
              : "Nenhum app da lista está aberto agora."}
          </div>
        )}
      </Show>

      <h3 class="cm-sub">Fechar ao entrar</h3>
      <div class="cm-list" style={{ "--cols": s().reopenOnExit ? 3 : 2 }}>
        <For each={s().killList}>
          {(k, i) => (
            <div class="cm-row" classList={{ off: !k.enabled }}>
              <Show when={!isEditing("kill", i())} fallback={<EditField value={k.label} placeholder="Nome" />}>
                <button
                  class="toggle cm-main"
                  classList={{ on: k.enabled }}
                  data-nav
                  data-cm-key={`kill-${i()}`}
                  onClick={() => patchKill(i(), { enabled: !k.enabled })}
                >
                  <span class="switch" />
                  <span class="cm-name">
                    <b>{k.label}</b>
                    <small>{k.exe || `${k.process}.exe`}</small>
                  </span>
                  <Show when={ramOf(i()) !== undefined} fallback={<span class="cm-ram" />}>
                    <Show when={ramOf(i()) != null} fallback={<span class="cm-ram">não aberto</span>}>
                      <span class="cm-ram running">{memory(ramOf(i())!)}</span>
                    </Show>
                  </Show>
                </button>
                <Show when={s().reopenOnExit}>
                  <button
                    class="cm-act"
                    classList={{ on: k.reopen !== false }}
                    data-nav
                    onClick={() => patchKill(i(), { reopen: k.reopen === false })}
                  >
                    {k.reopen === false ? "Não reabre" : "Reabre ao sair"}
                  </button>
                </Show>
                <button class="cm-act" data-nav onClick={() => startEdit({ list: "kill", index: i(), field: "label" })}>
                  Renomear
                </button>
                <Show when={k.custom} fallback={<span class="cm-act-gap" />}>
                  <button class="cm-act danger" data-nav onClick={() => removeKill(i())}>
                    Remover
                  </button>
                </Show>
              </Show>
            </div>
          )}
        </For>
      </div>
      <div class="actions">
        <button class="btn cm-add-kill" data-nav onClick={() => setAdding("kill")}>
          Adicionar app
        </button>
        <button class="btn" data-nav onClick={restoreDefaults}>
          Restaurar padrões
        </button>
      </div>

      <LaunchSection
        list="enter"
        title="Abrir ao entrar"
        help="Programas abertos quando o modo console liga: remapeador de controle, gravador, overlay…"
      />
      <LaunchSection
        list="exit"
        title="Abrir ao sair"
        help="Programas abertos quando o modo console termina (além dos que forem reabertos)."
      />

      <h3 class="cm-sub">Opções</h3>
      <div class="toggles">
        <Opt on={s().shutdownWsl} onToggle={() => update({ shutdownWsl: !s().shutdownWsl })}>
          Desligar o WSL (e o Docker que roda nele)
        </Opt>
        <Opt on={s().highPerformancePower} onToggle={() => update({ highPerformancePower: !s().highPerformancePower })}>
          Plano de energia em alto desempenho
        </Opt>
        <Opt on={s().consoleOnStartup} onToggle={() => update({ consoleOnStartup: !s().consoleOnStartup })}>
          Sempre abrir em tela cheia no modo console
        </Opt>
        <Opt on={s().reopenOnExit} onToggle={() => update({ reopenOnExit: !s().reopenOnExit })}>
          Reabrir o que estava aberto ao sair do modo console
        </Opt>
        <Opt on={s().muteNotifications} onToggle={() => update({ muteNotifications: !s().muteNotifications })}>
          Silenciar notificações do Windows (Foco)
        </Opt>
      </div>
      <button class="btn primary" data-nav onClick={enterConsole}>
        Ativar modo console agora
      </button>

      <Show when={adding()}>
        {(list) => <AddAppModal list={list()} onPick={add} onClose={() => setAdding(null)} />}
      </Show>
    </section>
  );
}

// ---------- Modal "Adicionar app" ----------

const TITLES: Record<ListName, string> = {
  kill: "Fechar ao entrar no modo console",
  enter: "Abrir ao entrar no modo console",
  exit: "Abrir ao sair do modo console",
};

function AddAppModal(props: { list: ListName; onPick: (a: AppInfo) => void; onClose: () => void }) {
  const [apps, setApps] = createSignal<AppInfo[] | null>(null);
  const [browsing, setBrowsing] = createSignal(false);
  const lastFocus = document.activeElement as HTMLElement | null;

  const close = () => {
    props.onClose();
    if (lastFocus?.isConnected) focusEl(lastFocus);
  };
  const pick = (a: AppInfo) => props.onPick(a); // o pai fecha e foca a linha nova

  // Esconde o que já está na lista (o mesmo .exe, ou um padrão com o mesmo nome).
  const visible = () => {
    const s = settings()!;
    const list = apps() ?? [];
    if (props.list === "kill") {
      return list.filter(
        (a) => !s.killList.some((k) => (k.exe ? sameExe(k.exe, a.exe) : k.process.toLowerCase() === a.process.toLowerCase())),
      );
    }
    const cur = props.list === "enter" ? s.launchOnEnter : s.launchOnExit;
    return list.filter((a) => !(cur ?? []).some((e) => sameExe(e.path, a.exe)));
  };

  onMount(async () => {
    requestAnimationFrame(() => focusFirst(".cm-modal [data-nav]"));
    try {
      setApps(await api.consoleRunningApps());
    } catch (e) {
      setApps([]);
      toast(String(e));
    }
  });

  const browse = async () => {
    if (browsing()) return;
    setBrowsing(true);
    try {
      const a = await api.consolePickFile(props.list !== "kill");
      if (a) pick(a);
    } catch (e) {
      toast(String(e), 6000);
    } finally {
      setBrowsing(false);
    }
  };

  onCleanup(
    onAction((a) => {
      if (a === "back") return close(), true;
      // Nada vaza para a tela de trás (abas, menu…); setas e A seguem para a navegação.
      return a !== "up" && a !== "down" && a !== "left" && a !== "right" && a !== "accept";
    }),
  );

  return (
    <Portal>
      <div class="menu-backdrop" onClick={(e) => e.target === e.currentTarget && close()}>
        <div class="menu cm-modal" data-nav-scope>
          <h2>{TITLES[props.list]}</h2>
          <button class="menu-item" data-nav onClick={browse} disabled={browsing()}>
            Procurar executável…
          </button>
          <p class="cm-modal-label">
            {props.list === "kill" ? "Abertos agora (os que mais gastam memória primeiro)" : "Abertos agora"}
          </p>
          <div class="cm-modal-list" data-scroll-y>
            <Show when={apps()} fallback={<p class="help">Lendo os apps abertos…</p>}>
              <Show when={visible().length} fallback={<p class="help">Nenhum outro app aberto agora.</p>}>
                <For each={visible()}>
                  {(a) => (
                    <button class="menu-item cm-app" data-nav onClick={() => pick(a)}>
                      <span class="cm-name">
                        <b>{a.label}</b>
                        <small>{a.exe ?? `${a.process}.exe`}</small>
                      </span>
                      <span class="cm-ram running">{memory(a.memoryMb)}</span>
                    </button>
                  )}
                </For>
              </Show>
            </Show>
          </div>
          <button class="menu-item" data-nav onClick={close}>
            <Glyph b="B" /> Voltar
          </button>
        </div>
      </div>
    </Portal>
  );
}
