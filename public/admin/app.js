// Hyperendoxa · painel (hyperendoxa.com/admin/)
// Tudo é lido e gravado na API (Worker "hyperendoxa"); nada fica no git.
'use strict';

const API = window.HYXA_API;
const CHAVE_SENHA = 'hyxa:senha';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (n) => String(n).padStart(2, '0');
const dataBR = (iso, hora = false) => (iso ? new Date(iso).toLocaleString('pt-BR', hora
  ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
  : { day: '2-digit', month: 'short', year: 'numeric' }) : '');

let senha = localStorage.getItem(CHAVE_SENHA) || '';
let saidaPendente = null; // função que confere alterações não salvas antes de trocar de tela

// Os filtros de impressão são os mesmos da montagem do site: src/lib/filtros.js, copiado para
// public/admin/filtros.js por scripts/sincronizar-filtros.mjs. A prévia e o site usam o mesmo código.
let modFiltros = null;
const filtros = async () => (modFiltros ??= await import('./filtros.js'));

// A ilustração é animada em duas tintas pelo próprio site: não há escolha de impressão no painel.

const carregarImagem = (url) => new Promise((ok, falha) => {
  const i = new Image();
  i.crossOrigin = 'anonymous';
  i.onload = () => ok(i);
  i.onerror = () => falha(new Error('não consegui abrir a imagem'));
  i.src = url;
});

// ---------------------------------------------------------------- API

async function api(caminho, { method = 'GET', corpo, tipo } = {}) {
  const headers = { Authorization: `Bearer ${senha}` };
  let body;
  if (corpo instanceof Blob) { body = corpo; headers['Content-Type'] = tipo || corpo.type; }
  else if (corpo !== undefined) { body = JSON.stringify(corpo); headers['Content-Type'] = 'application/json'; }
  const r = await fetch(`${API}/api/admin/${caminho}`, { method, headers, body });
  if (r.status === 401) { sair(); throw new Error('Senha incorreta.'); }
  const dados = (r.headers.get('Content-Type') || '').includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(dados?.erro || `Erro ${r.status}`);
  return dados;
}

function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('visivel');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('visivel'), ms);
}

async function tentar(fn, ok) {
  try { const r = await fn(); if (ok) toast(ok); return r; }
  catch (e) { toast(e.message, 5000); return null; }
}

// ---------------------------------------------------------------- entrada

function sair() {
  senha = '';
  localStorage.removeItem(CHAVE_SENHA);
  document.body.classList.add('vista-login');
  $('#loginSenha').value = '';
}

$('#formLogin').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  senha = $('#loginSenha').value;
  $('#loginErro').textContent = '';
  try {
    await api('resumo');
    localStorage.setItem(CHAVE_SENHA, senha);
    entrar();
  } catch (e) {
    $('#loginErro').textContent = e.message === 'Senha incorreta.' ? 'Senha incorreta.' : `Sem resposta da API: ${e.message}`;
  }
});
$('#btSair').addEventListener('click', sair);

function entrar() {
  document.body.classList.remove('vista-login');
  if (!location.hash) location.hash = '#/edicoes';
  else rotear();
  atualizarEstadoSite();
}

async function atualizarEstadoSite() {
  const g = await api('gerar').catch(() => null);
  const el = $('#estadoSite');
  if (!g) { el.textContent = ''; return; }
  el.textContent = g.ok ? `Site pedido ${dataBR(g.quando, true)}` : `Site não gerado: ${g.erro || g.status}`;
}

// ---------------------------------------------------------------- rotas

const telas = { edicoes: telaEdicoes, ensaios: telaEnsaios, ensaio: telaEnsaio, podcast: telaPodcast, assinantes: telaAssinantes, ajustes: telaAjustes };

let voltando = false;
window.addEventListener('hashchange', () => {
  if (voltando) { voltando = false; return; }
  if (saidaPendente && !saidaPendente()) { voltando = true; history.back(); return; }
  rotear();
});
window.addEventListener('beforeunload', (ev) => { if (saidaPendente && !saidaPendente(true)) ev.preventDefault(); });

