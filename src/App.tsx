import { createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { api, on } from "./api";
import { onAction, focusFirst, focusEl } from "./input";
import { enterConsole, leaveConsole } from "./console";
import {
  loadLibrary, pop, refresh, setStatus, stack, status, switchTab, TABS, toast, view, wireEvents, runningId, gameById, profile } from "./store";
import { Backdrop, Clock, Glyph, Hints, Toasts } from "./ui";
import Home from "./views/Home";
import Library from "./views/Library";
import Details from "./views/Details";
import Settings from "./views/Settings";

const TAB_LABEL = { home: "Início", library: "Biblioteca", settings: "Ajustes" } as const;

export default function App() {
  const [menu, setMenu] = createSignal(false);
  let lastFocus: HTMLElement | null = null;

  const openMenu = () => {
    lastFocus = document.activeElement as HTMLElement;
    setMenu(true);
    requestAnimationFrame(() => focusFirst(".menu [data-nav]"));
  };
  const closeMenu = () => {
    setMenu(false);
    if (lastFocus?.isConnected && lastFocus !== document.body) focusEl(lastFocus);
    else requestAnimationFrame(() => focusFirst(".stage [data-nav]"));
  };

  onMount(async () => {
    wireEvents();
    on("request-console", () => enterConsole());
    const st = await api.status();
    setStatus(st);
    await api.ready();
    loadLibrary();
    if (st.launchedWithConsole) enterConsole();
  });

  onCleanup(
    onAction((a) => {
      const modal = document.querySelector(".trailer, .lightbox");
      if (a === "back") {
        if (modal) {
          (modal.querySelector(".trailer-close") as HTMLElement)?.click();
          return true;
        }
        if (menu()) return closeMenu(), true;
        if (document.activeElement?.tagName === "INPUT") {
          (document.activeElement as HTMLElement).blur();
          focusFirst(".settings .btn, .settings .toggle");
          return true;
        }
        if (!pop()) {
          if (view().name !== "home") switchTab("home");
          else openMenu();
        }
        return true;
      }
      if (modal || menu()) return false;
      if (a === "menu") return openMenu(), true;
      if (a === "lb" || a === "rb") {
        const cur = view().name;
        const i = TABS.indexOf(cur as (typeof TABS)[number]);
        const next = TABS[(Math.max(i, 0) + (a === "rb" ? 1 : TABS.length - 1)) % TABS.length];
        switchTab(next);
        return true;
      }
      if (a === "view") {
        api.toggleFullscreen();
        return true;
      }
    }),
  );

  const hints = () => {
    const v = view().name;
    if (menu()) return [["A", "Escolher"], ["B", "Fechar"]] as const;
    if (v === "details") return [["A", "Confirmar"], ["B", "Voltar"], ["☰", "Menu"]] as const;
    if (v === "library") return [["A", "Abrir"], ["Y", "Ordenar"], ["LB", ""], ["RB", "Abas"], ["☰", "Menu"]] as const;
    return [["A", "Abrir"], ["LB", ""], ["RB", "Abas"], ["☰", "Menu"]] as const;
  };

  const running = () => {
    const id = runningId();
    return id ? gameById(id) : undefined;
  };

  return (
    <div class="app" data-view={view().name} classList={{ "console-on": !!status()?.consoleActive }}>
      <Backdrop />
      <header class="topbar">
        <nav class="tabs">
          <For each={TABS}>
            {(t) => (
              <button
                class="tab"
                classList={{ active: stack()[0].name === t }}
                onClick={() => switchTab(t)}
              >
                {TAB_LABEL[t]}
              </button>
            )}
          </For>
        </nav>
        <div class="topbar-right">
          <Show when={running()}>{(g) => <span class="status-chip live">● {g().title}</span>}</Show>
          <Show when={status()?.consoleActive}>
            <span class="status-chip">Modo console</span>
          </Show>
          <Clock />
          <Show when={profile()?.name}>
            <div class="me">
              <Show when={profile()?.avatar} fallback={<div class="avatar empty" />}>
                {(src) => <img class="avatar" src={src()} alt="" />}
              </Show>
              <span>{profile()!.name}</span>
            </div>
          </Show>
        </div>
      </header>

      <main class="stage">
        <Switch>
          <Match when={view().name === "home"}><Home /></Match>
          <Match when={view().name === "library"}><Library /></Match>
          <Match when={view().name === "settings"}><Settings /></Match>
          <Match when={view().name === "details" && view()} keyed>
            {(v) => <Details id={(v as { id: string }).id} />}
          </Match>
        </Switch>
      </main>

      <footer class="footer">
        <Hints items={hints() as never} />
      </footer>

      <Show when={menu()}>
        <div class="menu-backdrop">
          <div class="menu" data-nav-scope>
            <h2>Couch Hub</h2>
            <Show
              when={status()?.consoleActive}
              fallback={
                <button class="menu-item" data-nav onClick={() => { closeMenu(); enterConsole(); }}>
                  Ativar modo console
                </button>
              }
            >
              <button class="menu-item" data-nav onClick={() => { closeMenu(); leaveConsole(false); }}>
                Desligar modo console
              </button>
            </Show>
            <button class="menu-item" data-nav onClick={() => { closeMenu(); refresh(true).then(() => toast("Biblioteca atualizada")); }}>
              Atualizar biblioteca
            </button>
            <button class="menu-item" data-nav onClick={() => { closeMenu(); api.toggleFullscreen(); }}>
              Tela cheia / janela
            </button>
            <button class="menu-item danger" data-nav onClick={() => leaveConsole(true)}>
              Sair para o desktop
            </button>
            <button class="menu-item" data-nav onClick={closeMenu}>
              <Glyph b="B" /> Voltar
            </button>
          </div>
        </div>
      </Show>
      <Toasts />
    </div>
  );
}

