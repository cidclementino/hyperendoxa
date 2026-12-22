// Hyperendoxa · API do site (Cloudflare Worker + D1 + R2)
//
// Nada de conteúdo mora no git: edições, ensaios, assinantes e ajustes ficam no D1 "hyperendoxa";
// as ilustrações, no R2 "hyperendoxa-imagens"; os episódios do podcast vêm do feed do Spotify.
//
// Bindings (wrangler.toml): DB (D1), IMAGENS (R2), EMAIL (Email Service, opcional)
// Secrets: HYPERENDOXA_SENHA -> senha do painel (Authorization: Bearer <senha>)
//          GH_TOKEN          -> token do GitHub (fine-grained, só este repositório, Actions: read and write)
//                               para pedir a geração do site depois de cada publicação
//
// Rotas públicas
//   GET  /api/site                 -> edições publicadas (com os ensaios, sem o texto), último episódio, tipos
//   GET  /api/ensaios/:slug        -> ensaio publicado completo (Markdown)
//   GET  /api/podcast              -> episódios lidos do feed do Spotify
//   GET  /img/<chave>              -> ilustração (R2)
//   POST /api/assinar              -> inscrição na lista (JSON {email} ou formulário)
//   GET  /api/confirmar?t=         -> confirma a inscrição
//   GET  /api/sair?t=              -> cancela a inscrição
// Rotas do painel (senha)
//   GET    /api/admin/resumo
//   GET    /api/admin/edicoes             POST /api/admin/edicoes
//   PUT    /api/admin/edicoes/:id         DELETE /api/admin/edicoes/:id
//   GET    /api/admin/ensaios             POST /api/admin/ensaios
//   GET    /api/admin/ensaios/:id         PUT /api/admin/ensaios/:id      DELETE /api/admin/ensaios/:id
//   PUT    /api/admin/imagens?nome=       -> grava ilustração (corpo binário) e devolve a chave
//   GET    /api/admin/podcast             -> relê o feed agora
//   GET    /api/admin/config              PUT /api/admin/config
//   GET    /api/admin/assinantes          POST /api/admin/assinantes      DELETE /api/admin/assinantes/:id
//   GET    /api/admin/assinantes.csv
//   GET    /api/admin/envios
//   POST   /api/admin/edicoes/:id/aviso   -> {modo:'teste', para} ou {modo:'lista'} (continua um envio parado)
//   GET    /api/admin/gerar               POST /api/admin/gerar

const SITE = 'https://hyperendoxa.com';
const REPO = 'cidclementino/hyperendoxa';
const WORKFLOW = 'site.yml';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, PUT, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};
const MAX_IMG = 15 * 1024 * 1024;
const MAX_TEXTO = 600 * 1024;
const EMAIL_OK = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const RSS_MS = 60 * 60 * 1000;
const LOTE_ENVIO = 400; // emails por chamada (cada envio é uma subrequisição)

// ---------------------------------------------------------------- utilidades

const agora = () => new Date().toISOString();
const novoId = (p) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...extra } });
const erro = (msg, status = 400) => json({ erro: msg }, status);

function slugify(t) {
  return String(t || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'ensaio';
}

function autorizado(request, env) {
  const senha = env.HYPERENDOXA_SENHA;
  if (!senha) return false;
  const auth = request.headers.get('Authorization') || '';
  const dada = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (dada.length !== senha.length) return false;
  let dif = 0;
  for (let i = 0; i < senha.length; i++) dif |= dada.charCodeAt(i) ^ senha.charCodeAt(i);
  return dif === 0;
}

async function lerConfig(db, chave, padrao = null) {
  const r = await db.prepare('SELECT valor FROM config WHERE chave = ?').bind(chave).first();
  if (!r) return padrao;
  try { return JSON.parse(r.valor); } catch { return r.valor; }
}
async function gravarConfig(db, chave, valor) {
  const v = typeof valor === 'string' ? valor : JSON.stringify(valor);
  await db.prepare('INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
    .bind(chave, v).run();
}

const urlImagem = (base, chave) => (chave ? `${base}/img/${chave}` : '');

// Filtro de impressão das ilustrações. O ensaio escolhe; sem escolha, vale o padrão do site.
// A impressão em si acontece na montagem (site), não aqui: o original nunca é alterado no R2.
const FILTROS_OK = ['', 'original', 'dither', 'nuked'];
const FILTRO_PADRAO = { tipo: 'dither', escala: 0 };

export function filtroDoEnsaio(e, padrao) {
  const escolhido = FILTROS_OK.includes(e.filtro) ? e.filtro : '';
  const tipo = escolhido || (FILTROS_OK.includes(padrao?.tipo) ? padrao.tipo : '') || 'original';
  const escala = Number((escolhido ? e.filtro_escala : padrao?.escala) || 0);
  return { tipo, escala: Number.isFinite(escala) ? Math.min(4, Math.max(0, escala)) : 0 };
}

// Slide 0 do hero: sempre o primeiro. Os campos vêm do painel (Ajustes → Hero da home); sem configuração, valem os padrões.
const HERO_PADRAO = {
  kicker: 'Edição 01 · em preparo',
  titulo: 'Ensaios sobre arquitetura, design, história e os símbolos que moldam o ambiente construído.',
  texto: 'Quatro ensaios, publicados juntos, uma vez por mês.',
  credito: 'Praça Antenor Navarro, João Pessoa · foto de Rogerio121402 · CC BY-SA 4.0',
  foto: '',
};
const CHAVE_FOTO_OK = /^ilustracoes\/[a-z0-9._-]{1,120}$/i;

async function heroPublico(db, base) {
  const h = { ...HERO_PADRAO, ...((await lerConfig(db, 'hero', null)) || {}) };
  return {
    kicker: String(h.kicker || ''), titulo: String(h.titulo || ''), texto: String(h.texto || ''),
    credito: String(h.credito || ''),
    foto: h.foto ? urlImagem(base, h.foto) : '',   // vazio = foto padrão do site (hero.png)
  };
}

function ensaioPublico(e, base, comTexto = false, padraoFiltro = FILTRO_PADRAO) {
  const out = {
    slug: e.slug, tipo: e.tipo, ordem: e.ordem, capa: !!e.capa, titulo: e.titulo, linha_fina: e.linha_fina,
    autores: JSON.parse(e.autores || '[]'), tempo_leitura: e.tempo_leitura, ilustracao: urlImagem(base, e.ilustracao),
    filtro: filtroDoEnsaio(e, padraoFiltro),
  };
  if (comTexto) { out.texto = e.texto; out.edicao = e.edicao_numero; out.mes = e.edicao_mes; }
  return out;
}

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// ---------------------------------------------------------------- geração do site (GitHub Actions)

async function pedirGeracao(env, motivo) {
  if (!env.GH_TOKEN) {
    const estado = { quando: agora(), motivo, ok: false, erro: 'sem GH_TOKEN' };
    await gravarConfig(env.DB, 'gerar:pedido', estado);
    return estado;
  }
  let r, txt = '';
  try {
    r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GH_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'hyperendoxa-worker',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main' }),
    });
    if (!r.ok) txt = (await r.text()).slice(0, 200);
  } catch (e) {
    txt = e.message;
  }
  const estado = { quando: agora(), motivo, ok: !!r?.ok, status: r?.status || 0, ...(txt ? { erro: txt } : {}) };
  await gravarConfig(env.DB, 'gerar:pedido', estado);
  return estado;
}