async function rotear() {
  if (document.body.classList.contains('vista-login')) return;
  saidaPendente = null;
  const [, nome = 'edicoes', id] = location.hash.split('/');
  const menu = nome === 'ensaio' ? 'ensaios' : nome;
  $$('.menu a').forEach((a) => a.classList.toggle('ativo', a.dataset.menu === menu));
  const el = $('#conteudo');
  el.innerHTML = '<p class="vazio">Carregando…</p>';
  try { await (telas[nome] || telaEdicoes)(el, id); }
  catch (e) { el.innerHTML = `<p class="vazio">Não foi possível carregar: ${esc(e.message)}</p>`; }
  el.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- EDIÇÕES

async function telaEdicoes(el) {
  const [eds, resumo] = await Promise.all([api('edicoes'), api('resumo')]);
  el.innerHTML = `
    <div class="cab">
      <div><h1>Edições</h1><p>${eds.length} ${eds.length === 1 ? 'edição' : 'edições'} · ${resumo.publicadas} publicada(s) · ${resumo.assinantes} assinante(s) ativos</p></div>
      <div class="acoes"><button class="bt-forte" id="btNovaEd">+ Nova edição</button></div>
    </div>
    <div class="cartoes">${eds.length ? eds.map((d) => cartaoEdicao(d, resumo)).join('') : '<p class="vazio">Nenhuma edição ainda. Crie a Edição 01.</p>'}</div>`;

  $('#btNovaEd').onclick = async () => {
    const mes = prompt('Mês da edição (ex.: janeiro de 2027):', '');
    if (mes === null) return;
    if (await tentar(() => api('edicoes', { method: 'POST', corpo: { mes } }), 'Edição criada.')) rotear();
  };
  $$('[data-ed]').forEach((c) => {
    const d = eds.find((x) => x.id === c.dataset.ed);
    c.querySelector('[data-acao=salvar]').onclick = async () => {
      const corpo = { numero: Number(c.querySelector('[name=numero]').value), mes: c.querySelector('[name=mes]').value, status: d.status };
      if (await tentar(() => api(`edicoes/${d.id}`, { method: 'PUT', corpo }), 'Edição salva.')) rotear();
    };
    c.querySelector('[data-acao=publicar]').onclick = async () => {
      const publicar = d.status !== 'publicada';
      if (publicar && !d.n_prontos) { toast('Marque pelo menos um ensaio como Pronto antes de publicar.', 5000); return; }
      const msg = publicar
        ? `Publicar a Edição ${num(d.numero)} no site? Os ${d.n_prontos} ensaio(s) prontos entram no ar em cerca de 2 minutos.`
        : `Tirar a Edição ${num(d.numero)} do site?`;
      if (!confirm(msg)) return;
      const corpo = { numero: d.numero, mes: d.mes, status: publicar ? 'publicada' : 'rascunho' };
      if (await tentar(() => api(`edicoes/${d.id}`, { method: 'PUT', corpo }), publicar ? 'Publicada. O site atualiza em ~2 min.' : 'Edição tirada do site.')) {
        rotear(); atualizarEstadoSite();
      }
    };
    c.querySelector('[data-acao=aviso]').onclick = () => dialogoAviso(d, resumo);
    c.querySelector('[data-acao=apagar]').onclick = async () => {
      if (!confirm(`Apagar a Edição ${num(d.numero)}? Os ensaios dela ficam "sem edição", não são apagados.`)) return;
      if (await tentar(() => api(`edicoes/${d.id}`, { method: 'DELETE' }), 'Edição apagada.')) rotear();
    };
  });
}

function cartaoEdicao(d, resumo) {
  const pub = d.status === 'publicada';
  const aviso = d.aviso
    ? (d.aviso.concluido_em ? `Aviso enviado a ${d.aviso.enviados} em ${dataBR(d.aviso.concluido_em)}` : `Aviso parado: ${d.aviso.enviados}/${d.aviso.total}`)
    : 'Aviso não enviado';
  return `
  <section class="cartao ${pub ? 'escuro' : ''}" data-ed="${d.id}">
    <div class="cartao-linha">
      <h2>Edição ${num(d.numero)}</h2>
      <div class="metas">
        <span class="selo ${pub ? '' : 'cheio'}">${pub ? `Publicada ${dataBR(d.publicada_em)}` : 'Rascunho'}</span>
        <span class="selo">${d.n_prontos}/${d.n_ensaios} ensaios prontos</span>
        <span class="selo tracejado">${esc(aviso)}</span>
      </div>
    </div>
    <div class="grade-campos" style="grid-template-columns: 120px minmax(200px, 1fr)">
      <label class="campo"><span>Número</span><input type="number" name="numero" min="1" value="${d.numero}"></label>
      <label class="campo"><span>Mês</span><input type="text" name="mes" value="${esc(d.mes)}" placeholder="janeiro de 2027"></label>
    </div>
    <div class="acoes">
      <button class="bt" data-acao="salvar" style="${pub ? 'border-color:var(--fundo)' : ''}">Salvar</button>
      <a class="bt" href="#/ensaios" style="${pub ? 'border-color:var(--fundo)' : ''}">Ver ensaios</a>
      <button class="${pub ? 'bt' : 'bt-forte'}" data-acao="publicar" style="${pub ? 'border-color:var(--fundo)' : ''}">${pub ? 'Tirar do site' : 'Publicar edição'}</button>
      <button class="bt" data-acao="aviso" style="${pub ? 'border-color:var(--fundo)' : ''}">Aviso por email</button>
      <button class="bt-texto" data-acao="apagar">Apagar</button>
    </div>
  </section>`;
}

function dialogoAviso(d, resumo) {
  const dlg = document.createElement('dialog');
  const pub = d.status === 'publicada';
  dlg.innerHTML = `
    <form method="dialog">
      <h2>Aviso da Edição ${num(d.numero)}</h2>
      ${!resumo.email_ligado ? '<p class="dica">O envio de email ainda não está ligado. Veja Ajustes → Lista de email.</p>' : ''}
      <label class="campo"><span>Mandar um teste para</span><input type="email" name="para" placeholder="contato@hyperendoxa.com"></label>
      <div class="acoes"><button class="bt" value="teste" ${resumo.email_ligado ? '' : 'disabled'}>Enviar teste</button></div>
      <hr style="border:0;border-top:2px solid var(--texto);width:100%">
      <p class="dica">Para a lista: ${resumo.assinantes} assinante(s) ativos. ${!pub ? 'Publique a edição antes.' : ''} ${!resumo.envio_liberado ? 'Envio para a lista desligado em Ajustes.' : ''}
      ${d.aviso && !d.aviso.concluido_em ? `Este envio parou em ${d.aviso.enviados}/${d.aviso.total}; enviar de novo continua de onde parou.` : ''}</p>
      <div class="acoes">
        <button class="bt-forte" value="lista" ${resumo.email_ligado && resumo.envio_liberado && pub ? '' : 'disabled'}>${d.aviso ? 'Continuar envio' : 'Enviar para a lista'}</button>
        <button class="bt-texto" value="fechar">Fechar</button>
      </div>
    </form>`;
  document.body.append(dlg);
  dlg.addEventListener('close', async () => {
    const v = dlg.returnValue;
    const para = dlg.querySelector('[name=para]').value;
    dlg.remove();
    if (v === 'teste') await tentar(() => api(`edicoes/${d.id}/aviso`, { method: 'POST', corpo: { modo: 'teste', para } })).then((r) => r && toast(r.mensagem));
    if (v === 'lista') {
      if (!confirm(`Enviar o aviso da Edição ${num(d.numero)} para ${resumo.assinantes} assinante(s)?`)) return;
      const r = await tentar(() => api(`edicoes/${d.id}/aviso`, { method: 'POST', corpo: { modo: 'lista' } }));
      if (r) { toast(r.restam ? `Enviados ${r.enviados}/${r.total}. Envie de novo para continuar.` : `Aviso enviado a ${r.enviados} assinante(s).`, 6000); rotear(); }
    }
  });
  dlg.showModal();
}

// ---------------------------------------------------------------- ENSAIOS (lista)

async function telaEnsaios(el) {
  const [ens, eds] = await Promise.all([api('ensaios'), api('edicoes')]);
  const grupos = [...eds.map((d) => ({ titulo: `Edição ${num(d.numero)}${d.mes ? ` · ${d.mes}` : ''}`, pub: d.status === 'publicada', itens: ens.filter((e) => e.edicao_id === d.id) })),
    { titulo: 'Sem edição', itens: ens.filter((e) => !e.edicao_id) }].filter((g) => g.itens.length);
  el.innerHTML = `
    <div class="cab">
      <div><h1>Ensaios</h1><p>${ens.length} texto(s). Um ensaio entra no site quando está Pronto e a edição dele está publicada.</p></div>
      <div class="acoes"><button class="bt-forte" id="btNovoEns">+ Novo ensaio</button></div>
    </div>
    ${grupos.length ? grupos.map((g) => `
      <h2 class="grupo">${esc(g.titulo)} ${g.pub ? '<span class="selo">No site</span>' : ''}</h2>
      <div class="tabela"><table>
        <thead><tr><th style="width:60px">Ordem</th><th>Título</th><th>Tipo</th><th>Autoria</th><th>Status</th><th>Atualizado</th></tr></thead>
        <tbody>${g.itens.map((e) => `
          <tr class="clicavel" data-id="${e.id}" tabindex="0">
            <td class="rotulo">${num(e.ordem)}${e.capa ? ' · capa' : ''}</td>
            <td class="titulo-ensaio">${esc(e.titulo) || '<em>Sem título</em>'}</td>
            <td class="rotulo">${esc(e.tipo)}</td>
            <td>${esc(e.autores.join(', '))}</td>
            <td><span class="selo ${e.status === 'pronto' ? 'cheio' : 'tracejado'}">${e.status === 'pronto' ? 'Pronto' : 'Rascunho'}</span></td>
            <td class="rotulo">${dataBR(e.atualizado_em)}</td>
          </tr>`).join('')}</tbody>
      </table></div>`).join('') : '<p class="vazio">Nenhum ensaio ainda.</p>'}`;

  $('#btNovoEns').onclick = async () => {
    const ultima = eds.find((d) => d.status !== 'publicada') || eds[0];
    const r = await tentar(() => api('ensaios', { method: 'POST', corpo: { titulo: 'Novo ensaio', edicao_id: ultima?.id || null } }));
    if (r) location.hash = `#/ensaio/${r.id}`;
  };
  $$('tr[data-id]').forEach((tr) => {
    const abrir = () => { location.hash = `#/ensaio/${tr.dataset.id}`; };
    tr.onclick = abrir;
    tr.onkeydown = (ev) => { if (ev.key === 'Enter') abrir(); };
  });
}

// ---------------------------------------------------------------- ENSAIO (editor)

async function paraWebP(arquivo, max = 2400) {
  if (arquivo.type === 'image/svg+xml' || arquivo.type === 'image/gif') return arquivo;
  const bmp = await createImageBitmap(arquivo);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  let blob = await new Promise((ok) => c.toBlob(ok, 'image/webp', 0.85));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.88));
  return blob;
}

