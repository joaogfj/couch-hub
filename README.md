# Couch Hub

Hub de jogos estilo console para jogar na TV pelo Sunshine/Moonlight. Junta Steam, Epic e GOG numa
interface só, com capas, fundos animados e trailers, feita para controle e leve (Tauri + Solid).

## O que faz

- **Biblioteca unificada**: Steam (instalados pelo disco + conta inteira com a chave da Web API),
  Epic (manifests + cache de catálogo do launcher) e GOG (registro + banco do GOG Galaxy).
- **Instalado ou não**, progresso de download da Steam ao vivo, tempo de jogo e último acesso.
- **Arte e trailers** da loja da Steam (jogos da Epic/GOG são casados pelo nome).
- **Jogar / instalar** pelo próprio launcher de cada loja. A hub some enquanto o jogo roda e volta
  quando ele fecha.
- **Sessões e estatísticas**: cada jogo aberto pela hub vira uma sessão (`sessions.json`), que dá tempo
  de jogo e último acesso também para Epic e GOG. A tela Estatísticas (menu) mostra horas na semana,
  no mês e no total, os últimos 7 dias, os mais jogados e a sequência de dias jogando.
- **Me surpreenda**: sorteia um jogo (instalados, toda a biblioteca ou nunca jogados) com uma roleta
  de capas. Pelo card no fim da tela inicial, pelo menu ou pelo □/X na Biblioteca.
- **Menu dentro do jogo**: com um jogo aberto pela hub, segure View + Menu (Create + Options no
  DualSense) por ~0,6 s, ou o botão Guide do Xbox por ~0,4 s, e a hub aparece por cima do jogo com
  "Voltar ao jogo", "Ir para a Couch Hub" e "Fechar jogo" (pede para o jogo fechar e, se não fechar em
  alguns segundos, encerra os processos dele), além do tempo de sessão e do relógio. O combo é o atalho
  principal: funciona com qualquer controle XInput (DualSense pela Steam Input ou DS4Windows), enquanto o
  Guide costuma ser tomado pelo overlay da Steam quando ela está aberta. Em Ajustes dá para desligar ou
  usar só o combo. Jogos em tela cheia exclusiva podem minimizar quando a hub aparece; "Voltar ao jogo"
  restaura a janela.
- **Desinstalar e armazenamento**: desinstala pelos detalhes do jogo (Steam pela própria janela, GOG
  pelo desinstalador do jogo, Epic abrindo a biblioteca dela). A aba Armazenamento mostra o espaço de
  cada disco e os jogos instalados do maior para o menor. Com mais de um disco/biblioteca, a hub
  pergunta onde instalar antes de abrir a janela da loja.
- **Modo console**: tela cheia, e fecha tudo que come RAM em segundo plano (Discord, navegadores,
  Spotify, Docker, Wallpaper Engine…), desliga o WSL e põe o Windows em alto desempenho. Em Ajustes dá
  para adicionar qualquer app (escolhendo entre os abertos agora ou procurando o .exe), renomear, ver
  quanta RAM cada um usa e escolher programas para abrir ao entrar e ao sair (remapeador de controle,
  por exemplo). Steam, Sunshine e processos do Windows nunca são fechados.
- **Sunshine**: botão em Ajustes cadastra a hub como app. No Moonlight ela abre direto no modo console,
  e ao encerrar a transmissão o Sunshine roda `couch-hub.exe --exit-console`, que desfaz o modo console.

## Controles (DualSense ou Xbox)

Os ícones dos botões na tela seguem o controle conectado; dá para fixar PlayStation ou Xbox em
Ajustes > Aparência.

| DualSense | Xbox | Teclado | Ação |
| --- | --- | --- | --- |
| D-pad / analógico | D-pad / analógico | setas | Navegar |
| ✕ | A | Enter | Abrir / jogar |
| ○ | B | Esc | Voltar (na tela inicial abre o menu) |
| L1 / R1 | LB / RB | Q / E | Trocar de aba |
| △ | Y | Y | Ordenar a biblioteca ou a fileira focada da tela inicial |
| □ | X | X | Me surpreenda (na Biblioteca) |
| Options | ☰ Menu | F1 | Menu: modo console, atualizar, sair |
| Create | ⧉ View | Tab | Tela cheia / janela |
| Create + Options (segurar) | View + Menu (segurar) ou Guide | F9 (só no `pnpm dev`) | Durante o jogo: menu por cima do jogo |

## Desenvolvimento

Requisitos: Node 22 + pnpm, Rust (rustup) e Visual Studio Build Tools com C++.

```powershell
pnpm install
pnpm tauri dev          # app normal
pnpm console            # já abre no modo console
pnpm tauri build        # instalador em src-tauri/target/release/bundle/nsis
```

Instalar o build e cadastrar no Sunshine:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

Só a interface no navegador, com dados falsos (não precisa de Rust):

```powershell
node src/dev/make-fixture.mjs   # gera src/dev/fixture.json com seus jogos da Steam
pnpm dev                         # http://localhost:1420
```

Ícone e capa do Sunshine: fontes em `design/` (VectorCraft).

Dados do app ficam em `%APPDATA%\couch-hub` (ajustes, cache de biblioteca e de arte).
