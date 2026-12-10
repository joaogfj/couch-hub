// Informações da loja na tela do jogo: gêneros, controle, modos de jogo,
// avaliações, Steam Deck, idioma e classificação. Só mostra o que existe.
import { For, Show } from "solid-js";
import type { Meta, PlayerMode } from "../api";

// Ícones do Material Design Icons (@mdi/js, Apache 2.0), copiados para não
// depender do pacote.
const I = {
  pad: "M8.75,15.75C6.75,15.75 6,18 4,19C2,19 0.5,16 4.5,7.5H4.75L5.19,6.67C5.19,6.67 8,5 9.33,6.23H14.67C16,5 18.81,6.67 18.81,6.67L19.25,7.5H19.5C23.5,16 22,19 20,19C18,18 17.25,15.75 15.25,15.75H8.75M12,7A1,1 0 0,0 11,8A1,1 0 0,0 12,9A1,1 0 0,0 13,8A1,1 0 0,0 12,7Z", // mdiMicrosoftXboxController
  padOff: "M2,5.27L3.28,4L20,20.72L18.73,22L12.5,15.75H8.75C6.75,15.75 6,18 4,19C2,19 0.5,16.04 4.42,7.69L2,5.27M9.33,6.23H14.67C16,5 18.81,6.67 18.81,6.67L19.25,7.5H19.5C23,15 22.28,18.2 20.69,18.87L7.62,5.8C8.25,5.73 8.87,5.81 9.33,6.23M12,7A1,1 0 0,0 11,8A1,1 0 0,0 12,9A1,1 0 0,0 13,8A1,1 0 0,0 12,7Z", // mdiMicrosoftXboxControllerOff
  account: "M12,4A4,4 0 0,1 16,8A4,4 0 0,1 12,12A4,4 0 0,1 8,8A4,4 0 0,1 12,4M12,14C16.42,14 20,15.79 20,18V20H4V18C4,15.79 7.58,14 12,14Z", // mdiAccount
  group: "M12,5.5A3.5,3.5 0 0,1 15.5,9A3.5,3.5 0 0,1 12,12.5A3.5,3.5 0 0,1 8.5,9A3.5,3.5 0 0,1 12,5.5M5,8C5.56,8 6.08,8.15 6.53,8.42C6.38,9.85 6.8,11.27 7.66,12.38C7.16,13.34 6.16,14 5,14A3,3 0 0,1 2,11A3,3 0 0,1 5,8M19,8A3,3 0 0,1 22,11A3,3 0 0,1 19,14C17.84,14 16.84,13.34 16.34,12.38C17.2,11.27 17.62,9.85 17.47,8.42C17.92,8.15 18.44,8 19,8M5.5,18.25C5.5,16.18 8.41,14.5 12,14.5C15.59,14.5 18.5,16.18 18.5,18.25V20H5.5V18.25M0,20V18.5C0,17.11 1.89,15.94 4.45,15.6C3.86,16.28 3.5,17.22 3.5,18.25V20H0M24,20H20.5V18.25C20.5,17.22 20.14,16.28 19.55,15.6C22.11,15.94 24,17.11 24,18.5V20Z", // mdiAccountGroup
  multiple: "M16 17V19H2V17S2 13 9 13 16 17 16 17M12.5 7.5A3.5 3.5 0 1 0 9 11A3.5 3.5 0 0 0 12.5 7.5M15.94 13A5.32 5.32 0 0 1 18 17V19H22V17S22 13.37 15.94 13M15 4A3.39 3.39 0 0 0 13.07 4.59A5 5 0 0 1 13.07 10.41A3.39 3.39 0 0 0 15 11A3.5 3.5 0 0 0 15 4Z", // mdiAccountMultiple
  sofa: "M12.5 7C12.5 5.89 13.39 5 14.5 5H18C19.1 5 20 5.9 20 7V9.16C18.84 9.57 18 10.67 18 11.97V14H12.5V7M6 11.96V14H11.5V7C11.5 5.89 10.61 5 9.5 5H6C4.9 5 4 5.9 4 7V9.15C5.16 9.56 6 10.67 6 11.96M20.66 10.03C19.68 10.19 19 11.12 19 12.12V15H5V12C5 10.9 4.11 10 3 10S1 10.9 1 12V17C1 18.1 1.9 19 3 19V21H5V19H19V21H21V19C22.1 19 23 18.1 23 17V12C23 10.79 21.91 9.82 20.66 10.03Z", // mdiSofa
  split: "M13,5H21V19H13V5M3,5H11V7H3V5M3,11V9H11V11H3M3,19V17H11V19H3M3,15V13H11V15H3Z", // mdiViewSplitVertical
  swords: "M6.2,2.44L18.1,14.34L20.22,12.22L21.63,13.63L19.16,16.1L22.34,19.28C22.73,19.67 22.73,20.3 22.34,20.69L21.63,21.4C21.24,21.79 20.61,21.79 20.22,21.4L17,18.23L14.56,20.7L13.15,19.29L15.27,17.17L3.37,5.27V2.44H6.2M15.89,10L20.63,5.26V2.44H17.8L13.06,7.18L15.89,10M10.94,15L8.11,12.13L5.9,14.34L3.78,12.22L2.37,13.63L4.84,16.1L1.66,19.29C1.27,19.68 1.27,20.31 1.66,20.7L2.37,21.41C2.76,21.8 3.39,21.8 3.78,21.41L7,18.23L9.44,20.7L10.85,19.29L8.73,17.17L10.94,15Z", // mdiSwordCross
  web: "M16.36,14C16.44,13.34 16.5,12.68 16.5,12C16.5,11.32 16.44,10.66 16.36,10H19.74C19.9,10.64 20,11.31 20,12C20,12.69 19.9,13.36 19.74,14M14.59,19.56C15.19,18.45 15.65,17.25 15.97,16H18.92C17.96,17.65 16.43,18.93 14.59,19.56M14.34,14H9.66C9.56,13.34 9.5,12.68 9.5,12C9.5,11.32 9.56,10.65 9.66,10H14.34C14.43,10.65 14.5,11.32 14.5,12C14.5,12.68 14.43,13.34 14.34,14M12,19.96C11.17,18.76 10.5,17.43 10.09,16H13.91C13.5,17.43 12.83,18.76 12,19.96M8,8H5.08C6.03,6.34 7.57,5.06 9.4,4.44C8.8,5.55 8.35,6.75 8,8M5.08,16H8C8.35,17.25 8.8,18.45 9.4,19.56C7.57,18.93 6.03,17.65 5.08,16M4.26,14C4.1,13.36 4,12.69 4,12C4,11.31 4.1,10.64 4.26,10H7.64C7.56,10.66 7.5,11.32 7.5,12C7.5,12.68 7.56,13.34 7.64,14M12,4.03C12.83,5.23 13.5,6.57 13.91,8H10.09C10.5,6.57 11.17,5.23 12,4.03M18.92,8H15.97C15.65,6.75 15.19,5.55 14.59,4.44C16.43,5.07 17.96,6.34 18.92,8M12,2C6.47,2 2,6.5 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z", // mdiWeb
  lan: "M10,2C8.89,2 8,2.89 8,4V7C8,8.11 8.89,9 10,9H11V11H2V13H6V15H5C3.89,15 3,15.89 3,17V20C3,21.11 3.89,22 5,22H9C10.11,22 11,21.11 11,20V17C11,15.89 10.11,15 9,15H8V13H16V15H15C13.89,15 13,15.89 13,17V20C13,21.11 13.89,22 15,22H19C20.11,22 21,21.11 21,20V17C21,15.89 20.11,15 19,15H18V13H22V11H13V9H14C15.11,9 16,8.11 16,7V4C16,2.89 15.11,2 14,2H10M10,4H14V7H10V4M5,17H9V20H5V17M15,17H19V20H15V17Z", // mdiLan
  handshake: "M11 6H14L17.29 2.7A1 1 0 0 1 18.71 2.7L21.29 5.29A1 1 0 0 1 21.29 6.7L19 9H11V11A1 1 0 0 1 10 12A1 1 0 0 1 9 11V8A2 2 0 0 1 11 6M5 11V15L2.71 17.29A1 1 0 0 0 2.71 18.7L5.29 21.29A1 1 0 0 0 6.71 21.29L11 17H15A1 1 0 0 0 16 16V15H17A1 1 0 0 0 18 14V13H19A1 1 0 0 0 20 12V11H13V12A2 2 0 0 1 11 14H9A2 2 0 0 1 7 12V9Z", // mdiHandshake
  share: "M23 4V16C23 17.11 22.11 18 21 18H15V16H21V4H3V16H9V18H3C1.9 18 1 17.11 1 16V4C1 2.89 1.89 2 3 2H21C22.1 2 23 2.89 23 4M13 13H16L12 9L8 13H11V20H8V22H16V20H13V13Z", // mdiMonitorShare
  thumbUp: "M23,10C23,8.89 22.1,8 21,8H14.68L15.64,3.43C15.66,3.33 15.67,3.22 15.67,3.11C15.67,2.7 15.5,2.32 15.23,2.05L14.17,1L7.59,7.58C7.22,7.95 7,8.45 7,9V19A2,2 0 0,0 9,21H18C18.83,21 19.54,20.5 19.84,19.78L22.86,12.73C22.95,12.5 23,12.26 23,12V10M1,21H5V9H1V21Z", // mdiThumbUp
  thumbsUpDown: "M22.5,10H15.75C15.13,10 14.6,10.38 14.37,10.91L12.11,16.2C12.04,16.37 12,16.56 12,16.75V18A1,1 0 0,0 13,19H18.18L17.5,22.18V22.42C17.5,22.73 17.63,23 17.83,23.22L18.62,24L23.56,19.06C23.83,18.79 24,18.41 24,18V11.5A1.5,1.5 0 0,0 22.5,10M12,6A1,1 0 0,0 11,5H5.82L6.5,1.82V1.59C6.5,1.28 6.37,1 6.17,0.79L5.38,0L0.44,4.94C0.17,5.21 0,5.59 0,6V12.5A1.5,1.5 0 0,0 1.5,14H8.25C8.87,14 9.4,13.62 9.63,13.09L11.89,7.8C11.96,7.63 12,7.44 12,7.25V6Z", // mdiThumbsUpDown
  thumbDown: "M19,15H23V3H19M15,3H6C5.17,3 4.46,3.5 4.16,4.22L1.14,11.27C1.05,11.5 1,11.74 1,12V14A2,2 0 0,0 3,16H9.31L8.36,20.57C8.34,20.67 8.33,20.77 8.33,20.88C8.33,21.3 8.5,21.67 8.77,21.94L9.83,23L16.41,16.41C16.78,16.05 17,15.55 17,15V5C17,3.89 16.1,3 15,3Z", // mdiThumbDown
  verified: "M23,12L20.56,9.22L20.9,5.54L17.29,4.72L15.4,1.54L12,3L8.6,1.54L6.71,4.72L3.1,5.53L3.44,9.21L1,12L3.44,14.78L3.1,18.47L6.71,19.29L8.6,22.47L12,21L15.4,22.46L17.29,19.28L20.9,18.46L20.56,14.78L23,12M10,17L6,13L7.41,11.59L10,14.17L16.59,7.58L18,9L10,17Z", // mdiCheckDecagram
  info: "M13,13H11V7H13M13,17H11V15H13M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z", // mdiAlertCircle
  cancel: "M12 2C17.5 2 22 6.5 22 12S17.5 22 12 22 2 17.5 2 12 6.5 2 12 2M12 4C10.1 4 8.4 4.6 7.1 5.7L18.3 16.9C19.3 15.5 20 13.8 20 12C20 7.6 16.4 4 12 4M16.9 18.3L5.7 7.1C4.6 8.4 4 10.1 4 12C4 16.4 7.6 20 12 20C13.9 20 15.6 19.4 16.9 18.3Z", // mdiCancel
  translate: "M12.87,15.07L10.33,12.56L10.36,12.53C12.1,10.59 13.34,8.36 14.07,6H17V4H10V2H8V4H1V6H12.17C11.5,7.92 10.44,9.75 9,11.35C8.07,10.32 7.3,9.19 6.69,8H4.69C5.42,9.63 6.42,11.17 7.67,12.56L2.58,17.58L4,19L9,14L12.11,17.11L12.87,15.07M18.5,10H16.5L12,22H14L15.12,19H19.87L21,22H23L18.5,10M15.88,17L17.5,12.67L19.12,17H15.88Z", // mdiTranslate
};

