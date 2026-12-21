# Hyperendoxa

Revista mensal de ensaios do Odisse, em **hyperendoxa.com**.

O repositório guarda só o código. Todo o conteúdo mora na Cloudflare e é editado pelo painel
**hyperendoxa.com/admin/**, protegido por senha (mesmo molde do `portfolio-odisse`).

| Peça | Onde | O que guarda |
|---|---|---|
| Site | GitHub Pages (Astro), montado pelo workflow **Publicar site** | nada: lê a API na hora de montar |
| API | Cloudflare Worker `hyperendoxa` (`worker/`) | rotas públicas e do painel |
| Banco | D1 `hyperendoxa` | edições, ensaios (texto em Markdown), assinantes, envios, ajustes |
| Imagens | R2 `hyperendoxa-imagens` | ilustrações (convertidas para WebP no navegador antes de subir); o site as reimprime em duas tintas na montagem |
| Podcast | Spotify for Creators | áudio; o Worker lê o feed RSS |
| Email | Cloudflare Email Service (binding `EMAIL`) | envio do aviso mensal e da confirmação de inscrição |

## Painel

- **Edições**: cria a edição do mês, publica ou tira do site, manda o aviso por email (teste ou lista).
- **Ensaios**: editor com título, linha fina, tipo, edição, ordem, capa, autoria, ilustração e texto em
  Markdown com pré-visualização. Rascunho ou Pronto. Um ensaio entra no site quando está **Pronto** e a
  edição dele está **publicada**. Ctrl/Cmd + S salva.
- **Podcast**: o endereço do feed do Spotify e a lista de episódios lidos dele; o mais recente aparece no site.
- **Assinantes**: lista, busca, inclusão manual e exportação em CSV.
- **Ajustes**: tipos de texto (e quais aparecem no site), remetente do email, liberação do envio para a
  lista, estado da publicação do site.

Cada publicação no painel pede ao GitHub uma nova montagem do site (~2 minutos). Todo dia às 6h o Worker
relê o feed do podcast e, se entrou episódio novo, pede a montagem também.

## Configuração (uma vez)

Em **Settings → Secrets and variables → Actions** deste repositório:

| Secret | O que é |
|---|---|
| `CLOUDFLARE_API_TOKEN` | o mesmo do `portfolio-odisse` / `universo-odisse` (Workers, D1 e R2: Edit) |
| `CLOUDFLARE_ACCOUNT_ID` | o mesmo id de conta |
| `HYPERENDOXA_SENHA` | a senha do painel |
| `GH_DISPATCH_TOKEN` | token fine-grained do GitHub, só este repositório, **Actions: Read and write** |

Depois: **Actions → Publicar API → Run workflow**. Ele cria o D1 e o R2, aplica as migrações, publica o
Worker e dispara a montagem do site.

### Email

1. Na Cloudflare, configure `hyperendoxa.com` no **Email Service** (envio).
2. Crie a variável de repositório `EMAIL_ATIVO` = `1` (aba **Variables**) e rode **Publicar API** de novo.
3. No plano gratuito da Cloudflare, o Worker só envia para endereços verificados: serve para testar o aviso.
4. Com o **Workers Paid** assinado, marque **Ajustes → Liberar envio para a lista** no painel. A partir daí a
   inscrição pelo site pede confirmação por email e o aviso pode ir para todos.

Enquanto o envio não está liberado, quem se inscreve pelo site entra direto como ativo.

## Endereços

- API: `https://hyperendoxa.reservaprojectbasework.workers.dev` (em `src/config.ts` e `public/config.js`).
- Domínio: `public/CNAME` e o campo *Custom domain* em Settings → Pages (fonte: **GitHub Actions**).

## Desenvolvimento

```bash
npm install
cd worker && npx wrangler d1 migrations apply hyperendoxa --local
echo 'HYPERENDOXA_SENHA=teste' > .dev.vars && npx wrangler dev     # API em http://localhost:8787
cd .. && HYXA_API=http://localhost:8787 npm run dev                  # site em http://localhost:4321
```

O painel local abre em `http://localhost:4321/admin/`; para apontá-lo para a API local, troque o endereço
em `public/config.js` só na sua cópia.

## Filtro das ilustrações

Toda ilustração pode ir ao site **reimpressa em duas tintas** — o preto (`#141414`) sobre o amarelo
(`#FFC921`) — como impressão de jornal. Três filtros, escolhidos em **Ajustes → Imagem dos ensaios**
(padrão do site) ou no editor de cada ensaio:

| Filtro | O que faz |
|---|---|
| `halftone` | retícula de pontos a 45°, o ponto cresce com a sombra |
| `dither` | ordem Bayer 8×8: o tom vira padrão quadriculado |
| `nuked` | contraste alto e corte em 1 bit: preto com as altas luzes queimando em amarelo |

A impressão acontece na **montagem**, não no envio: o arquivo original continua no R2 e o endpoint
`src/pages/img/[slug].png.ts` baixa, recorta em 4:3, reduz a 1200 px, aplica o filtro (`src/lib/filtros.js`)
e publica o PNG de paleta (~50–95 KB, contra ~250 KB da foto em WebP). Trocar ou desligar o filtro é só
salvar no painel e esperar a montagem; nada precisa ser reenviado.

O mesmo código roda na prévia do painel: `scripts/sincronizar-filtros.mjs` copia `src/lib/filtros.js` para
`public/admin/filtros.js` antes de `dev` e de `build`, então a prévia e o site não divergem. A regra de
quem vence (escolha do ensaio ou padrão do site) fica em `filtroDoEnsaio`, no Worker, e é conferida por
`node scripts/testar-filtro-worker.mjs`. Para montar o site contra uma API de mentira:
`node scripts/stub-api.mjs` e `HYXA_API=http://127.0.0.1:8801 npm run build`.

## Identidade
Só o amarelo e o preto da marca: o esquema principal do núcleo Hyperendoxa em
[marca.odisse.com.br](https://marca.odisse.com.br), editado no Universo. As páginas usam `--fundo` e `--texto`; o favicon
sai do avatar da marca, na montagem do site. Archivo (títulos), IBM Plex Mono (rótulos), Newsreader (texto).
O símbolo é o vazio entre o Y e o A de HY.XA (`src/components/Simbolo.astro`).