async function telaEnsaio(el, id) {
  const [e, eds, cfg] = await Promise.all([api(`ensaios/${id}`), api('edicoes'), api('config')]);
  const tipos = cfg.tipos.map((t) => t.nome);
  if (!tipos.includes(e.tipo)) tipos.push(e.tipo);
  let ilustracao = e.ilustracao, ilustracaoUrl = e.ilustracao_url;

  el.innerHTML = `
    <div class="cab">
      <div><a class="rotulo" href="#/ensaios">← Ensaios</a></div>
      <div class="acoes">
        <span class="rotulo" id="estadoSalvo"></span>
        <button class="bt-texto" id="btApagar">Apagar ensaio</button>
        <button class="bt-forte" id="btSalvar">Salvar</button>
      </div>
    </div>
    <div class="editor">
      <aside class="editor-lado">
        <div class="status-escolha" role="radiogroup" aria-label="Status">
          <label><input type="radio" name="status" value="rascunho" ${e.status !== 'pronto' ? 'checked' : ''}><span>Rascunho</span></label>
          <label><input type="radio" name="status" value="pronto" ${e.status === 'pronto' ? 'checked' : ''}><span>Pronto</span></label>
        </div>
        <p class="dica">Para publicar, o ensaio precisa de ilustração de capa e de texto.</p>
        <label class="campo"><span>Edição</span>
          <select name="edicao_id"><option value="">Sem edição</option>${eds.map((d) => `<option value="${d.id}" ${d.id === e.edicao_id ? 'selected' : ''}>Edição ${num(d.numero)}${d.mes ? ` · ${esc(d.mes)}` : ''}${d.status === 'publicada' ? ' (no site)' : ''}</option>`).join('')}</select>
        </label>
        <div class="grade-campos" style="grid-template-columns: 1fr 1fr">
          <label class="campo"><span>Tipo</span><select name="tipo">${tipos.map((t) => `<option ${t === e.tipo ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
          <label class="campo"><span>Ordem</span><input type="number" name="ordem" min="1" value="${e.ordem}"></label>
        </div>
        <label class="check"><input type="checkbox" name="capa" ${e.capa ? 'checked' : ''}> Ensaio de capa da edição</label>
        <label class="campo"><span>Autoria (separe com vírgula)</span><input type="text" name="autores" value="${esc(e.autores.join(', '))}"></label>
        <label class="campo"><span>Tempo de leitura</span><input type="text" name="tempo_leitura" value="${esc(e.tempo_leitura)}" placeholder="calculado ao salvar se vazio"></label>
        <label class="campo"><span>Endereço</span><input type="text" name="slug" value="${esc(e.slug)}"><small class="dica">hyperendoxa.com/ensaios/<b id="slugVer">${esc(e.slug)}</b>/</small></label>
        <div class="campo"><span class="rotulo">Ilustração de capa · obrigatória para publicar</span>
          <label class="ilustracao" id="ilus" tabindex="0">${ilustracaoUrl ? `<img src="${esc(ilustracaoUrl)}" alt="">` : '<span>Solte uma imagem aqui ou clique para escolher</span>'}
            <input type="file" accept="image/*" hidden id="arqIlus"></label>
          <div class="acoes"><button class="bt-texto" id="btTirarIlus" ${ilustracao ? '' : 'hidden'}>Tirar ilustração</button></div>
        </div>
        <div class="previa-filtro">
          <canvas id="previaFiltro" width="600" height="450" hidden></canvas>
          <p class="dica" id="previaVazio">${ilustracaoUrl ? '' : 'Solte uma ilustração para ver como ela aparece no site.'}</p>
        </div>
      </aside>
      <section class="editor-corpo">
        <input class="editor-titulo" name="titulo" value="${esc(e.titulo)}" placeholder="Título" aria-label="Título">
        <input class="editor-linha" name="linha_fina" value="${esc(e.linha_fina)}" placeholder="Linha fina" aria-label="Linha fina">
        <div class="abas-texto" role="tablist">
          <button type="button" class="ativo" data-aba="escrever">Escrever</button>
          <button type="button" data-aba="ver">Pré-visualizar</button>
        </div>
        <textarea class="texto-md" name="texto" aria-label="Texto em Markdown" placeholder="Texto em Markdown. **negrito**, *itálico*, ## intertítulo, > citação, [link](https://…)">${esc(e.texto)}</textarea>
        <article class="previa" hidden></article>
        <p class="dica">Markdown: linha em branco abre parágrafo · ## intertítulo · **negrito** · *itálico* · &gt; citação · [texto](https://…) · notas com [^1]</p>
      </section>
    </div>`;

  const campo = (n) => el.querySelector(`[name=${n}]`);
  let sujo = false;
  const marcar = () => { sujo = true; $('#estadoSalvo').textContent = 'Alterações não salvas'; };
  el.querySelectorAll('input, select, textarea').forEach((i) => i.addEventListener('input', marcar));
  campo('slug').addEventListener('input', () => { $('#slugVer').textContent = campo('slug').value; });
  saidaPendente = (silencioso) => !sujo || (!silencioso && confirm('Há alterações não salvas. Sair mesmo assim?'));

  // abas Escrever / Pré-visualizar
  $$('[data-aba]', el).forEach((b) => b.onclick = () => {
    $$('[data-aba]', el).forEach((x) => x.classList.toggle('ativo', x === b));
    const ver = b.dataset.aba === 'ver';
    campo('texto').hidden = ver;
    const prev = $('.previa', el);
    prev.hidden = !ver;
    if (ver) prev.innerHTML = window.marked ? window.marked.parse(campo('texto').value) : esc(campo('texto').value);
  });

  // ilustração
  const caixa = $('#ilus');
  const enviar = async (arq) => {
    if (!arq || !arq.type.startsWith('image/')) return;
    caixa.innerHTML = '<span>Enviando…</span>';
    const blob = await paraWebP(arq);
    const nome = campo('slug').value || 'ilustracao';
    const r = await tentar(() => api(`imagens?nome=${encodeURIComponent(nome)}`, { method: 'PUT', corpo: blob }));
    if (r) { ilustracao = r.chave; ilustracaoUrl = r.url; marcar(); $('#btTirarIlus').hidden = false; }
    caixa.innerHTML = ilustracaoUrl ? `<img src="${esc(ilustracaoUrl)}" alt="">` : '<span>Solte uma imagem aqui ou clique para escolher</span>';
    caixa.append(Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true, id: 'arqIlus', onchange: (ev) => enviar(ev.target.files[0]) }));
    previa();
  };
  $('#arqIlus').onchange = (ev) => enviar(ev.target.files[0]);
  caixa.addEventListener('dragover', (ev) => { ev.preventDefault(); caixa.classList.add('arrastando'); });
  caixa.addEventListener('dragleave', () => caixa.classList.remove('arrastando'));
  caixa.addEventListener('drop', (ev) => { ev.preventDefault(); caixa.classList.remove('arrastando'); enviar(ev.dataTransfer.files[0]); });
  caixa.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); $('#arqIlus').click(); } });
  $('#btTirarIlus').onclick = () => {
    ilustracao = ''; ilustracaoUrl = ''; marcar(); $('#btTirarIlus').hidden = true;
    caixa.querySelector('img')?.replaceWith(Object.assign(document.createElement('span'), { textContent: 'Solte uma imagem aqui ou clique para escolher' }));
    previa();
  };

  // impressão da imagem: a prévia usa o mesmo filtro (e o mesmo recorte 4:3) da montagem do site
  const previa = async () => {
    const cv = $('#previaFiltro');
    const aviso = $('#previaVazio');
    const tipo = 'dither'; // a mesma impressão que o site usa no fallback
    const escala = 1;
    const mostrarAviso = (texto) => { cv.hidden = true; aviso.hidden = false; aviso.textContent = texto; };
    if (!ilustracaoUrl) return mostrarAviso('Solte uma ilustração para ver como ela aparece no site.');
    try {
      const F = await filtros();
      const img = await carregarImagem(ilustracaoUrl);
      const W = 600, H = 450;
      const tela = document.createElement('canvas');
      tela.width = W; tela.height = H;
      const ctx = tela.getContext('2d', { willReadFrequently: true });
      const k = Math.max(W / img.width, H / img.height);
      ctx.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
      const saida = F.aplicarFiltro(ctx.getImageData(0, 0, W, H), tipo, F.OPCOES_DE(tipo, escala));
      cv.width = W; cv.height = H;
      cv.getContext('2d').putImageData(new ImageData(saida.data, W, H), 0, 0);
      cv.hidden = false; aviso.hidden = true;
    } catch (e) {
      mostrarAviso(`Prévia indisponível (${e.message}). O site mostra a ilustração do mesmo jeito.`);
    }
  };
  previa();

  // salvar
  const salvar = async () => {
    const texto = campo('texto').value;
    let tempo = campo('tempo_leitura').value.trim();
    if (!tempo && texto.trim()) tempo = `${Math.max(1, Math.round(texto.trim().split(/\s+/).length / 200))} min`;
    const corpo = {
      titulo: campo('titulo').value, linha_fina: campo('linha_fina').value, texto,
      edicao_id: campo('edicao_id').value || null, tipo: campo('tipo').value, ordem: Number(campo('ordem').value) || 1,
      capa: campo('capa').checked, autores: campo('autores').value.split(','), tempo_leitura: tempo,
      slug: campo('slug').value, ilustracao, status: el.querySelector('[name=status]:checked').value,
    };
    const r = await tentar(() => api(`ensaios/${id}`, { method: 'PUT', corpo }));
    if (!r) return;
    sujo = false;
    campo('slug').value = r.slug; $('#slugVer').textContent = r.slug; campo('tempo_leitura').value = tempo;
    const ed = eds.find((d) => d.id === corpo.edicao_id);
    $('#estadoSalvo').textContent = `Salvo ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    toast(ed?.status === 'publicada' ? 'Salvo. O site atualiza em ~2 min.' : 'Salvo.');
    if (ed?.status === 'publicada') atualizarEstadoSite();
  };
  $('#btSalvar').onclick = salvar;
  el.addEventListener('keydown', (ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 's') { ev.preventDefault(); salvar(); } });

  $('#btApagar').onclick = async () => {
    if (!confirm(`Apagar "${e.titulo}"? Isso não pode ser desfeito.`)) return;
    if (await tentar(() => api(`ensaios/${id}`, { method: 'DELETE' }), 'Ensaio apagado.')) { sujo = false; location.hash = '#/ensaios'; }
  };
}