// ---------------------------------------------------------------- podcast (feed do Spotify)

function tag(xml, nome) {
  const m = xml.match(new RegExp(`<${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</${nome}>`, 'i'));
  if (!m) return '';
  return m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim();
}
function atributo(xml, nome, attr) {
  const m = xml.match(new RegExp(`<${nome}\\s[^>]*${attr}="([^"]*)"`, 'i'));
  return m ? m[1] : '';
}
function semHtml(s) {
  return String(s).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}
function duracao(d) {
  if (!d) return '';
  if (/^\d+$/.test(d)) {
    const s = Number(d); const h = Math.floor(s / 3600); const m = Math.round((s % 3600) / 60);
    return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
  }
  const p = d.split(':').map(Number);
  if (p.length === 3) return p[0] ? `${p[0]} h ${String(p[1]).padStart(2, '0')} min` : `${p[1]} min`;
  if (p.length === 2) return `${p[0]} min`;
  return d;
}

async function lerFeed(env, forcar = false) {
  const url = await lerConfig(env.DB, 'spotify_rss', '');
  if (!url) return { configurado: false, episodios: [] };
  const cache = await lerConfig(env.DB, 'podcast:cache', null);
  if (!forcar && cache && cache.url === url && Date.now() - Date.parse(cache.lido_em) < RSS_MS) return cache;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'hyperendoxa-worker' } });
    if (!r.ok) throw new Error(`feed respondeu ${r.status}`);
    const xml = await r.text();
    const canal = xml.split(/<item[\s>]/i)[0];
    const itens = xml.split(/<item[\s>]/i).slice(1).map((b) => b.split(/<\/item>/i)[0]);
    const total = itens.length;
    const episodios = itens.map((it, i) => ({
      guid: tag(it, 'guid') || tag(it, 'link'),
      numero: Number(tag(it, 'itunes:episode')) || total - i,
      titulo: semHtml(tag(it, 'title')),
      descricao: semHtml(tag(it, 'description') || tag(it, 'itunes:summary')).slice(0, 600),
      data: new Date(tag(it, 'pubDate') || 0).toISOString(),
      duracao: duracao(tag(it, 'itunes:duration')),
      link: tag(it, 'link'),
      audio: atributo(it, 'enclosure', 'url'),
      imagem: atributo(it, 'itunes:image', 'href'),
    })).sort((a, b) => b.data.localeCompare(a.data));
    const dados = {
      configurado: true, url, lido_em: agora(), ok: true,
      programa: { titulo: semHtml(tag(canal, 'title')), link: tag(canal, 'link'), imagem: atributo(canal, 'itunes:image', 'href') },
      episodios,
    };
    await gravarConfig(env.DB, 'podcast:cache', dados);
    return dados;
  } catch (e) {
    const dados = { ...(cache || { episodios: [] }), configurado: true, url, ok: false, erro: e.message, tentado_em: agora() };
    await gravarConfig(env.DB, 'podcast:cache', dados);
    return dados;
  }
}

// ---------------------------------------------------------------- leitura pública

async function site(env, base) {
  const db = env.DB;
  const tipos = await lerConfig(db, 'tipos', []);
  const visiveis = tipos.filter((t) => t.no_site).map((t) => t.nome);
  const edicoes = (await db.prepare("SELECT * FROM edicoes WHERE status = 'publicada' ORDER BY numero DESC").all()).results;
  const ensaios = (await db.prepare(
    "SELECT e.* FROM ensaios e JOIN edicoes d ON d.id = e.edicao_id WHERE d.status = 'publicada' AND e.status = 'pronto' AND e.ilustracao <> '' AND e.texto <> '' ORDER BY e.ordem",
  ).all()).results.filter((e) => visiveis.includes(e.tipo));
  const feed = await lerFeed(env);
  const ultimo = feed.episodios?.[0] || null;
  const padraoFiltro = await lerConfig(db, 'filtro_padrao', FILTRO_PADRAO);
  return {
    gerado_em: agora(),
    edicoes: edicoes.map((d) => ({
      numero: d.numero, mes: d.mes, publicada_em: d.publicada_em,
      ensaios: ensaios.filter((e) => e.edicao_id === d.id).map((e) => ensaioPublico(e, base, false, padraoFiltro)),
    })).filter((d) => d.ensaios.length > 0),
    proxima: (await db.prepare('SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM edicoes WHERE status = ?').bind('publicada').first()).n,
    podcast: ultimo ? { ...ultimo, programa: feed.programa } : null,
    hero: await heroPublico(db, base),
  };
}

