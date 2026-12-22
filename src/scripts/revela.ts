// Imagens dos ensaios: retícula em duas tintas com cintilação leve; com o mouse, toque ou foco, os pontos
// se dispersam e mostram o original. O <img> original continua na página, embaixo do canvas: sem JavaScript,
// ou se a imagem não puder ser lida (outro domínio sem CORS), aparece como veio.
import { tonsDe, limiarBayer, suavizarImpresso } from '../lib/filtros.js';

const reduz = window.matchMedia('(prefers-reduced-motion: reduce)');
const rgb = (h: string, reserva: number[]) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) return reserva;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function preparar(img: HTMLImageElement, papel: number[], tinta: number[]) {
  // cópia com CORS só para ler os pontos; o <img> visível não é tocado
  const fonte = new Image();
  fonte.crossOrigin = 'anonymous';
  fonte.onload = () => montar(img, fonte, papel, tinta);
  fonte.src = img.currentSrc || img.src;
}

function montar(img: HTMLImageElement, fonte: HTMLImageElement, papel: number[], tinta: number[]) {
  if (!fonte.naturalWidth || img.closest('a') || (!img.dataset.capa && fonte.naturalWidth < 160)) return;
  const caixa = document.createElement('span');
  caixa.className = img.dataset.capa ? 'revela revela--capa' : 'revela';
  const quadro = document.createElement('span');
  quadro.className = 'revela-quadro';
  quadro.tabIndex = 0;
  quadro.setAttribute('role', 'button');
  quadro.setAttribute('aria-pressed', 'false');
  quadro.setAttribute('aria-label', `Ver o original: ${img.alt || 'imagem'}`);
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const legenda = document.createElement('span');
  legenda.className = 'revela-legenda mono';
  legenda.textContent = 'Passe o mouse ou toque para ver o original';
  const pausa = document.createElement('button');
  pausa.type = 'button';
  pausa.className = 'revela-pausa mono';
  pausa.textContent = 'Pausar';
  pausa.hidden = reduz.matches;
  img.replaceWith(caixa);
  quadro.append(img, canvas);
  const base = document.createElement('span');
  base.className = 'revela-base';
  base.append(legenda, pausa);
  caixa.append(quadro, base);

  const ctx = canvas.getContext('2d')!;
  let W = 0, H = 0, tons: Float32Array, acaso: Float32Array, fase: Float32Array, out: ImageData;
  let q = 0, alvo = 0, pausado = false, visivel = false, raf = 0, antes = 0;

  const dimensionar = () => {
    const w = Math.round(quadro.clientWidth / 2), h = Math.round(quadro.clientHeight / 2);
    if (!w || !h || (w === W && h === H)) return;
    W = canvas.width = w;
    H = canvas.height = h;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = '#fff'; // diagramas com fundo transparente
    g.fillRect(0, 0, W, H);
    const k = Math.max(W / fonte.naturalWidth, H / fonte.naturalHeight);
    g.drawImage(fonte, (W - fonte.naturalWidth * k) / 2, (H - fonte.naturalHeight * k) / 2, fonte.naturalWidth * k, fonte.naturalHeight * k);
    tons = suavizarImpresso(tonsDe({ data: g.getImageData(0, 0, W, H).data, width: W, height: H, channels: 4 }), W, H);
    acaso = Float32Array.from({ length: W * H }, () => Math.random());
    fase = Float32Array.from({ length: W * H }, () => Math.random() * 6.283);
    out = ctx.createImageData(W, H);
  };

  const pintar = (t: number) => {
    if (!W) return;
    const p = out.data;
    p.fill(0); // transparente: onde não há ponto, aparece o original
    const espalho = Math.sin(q * Math.PI) * 18;
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i++) {
        if (acaso[i] < q) continue;
        let j = i;
        if (espalho > 0) {
          const sx = Math.max(0, Math.min(W - 1, Math.round(x + Math.cos(fase[i]) * espalho)));
          const sy = Math.max(0, Math.min(H - 1, Math.round(y + Math.sin(fase[i]) * espalho)));
          j = sy * W + sx;
        }
        const c = tons[j] + (t ? 0.06 * Math.sin(t * 2 + fase[i]) : 0) > limiarBayer(x, y, 1) ? papel : tinta;
        const o = i * 4;
        p[o] = c[0]; p[o + 1] = c[1]; p[o + 2] = c[2]; p[o + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
  };

  const quadroAQuadro = (agora: number) => {
    raf = 0;
    if (!visivel) return;
    if (agora - antes >= 50) {
      antes = agora;
      q = alvo > q ? Math.min(alvo, q + 0.12) : Math.max(alvo, q - 0.12);
      pintar(pausado ? 0 : agora / 1000);
    }
    // parado quando nada muda: original à mostra, ou pausado com a transição concluída
    if (q !== alvo || (!pausado && q < 1)) raf = requestAnimationFrame(quadroAQuadro);
  };
  const acordar = () => {
    if (reduz.matches) { q = alvo; pintar(0); return; }
    if (!raf && visivel) raf = requestAnimationFrame(quadroAQuadro);
  };
  const mostrar = (v: boolean) => {
    alvo = v ? 1 : 0;
    quadro.setAttribute('aria-pressed', String(v));
    acordar();
  };

  quadro.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && mostrar(true));
  quadro.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && mostrar(false));
  quadro.addEventListener('click', (e) => {
    if ((e as PointerEvent).pointerType !== 'mouse') mostrar(alvo === 0);
  });
  quadro.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); mostrar(alvo === 0); }
  });
  pausa.addEventListener('click', () => {
    pausado = !pausado;
    pausa.textContent = pausado ? 'Retomar' : 'Pausar';
    acordar();
  });
  new ResizeObserver(() => { dimensionar(); pintar(0); acordar(); }).observe(quadro);
  new IntersectionObserver(([e]) => { visivel = e.isIntersecting; if (visivel) acordar(); }).observe(quadro);
}

const raiz = document.querySelector<HTMLElement>('[data-revela]');
if (raiz) {
  const papel = rgb(raiz.dataset.papel || '', [255, 201, 33]);
  const tinta = rgb(raiz.dataset.tinta || '', [20, 20, 20]);
  raiz.querySelectorAll<HTMLImageElement>('img[data-capa], .prosa img').forEach((img) => preparar(img, papel, tinta));
}