// ---------------------------------------------------------------- PODCAST

async function telaPodcast(el) {
  el.innerHTML = '<p class="vazio">Lendo o feed do Spotify…</p>';
  const [feed, cfg] = await Promise.all([api('podcast'), api('config')]);
  const eps = feed.episodios || [];
  el.innerHTML = `
    <div class="cab">
      <div><h1>Podcast</h1>
        <p>${feed.configurado ? (feed.ok ? `Feed lido ${dataBR(feed.lido_em, true)} · ${eps.length} episódio(s)` : `O feed não respondeu: ${esc(feed.erro)}`) : 'Feed do Spotify ainda não informado.'}</p></div>
      <div class="acoes"><button class="bt" id="btLer" ${feed.configurado ? '' : 'disabled'}>Ler o feed agora</button></div>
    </div>
    <form class="cartao" id="formFeed" style="margin-bottom:28px">
      <label class="campo"><span>Feed RSS do Spotify for Creators</span><input type="url" name="rss" value="${esc(cfg.spotify_rss)}" placeholder="https://anchor.fm/s/…/podcast/rss"></label>
      <p class="dica">No Spotify for Creators: Configurações → Disponibilidade → Distribuição RSS → copie o link do feed. O site mostra sempre o episódio mais recente; a cada dia o painel confere se entrou episódio novo e atualiza o site.</p>
      <div class="acoes"><button class="bt-forte">Salvar feed</button></div>
    </form>
    ${eps.length ? `<div class="tabela"><table>
      <thead><tr><th>Ep.</th><th>Título</th><th>Publicado</th><th>Duração</th><th>No site</th><th></th></tr></thead>
      <tbody>${eps.map((p, i) => `<tr>
        <td class="rotulo">${num(p.numero)}</td>
        <td class="titulo-ensaio">${esc(p.titulo)}</td>
        <td class="rotulo">${dataBR(p.data)}</td>
        <td class="rotulo">${esc(p.duracao)}</td>
        <td>${i === 0 ? '<span class="selo cheio">Último episódio</span>' : '<span class="selo tracejado">Arquivo</span>'}</td>
        <td>${p.link ? `<a class="rotulo" href="${esc(p.link)}" target="_blank" rel="noopener">Abrir ↗</a>` : ''}</td>
      </tr>`).join('')}</tbody></table></div>` : (feed.configurado ? '<p class="vazio">O feed ainda não tem episódios.</p>' : '')}`;
  $('#formFeed').onsubmit = async (ev) => {
    ev.preventDefault();
    if (await tentar(() => api('config', { method: 'PUT', corpo: { spotify_rss: ev.target.rss.value } }), 'Feed salvo.')) rotear();
  };
  $('#btLer').onclick = rotear;
}

