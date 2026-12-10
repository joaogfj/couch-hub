// Novidades do jogo (anúncios oficiais da Steam): fileira de cartões e leitor
// em tela cheia. O texto chega em blocos simples, renderizados como texto.
import { createResource, createSignal, For, onCleanup, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { api, type NewsPost } from "../api";
import { Glyph } from "../ui";
import { focusEl, onAction } from "../input";

const date = (ts: number) =>
  new Date(ts * 1000).toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" });

/** `art`: arte do jogo, no lugar da imagem dos posts que não têm uma (os cartões ficam do mesmo tamanho). */
export default function GameNews(props: { appId?: number; lastPlayed?: number; art?: string }) {
  const [posts] = createResource(
    () => props.appId,
    (id) => api.gameNews(id).catch(() => [] as NewsPost[]),
  );
  const [open, setOpen] = createSignal<number | null>(null);
  // Sem registro de quando jogou, nada é "novo" (evita marcar tudo).
  const isNew = (p: NewsPost) => !!props.lastPlayed && p.date > props.lastPlayed;

  return (
    <Show when={posts()?.length}>
      <section class="row" data-row>
        <h2>Novidades</h2>
        <div class="row-track news" data-scroll-x data-nav-group="news">
          <For each={posts()}>
            {(p, i) => (
              <button class="news-card" data-nav onClick={() => setOpen(i())}>
                <span class="news-img" classList={{ placeholder: !p.image }} style={{ "--art": props.art ? `url("${props.art}")` : "none" }}>
                  <Show when={p.image}>
                    <img src={p.image!} alt="" loading="lazy" onError={(e) => e.currentTarget.remove()} />
                  </Show>
                </span>
                <span class="news-text">
                  <span class="news-date">
                    {date(p.date)}
                    <Show when={isNew(p)}>
                      <span class="news-new">Novo</span>
                    </Show>
                  </span>
                  <b>{p.title}</b>
                  <small>{p.excerpt}</small>
                </span>
              </button>
            )}
          </For>
        </div>
      </section>
      <Show when={open() !== null && posts()![open()!]}>
        {(post) => (
          <NewsReader
            post={post()}
            isNew={isNew(post())}
            onClose={() => {
              const i = open()!;
              setOpen(null);
              // Volta o foco para o cartão que estava aberto.
              requestAnimationFrame(() => {
                const el = document.querySelectorAll<HTMLElement>(".news [data-nav]")[i];
                if (el) focusEl(el);
              });
            }}
          />
        )}
      </Show>
    </Show>
  );
}

/** Leitor: setas/analógico esquerdo rolam aos poucos, LB/RB uma página, analógico direito rola livre. */
function NewsReader(props: { post: NewsPost; isNew: boolean; onClose: () => void }) {
  let body!: HTMLDivElement;
  const scroll = (dy: number) => body.scrollBy({ top: dy, behavior: "smooth" });

  onCleanup(
    onAction((a) => {
      if (a === "up") scroll(-160);
      else if (a === "down") scroll(160);
      else if (a === "lb") scroll(-body.clientHeight * 0.85);
      else if (a === "rb") scroll(body.clientHeight * 0.85);
      else if (a === "back") props.onClose();
      return true; // nada vaza para a tela de trás
    }),
  );

  // O analógico direito não vira ação no input.ts: lê direto enquanto o leitor está aberto.
  let raf = requestAnimationFrame(function tick() {
    for (const p of navigator.getGamepads?.() ?? []) {
      const y = p?.axes[3] ?? 0;
      if (Math.abs(y) > 0.2) body.scrollTop += y * 22;
    }
    raf = requestAnimationFrame(tick);
  });
  onCleanup(() => cancelAnimationFrame(raf));

  return (
    <Portal>
      <div class="news-reader" data-nav-scope>
        <article class="news-sheet">
          <div class="news-scroll" ref={body} data-scroll-y>
            <div class="news-date">
              {date(props.post.date)}
              <Show when={props.isNew}>
                <span class="news-new">Novo</span>
              </Show>
            </div>
            <h1>{props.post.title}</h1>
            <For each={props.post.blocks}>
              {(b) =>
                b.kind === "heading" ? (
                  <h3>{b.text}</h3>
                ) : b.kind === "item" ? (
                  <p class="news-item">{b.text}</p>
                ) : b.kind === "image" ? (
                  <img src={b.src} alt="" loading="lazy" onError={(e) => e.currentTarget.remove()} />
                ) : (
                  <p>{b.text}</p>
                )
              }
            </For>
          </div>
          <div class="news-foot">
            <span class="hint">
              <Glyph b="LB" /> <Glyph b="RB" /> Página
            </span>
            <button class="hint" onClick={props.onClose}>
              <Glyph b="B" /> Fechar
            </button>
          </div>
        </article>
      </div>
    </Portal>
  );
}
