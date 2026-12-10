import { getCollection } from 'astro:content';

// Rascunhos aparecem no `npm run dev`, nunca no site publicado.
const visivel = (rascunho: boolean) => import.meta.env.DEV || !rascunho;

export async function ensaiosPublicados() {
  const todos = await getCollection('ensaios', (e) => visivel(e.data.rascunho));
  return todos.sort((a, b) => b.data.edicao - a.data.edicao || a.data.ordem - b.data.ordem);
}

export async function edicoesComEnsaios() {
  const [edicoes, ensaios] = await Promise.all([getCollection('edicoes'), ensaiosPublicados()]);
  return edicoes
    .sort((a, b) => b.data.numero - a.data.numero)
    .map((ed) => {
      const lista = ensaios.filter((e) => e.data.edicao === ed.data.numero);
      return { ...ed, ensaios: lista, capa: lista.find((e) => e.data.capa) ?? lista[0] };
    });
}

export async function ultimoEpisodio() {
  const eps = await getCollection('podcast', (e) => visivel(e.data.rascunho));
  return eps.sort((a, b) => b.data.numero - a.data.numero)[0];
}

export const num = (n: number) => String(n).padStart(2, '0');
export const dataBR = (d: Date) =>
  d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