// ---------------------------------------------------------------- ASSINANTES

async function telaAssinantes(el) {
  const lista = await api('assinantes');
  const conta = (s) => lista.filter((a) => a.status === s).length;
  el.innerHTML = `
    <div class="cab">
      <div><h1>Assinantes</h1><p>${conta('ativo')} ativo(s) · ${conta('pendente')} aguardando confirmação · ${conta('saiu')} saíram</p></div>
      <div class="acoes">
        <button class="bt" id="btAdicionar">Adicionar emails</button>
        <button class="bt" id="btCsv">Baixar CSV</button>
      </div>
    </div>
    <label class="campo" style="max-width:420px;margin-bottom:20px"><span>Buscar</span><input type="text" id="busca" placeholder="email"></label>
    ${lista.length ? `<div class="tabela"><table>
      <thead><tr><th>Email</th><th>Status</th><th>Origem</th><th>Desde</th><th></th></tr></thead>
      <tbody id="linhas">${lista.map((a) => `<tr data-email="${esc(a.email)}">
        <td>${esc(a.email)}</td>
        <td><span class="selo ${a.status === 'ativo' ? 'cheio' : 'tracejado'}">${{ ativo: 'Ativo', pendente: 'Pendente', saiu: 'Saiu' }[a.status]}</span></td>
        <td class="rotulo">${esc(a.origem)}</td>
        <td class="rotulo">${dataBR(a.criado_em)}</td>
        <td><button class="bt-texto" data-apagar="${a.id}">Remover</button></td>
      </tr>`).join('')}</tbody></table></div>` : '<p class="vazio">Ninguém na lista ainda. O formulário do site já está recebendo inscrições.</p>'}`;

  $('#busca').oninput = (ev) => {
    const q = ev.target.value.trim().toLowerCase();
    $$('#linhas tr').forEach((tr) => { tr.hidden = q && !tr.dataset.email.includes(q); });
  };
  $$('[data-apagar]').forEach((b) => b.onclick = async () => {
    if (!confirm('Remover este email da lista? (Para a pessoa só parar de receber, prefira deixar como "Saiu".)')) return;
    if (await tentar(() => api(`assinantes/${b.dataset.apagar}`, { method: 'DELETE' }), 'Removido.')) rotear();
  });
  $('#btCsv').onclick = async () => {
    const csv = await tentar(() => api('assinantes.csv'));
    if (!csv) return;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: 'assinantes-hyperendoxa.csv' });
    a.click(); URL.revokeObjectURL(a.href);
  };
  $('#btAdicionar').onclick = () => {
    const dlg = document.createElement('dialog');
    dlg.innerHTML = `<form method="dialog"><h2>Adicionar emails</h2>
      <p class="dica">Um por linha (ou separados por vírgula). Entram como ativos. Use só para quem pediu para receber.</p>
      <textarea name="emails" rows="8"></textarea>
      <div class="acoes"><button class="bt-forte" value="ok">Adicionar</button><button class="bt-texto" value="fechar">Cancelar</button></div></form>`;
    document.body.append(dlg);
    dlg.addEventListener('close', async () => {
      const v = dlg.returnValue, emails = dlg.querySelector('[name=emails]').value;
      dlg.remove();
      if (v !== 'ok') return;
      const r = await tentar(() => api('assinantes', { method: 'POST', corpo: { emails } }));
      if (r) { toast(`${r.novos} novo(s) de ${r.validos} email(s) válidos.`); rotear(); }
    });
    dlg.showModal();
  };
}

