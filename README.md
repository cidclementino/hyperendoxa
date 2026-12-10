# Hyperendoxa

Revista mensal de ensaios do Odisse. Site estático em [Astro](https://astro.build), publicado no GitHub Pages em **hyperendoxa.com**.

## Rodar no computador

```bash
npm install
npm run dev      # http://localhost:4321 — mostra também os rascunhos
npm run build    # gera o site em dist/
```

Todo push na branch `main` publica o site sozinho (`.github/workflows/deploy.yml`).

## Publicar uma edição

1. **Edição:** crie `src/content/edicoes/02.md`:

   ```md
   ---
   numero: 2
   mes: "fevereiro de 2027"
   ---
   ```

2. **Ensaios:** um arquivo por ensaio em `src/content/ensaios/`. O nome do arquivo vira o endereço (`meu-ensaio.md` → `/ensaios/meu-ensaio/`).

   ```md
   ---
   titulo: "Título do ensaio"
   linhaFina: "Uma frase que resume o ensaio."
   tipo: "Ensaio"          # Ensaio, Crítica, Tradução ou Entrevista
   edicao: 2
   ordem: 1                # posição na lista da edição
   capa: true              # um por edição: vira o ensaio de capa
   autores: ["Nome Sobrenome"]
   tempoLeitura: "12 min"
   ilustracao: "/ilustracoes/meu-ensaio.svg"   # opcional; arquivo em public/
   rascunho: false
   ---

   Texto em Markdown.
   ```

3. Com `rascunho: true`, o ensaio só aparece no `npm run dev`. Troque para `false` e faça o push para publicar. A edição só aparece no site quando tem pelo menos um ensaio publicado; até lá, a página inicial mostra "Edição em preparo".

## Podcast

Um arquivo por episódio em `src/content/podcast/`. A página inicial destaca o de maior `numero` publicado. Sem episódio publicado, a seção e o link do menu somem.

## Lista de email

Em `src/config.ts`, preencha `buttondown` com o nome de usuário do Buttondown. Enquanto estiver vazio, o formulário mostra um aviso com o email de contato.

## Identidade

- Cores: só `#FFEA47` e `#000`.
- Tipos: Archivo (títulos), IBM Plex Mono (rótulos), Newsreader (texto).
- Símbolo: `src/components/Simbolo.astro`, o vazio entre o Y e o A de HY.XA.
