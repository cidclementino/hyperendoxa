// Cores e avatar da Hyperendoxa, lidos da marca (marca.odisse.com.br) na hora de montar o site.
// As páginas se pintam pelo marca.css (data-esquema no <html> e os papéis --fundo e --texto). Isto serve ao que
// o CSS não alcança: o favicon e a cor da barra do navegador.
const MARCA = 'https://marca.odisse.com.br/';

export type Marca = { esquema: string; secundario: string; fundo: string; texto: string; avatar: string };

let cache: Promise<Marca> | null = null;

export function lerMarca(): Promise<Marca> {
  cache ??= (async () => {
    const pegar = async (caminho: string) => {
      const r = await fetch(MARCA + caminho);
      if (!r.ok) throw new Error(`marca: ${caminho} respondeu ${r.status}`);
      return r;
    };
    const d = await (await pegar('odisse.json')).json();
    const nucleo = d.nucleos.find((n: any) => n.id === 'hyperendoxa');
    const esquema = d.esquemas.find((e: any) => e.id === nucleo?.esquemas?.principal);
    // o logo é achado pela atribuição, nunca pelo nome
    const avatar = nucleo?.logos?.find((l: any) => l.atribuicao === 'avatar')?.arquivo;
    if (!esquema || !avatar) throw new Error('marca: a Hyperendoxa está sem esquema principal ou sem avatar');
    const cor = (id: string) => d.paleta.find((p: any) => p.id === id).valor;
    return { esquema: esquema.id, secundario: nucleo.esquemas.secundario || esquema.id, fundo: cor(esquema.fundo), texto: cor(esquema.texto), avatar: await (await pegar(avatar)).text() };
  })();
  return cache;
}
