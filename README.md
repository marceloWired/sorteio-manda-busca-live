# MANDA BUSCA — Sorteio Live

Programa de sorteio para lives simultâneas no **TikTok** e no **YouTube**, com a cara do jogo
*MANDA BUSCA — Kite Fighting* (céu, pipas, lajes, contagem 3-2-1, "MANDA BUSCA!", confete e sons).

O streamer escolhe uma palavra (ex.: `!sorteio`), fala "digite **!sorteio** no chat", todo mundo que digitar entra sozinho na lista, ele
sorteia quantos ganhadores quiser e, depois do sorteio, **as próximas mensagens de cada ganhador
aparecem na hora** — sem precisar caçar no chat.

O programa só **lê** os chats. Ele nunca escreve nada em nenhuma plataforma.

## Como funciona

O `MandaBuscaLive.exe` é um pequeno servidor local. Ao abrir:

1. aparece uma janela preta (console) com
   `Servidor rodando em http://localhost:3210 — feche esta janela para encerrar.`;
2. o navegador padrão abre sozinho nessa página;
3. os chats são lidos pelo servidor; a página só mostra e manda comandos.

Os participantes, ganhadores e mensagens ficam no servidor: **atualizar a página (F5) não perde
nada**. Fechar a janela preta encerra tudo (e aí a lista é perdida).

- Só aceita conexões do próprio computador (`127.0.0.1`).
- Se a porta 3210 estiver ocupada, usa a próxima livre (3211, 3212…).
- Se o programa já estiver aberto, abrir o .exe de novo só abre o navegador na página certa.
- Configurações ficam em `%APPDATA%\MandaBuscaLive\config.json`.
- Dá para abrir a mesma página em outra aba/janela (ou numa fonte de navegador do OBS): tudo fica
  sincronizado e a animação do sorteio roda em todas.

## Passo a passo para o streamer

1. Abra o `MandaBuscaLive.exe`. O navegador abre sozinho (se não abrir, acesse o endereço que
   aparece na janela preta).
2. **Configuração**
   - TikTok: digite o seu `@usuario` e clique **Conectar**.
   - YouTube: cole o link da live, o ID do vídeo ou o `@canal` (o programa acha a live atual do
     canal) e clique **Conectar**.
   - Pode usar só uma das plataformas. Se uma cair, a outra continua funcionando.
   - As bolinhas no topo mostram o estado: verde = conectado, amarelo = conectando, laranja =
     esperando a live começar, vermelho = erro (a mensagem explica). Ele tenta reconectar sozinho.
   - **Palavra-chave** (ex.: `!sorteio`; o campo começa vazio e não tem valor padrão): escolha
     "igual" (a mensagem tem que ser só a palavra) ou "contém". Maiúsculas, acentos e espaços nas
     pontas não importam. Sem palavra-chave ninguém entra, e o sorteio não começa.
   - **Ignorar contas**: coloque a sua própria conta e bots, um por linha.
3. Clique **INICIAR SORTEIO ➜**: a tela de **Inscrições** abre com as inscrições já abertas. Se
   nenhuma plataforma estiver conectada, aparece um aviso em destaque. Peça para o chat digitar a
   palavra; **FECHAR INSCRIÇÕES** / **ABRIR INSCRIÇÕES** continuam funcionando. Cada pessoa
   aparece como um card com foto, nome e plataforma (cada pessoa entra uma vez só). Dá para
   buscar, adicionar alguém à mão, remover (×) e **Limpar lista**. O painel da direita mostra o
   chat ao vivo (verde = entrou no sorteio).
4. Escolha a quantidade de **Ganhadores** e clique **SORTEAR**. As inscrições fecham sozinhas.
   O sorteio usa `crypto.getRandomValues` (Fisher–Yates), sem repetir ninguém.
5. **Ganhadores**: cada card mostra foto, nome, @ e plataforma. Quando um ganhador escreve no chat,
   o card ganha um contador vermelho e a prévia da última mensagem.
   - Clique no ganhador para ver a conversa dele em letra grande, com horário (setas ◀ ▶ trocam de
     ganhador).
   - **Feed dos ganhadores** junta as mensagens de todos, com o nome de quem falou.
   - **Exportar** baixa uma planilha CSV (abre no Excel) com plataforma, nome, handle, id, horário
     da inscrição e as mensagens.
   - **Sortear de novo** sorteia outra vez; com "remover já sorteados" marcado, quem já ganhou sai
     da lista.
