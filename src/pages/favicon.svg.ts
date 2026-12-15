// O avatar da Hyperendoxa na marca, nas cores do esquema principal dela.
import { lerMarca } from '../lib/marca';

export async function GET() {
  const { fundo, texto, avatar } = await lerMarca();
  const [x, y, l, a] = avatar.match(/viewBox="([^"]+)"/)![1].trim().split(/[\s,]+/);
  const desenho = avatar.slice(avatar.indexOf('>') + 1, avatar.lastIndexOf('</svg>'));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${l} ${a}"><rect x="${x}" y="${y}" width="${l}" height="${a}" fill="${fundo}"/><g fill="${texto}" color="${texto}">${desenho}</g></svg>\n`;
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml' } });
}
