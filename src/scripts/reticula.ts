// Retícula viva: anima uma ou mais imagens em duas tintas (dither), com a mesma conta da impressão da montagem
// (src/lib/filtros.js). Um elemento [data-reticula] traz as imagens em data-imagens (JSON) e as cores em
// data-papel / data-tinta. Dentro dele, podem estar: [data-ir] (abas), [data-pausa] (pausa), [data-segurar]
// (segura a troca enquanto o mouse está em cima). Troca de imagem dispara 'reticula:troca' no elemento.
// Sem JavaScript, ou com movimento reduzido, fica o <img class="reticula-fallback"> como está.
import { tonsDe, limiarBayer, suavizarImpresso } from '../lib/filtros.js';

const reduz = window.matchMedia('(prefers-reduced-motion: reduce)');

const cor = (h: string | undefined, reserva: number[]): number[] => {
  const m = /^#?([0-9a-f]{6})$/i.exec((h || '').trim());
  if (!m) return reserva;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const carregar = (url: string) =>
  new Promise<HTMLImageElement>((ok, falha) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => ok(i);
    i.onerror = () => falha(new Error(`imagem: ${url}`));
    i.src = url;
  });

class Retícula {
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  urls: string[] = [];
  imgs: HTMLImageElement[] = [];
  tons: Float32Array[] = [];
  papel: number[] = [255, 201, 33];
  tinta: number[] = [20, 20, 20];
  intervalo = 0;
  W = 0;
  H = 0;
  out: ImageData | null = null;
  delay = new Float32Array(0);
  phase = new Float32Array(0);
  cur = 0;
  prev = 0;
  t0 = -9;
  m: { x: number; y: number } | null = null;
  pausado = false;
  segurado = false;
  visivel = true;
  raf = 0;
  ultimo = 0;
  timer = 0;
  pausa: HTMLButtonElement | null = null;

  constructor(el: HTMLElement) {
    this.el = el;
    this.canvas = el.querySelector('canvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    this.pausa = el.querySelector('[data-pausa]');
  }

  get ativo() {
    return this.visivel && !document.hidden && !this.pausado && !reduz.matches;
  }

  async iniciar() {
    const el = this.el;
    this.urls = JSON.parse(el.dataset.imagens || '[]');
    this.papel = cor(el.dataset.papel, [255, 201, 33]);
    this.tinta = cor(el.dataset.tinta, [20, 20, 20]);
    this.intervalo = Number(el.dataset.intervalo || 0);
    this.cur = this.prev = Number(el.dataset.inicial || 0);
    if (!this.urls.length) return;

    try {
      this.imgs = await Promise.all(this.urls.map(carregar));
    } catch {
      return; // fica o fallback estático
    }

    this.ligarEventos();
    await this.dimensionar();
    this.pintar(0);
    el.classList.add('pronto');
    if (reduz.matches) {
      this.pausa?.setAttribute('hidden', '');
      return;
    }
    this.sincronizar();
  }

  ligarEventos() {
    const el = this.el;
    el.querySelectorAll<HTMLButtonElement>('[data-ir]').forEach((b) =>
      b.addEventListener('click', () => this.ir(Number(b.dataset.ir))),
    );
    this.pausa?.addEventListener('click', () => {
      this.pausado = !this.pausado;
      const p = this.pausa!;
      p.setAttribute('aria-pressed', String(this.pausado));
      p.setAttribute('aria-label', this.pausado ? 'Retomar animação' : 'Pausar animação');
      p.textContent = this.pausado ? '▶' : '❚❚';
      this.sincronizar();
    });
    el.querySelectorAll<HTMLElement>('[data-segurar]').forEach((s) => {
      s.addEventListener('pointerenter', () => (this.segurado = true));
      s.addEventListener('pointerleave', () => (this.segurado = false));
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || !this.out) return;
      const b = this.canvas.getBoundingClientRect();
      this.m = { x: ((e.clientX - b.left) / b.width) * this.W, y: ((e.clientY - b.top) / b.height) * this.H };
    });
    el.addEventListener('pointerleave', () => (this.m = null));
    new IntersectionObserver(([e]) => {
      this.visivel = e.isIntersecting;
      this.sincronizar();
    }).observe(el);
    document.addEventListener('visibilitychange', () => this.sincronizar());
    new ResizeObserver(() => {
      if (this.el.offsetWidth) this.dimensionar().then(() => this.pintar(0));
    }).observe(el);
  }