// ---------------------------------------------------------------- AJUSTES

async function telaAjustes(el) {
  const [cfg, resumo] = await Promise.all([api('config'), api('resumo')]);
  const g = resumo.gerar;
  const hero = cfg.hero || {};
  el.innerHTML = `
    <div class="cab"><div><h1>Ajustes</h1></div></div>
    <div class="cartoes" style="grid-template-columns: repeat(auto-fit, minmax(340px, 1fr))">
      <form class="cartao" id="formTipos">
        <h2>Tipos de texto</h2>
        <p class="dica">Os tipos marcados aparecem no site. Os outros podem ser escritos no painel, mas ficam fora do site e do aviso.</p>
        <div id="tipos">${cfg.tipos.map((t) => linhaTipo(t)).join('')}</div>
        <div class="acoes"><button type="button" class="bt" id="btTipo">+ Tipo</button><button class="bt-forte">Salvar tipos</button></div>
      </form>

      <form class="cartao" id="formEmail">
        <h2>Lista de email</h2>
        <div class="metas">
          <span class="selo ${resumo.email_ligado ? 'cheio' : 'tracejado'}">${resumo.email_ligado ? 'Envio ligado' : 'Envio não ligado'}</span>
          <span class="selo ${cfg.envio_liberado ? 'cheio' : 'tracejado'}">${cfg.envio_liberado ? 'Lista liberada' : 'Lista bloqueada'}</span>
        </div>
        <p class="dica">${resumo.email_ligado
          ? 'O Worker já pode mandar emails. No plano gratuito da Cloudflare, só para endereços verificados (bom para testes).'
          : 'Para ligar: configure hyperendoxa.com no Cloudflare Email Service e crie a variável EMAIL_ATIVO = 1 no repositório (Settings → Secrets and variables → Actions → Variables). Depois rode "Publicar API".'}
          Libere a lista só depois de assinar o Workers Paid: aí a inscrição passa a pedir confirmação por email e o aviso pode ir para todos.</p>
        <label class="campo"><span>Remetente</span><input type="email" name="email" value="${esc(cfg.remetente.email)}"></label>
        <label class="campo"><span>Nome do remetente</span><input type="text" name="nome" value="${esc(cfg.remetente.nome)}"></label>
        <label class="campo"><span>Respostas vão para</span><input type="email" name="responder_para" value="${esc(cfg.remetente.responder_para)}"></label>
        <label class="check"><input type="checkbox" name="liberado" ${cfg.envio_liberado ? 'checked' : ''}> Liberar envio para a lista</label>
        <div class="acoes"><button class="bt-forte">Salvar</button></div>
      </form>

      <section class="cartao" id="cartaoHero">
        <h2>Hero da home</h2>
        <p class="dica">O primeiro slide é sempre este. Os demais são os ensaios da última edição publicada, cada um com a sua ilustração.</p>
        <form id="formHero">
          <div class="campo"><span class="rotulo">Foto</span>
            <div class="ilustracao" id="heroFoto" role="button" tabindex="0" aria-label="Trocar a foto do hero"></div>
            <div class="acoes"><button type="button" class="bt-texto" id="btFotoPadrao">Voltar à foto padrão</button></div>
            <input type="file" accept="image/*" hidden id="arqHeroFoto">
          </div>
          <label class="campo"><span>Kicker (linha pequena)</span><input type="text" name="kicker" value="${esc(hero.kicker)}"></label>
          <label class="campo"><span>Título</span><textarea name="titulo" rows="3">${esc(hero.titulo)}</textarea></label>
          <label class="campo"><span>Texto</span><textarea name="texto" rows="2">${esc(hero.texto)}</textarea></label>
          <label class="campo"><span>Crédito da foto (aparece na vertical, no canto)</span><input type="text" name="credito" value="${esc(hero.credito)}"></label>
          <div class="acoes"><button class="bt-forte">Salvar hero</button></div>
        </form>
      </section>

      <section class="cartao">
        <h2>Publicação do site</h2>
        <p class="dica">Cada publicação no painel pede ao GitHub que monte o site de novo; leva ~2 minutos.</p>
        <div class="metas">
          <span class="selo ${resumo.gh_token ? 'cheio' : 'tracejado'}">${resumo.gh_token ? 'Token do GitHub ok' : 'Falta o secret GH_DISPATCH_TOKEN'}</span>
          ${g ? `<span class="selo tracejado">Último pedido: ${dataBR(g.quando, true)} · ${g.ok ? 'aceito' : esc(g.erro || `erro ${g.status}`)}</span>` : ''}
        </div>
        <div class="acoes"><button class="bt" id="btGerar">Atualizar o site agora</button></div>
      </section>
    </div>`;

  $('#btTipo').onclick = () => $('#tipos').insertAdjacentHTML('beforeend', linhaTipo({ nome: '', no_site: true }));
  $('#tipos').addEventListener('click', (ev) => { if (ev.target.matches('[data-tirar]')) ev.target.closest('.linha-tipo').remove(); });
  $('#formTipos').onsubmit = async (ev) => {
    ev.preventDefault();
    const tipos = $$('.linha-tipo').map((l) => ({ nome: l.querySelector('[name=nome]').value.trim(), no_site: l.querySelector('[name=no_site]').checked })).filter((t) => t.nome);
    if (await tentar(() => api('config', { method: 'PUT', corpo: { tipos } }), 'Tipos salvos.')) rotear();
  };
  $('#formEmail').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const corpo = { remetente: { email: f.email.value, nome: f.nome.value, responder_para: f.responder_para.value }, envio_liberado: f.liberado.checked };
    if (f.liberado.checked && !cfg.envio_liberado && !confirm('Liberar o envio para a lista? Faça isso só com o Workers Paid assinado.')) return;
    if (await tentar(() => api('config', { method: 'PUT', corpo }), 'Salvo.')) rotear();
  };
  // hero: a foto (chave no R2) e os textos; sem foto, vale a padrão do site
  let fotoHero = hero.foto || '';
  const caixaHero = $('#heroFoto');
  const urlFoto = (k) => (k ? `${API}/img/${k}` : '/hero.png');
  const mostrarFoto = () => { caixaHero.innerHTML = `<img src="${esc(urlFoto(fotoHero))}" alt="">`; };
  const enviarFoto = async (arq) => {
    if (!arq || !arq.type.startsWith('image/')) return;
    caixaHero.innerHTML = '<span>Enviando…</span>';
    const blob = await paraWebP(arq);
    const r = await tentar(() => api('imagens?nome=hero', { method: 'PUT', corpo: blob }));
    if (r) fotoHero = r.chave;
    mostrarFoto();
  };
  mostrarFoto();
  caixaHero.addEventListener('click', () => $('#arqHeroFoto').click());
  caixaHero.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); $('#arqHeroFoto').click(); } });
  $('#arqHeroFoto').onchange = (ev) => enviarFoto(ev.target.files[0]);
  caixaHero.addEventListener('dragover', (ev) => { ev.preventDefault(); caixaHero.classList.add('arrastando'); });
  caixaHero.addEventListener('dragleave', () => caixaHero.classList.remove('arrastando'));
  caixaHero.addEventListener('drop', (ev) => { ev.preventDefault(); caixaHero.classList.remove('arrastando'); enviarFoto(ev.dataTransfer.files[0]); });
  $('#btFotoPadrao').onclick = () => { fotoHero = ''; mostrarFoto(); };
  $('#formHero').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const corpo = { hero: { kicker: f.kicker.value, titulo: f.titulo.value, texto: f.texto.value, credito: f.credito.value, foto: fotoHero } };
    if (await tentar(() => api('config', { method: 'PUT', corpo }), 'Hero salvo. O site atualiza em ~2 min.')) rotear();
  };
  $('#btGerar').onclick = async () => {
    const r = await tentar(() => api('gerar', { method: 'POST' }));
    if (r) { toast(r.ok ? 'Pedido feito. O site atualiza em ~2 min.' : `Não foi: ${r.erro || r.status}`, 5000); rotear(); atualizarEstadoSite(); }
  };
}

function linhaTipo(t) {
  return `<div class="linha-tipo cartao-linha" style="padding:8px 0;border-bottom:1px solid var(--texto)">
    <input type="text" name="nome" value="${esc(t.nome)}" aria-label="Nome do tipo" style="flex:1;min-width:140px">
    <label class="check"><input type="checkbox" name="no_site" ${t.no_site ? 'checked' : ''}> No site</label>
    <button type="button" class="bt-texto" data-tirar>Tirar</button></div>`;
}

// ---------------------------------------------------------------- início

if (senha) {
  api('resumo').then(entrar).catch(() => sair());
}
