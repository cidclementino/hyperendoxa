// Copia os filtros para o painel. O arquivo bom é src/lib/filtros.js: o painel é servido como estático
// (public/), então a cópia precisa existir em disco. Roda antes de "dev" e de "build".
import fs from 'node:fs';
import path from 'node:path';

const raiz = path.resolve(import.meta.dirname, '..');
const origem = path.join(raiz, 'src/lib/filtros.js');
const destino = path.join(raiz, 'public/admin/filtros.js');

const banner = '// ARQUIVO GERADO por scripts/sincronizar-filtros.mjs — edite src/lib/filtros.js\n';
const fonte = fs.readFileSync(origem, 'utf8');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, banner + fonte);

const igual = fs.readFileSync(destino, 'utf8').includes(fonte.trim().slice(0, 200));
console.log(`filtros: ${path.relative(raiz, destino)} ${igual ? 'sincronizado' : 'FALHOU'}, ${fonte.length} bytes`);
if (!igual) process.exit(1);