  // Tons de cada imagem na resolução da tela (1/3, como a impressão do site). Refeito se o tamanho muda.
  async dimensionar() {
    const W = Math.max(1, Math.round(this.el.offsetWidth / 3));
    const H = Math.max(1, Math.round(this.el.offsetHeight / 3));
    if (W === this.W && H === this.H && this.tons.length) return;
    this.W = W;
    this.H = H;
    this.canvas.width = W;
    this.canvas.height = H;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    this.tons = this.imgs.map((img) => {
      const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
      g.clearRect(0, 0, W, H);
      g.drawImage(img, (W - img.naturalWidth * k) / 2, (H - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
      const d = g.getImageData(0, 0, W, H);
      return suavizarImpresso(tonsDe({ data: d.data, width: W, height: H, channels: 4 }), W, H);
    });
    this.out = this.ctx.createImageData(W, H);
    this.phase = new Float32Array(W * H);
    this.delay = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) {
      this.phase[i] = Math.random() * 6.283;
      this.delay[i] = Math.random() * 0.5;
    }
  }

  // t em segundos; t = 0 desenha o quadro parado (sem a transição em curso).
  pintar(t: number) {
    if (!this.tons.length || !this.out) return;
    const { W, H } = this;
    const from = this.tons[this.prev], to = this.tons[this.cur];
    const q = t ? Math.min(1, (t - this.t0) / 1.4) : 1;
    const p = this.out.data;
    const m = this.m, R = 48;
    const [pr, pg, pb] = this.papel, [tr, tg, tb] = this.tinta;
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i++) {
        let sx = x, sy = y;
        if (m) {
          const dx = x - m.x, dy = y - m.y, d = Math.hypot(dx, dy);
          if (d < R && d > 0) {
            const f = (1 - d / R) * (14 + 4 * Math.sin(d * 0.35 - t * 6));
            sx = Math.max(0, Math.min(W - 1, Math.round(x - (dx / d) * f)));
            sy = Math.max(0, Math.min(H - 1, Math.round(y - (dy / d) * f)));
          }
        }
        const k = Math.max(0, Math.min(1, (q - this.delay[i]) * 2));
        const burst = Math.sin(k * Math.PI) * 26;
        if (burst > 0) {
          sx = Math.max(0, Math.min(W - 1, Math.round(sx + Math.cos(this.phase[i]) * burst)));
          sy = Math.max(0, Math.min(H - 1, Math.round(sy + Math.sin(this.phase[i]) * burst)));
        }
        const wave = 0.07 * Math.sin(x * 0.035 + t * 1.1) * Math.sin(y * 0.06 - t * 0.7);
        const shimmer = 0.11 * Math.sin(t * 2.4 + this.phase[i]);
        const j = sy * W + sx;
        const v = from[j] * (1 - k) + to[j] * k + wave + shimmer;
        const lit = v > limiarBayer(x, y, 1);
        const o = i * 4;
        p[o] = lit ? pr : tr;
        p[o + 1] = lit ? pg : tg;
        p[o + 2] = lit ? pb : tb;
        p[o + 3] = 255;
      }
    }
    this.ctx.putImageData(this.out, 0, 0);
  }

  frame = (agora: number) => {
    this.raf = requestAnimationFrame(this.frame);
    if (agora - this.ultimo < 50) return; // ~20 quadros por segundo bastam para a retícula
    this.ultimo = agora;
    this.pintar(agora / 1000);
  };

  ligar() {
    if (!this.raf) {
      this.ultimo = 0;
      this.raf = requestAnimationFrame(this.frame);
    }
    if (this.urls.length > 1 && this.intervalo > 0 && !this.timer) {
      this.timer = window.setInterval(() => {
        if (!this.segurado) this.ir(this.cur + 1);
      }, this.intervalo);
    }
  }

  desligar() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearInterval(this.timer);
    this.timer = 0;
  }

  sincronizar() {
    if (this.ativo) {
      this.ligar();
    } else {
      this.desligar();
      if (this.tons.length) {
        this.prev = this.cur;
        this.pintar(0);
      }
    }
  }

  ir(i: number) {
    const n = this.urls.length;
    if (!n) return;
    this.prev = this.cur;
    this.cur = ((i % n) + n) % n;
    this.t0 = performance.now() / 1000;
    if (!this.ativo) {
      this.prev = this.cur;
      this.pintar(0);
    }
    this.el.dispatchEvent(new CustomEvent('reticula:troca', { detail: { indice: this.cur }, bubbles: true }));
  }
}

document.querySelectorAll<HTMLElement>('[data-reticula]').forEach((el) => {
  if (el.dataset.iniciado) return;
  el.dataset.iniciado = '1';
  new Retícula(el).iniciar();
});
