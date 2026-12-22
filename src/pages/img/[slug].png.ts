// Fallback estático da ilustração de um ensaio: a impressão em duas tintas (dither) gerada na montagem.
// É o que aparece sem JavaScript ou com movimento reduzido; a animação usa a original do R2.
// O original nunca é tocado: é baixado aqui, recortado em 4:3, reduzido a 1200 px e reimpresso.
import type { APIRoute, GetStaticPaths } from 'astro';
import sharp from 'sharp';
import { lerSite, type Ensaio } from '../../lib/api';
import { aplicarFiltro, OPCOES_DE } from '../../lib/filtros';
import { lerMarca } from '../../lib/marca';

export const prerender = true;

const LARGURA = 1200;
const ALTURA = 900;

export const getStaticPaths = (async () => {
  const dados = await lerSite();
  return dados.edicoes
    .flatMap((ed) => ed.ensaios)
    .filter((e) => e.ilustracao)
    .map((e) => ({ params: { slug: e.slug }, props: { ensaio: e } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
  const { ensaio } = props as { ensaio: Ensaio };
  const tipo = 'dither';

  const r = await fetch(ensaio.ilustracao);
  if (!r.ok) throw new Error(`imagem do ensaio ${ensaio.slug}: ${r.status}`);

  // as duas cores vêm da marca, como o resto do site; a reserva (mesmos valores) só vale se ela não responder
  const marca = await lerMarca().catch(() => null);

  const foto = await sharp(new Uint8Array(await r.arrayBuffer()))
    .resize(LARGURA, ALTURA, { fit: 'cover', position: 'centre' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const imprimida = aplicarFiltro(
    { data: new Uint8ClampedArray(foto.data), width: foto.info.width, height: foto.info.height, channels: foto.info.channels },
    tipo,
    { ...OPCOES_DE(tipo, 0), papel: rgb(marca?.fundo, [255, 201, 33]), tinta: rgb(marca?.texto, [20, 20, 20]) },
  );

  // duas tintas + as bordas do ponto = PNG de paleta com 4 cores: 50–95 KB onde o WebP gastaria 400 KB
  const png = await sharp(new Uint8Array(imprimida.data), {
    raw: { width: imprimida.width, height: imprimida.height, channels: 4 },
  })
    .png({ palette: true, colours: 4, effort: 10 })
    .toBuffer();

  return new Response(png, {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
};

// '#FFC921' → [255, 201, 33]; sem valor, usa a reserva da marca
function rgb(hex: string | undefined, reserva: number[]): number[] {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return reserva;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
