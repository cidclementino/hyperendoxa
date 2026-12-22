// Reserva estática do hero quando há foto enviada pelo painel: a mesma foto, impressa em duas tintas na montagem.
// Aparece sem JavaScript; a animação usa a original.
import type { APIRoute, GetStaticPaths } from 'astro';
import sharp from 'sharp';
import { lerSite } from '../../../lib/api';
import { aplicarFiltro, OPCOES_DE } from '../../../lib/filtros';
import { lerMarca } from '../../../lib/marca';

export const prerender = true;

const LARGURA = 1600;
const ALTURA = 1000;

export const getStaticPaths = (async () => {
  const { hero } = await lerSite();
  return hero.foto ? [{ params: { nome: 'foto' }, props: { url: hero.foto } }] : [];
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
  const { url } = props as { url: string };
  const tipo = 'dither';

  const r = await fetch(url);
  if (!r.ok) throw new Error(`foto do hero: ${r.status}`);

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