async function ensaioPorSlug(env, base, slug) {
  const tipos = await lerConfig(env.DB, 'tipos', []);
  const e = await env.DB.prepare(
    `SELECT e.*, d.numero AS edicao_numero, d.mes AS edicao_mes FROM ensaios e JOIN edicoes d ON d.id = e.edicao_id
     WHERE e.slug = ? AND d.status = 'publicada' AND e.status = 'pronto' AND e.ilustracao <> '' AND e.texto <> ''`,
  ).bind(slug).first();
  if (!e || !tipos.some((t) => t.nome === e.tipo && t.no_site)) return null;
  return ensaioPublico(e, base, true, await lerConfig(env.DB, 'filtro_padrao', FILTRO_PADRAO));
}

async function imagem(request, env, chave) {
  const obj = await env.IMAGENS.get(chave);
  if (!obj) return erro('imagem não encontrada', 404);
  const h = new Headers(CORS);
  obj.writeHttpMetadata(h);
  h.set('ETag', obj.httpEtag);
  h.set('Cache-Control', 'public, max-age=31536000, immutable');
  if (request.method === 'HEAD') return new Response(null, { headers: h });
  return new Response(obj.body, { headers: h });
}

// ---------------------------------------------------------------- lista de email

// As duas cores vêm da marca (esquema principal da Hyperendoxa). Email não lê CSS de fora: elas entram no próprio HTML.
// A reserva só vale se a marca não responder.
const MARCA_JSON = 'https://marca.odisse.com.br/odisse.json';
async function coresMarca() {
  try {
    const r = await fetch(MARCA_JSON, { cf: { cacheTtl: 300, cacheEverything: true } });
    const d = await r.json();
    const id = d.nucleos.find((n) => n.id === 'hyperendoxa').esquemas.principal;
    const e = d.esquemas.find((x) => x.id === id);
    const cor = (k) => d.paleta.find((p) => p.id === e[k]).valor;
    return { fundo: cor('fundo'), texto: cor('texto') };
  } catch (e) {
    console.warn('marca: sem as cores', e);
    return { fundo: '#FFC921', texto: '#141414' };
  }
}

async function paginaSimples(titulo, texto) {
  const c = await coresMarca();
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(titulo)} · Hyperendoxa</title><meta name="robots" content="noindex">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:${c.fundo};color:${c.texto};font-family:Georgia,serif}
main{max-width:560px;padding:40px}h1{font-family:Arial Black,Arial,sans-serif;font-size:44px;line-height:1;margin:0 0 20px}
p{font-size:21px;line-height:1.45}a{color:${c.texto}}</style></head>
<body><main><h1>${escHtml(titulo)}</h1><p>${texto}</p><p><a href="${SITE}">Voltar para a Hyperendoxa</a></p></main></body></html>`,
  { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function remetente(db) {
  return lerConfig(db, 'remetente', { email: 'edicoes@hyperendoxa.com', nome: 'Hyperendoxa', responder_para: 'contato@hyperendoxa.com' });
}

async function enviarEmail(env, { para, assunto, html, texto, cabecalhos = {} }) {
  if (!env.EMAIL) throw Object.assign(new Error('Envio de email ainda não ligado (EMAIL_ATIVO).'), { code: 'SEM_EMAIL' });
  const r = await remetente(env.DB);
  return env.EMAIL.send({
    from: { email: r.email, name: r.nome },
    to: para,
    replyTo: r.responder_para || undefined,
    subject: assunto,
    html,
    text: texto,
    headers: cabecalhos,
  });
}

async function assinar(request, env, base) {
  const tipo = request.headers.get('Content-Type') || '';
  let email = '', viaForm = false;
  if (tipo.includes('application/json')) {
    email = (await request.json().catch(() => ({}))).email || '';
  } else {
    viaForm = true;
    email = (await request.formData().catch(() => new FormData())).get('email') || '';
  }
  email = String(email).trim().toLowerCase();
  const responder = (ok, msg) => viaForm
    ? Response.redirect(`${SITE}/?assinatura=${ok ? 'ok' : 'erro'}#assinar`, 303)
    : json({ ok, mensagem: msg }, ok ? 200 : 400);
  if (!EMAIL_OK.test(email) || email.length > 254) return responder(false, 'Email inválido.');

  const db = env.DB;
  const existente = await db.prepare('SELECT * FROM assinantes WHERE email = ?').bind(email).first();
  if (existente?.status === 'ativo') return responder(true, 'Você já está na lista.');

  const liberado = (await lerConfig(db, 'envio_liberado', false)) === true && !!env.EMAIL;
  const token = crypto.randomUUID().replace(/-/g, '');
  const status = liberado ? 'pendente' : 'ativo';
  if (existente) {
    await db.prepare('UPDATE assinantes SET status = ?, token = ?, saiu_em = NULL, confirmado_em = ? WHERE id = ?')
      .bind(status, token, liberado ? null : agora(), existente.id).run();
  } else {
    await db.prepare('INSERT INTO assinantes (id, email, status, token, origem, criado_em, confirmado_em) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(novoId('ass'), email, status, token, 'site', agora(), liberado ? null : agora()).run();
  }
  if (liberado) {
    const link = `${base}/api/confirmar?t=${token}`;
    try {
      await enviarEmail(env, {
        para: email,
        assunto: 'Confirme sua inscrição na Hyperendoxa',
        html: await emailConfirmacao(link),
        texto: `Para receber o aviso mensal da Hyperendoxa, confirme sua inscrição: ${link}`,
      });
    } catch (e) {
      return responder(false, 'Não foi possível enviar o email de confirmação agora.');
    }
    return responder(true, 'Quase lá: confirme no email que acabamos de enviar.');
  }
  return responder(true, 'Inscrição feita. Você recebe o aviso da próxima edição.');
}