6. Atalhos: **F** = tela cheia, **M** = liga/desliga o som, **Esc** = fecha o painel aberto.

### Testar sem live (modo simulação)

Em **Configuração → Avançado**, ligue **Modo simulação**, preencha a palavra-chave e clique
**Conectar** nas duas plataformas. O programa gera um chat falso (gente digitando a palavra, conversando e os ganhadores
respondendo depois do sorteio). Dá para treinar o fluxo inteiro sem internet. Desligue antes da
live de verdade (trocar o modo desconecta tudo).

## Aviso do Windows (SmartScreen)

Como o .exe não tem assinatura digital paga, na primeira vez o Windows pode mostrar
"O Windows protegeu o computador". Clique em **Mais informações → Executar assim mesmo**.
O antivírus pode demorar alguns segundos para liberar na primeira execução.

## Para desenvolvedores

Requisitos: Node.js 22 (o build usa o próprio Node instalado como base do .exe).

```bash
npm install        # instala e copia fontes/confete para public/vendor
npm start          # roda em modo dev: node src/server.js (abre o navegador)
npm test           # testes da lógica + teste ponta a ponta do servidor em modo simulação
npm run dist       # gera dist/MandaBuscaLive.exe
```

O executável sai em **`dist\MandaBuscaLive.exe`** (um arquivo só, ~87 MB, já com o Node dentro).

Outros scripts úteis:

- `node scripts/test-api.js dist\MandaBuscaLive.exe` — o mesmo teste ponta a ponta, rodando o .exe.
- `node scripts/test-real.js <usuario_tiktok> <@canal_ou_link_youtube> [exe]` — conecta em lives
  reais (só leitura), usa a palavra "a" em modo "contém" e mostra os campos recebidos.
- Variáveis de ambiente: `MB_PORT` (porta inicial), `MB_DATA_DIR` (pasta das configurações),
  `MB_NO_OPEN=1` (não abre o navegador), `MB_DEBUG=1` (mostra logs das bibliotecas).

### Como o .exe é montado

`scripts/build.js`: copia as fontes, embute a pasta `public/` num JSON, junta todo o código num
arquivo só com **esbuild**, gera o blob de **Node SEA** (single executable application), copia o
`node.exe`, aplica o ícone (gerado do `logo.webp` por `scripts/make-icon.js`) com **rcedit** e injeta
o blob com **postject**.

### Estrutura

- `src/server.js` — servidor HTTP local, API JSON, eventos SSE (`/api/events`), abre o navegador.
- `src/state.js` — participantes, inscrições, sorteio, mensagens dos ganhadores, CSV.
- `src/sources/tiktok.js` — leitor do TikTok (`tiktok-live-connector` 2.x).
- `src/sources/youtube.js` — leitor do YouTube (`youtubei.js`, sem chave de API).
- `src/sources/simulator.js` — chat falso do modo simulação.
- `public/` — a página (HTML/CSS/JS), `public/logic.js` é compartilhado com o servidor.

## Riscos conhecidos

- **TikTok não tem API oficial de chat.** O `tiktok-live-connector` é engenharia reversa e pode
  parar de funcionar quando o TikTok muda algo. Se o TikTok parar de conectar, atualize o pacote
  (`npm install tiktok-live-connector@latest`) e gere o .exe de novo (`npm run dist`). Na versão
  2.5.0 os campos reais são `content`, `user.id`, `user.displayId` e `user.nickname` (o README do
  pacote ainda fala em `comment`/`uniqueId`/`userId`); o código aceita os dois formatos.
- **Servidor de assinatura Euler Stream:** o TikTok exige uma assinatura que o pacote pede para o
  serviço Euler Stream. O plano grátis tem limite de conexões por minuto/hora; se aparecer
  "limite grátis do servidor de assinatura (Euler) atingido", espere um pouco ou coloque uma chave
  própria em **Avançado → Chave da API Euler Stream**. O @ do streamer é enviado a esse serviço.
- **YouTube:** o `youtubei.js` usa a API interna do site (sem chave). Também pode quebrar se o
  YouTube mudar; a solução é a mesma (atualizar o pacote e gerar o .exe). Lives com chat
  desativado, só para membros ou ainda não iniciadas aparecem como erro/aguardando.
- No YouTube o chat mostra o **@handle** como nome (não existe "nome de exibição" separado no chat).
- O sorteio e a lista ficam só na memória: fechar a janela preta perde a lista (exporte o CSV antes).
- Participantes adicionados à mão não têm chat ligado, então não aparecem mensagens deles.
