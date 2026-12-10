<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="96" alt="" />

# Couch Hub

**Seus jogos da Steam, Epic e GOG numa tela só, feita para jogar no sofá com controle.**

Uma "dashboard de console" para o PC com Windows ligado na TV (ou transmitindo pelo Moonlight).
Grátis, código aberto, sem conta e sem servidor próprio.

[**⬇ Baixar para Windows**](https://github.com/joaogfj/couch-hub/releases/latest) ·
[Recursos](#recursos) · [Instalação](#instalação) · [Controles](#controles) · [Perguntas](#perguntas-frequentes) ·
[Desenvolvimento](#desenvolvimento)

<img src="docs/screenshots/home.jpg" alt="Tela inicial da Couch Hub com Cyberpunk 2077 em destaque" />

</div>

> *English:* Couch Hub is a free, open-source, controller-first game launcher for Windows that puts your
> Steam, Epic Games and GOG libraries in one console-style interface for the TV. The app is in Brazilian
> Portuguese for now; download the installer from [Releases](https://github.com/joaogfj/couch-hub/releases/latest).

## Recursos

|  |  |
| --- | --- |
| <img src="docs/screenshots/details.jpg" alt="Tela do jogo" /> | <img src="docs/screenshots/details-news.jpg" alt="Novidades, imagens e HowLongToBeat" /> |
| **Tela do jogo** com trailer, gêneros, suporte a controle, nota da Steam, classificação indicativa e se tem português. | **Novidades** oficiais (em português quando o estúdio traduz), imagens e quanto tempo leva para zerar (HowLongToBeat). |
| <img src="docs/screenshots/library.jpg" alt="Biblioteca" /> | <img src="docs/screenshots/surprise.jpg" alt="Me surpreenda" /> |
| **Biblioteca** com filtros por loja e por instalado, e quatro ordens. Jogo que você tem em duas lojas vira um card só, e você escolhe por qual abrir. | **Me surpreenda**: uma roleta de capas sorteia o que jogar (instalados, toda a biblioteca ou nunca jogados). |
| <img src="docs/screenshots/storage.jpg" alt="Armazenamento" /> | <img src="docs/screenshots/stats.jpg" alt="Estatísticas" /> |
| **Armazenamento**: espaço de cada disco e os jogos do maior para o menor. Desinstala por aqui e escolhe o disco ao instalar. | **Estatísticas**: horas na semana, no mês e no total, os últimos 7 dias e os mais jogados. Funciona também para Epic e GOG. |
| <img src="docs/screenshots/ingame.jpg" alt="Menu dentro do jogo" /> | <img src="docs/screenshots/settings.jpg" alt="Ajustes de aparência" /> |
| **Menu dentro do jogo**: segure View + Menu (ou o Guide) para voltar à hub ou fechar o jogo sem largar o controle. | **Do seu jeito**: cor principal (com seletor de cor), fonte, relógio 12/24h, ícones PlayStation ou Xbox, foto e nome. |

E mais:

- **Uma biblioteca para tudo**: Steam (instalados e, conectando a conta, tudo o que você tem, inclusive a
  Família Steam), Epic Games e GOG. Mostra o que está instalado, o progresso de download e o tempo jogado.
- **Capas, fundos animados e trailers** da loja da Steam. Jogos da Epic e da GOG são casados pelo nome.
- **Jogar e instalar** pelo próprio launcher de cada loja: a hub se esconde enquanto o jogo roda e volta
  quando ele fecha.
- **Modo console** (opcional): tela cheia, fecha o que come memória em segundo plano (Discord,
  navegadores, Spotify, Docker…), liga o modo "Não incomodar", desliga o WSL e põe o Windows em alto
  desempenho. Ao sair, reabre o que estava aberto. Você escolhe o que fecha e o que abre.
- **Integração com o Sunshine**: um botão cadastra a hub como app. No Moonlight ela já abre no modo
  console, e ao encerrar a transmissão tudo volta ao normal.

## Instalação

1. Baixe o **`Couch Hub_x.y.z_x64-setup.exe`** na [página de versões](https://github.com/joaogfj/couch-hub/releases/latest).
2. Abra o instalador. Não pede administrador: instala só para o seu usuário.
   - O Windows pode mostrar **"O Windows protegeu o computador"** (o instalador não tem assinatura paga).
     Clique em **Mais informações › Executar assim mesmo**.
3. Abra a **Couch Hub** pelo menu Iniciar. Os jogos instalados aparecem sozinhos.

**Requisitos:** Windows 10 ou 11 (64 bits). O WebView2 já vem no Windows 11; no 10, o instalador baixa se
faltar.

### Primeiros passos

- **Ver toda a biblioteca da Steam** (não só o que está instalado): em **Ajustes › Contas**, toque em
  **Conectar Steam** e entre na janela oficial da Steam. A senha fica só com a Steam; a hub guarda o
  cookie de sessão no seu PC, como o próprio navegador faria.
- **Epic e GOG** são lidas dos launchers instalados no PC. Não precisa entrar em nada.
- **Modo console:** em **Ajustes › Modo console** dá para ver e editar a lista do que fecha, escolher
  programas para abrir junto (um remapeador de controle, por exemplo) e ligar **Sempre abrir em tela
  cheia no modo console**.
- **TV pelo Moonlight:** com o [Sunshine](https://github.com/LizardByte/Sunshine) instalado, vá em
  **Ajustes › Sunshine › Cadastrar no Sunshine** (o Windows pede permissão de administrador uma vez).

## Controles

Os ícones na tela seguem o controle conectado (PlayStation ou Xbox). Também dá para usar teclado e mouse.

| DualSense | Xbox | Teclado | Ação |
| --- | --- | --- | --- |
| D-pad / analógico | D-pad / analógico | setas | Navegar |
| ✕ | A | Enter | Abrir / jogar |
| ○ | B | Esc | Voltar |
| L1 / R1 | LB / RB | Q / E | Trocar de aba |
| △ | Y | Y | Trocar a ordem (Biblioteca ou fileira da tela inicial) |
| □ | X | X | Me surpreenda (na Biblioteca) |
| Options | ☰ Menu | F1 | Menu: modo console, estatísticas, ajustes, sair |
| Create | ⧉ View | Tab | Tela cheia / janela |
| Create + Options (segurar) | View + Menu (segurar) ou Guide | – | Com um jogo aberto: menu por cima do jogo |

## Perguntas frequentes

**É seguro? Precisa da minha senha?**
Não pede senha. A conta da Steam é conectada pela janela oficial da Steam, e tudo fica no seu PC
(`%APPDATA%\couch-hub`). O app não tem servidor: só conversa com as APIs públicas da Steam e com o
HowLongToBeat.

**O modo console vai fechar meus programas?**
Só se você ligar. Ele fecha a lista em **Ajustes › Modo console** (dá para desligar item por item) e, ao
sair, reabre o que fechou. Steam, Sunshine e processos do Windows nunca são fechados.

**O menu dentro do jogo não aparece com o Guide.**
Com a Steam aberta, ela costuma pegar o botão Guide para o overlay dela. Use View + Menu (Create + Options
no DualSense), que funciona com qualquer controle XInput.

**Funciona com controle de PlayStation?**
Sim, pelo Steam Input ou pelo DS4Windows. Os ícones trocam sozinhos para ✕ ○ △ □.

**Tenho o mesmo jogo na Steam e na Epic.**
Ele aparece num card só, com os dois ícones. Na tela do jogo, **Abrir pela** escolhe a loja.

## Desenvolvimento

Feito com [Tauri 2](https://tauri.app) (Rust) e [SolidJS](https://www.solidjs.com).

Requisitos: Node 22 + [pnpm](https://pnpm.io), [Rust](https://rustup.rs) e o Visual Studio Build Tools
com "Desenvolvimento para desktop com C++".

```powershell
pnpm install
pnpm app              # abre o app (sem modo console)
pnpm console          # abre já no modo console (cuidado: fecha apps da lista)
pnpm tauri build      # instalador em src-tauri/target/release/bundle/nsis
```

Só a interface no navegador, com dados de teste (não precisa de Rust):

```powershell
node src/dev/make-fixture.mjs   # gera src/dev/fixture.json com os jogos da sua Steam
pnpm dev                        # http://localhost:1420 (F9 simula o menu dentro do jogo)
```

Testes do backend: `cd src-tauri; cargo test` (os que usam a internet ficam de fora; rode com `-- --ignored`).

Para publicar uma versão, crie uma tag `v*` (ex.: `git tag v0.2.0; git push --tags`): o GitHub Actions
compila e anexa o instalador a um rascunho de release.

### Estrutura

```
src/                 interface (SolidJS)
  views/             telas: Home, Library, Details, Storage, Stats, settings/…
  input.ts           navegação por controle e teclado
  dev/mock.ts        backend falso para rodar no navegador
src-tauri/src/       backend (Rust)
  steam.rs epic.rs gog.rs   leitura de cada loja
  metadata.rs        capas, trailers e informações da loja da Steam
  console_mode.rs    modo console
  overlay.rs         atalho do controle durante o jogo (XInput)
  sessions.rs        sessões e tempo de jogo
design/              fontes do ícone e da capa do Sunshine
```

Contribuições são bem-vindas: abra uma issue contando o que quer mudar.

## Créditos

- Ícones dos botões: [Input Prompts](https://kenney.nl/assets/input-prompts), da Kenney (CC0).
- Ícones das lojas: [Simple Icons](https://simpleicons.org); ícones da interface: [Material Design Icons](https://pictogrammers.com/library/mdi/).
- Tempos para zerar: [HowLongToBeat](https://howlongtobeat.com).
- Capas, vídeos e informações dos jogos: loja da Steam.

Couch Hub não é afiliada à Valve, Epic Games, CD PROJEKT (GOG), Sony, Microsoft ou HowLongToBeat.
As marcas e artes dos jogos pertencem aos seus donos.

## Licença

[MIT](LICENSE)
