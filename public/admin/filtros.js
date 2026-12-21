// ARQUIVO GERADO por scripts/sincronizar-filtros.mjs — edite src/lib/filtros.js
// Hyperendoxa · filtros de impressão
//
// Reimprimem qualquer imagem em duas tintas: a tinta (texto do esquema, #141414) sobre o papel
// (fundo do esquema, #FFC921). O mesmo arquivo roda em dois lugares, com o mesmo resultado:
//   - na montagem do site, pelo sharp (src/pages/img/[slug].png.ts);
//   - no painel, pelo canvas do navegador (prévia da ilustração).
// A entrada é sempre { data, width, height, channels } com bytes crus; a saída também.

export const TINTA = [20, 20, 20];      // #141414
export const PAPEL = [255, 201, 33];    // #FFC921

// O que cada filtro aceita. escala 0 ou 1 = padrão; acima disso, pontos/padrão maiores.
export const OPCOES_DE = (tipo, escala = 0) => {
  const e = escala > 0 ? escala : 1;
  if (tipo === 'halftone') return { pontos: Math.max(24, Math.round(150 / e)) };
  if (tipo === 'dither') return { escala: Math.max(1, Math.round(2 * e)) };
  if (tipo === 'nuked') return { forca: 2.4, brilho: Math.max(0, Math.round(18 * e)), grao: 0.22 };
  return {};
};

// ---------------------------------------------------------------- base

// Aceita 3 (RGB) ou 4 (RGBA) canais e devolve sempre RGBA: o canvas entrega RGBA, o sharp às vezes RGB.
function comoRGBA({ data, width: w, height: h, channels = 4 }) {
  if (channels === 4) return { data, width: w, height: h };
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, p = 0, q = 0; i < w * h; i++, p += channels, q += 4) {
    out[q] = data[p]; out[q + 1] = data[p + 1]; out[q + 2] = data[p + 2]; out[q + 3] = 255;
  }
  return { data: out, width: w, height: h };
}

function luminancia({ data, width: w, height: h }) {
  const L = new Float32Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    L[i] = (data[p] * 0.2126 + data[p + 1] * 0.7152 + data[p + 2] * 0.0722) / 255;
  }
  return L;
}

// Estica o tom entre os percentis 2% e 98%: qualquer foto entra com contraste de impressão.
function normalizar(L, w, h) {
  const amostra = [];
  const passo = Math.max(1, Math.floor((w * h) / 50000));
  for (let i = 0; i < L.length; i += passo) amostra.push(L[i]);
  amostra.sort((a, b) => a - b);
  const lo = amostra[Math.floor(amostra.length * 0.02)];
  const hi = amostra[Math.floor(amostra.length * 0.98)];
  const k = hi - lo < 1e-4 ? 1 : 1 / (hi - lo);
  for (let i = 0; i < L.length; i++) L[i] = Math.min(1, Math.max(0, (L[i] - lo) * k));
  return L;
}

// Desfoque por caixa separável (duas passadas ≈ gaussiana). Serve ao tom local e ao brilho.
function desfoque(L, w, h, r) {
  if (r < 1) return L;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let soma = 0;
    const base = y * w;
    for (let x = -r; x <= r; x++) soma += L[base + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[base + x] = soma / n;
      soma += L[base + Math.min(w - 1, x + r + 1)] - L[base + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let soma = 0;
    for (let y = -r; y <= r; y++) soma += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = soma / n;
      soma += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

const misturar = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

// ---------------------------------------------------------------- meio-tom

// Retícula de pontos em 45°, como a impressão de jornal: o ponto cresce com a sombra.
export function halftone(img, { pontos = 150, angulo = 45, papel = PAPEL, tinta = TINTA } = {}) {
  const { width: w, height: h } = img;
  const passo = Math.max(3, w / Math.max(8, pontos)); // distância entre centros, em pixels
  const tom = desfoque(normalizar(luminancia(img), w, h), w, h, Math.max(1, Math.round(passo * 0.6)));
  const out = new Uint8ClampedArray(w * h * 4);
  const a = (angulo * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const u = (x * cos + y * sin) / passo;
      const v = (-x * sin + y * cos) / passo;
      const du = u - Math.floor(u) - 0.5;
      const dv = v - Math.floor(v) - 0.5;
      const d = Math.sqrt(du * du + dv * dv);
      const cobertura = 1 - tom[i];                  // escuro = mais tinta
      const raio = 0.62 * Math.sqrt(cobertura);      // em células: 1 = célula cheia
      const alfa = Math.min(1, Math.max(0, (raio - d) * passo * 1.6 + 0.5));
      const c = misturar(papel, tinta, alfa);
      out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255;
    }
  }
  return out;
}

// ---------------------------------------------------------------- dither

// Ordem Bayer 8×8: o tom vira padrão de pontos, sem gradiente suave.
const BAYER8 = (() => {
  const m = [[0]];
  let n = 1;
  while (n < 8) {
    const s = m.length, r = [];
    for (let y = 0; y < s * 2; y++) r.push(new Array(s * 2).fill(0));
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const v = m[y][x] * 4;
        r[y][x] = v; r[y][x + s] = v + 2; r[y + s][x] = v + 3; r[y + s][x + s] = v + 1;
      }
    }
    m.length = 0; m.push(...r); n *= 2;
  }
  return m.map((linha) => linha.map((v) => (v + 0.5) / 64));
})();

export function dither(img, { escala = 2, papel = PAPEL, tinta = TINTA, inverter = false } = {}) {
  const { width: w, height: h } = img;
  const L = normalizar(luminancia(img), w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  const e = Math.max(1, Math.round(escala));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let cobertura = 1 - L[i];
      if (inverter) cobertura = L[i];
      const limiar = BAYER8[Math.floor(y / e) % 8][Math.floor(x / e) % 8];
      const c = cobertura > limiar ? tinta : papel;
      out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255;
    }
  }
  return out;
}

// ---------------------------------------------------------------- nuked

// "Nuked": fotocópia torrada. Contraste alto, brilho que estoura e um pingo de ruído antes do corte:
// o preto toma a imagem e só as altas luzes queimam em amarelo.
export function nuked(img, { forca = 2.4, brilho = 18, grao = 0.22, papel = PAPEL, tinta = TINTA } = {}) {
  const { width: w, height: h } = img;
  const L = normalizar(luminancia(img), w, h);
  const bloom = desfoque(L, w, h, Math.max(1, Math.round(w / 90)));
  const out = new Uint8ClampedArray(w * h * 4);
  let semente = 1337;
  const aleatorio = () => {
    semente = (semente * 1664525 + 1013904223) % 4294967296;
    return semente / 4294967296;
  };
  for (let i = 0; i < w * h; i++) {
    const v = Math.min(1, Math.max(0, (L[i] - 0.5) * forca + 0.5 + bloom[i] * (brilho / 100)));
    const acende = v + (aleatorio() - 0.5) * grao > 0.5;
    const c = acende ? papel : tinta;
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255;
  }
  return out;
}

export function original(img) {
  return img.data;
}

export const FILTROS = { original, halftone, dither, nuked };
export const NOMES = ['original', 'halftone', 'dither', 'nuked'];

// tipo '' ou 'original' devolve a imagem como veio.
export function aplicarFiltro(img, tipo, opcoes = {}) {
  const entrada = comoRGBA(img);
  const fn = FILTROS[tipo] || original;
  const data = fn(entrada, opcoes);
  return { data, width: entrada.width, height: entrada.height, channels: 4 };
}