async function emailConfirmacao(link) {
  const c = await coresMarca();
  return `<!doctype html><html><body style="margin:0;background:${c.fundo};font-family:Georgia,serif;color:${c.texto}">
<table width="100%" cellpadding="0" cellspacing="0" style="background:${c.fundo}"><tr><td style="padding:40px 24px">
<table width="560" align="center" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="font-family:Arial Black,Arial,sans-serif;font-size:28px;font-weight:900">HY.XA</td></tr>
<tr><td style="padding:28px 0 12px;font-size:22px;line-height:1.4">Falta um passo para receber o aviso mensal da Hyperendoxa.</td></tr>
<tr><td style="padding:16px 0"><a href="${link}" style="display:inline-block;background:${c.texto};color:${c.fundo};padding:14px 22px;font-family:Arial,sans-serif;font-weight:700;text-decoration:none">Confirmar inscrição</a></td></tr>
<tr><td style="padding-top:20px;font-family:Courier New,monospace;font-size:12px">Se não foi você, ignore este email.</td></tr>
</table></td></tr></table></body></html>`;
}

async function confirmar(env, t) {
  if (!t) return paginaSimples('Link inválido', 'Este link de confirmação não é válido.');
  const a = await env.DB.prepare('SELECT * FROM assinantes WHERE token = ?').bind(t).first();
  if (!a) return paginaSimples('Link inválido', 'Este link de confirmação não é válido ou já foi usado.');
  if (a.status !== 'ativo') {
    await env.DB.prepare("UPDATE assinantes SET status = 'ativo', confirmado_em = ?, saiu_em = NULL WHERE id = ?").bind(agora(), a.id).run();
  }
  return paginaSimples('Inscrição confirmada', 'Você vai receber um aviso por email sempre que uma nova edição da Hyperendoxa for publicada.');
}

async function sair(env, t) {
  if (!t) return paginaSimples('Link inválido', 'Este link não é válido.');
  const a = await env.DB.prepare('SELECT * FROM assinantes WHERE token = ?').bind(t).first();
  if (!a) return paginaSimples('Link inválido', 'Este link não é válido.');
  if (a.status !== 'saiu') {
    await env.DB.prepare("UPDATE assinantes SET status = 'saiu', saiu_em = ? WHERE id = ?").bind(agora(), a.id).run();
  }
  return paginaSimples('Inscrição cancelada', 'Você não vai mais receber os avisos da Hyperendoxa.');
}

// ---------------------------------------------------------------- aviso da edição

async function montarAviso(env, base, edicao) {
  const c = await coresMarca();
  const tipos = await lerConfig(env.DB, 'tipos', []);
  const visiveis = tipos.filter((t) => t.no_site).map((t) => t.nome);
  const ensaios = (await env.DB.prepare("SELECT * FROM ensaios WHERE edicao_id = ? AND status = 'pronto' ORDER BY ordem")
    .bind(edicao.id).all()).results.filter((e) => visiveis.includes(e.tipo));
  const n = String(edicao.numero).padStart(2, '0');
  const assunto = `Hyperendoxa · Edição ${n}${edicao.mes ? ` · ${edicao.mes}` : ''}`;
  const itensHtml = ensaios.map((e) => `
<tr><td style="padding:20px 0;border-bottom:1px solid ${c.texto}">
<div style="font-family:Courier New,monospace;font-size:12px;text-transform:uppercase;letter-spacing:1px">${escHtml(e.tipo)}${e.capa ? ' · capa' : ''}</div>
<a href="${SITE}/ensaios/${e.slug}/" style="color:${c.texto};text-decoration:none;font-size:26px;line-height:1.15;display:block;padding:6px 0">${escHtml(e.titulo)}</a>
<div style="font-size:16px;line-height:1.4">${escHtml(e.linha_fina)}</div></td></tr>`).join('');
  const html = (linkSair) => `<!doctype html><html><body style="margin:0;background:${c.fundo};font-family:Georgia,serif;color:${c.texto}">
<table width="100%" cellpadding="0" cellspacing="0" style="background:${c.fundo}"><tr><td style="padding:40px 24px">
<table width="600" align="center" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td style="font-family:Arial Black,Arial,sans-serif;font-size:28px;font-weight:900;padding-bottom:8px">HY.XA</td></tr>
<tr><td style="font-family:Courier New,monospace;font-size:12px;text-transform:uppercase;letter-spacing:1px;padding-bottom:28px;border-bottom:2px solid ${c.texto}">Edição ${n}${edicao.mes ? ` · ${escHtml(edicao.mes)}` : ''} · ${ensaios.length} ${ensaios.length === 1 ? 'ensaio' : 'ensaios'}</td></tr>
<tr><td style="padding:28px 0 8px;font-family:Arial Black,Arial,sans-serif;font-size:34px;line-height:1;font-weight:900">A nova edição está no ar.</td></tr>
${itensHtml}
<tr><td style="padding:28px 0"><a href="${SITE}/" style="display:inline-block;background:${c.texto};color:${c.fundo};padding:14px 22px;font-family:Arial,sans-serif;font-weight:700;text-decoration:none">Ler a edição</a></td></tr>
<tr><td style="padding-top:28px;border-top:2px solid ${c.texto};font-family:Courier New,monospace;font-size:12px;line-height:1.6">
Hyperendoxa · uma publicação do Odisse · João Pessoa, PB<br>
Você recebe este aviso porque se inscreveu em hyperendoxa.com. <a href="${linkSair}" style="color:${c.texto}">Cancelar inscrição</a></td></tr>
</table></td></tr></table></body></html>`;
  const texto = (linkSair) => [
    `Hyperendoxa · Edição ${n}${edicao.mes ? ` · ${edicao.mes}` : ''}`, '', 'A nova edição está no ar.', '',
    ...ensaios.map((e) => `${e.titulo}\n${e.linha_fina}\n${SITE}/ensaios/${e.slug}/\n`),
    `Cancelar inscrição: ${linkSair}`,
  ].join('\n');
  return { assunto, html, texto, ensaios: ensaios.length };
}

