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
export type Hero = { kicker: string; titulo: string; texto: string; credito: string; foto: string };
export type Site = { edicoes: Edicao[]; proxima: number; podcast: Episodio | null; hero: Hero };

// Textos do hero quando a API não traz a configuração (mesmos padrões do Worker).
export const HERO_PADRAO: Hero = {
  kicker: 'Edição 01 · em preparo',
  titulo: 'Ensaios sobre arquitetura, design, história e os símbolos que moldam o ambiente construído.',
  texto: 'Quatro ensaios, publicados juntos, uma vez por mês.',
  credito: 'Praça Antenor Navarro, João Pessoa · foto de Rogerio121402 · CC BY-SA 4.0',
  foto: '',
};

let cache: Promise<Site> | null = null;

export function lerSite(): Promise<Site> {
  cache ??= (async () => {
    try {
      const r = await fetch(`${API}/api/site`);
      if (!r.ok) throw new Error(`API respondeu ${r.status}`);
      const d = (await r.json()) as Site;
      return { ...d, hero: { ...HERO_PADRAO, ...(d.hero ?? {}) } };
    } catch (e) {
      // Sem API (ex.: primeira publicação antes do Worker existir): o site sai no estado "em preparo".
      if (process.env.HYXA_EXIGIR_API === '1') throw e;
      console.warn(`[hyperendoxa] API indisponível (${(e as Error).message}); montando o site vazio.`);
      return { edicoes: [], proxima: 1, podcast: null, hero: HERO_PADRAO };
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

// Fallback estático da ilustração (sem JavaScript): a impressão em duas tintas gerada na montagem.
// A ilustração que o site anima é sempre a original (e.ilustracao), vinda do R2.
export const fallbackIlustracao = (e: Ensaio, base: string) => `${base}img/${e.slug}.png`;

export const dataBR = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' });
