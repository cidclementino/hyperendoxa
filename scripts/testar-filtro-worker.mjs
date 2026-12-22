// Conferência da regra do filtro no Worker: escolha do ensaio vence; sem escolha, o padrão do site.
// Roda com: node scripts/testar-filtro-worker.mjs
import { filtroDoEnsaio } from '../worker/index.js';

const casos = [
  ['sem escolha usa o padrão', { filtro: '' }, { tipo: 'dither', escala: 0 }, { tipo: 'dither', escala: 0 }],
  ['escolha vence o padrão', { filtro: 'nuked', filtro_escala: 0 }, { tipo: 'dither', escala: 0 }, { tipo: 'nuked', escala: 0 }],
  ['original é escolha, não vazio', { filtro: 'original', filtro_escala: 0 }, { tipo: 'dither', escala: 0 }, { tipo: 'original', escala: 0 }],
  ['escala do ensaio vale', { filtro: 'nuked', filtro_escala: 2 }, { tipo: 'dither', escala: 0 }, { tipo: 'nuked', escala: 2 }],
  ['sem escolha, escala do padrão vale', { filtro: '' }, { tipo: 'dither', escala: 1.5 }, { tipo: 'dither', escala: 1.5 }],
  ['valor inválido cai no padrão', { filtro: 'borrado' }, { tipo: 'dither', escala: 0 }, { tipo: 'dither', escala: 0 }],
  ['meio-tom saiu: cai no padrão', { filtro: 'halftone' }, { tipo: 'nuked', escala: 0 }, { tipo: 'nuked', escala: 0 }],
  ['padrão original desliga tudo', { filtro: '' }, { tipo: 'original', escala: 0 }, { tipo: 'original', escala: 0 }],
  ['sem padrão nenhum', { filtro: '' }, null, { tipo: 'original', escala: 0 }],
  ['escala é limitada', { filtro: 'dither', filtro_escala: 99 }, null, { tipo: 'dither', escala: 4 }],
];

let falhas = 0;
for (const [nome, ensaio, padrao, esperado] of casos) {
  const r = filtroDoEnsaio(ensaio, padrao);
  const ok = r.tipo === esperado.tipo && r.escala === esperado.escala;
  if (!ok) falhas++;
  console.log(`${ok ? 'ok  ' : 'FALHA'} ${nome}: ${JSON.stringify(r)}${ok ? '' : ' (esperado ' + JSON.stringify(esperado) + ')'}`);
}
console.log(falhas === 0 ? `\n${casos.length} casos, todos certos` : `\n${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
