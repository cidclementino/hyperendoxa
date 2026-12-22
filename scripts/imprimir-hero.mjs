// Imprime a foto do hero em duas tintas: node scripts/imprimir-hero.mjs <foto>
// Sem foto, usa /opt/data/entregas/filtros/1-original.jpg (a foto de trabalho do centro histórico).
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { aplicarFiltro, OPCOES_DE, TINTA, PAPEL } from '../src/lib/filtros.js';

const raiz = path.resolve(import.meta.dirname, '..');
const entrada = process.argv[2] || '/opt/data/entregas/filtros/1-original.jpg';
const L = 1600, A = 1000; // 16:10, o formato que cobre o hero de ponta a ponta sem cortar demais

if (!fs.existsSync(entrada)) {
  console.error(`foto não encontrada: ${entrada}`);
  process.exit(1);
}

const bruto = await sharp(entrada).resize(L, A, { fit: 'cover', position: 'centre' }).raw().toBuffer({ resolveWithObject: true });
const out = aplicarFiltro(
  { data: new Uint8ClampedArray(bruto.data), width: L, height: A, channels: bruto.info.channels },
  'dither',
  { ...OPCOES_DE('dither', 0), tinta: TINTA, papel: PAPEL },
);

const destino = path.join(raiz, 'public/hero.png');
await sharp(Buffer.from(out.data), { raw: { width: L, height: A, channels: 4 } })
  .png({ palette: true, colours: 4, effort: 10 })
  .toFile(destino);

const { size } = fs.statSync(destino);
console.log(`hero: ${path.relative(raiz, destino)} ${L}×${A} · ${(size / 1024).toFixed(0)}KB (fonte: ${entrada})`);