export function Icon(props: { path: string; class?: string }) {
  return (
    <svg class={`icon ${props.class ?? ""}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={props.path} fill="currentColor" />
    </svg>
  );
}

/** Modos que pedem só uma TV e vários controles ganham destaque. */
const COUCH: PlayerMode[] = ["local-coop", "split-screen", "local-pvp"];

const PLAYER: Record<PlayerMode, [string, string]> = {
  single: ["Um jogador", I.account],
  "local-coop": ["Co-op local", I.sofa],
  "split-screen": ["Tela dividida", I.split],
  "local-pvp": ["Versus local", I.swords],
  "online-coop": ["Co-op on-line", I.web],
  "online-pvp": ["Versus on-line", I.swords],
  lan: ["Rede local (LAN)", I.lan],
  mmo: ["Multijogador massivo", I.group],
  coop: ["Cooperativo", I.handshake],
  multi: ["Multijogador", I.multiple],
  "remote-play-together": ["Remote Play Together", I.share],
};

const CONTROLLER = {
  full: { icon: I.pad, title: "Suporte total a controle", sub: "Dá para jogar do sofá", tone: "ok" },
  partial: { icon: I.pad, title: "Suporte parcial a controle", sub: "Algumas partes pedem mouse e teclado", tone: "warn" },
  none: { icon: I.padOff, title: "Sem suporte a controle", sub: "Provavelmente precisa de mouse e teclado", tone: "bad" },
} as const;

const DECK = {
  verified: { icon: I.verified, title: "Verificado no Steam Deck", sub: "Funciona bem só com controle", tone: "ok" },
  playable: { icon: I.info, title: "Jogável no Steam Deck", sub: "Pode pedir ajustes de controle", tone: "warn" },
  unsupported: { icon: I.cancel, title: "Não suportado no Steam Deck", sub: "Sem garantia de bom uso com controle", tone: "" },
} as const;

const count = (n: number) => new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(n);

function reviewIcon(pct: number) {
  return pct >= 70 ? I.thumbUp : pct >= 40 ? I.thumbsUpDown : I.thumbDown;
}

function ptbrText(l: NonNullable<Meta["ptbr"]>) {
  const parts = [l.interface && "interface", l.subtitles && "legendas", l.audio && "áudio"].filter(Boolean) as string[];
  if (!parts.length) return null;
  const title = l.audio ? "Dublado em português" : l.subtitles ? "Legendado em português" : "Interface em português";
  return { title, sub: parts.join(" · ").replace(/^./, (c) => c.toUpperCase()) };
}

/** Linha de gêneros (chips) logo abaixo do título. */
export function GenreTags(props: { meta?: Meta }) {
  return (
    <Show when={props.meta?.genres?.length}>
      <div class="genre-tags">
        <For each={props.meta!.genres}>{(g) => <span class="genre-tag">{g}</span>}</For>
      </div>
    </Show>
  );
}

/** Grade de informações da loja na tela do jogo. */
export default function GameFacts(props: { meta?: Meta }) {
  const m = () => props.meta;
  const pad = () => (m()?.controller ? CONTROLLER[m()!.controller!] : undefined);
  const deck = () => (m()?.deck ? DECK[m()!.deck!] : undefined);
  const pt = () => m()?.ptbr;
  const ptInfo = () => (pt() ? ptbrText(pt()!) : null);

  return (
    <Show when={m() && (m()!.players?.length || pad() || m()!.reviews || deck() || pt() || m()!.ageRating)}>
      <div class="facts">
        <Show when={m()!.players?.length}>
          <div class="players">
            <For each={m()!.players}>
              {(p) => (
                <span class="player-mode" classList={{ couch: COUCH.includes(p) }}>
                  <Icon path={PLAYER[p]?.[1] ?? I.multiple} />
                  {PLAYER[p]?.[0] ?? p}
                </span>
              )}
            </For>
          </div>
        </Show>

        <div class="fact-grid">
          <Show when={pad()}>
            {(c) => (
              <div class={`fact ${c().tone}`}>
                <Icon path={c().icon} />
                <div>
                  <b>{c().title}</b>
                  <span>{m()!.playstation && m()!.controller === "full" ? "Também com DualShock/DualSense" : c().sub}</span>
                </div>
              </div>
            )}
          </Show>
          <Show when={m()!.reviews}>
            {(r) => (
              <div class={`fact ${r().percent >= 70 ? "ok" : r().percent < 40 ? "bad" : ""}`}>
                <Icon path={reviewIcon(r().percent)} />
                <div>
                  <b>{r().label}</b>
                  <span>
                    {r().percent}% positivas · {count(r().count)} análises
                  </span>
                </div>
              </div>
            )}
          </Show>
          <Show when={deck()}>
            {(d) => (
              <div class={`fact ${d().tone}`}>
                <Icon path={d().icon} />
                <div>
                  <b>{d().title}</b>
                  <span>{d().sub}</span>
                </div>
              </div>
            )}
          </Show>
          <Show when={pt()}>
            <div class={`fact ${ptInfo() ? "" : "warn"}`}>
              <Icon path={I.translate} />
              <div>
                <b>{ptInfo()?.title ?? "Sem português"}</b>
                <span>{ptInfo()?.sub ?? "Interface, legendas e áudio em outros idiomas"}</span>
              </div>
            </div>
          </Show>
          <Show when={m()!.ageRating}>
            {(a) => (
              <div class="fact">
                <span class={`age-badge age-${a().toLowerCase()}`}>{a()}</span>
                <div>
                  <b>{a() === "L" ? "Livre para todos os públicos" : `Não recomendado para menores de ${a()} anos`}</b>
                  <Show when={m()!.ageDescriptors?.length}>
                    <span>{m()!.ageDescriptors!.join(" · ")}</span>
                  </Show>
                </div>
              </div>
            )}
          </Show>
        </div>
      </div>
    </Show>
  );
}

/** Versão compacta para a linha de informações do destaque da Home. */
export function HeroFacts(props: { meta?: Meta }) {
  const pad = () => props.meta?.controller;
  return (
    <>
      <Show when={props.meta?.genres?.length}>
        <span class="feat-item">{props.meta!.genres!.slice(0, 2).join(" · ")}</span>
      </Show>
      <Show when={pad() === "full" || pad() === "none"}>
        <span class={`hero-pad ${pad()}`} title={CONTROLLER[pad()!].title}>
          <Icon path={pad() === "full" ? I.pad : I.padOff} />
          <Show when={pad() === "none"}>Sem controle</Show>
        </span>
      </Show>
    </>
  );
}
