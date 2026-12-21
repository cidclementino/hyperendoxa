// Leitura da API na hora de montar o site. Uma chamada a /api/site por compilação.
import { API } from '../config';

export type Ensaio = {
  slug: string;
  tipo: string;
  ordem: number;
  capa: boolean;
  titulo: string;
  linha_fina: string;
  autores: string[];
  tempo_leitura: string;
  ilustracao: string;
  filtro?: { tipo: string; escala: number } | null;
  texto?: string;
  edicao?: number;
  mes?: string;
};
export type Edicao = { numero: number; mes: string; publicada_em: string; ensaios: Ensaio[] };
export type Episodio = {
  numero: number;
  titulo: string;
  descricao: string;
  data: string;
  duracao: string;
  link: string;
  audio: string;
  programa?: { titulo: string; link: string; imagem: string };
};
export type Site = { edicoes: Edicao[]; proxima: number; podcast: Episodio | null };

let cache: Promise<Site> | null = null;

export function lerSite(): Promise<Site> {
  cache ??= (async () => {
    try {
      const r = await fetch(`${API}/api/site`);
      if (!r.ok) throw new Error(`API respondeu ${r.status}`);
      return (await r.json()) as Site;
    } catch (e) {
      // Sem API (ex.: primeira publicação antes do Worker existir): o site sai no estado "em preparo".
      if (process.env.HYXA_EXIGIR_API === '1') throw e;
      console.warn(`[hyperendoxa] API indisponível (${(e as Error).message}); montando o site vazio.`);
      return { edicoes: [], proxima: 1, podcast: null };
    }
  })();
  return cache;
}

export async function lerEnsaio(slug: string): Promise<Ensaio> {
  const r = await fetch(`${API}/api/ensaios/${encodeURIComponent(slug)}`);
  if (!r.ok) throw new Error(`ensaio ${slug}: API respondeu ${r.status}`);
  return (await r.json()) as Ensaio;
}

export const num = (n: number) => String(n).padStart(2, '0');

// Ilustração a mostrar: a impressa em duas tintas (arquivo gerado na montagem) ou a original.
// O filtro já vem resolvido pela API (escolha do ensaio, senão o padrão do site).
export const srcIlustracao = (e: Ensaio, base: string) =>
  e.filtro && e.filtro.tipo && e.filtro.tipo !== 'original' ? `${base}img/${e.slug}.png` : e.ilustracao;

export const dataBR = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' });
