import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Cada edição mensal: src/content/edicoes/01.md, 02.md...
const edicoes = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/edicoes' }),
  schema: z.object({
    numero: z.number(),
    mes: z.string(), // ex.: "janeiro de 2027"
    data: z.coerce.date().optional(),
  }),
});

// Cada ensaio: src/content/ensaios/<slug>.md
const ensaios = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/ensaios' }),
  schema: z.object({
    titulo: z.string(),
    linhaFina: z.string(),
    tipo: z.enum(['Ensaio', 'Crítica', 'Tradução', 'Entrevista']).default('Ensaio'),
    edicao: z.number(),
    ordem: z.number().default(1),
    capa: z.boolean().default(false),
    autores: z.array(z.string()).default([]),
    tempoLeitura: z.string().optional(),
    ilustracao: z.string().optional(), // caminho em /public, ex.: /ilustracoes/ensaio.svg
    rascunho: z.boolean().default(false),
  }),
});

// Episódios do podcast: src/content/podcast/<slug>.md
const podcast = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/podcast' }),
  schema: z.object({
    numero: z.number(),
    titulo: z.string(),
    descricao: z.string(),
    data: z.coerce.date(),
    duracao: z.string(),
    audio: z.string().optional(), // URL do arquivo .mp3
    link: z.string().optional(), // Spotify, YouTube etc.
    rascunho: z.boolean().default(false),
  }),
});

export const collections = { edicoes, ensaios, podcast };