async function enviarAviso(env, base, edicaoId, corpo) {
  const db = env.DB;
  const edicao = await db.prepare('SELECT * FROM edicoes WHERE id = ?').bind(edicaoId).first();
  if (!edicao) return erro('edição não encontrada', 404);
  if (!env.EMAIL) return erro('O envio de email ainda não está ligado. Veja Ajustes → Lista de email.', 409);
  const aviso = await montarAviso(env, base, edicao);
  if (!aviso.ensaios) return erro('Esta edição não tem ensaios prontos.', 409);

  if (corpo.modo === 'teste') {
    const para = String(corpo.para || '').trim();
    if (!EMAIL_OK.test(para)) return erro('Email de teste inválido.');
    const link = `${base}/api/sair?t=teste`;
    try {
      await enviarEmail(env, { para, assunto: `[Teste] ${aviso.assunto}`, html: aviso.html(link), texto: aviso.texto(link) });
    } catch (e) {
      return erro(`Falhou: ${e.code || ''} ${e.message}`.trim(), 502);
    }
    await db.prepare('INSERT INTO envios (id, edicao_id, modo, assunto, criado_em, concluido_em, total, enviados) VALUES (?, ?, ?, ?, ?, ?, 1, 1)')
      .bind(novoId('env'), edicao.id, 'teste', aviso.assunto, agora(), agora()).run();
    return json({ ok: true, mensagem: `Teste enviado para ${para}.` });
  }

  if (corpo.modo !== 'lista') return erro('modo inválido');
  if ((await lerConfig(db, 'envio_liberado', false)) !== true) {
    return erro('O envio para a lista está desligado. Ative em Ajustes → Lista de email depois de assinar o Workers Paid.', 409);
  }
  if (edicao.status !== 'publicada') return erro('Publique a edição antes de enviar o aviso.', 409);

  // um envio por edição; chamar de novo continua de onde parou
  let envio = await db.prepare("SELECT * FROM envios WHERE edicao_id = ? AND modo = 'lista' ORDER BY criado_em DESC LIMIT 1")
    .bind(edicao.id).first();
  const total = (await db.prepare("SELECT COUNT(*) AS n FROM assinantes WHERE status = 'ativo'").first()).n;
  if (!envio) {
    envio = { id: novoId('env') };
    await db.prepare('INSERT INTO envios (id, edicao_id, modo, assunto, criado_em, total) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(envio.id, edicao.id, 'lista', aviso.assunto, agora(), total).run();
  }
  const pendentes = (await db.prepare(
    `SELECT a.id, a.email, a.token FROM assinantes a WHERE a.status = 'ativo'
     AND NOT EXISTS (SELECT 1 FROM envio_destinos d WHERE d.envio_id = ? AND d.assinante_id = a.id AND d.status = 'enviado')
     LIMIT ?`,
  ).bind(envio.id, LOTE_ENVIO).all()).results;

  let enviados = 0, falhas = 0, ultimoErro = null;
  for (const a of pendentes) {
    const link = `${base}/api/sair?t=${a.token}`;
    let st = 'enviado', msg = null;
    try {
      await enviarEmail(env, {
        para: a.email, assunto: aviso.assunto, html: aviso.html(link), texto: aviso.texto(link),
        cabecalhos: { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      });
      enviados++;
    } catch (e) {
      st = 'falhou'; msg = `${e.code || ''} ${e.message}`.trim(); falhas++; ultimoErro = msg;
      if (['E_DAILY_LIMIT_EXCEEDED', 'E_RATE_LIMIT_EXCEEDED', 'E_ACCOUNT_SUSPENDED', 'E_EMAIL_SENDING_NOT_READY'].includes(e.code)) {
        await db.prepare('INSERT OR REPLACE INTO envio_destinos VALUES (?, ?, ?, ?, ?)').bind(envio.id, a.id, st, msg, agora()).run();
        break;
      }
    }
    await db.prepare('INSERT OR REPLACE INTO envio_destinos VALUES (?, ?, ?, ?, ?)').bind(envio.id, a.id, st, msg, agora()).run();
  }
  const cont = await db.prepare(
    "SELECT SUM(status = 'enviado') AS ok, SUM(status = 'falhou') AS falhou FROM envio_destinos WHERE envio_id = ?",
  ).bind(envio.id).first();
  const restam = Math.max(0, total - (cont.ok || 0));
  await db.prepare('UPDATE envios SET total = ?, enviados = ?, falhas = ?, ultimo_erro = COALESCE(?, ultimo_erro), concluido_em = ? WHERE id = ?')
    .bind(total, cont.ok || 0, cont.falhou || 0, ultimoErro, restam === 0 ? agora() : null, envio.id).run();
  return json({ ok: true, enviados_agora: enviados, falhas_agora: falhas, enviados: cont.ok || 0, total, restam, ultimo_erro: ultimoErro });
}

// ---------------------------------------------------------------- painel

async function lerCorpo(request) {
  try { return await request.json(); } catch { return null; }
}

async function admin(request, env, partes, url, base, ctx) {
  const db = env.DB;
  const m = request.method;
  const [, , recurso, id, acao] = partes; // api admin recurso id acao

  if (recurso === 'resumo' && m === 'GET') {
    const c = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM edicoes) AS edicoes,
      (SELECT COUNT(*) FROM edicoes WHERE status = 'publicada') AS publicadas,
      (SELECT COUNT(*) FROM ensaios) AS ensaios,
      (SELECT COUNT(*) FROM assinantes WHERE status = 'ativo') AS assinantes`).first();
    return json({ ...c, gerar: await lerConfig(db, 'gerar:pedido', null), email_ligado: !!env.EMAIL,
      envio_liberado: (await lerConfig(db, 'envio_liberado', false)) === true, gh_token: !!env.GH_TOKEN });
  }

  // ---- edições
  if (recurso === 'edicoes') {
    if (!id && m === 'GET') {
      const eds = (await db.prepare(`SELECT d.*, (SELECT COUNT(*) FROM ensaios e WHERE e.edicao_id = d.id) AS n_ensaios,
        (SELECT COUNT(*) FROM ensaios e WHERE e.edicao_id = d.id AND e.status = 'pronto') AS n_prontos
        FROM edicoes d ORDER BY numero DESC`).all()).results;
      const envios = (await db.prepare("SELECT * FROM envios WHERE modo = 'lista' ORDER BY criado_em DESC").all()).results;
      return json(eds.map((d) => ({ ...d, aviso: envios.find((x) => x.edicao_id === d.id) || null })));
    }
    if (!id && m === 'POST') {
      const b = (await lerCorpo(request)) || {};
      const numero = Number(b.numero) || (await db.prepare('SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM edicoes').first()).n;
      const novo = { id: novoId('edc'), numero, mes: String(b.mes || '').slice(0, 60) };
      try {
        await db.prepare('INSERT INTO edicoes (id, numero, mes, criada_em, atualizada_em) VALUES (?, ?, ?, ?, ?)')
          .bind(novo.id, novo.numero, novo.mes, agora(), agora()).run();
      } catch { return erro(`Já existe uma Edição ${numero}.`, 409); }
      return json(novo, 201);
    }
    if (id && acao === 'aviso' && m === 'POST') return enviarAviso(env, base, id, (await lerCorpo(request)) || {});
    if (id && m === 'PUT') {
      const atual = await db.prepare('SELECT * FROM edicoes WHERE id = ?').bind(id).first();
      if (!atual) return erro('edição não encontrada', 404);
      const b = (await lerCorpo(request)) || {};
      const status = b.status === 'publicada' ? 'publicada' : 'rascunho';
      const publicadaEm = status === 'publicada' ? (atual.publicada_em || agora()) : null;
      try {
        await db.prepare('UPDATE edicoes SET numero = ?, mes = ?, status = ?, publicada_em = ?, atualizada_em = ? WHERE id = ?')
          .bind(Number(b.numero) || atual.numero, String(b.mes ?? atual.mes).slice(0, 60), status, publicadaEm, agora(), id).run();
      } catch { return erro('Já existe outra edição com esse número.', 409); }
      if (status === 'publicada' || atual.status === 'publicada') ctx.waitUntil(pedirGeracao(env, `edição ${atual.numero}`));
      return json({ ok: true });
    }
    if (id && m === 'DELETE') {
      const atual = await db.prepare('SELECT * FROM edicoes WHERE id = ?').bind(id).first();
      if (!atual) return erro('edição não encontrada', 404);
      if (atual.status === 'publicada') return erro('Despublique a edição antes de apagar.', 409);
      await db.prepare('UPDATE ensaios SET edicao_id = NULL WHERE edicao_id = ?').bind(id).run();
      await db.prepare('DELETE FROM edicoes WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  // ---- ensaios
  if (recurso === 'ensaios') {
    if (!id && m === 'GET') {
      const rs = (await db.prepare(`SELECT e.id, e.slug, e.edicao_id, e.ordem, e.capa, e.tipo, e.titulo, e.linha_fina, e.autores,
        e.status, e.ilustracao, e.filtro, e.filtro_escala, e.atualizado_em, length(e.texto) AS tamanho, d.numero AS edicao_numero, d.status AS edicao_status
        FROM ensaios e LEFT JOIN edicoes d ON d.id = e.edicao_id ORDER BY d.numero DESC, e.ordem, e.atualizado_em DESC`).all()).results;
      return json(rs.map((e) => ({ ...e, autores: JSON.parse(e.autores || '[]'), ilustracao_url: urlImagem(base, e.ilustracao) })));
    }
    if (!id && m === 'POST') {
      const b = (await lerCorpo(request)) || {};
      const titulo = String(b.titulo || 'Novo ensaio').slice(0, 300);
      let slug = slugify(b.slug || titulo);
      if (await db.prepare('SELECT 1 FROM ensaios WHERE slug = ?').bind(slug).first()) slug = `${slug}-${Date.now().toString(36)}`;
      const novo = novoId('ens');
      await db.prepare('INSERT INTO ensaios (id, slug, edicao_id, titulo, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(novo, slug, b.edicao_id || null, titulo, agora(), agora()).run();
      return json({ id: novo, slug }, 201);
    }
    if (id && m === 'GET') {
      const e = await db.prepare('SELECT * FROM ensaios WHERE id = ?').bind(id).first();
      if (!e) return erro('ensaio não encontrado', 404);
      return json({ ...e, autores: JSON.parse(e.autores || '[]'), ilustracao_url: urlImagem(base, e.ilustracao) });
    }
    if (id && m === 'PUT') {
      const atual = await db.prepare('SELECT e.*, d.status AS edicao_status FROM ensaios e LEFT JOIN edicoes d ON d.id = e.edicao_id WHERE e.id = ?').bind(id).first();
      if (!atual) return erro('ensaio não encontrado', 404);
      const b = (await lerCorpo(request)) || {};
      const texto = String(b.texto ?? atual.texto);
      if (texto.length > MAX_TEXTO) return erro('Texto grande demais.', 413);
      const slug = slugify(b.slug || atual.slug);
      if (slug !== atual.slug && await db.prepare('SELECT 1 FROM ensaios WHERE slug = ? AND id <> ?').bind(slug, id).first()) {
        return erro('Outro ensaio já usa esse endereço.', 409);
      }
      const edicaoId = b.edicao_id === undefined ? atual.edicao_id : (b.edicao_id || null);
      const capa = b.capa === undefined ? atual.capa : (b.capa ? 1 : 0);
      const ilustracaoAntiga = atual.ilustracao;
      const ilustracao = b.ilustracao === undefined ? atual.ilustracao : String(b.ilustracao || '');
      if (b.filtro !== undefined && !FILTROS_OK.includes(b.filtro)) return erro('Filtro desconhecido.');
      const filtro = b.filtro === undefined ? (atual.filtro || '') : b.filtro;
      const filtroEscala = Math.min(4, Math.max(0, Number(b.filtro_escala ?? atual.filtro_escala) || 0));
      const autores = Array.isArray(b.autores) ? b.autores.map((x) => String(x).trim()).filter(Boolean) : JSON.parse(atual.autores || '[]');
      const statusFinal = b.status === 'pronto' ? 'pronto' : (b.status === 'rascunho' ? 'rascunho' : atual.status);
      if (statusFinal === 'pronto') {
        if (!ilustracao) return erro('Para publicar, o ensaio precisa de uma ilustração de capa.', 422);
        if (!texto.trim()) return erro('Para publicar, o ensaio precisa de texto.', 422);
      }
      const stmts = [];
      if (capa && edicaoId) stmts.push(db.prepare('UPDATE ensaios SET capa = 0 WHERE edicao_id = ? AND id <> ?').bind(edicaoId, id));
      stmts.push(db.prepare(`UPDATE ensaios SET slug = ?, edicao_id = ?, ordem = ?, capa = ?, tipo = ?, titulo = ?, linha_fina = ?,
        autores = ?, tempo_leitura = ?, ilustracao = ?, texto = ?, filtro = ?, filtro_escala = ?, status = ?, atualizado_em = ? WHERE id = ?`).bind(
        slug, edicaoId, Number(b.ordem ?? atual.ordem) || 1, capa, String(b.tipo ?? atual.tipo).slice(0, 40),
        String(b.titulo ?? atual.titulo).slice(0, 300), String(b.linha_fina ?? atual.linha_fina).slice(0, 600),
        JSON.stringify(autores), String(b.tempo_leitura ?? atual.tempo_leitura).slice(0, 30), ilustracao, texto,
        filtro, filtroEscala,
        statusFinal, agora(), id,
      ));
      await db.batch(stmts);
      if (ilustracaoAntiga && ilustracaoAntiga !== ilustracao) ctx.waitUntil(env.IMAGENS.delete(ilustracaoAntiga));
      const novaEd = edicaoId ? await db.prepare('SELECT status FROM edicoes WHERE id = ?').bind(edicaoId).first() : null;
      if (atual.edicao_status === 'publicada' || novaEd?.status === 'publicada') ctx.waitUntil(pedirGeracao(env, `ensaio ${slug}`));
      return json({ ok: true, slug });
    }
    if (id && m === 'DELETE') {
      const atual = await db.prepare('SELECT e.*, d.status AS edicao_status FROM ensaios e LEFT JOIN edicoes d ON d.id = e.edicao_id WHERE e.id = ?').bind(id).first();
      if (!atual) return erro('ensaio não encontrado', 404);
      await db.prepare('DELETE FROM ensaios WHERE id = ?').bind(id).run();
      if (atual.ilustracao) ctx.waitUntil(env.IMAGENS.delete(atual.ilustracao));
      if (atual.edicao_status === 'publicada') ctx.waitUntil(pedirGeracao(env, `ensaio apagado ${atual.slug}`));
      return json({ ok: true });
    }
  }

  // ---- ilustrações
  if (recurso === 'imagens' && m === 'PUT') {
    const tipo = request.headers.get('Content-Type') || '';
    if (!/^image\/(webp|png|jpeg|svg\+xml|gif)$/.test(tipo)) return erro('Formato de imagem não aceito.');
    const tam = Number(request.headers.get('Content-Length') || 0);
    if (tam > MAX_IMG) return erro('Imagem grande demais (máx. 15 MB).', 413);
    const ext = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'image/gif': 'gif' }[tipo];
    const nome = slugify(url.searchParams.get('nome') || 'ilustracao').slice(0, 50);
    const chave = `ilustracoes/${nome}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const corpo = await request.arrayBuffer();
    if (corpo.byteLength > MAX_IMG) return erro('Imagem grande demais (máx. 15 MB).', 413);
    await env.IMAGENS.put(chave, corpo, { httpMetadata: { contentType: tipo } });
    return json({ chave, url: urlImagem(base, chave) }, 201);
  }

  // ---- podcast
  if (recurso === 'podcast' && m === 'GET') return json(await lerFeed(env, true));

  // ---- ajustes
  if (recurso === 'config') {
    if (m === 'GET') {
      return json({
        spotify_rss: await lerConfig(db, 'spotify_rss', ''),
        tipos: await lerConfig(db, 'tipos', []),
        remetente: await remetente(db),
        envio_liberado: (await lerConfig(db, 'envio_liberado', false)) === true,
        email_ligado: !!env.EMAIL,
        filtro_padrao: await lerConfig(db, 'filtro_padrao', FILTRO_PADRAO),
        hero: { ...HERO_PADRAO, ...((await lerConfig(db, 'hero', null)) || {}) },
      });
    }
    if (m === 'PUT') {
      const b = (await lerCorpo(request)) || {};
      let mudouSite = false;
      if (typeof b.spotify_rss === 'string') {
        const u = b.spotify_rss.trim();
        if (u && !/^https:\/\//.test(u)) return erro('O feed precisa começar com https://');
        await gravarConfig(db, 'spotify_rss', u);
        mudouSite = true;
      }
      if (Array.isArray(b.tipos)) {
        const tipos = b.tipos.map((t) => ({ nome: String(t.nome || '').trim().slice(0, 40), no_site: !!t.no_site })).filter((t) => t.nome);
        await gravarConfig(db, 'tipos', tipos);
        mudouSite = true;
      }
      if (b.remetente && typeof b.remetente === 'object') {
        const r = { email: String(b.remetente.email || '').trim(), nome: String(b.remetente.nome || 'Hyperendoxa').trim(),
          responder_para: String(b.remetente.responder_para || '').trim() };
        if (!EMAIL_OK.test(r.email) || !r.email.endsWith('@hyperendoxa.com')) return erro('O remetente precisa ser um endereço @hyperendoxa.com.');
        await gravarConfig(db, 'remetente', r);
      }
      if (typeof b.envio_liberado === 'boolean') await gravarConfig(db, 'envio_liberado', b.envio_liberado ? 'true' : 'false');
      if (b.filtro_padrao && typeof b.filtro_padrao === 'object') {
        const tipo = FILTROS_OK.includes(b.filtro_padrao.tipo) ? b.filtro_padrao.tipo : '';
        const escala = Math.min(4, Math.max(0, Number(b.filtro_padrao.escala) || 0));
        await gravarConfig(db, 'filtro_padrao', { tipo: tipo || 'original', escala });
        mudouSite = true;
      }
      if (b.hero && typeof b.hero === 'object') {
        // gravação parcial mantém o que já estava; o que não veio fica como estava gravado (ou no padrão)
        const anterior = { ...HERO_PADRAO, ...((await lerConfig(db, 'hero', null)) || {}) };
        const h = {
          kicker: String(b.hero.kicker ?? anterior.kicker).trim().slice(0, 120),
          titulo: String(b.hero.titulo ?? anterior.titulo).trim().slice(0, 300),
          texto: String(b.hero.texto ?? anterior.texto).trim().slice(0, 400),
          credito: String(b.hero.credito ?? anterior.credito).trim().slice(0, 200),
          foto: String(b.hero.foto ?? anterior.foto ?? '').trim(),
        };
        if (!h.titulo) return erro('O título do hero não pode ficar vazio.');
        if (h.foto && !CHAVE_FOTO_OK.test(h.foto)) return erro('Foto do hero inválida.');
        await gravarConfig(db, 'hero', h);
        if (anterior.foto && anterior.foto !== h.foto) ctx.waitUntil(env.IMAGENS.delete(anterior.foto));
        mudouSite = true;
      }
      if (mudouSite) ctx.waitUntil(pedirGeracao(env, 'ajustes'));
      return json({ ok: true });
    }
  }

  // ---- assinantes
  if (recurso === 'assinantes.csv' && m === 'GET') {
    const rs = (await db.prepare('SELECT email, status, origem, criado_em, confirmado_em, saiu_em FROM assinantes ORDER BY criado_em').all()).results;
    const csv = ['email,status,origem,criado_em,confirmado_em,saiu_em',
      ...rs.map((r) => [r.email, r.status, r.origem, r.criado_em, r.confirmado_em || '', r.saiu_em || ''].join(','))].join('\n');
    return new Response(csv, { headers: { ...CORS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="assinantes-hyperendoxa.csv"' } });
  }
  if (recurso === 'assinantes') {
    if (!id && m === 'GET') {
      const rs = (await db.prepare('SELECT id, email, status, origem, criado_em, confirmado_em, saiu_em FROM assinantes ORDER BY criado_em DESC').all()).results;
      return json(rs);
    }
    if (!id && m === 'POST') {
      // adiciona à mão (lista colada: um email por linha). Entram como ativos, origem "painel".
      const b = (await lerCorpo(request)) || {};
      const emails = [...new Set(String(b.emails || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => EMAIL_OK.test(x)))];
      let novos = 0;
      for (const e of emails) {
        const r = await db.prepare(`INSERT INTO assinantes (id, email, status, token, origem, criado_em, confirmado_em)
          VALUES (?, ?, 'ativo', ?, 'painel', ?, ?) ON CONFLICT(email) DO NOTHING`)
          .bind(novoId('ass'), e, crypto.randomUUID().replace(/-/g, ''), agora(), agora()).run();
        novos += r.meta.changes || 0;
      }
      return json({ ok: true, validos: emails.length, novos });
    }
    if (id && m === 'DELETE') {
      await db.prepare('DELETE FROM assinantes WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  if (recurso === 'envios' && m === 'GET') {
    return json((await db.prepare('SELECT v.*, d.numero FROM envios v JOIN edicoes d ON d.id = v.edicao_id ORDER BY v.criado_em DESC LIMIT 50').all()).results);
  }

  if (recurso === 'gerar') {
    if (m === 'GET') return json(await lerConfig(db, 'gerar:pedido', null));
    if (m === 'POST') return json(await pedirGeracao(env, 'manual'));
  }

  return erro('rota não encontrada', 404);
}

// ---------------------------------------------------------------- roteador

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    const base = url.origin;
    const partes = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean).map((x) => decodeURIComponent(x));

    try {
      if (partes[0] === 'img' && partes.length > 1 && (request.method === 'GET' || request.method === 'HEAD')) {
        const chave = partes.slice(1).join('/');
        if (!/^[a-z0-9/_.-]{1,200}$/i.test(chave) || chave.includes('..')) return erro('chave inválida');
        return imagem(request, env, chave);
      }
      if (partes[0] !== 'api') return erro('rota não encontrada', 404);

      if (partes[1] === 'site' && request.method === 'GET') return json(await site(env, base));
      if (partes[1] === 'ensaios' && partes[2] && request.method === 'GET') {
        const e = await ensaioPorSlug(env, base, partes[2]);
        return e ? json(e) : erro('ensaio não encontrado', 404);
      }
      if (partes[1] === 'podcast' && request.method === 'GET') return json(await lerFeed(env));
      if (partes[1] === 'assinar' && request.method === 'POST') return assinar(request, env, base);
      if (partes[1] === 'confirmar' && request.method === 'GET') return confirmar(env, url.searchParams.get('t'));
      if (partes[1] === 'sair' && (request.method === 'GET' || request.method === 'POST')) return sair(env, url.searchParams.get('t'));

      if (partes[1] === 'admin') {
        if (!autorizado(request, env)) return erro('senha incorreta', 401);
        return await admin(request, env, partes, url, base, ctx);
      }
      return erro('rota não encontrada', 404);
    } catch (e) {
      return erro(`erro interno: ${e.message}`, 500);
    }
  },

  // todo dia: relê o feed; se entrou episódio novo, pede a geração do site
  async scheduled(event, env, ctx) {
    const feed = await lerFeed(env, true);
    const ultimo = feed.episodios?.[0]?.guid || '';
    const anterior = await lerConfig(env.DB, 'podcast:ultimo_guid', '');
    if (ultimo && ultimo !== anterior) {
      await gravarConfig(env.DB, 'podcast:ultimo_guid', ultimo);
      ctx.waitUntil(pedirGeracao(env, 'episódio novo'));
    }
  },
};
