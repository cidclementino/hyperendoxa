// API de mentira para montar o site local: uma edição publicada, um ensaio, uma ilustração.
// O filtro vem de filtro-atual.txt (para trocar entre montagens sem reiniciar nada).
import http from 'node:http';
import fs from 'node:fs';

const PORTA = Number(process.env.PORTA || 8801);
const BASE = `http://127.0.0.1:${PORTA}`;
const foto = fs.readFileSync('/opt/data/cache/scratch/demo-filtros/foto.jpg');

const tipoAgora = () => {
  try { return fs.readFileSync('/opt/data/cache/scratch/hyperendoxa/filtro-atual.txt', 'utf8').trim() || 'dither'; }
  catch { return 'dither'; }
};

const ensaio = () => ({
  slug: 'ensaio-de-teste',
  tipo: 'Ensaio',
  ordem: 1,
  capa: true,
  titulo: 'O ensaio de teste',
  linha_fina: 'Uma linha fina qualquer para conferir a montagem.',
  autores: ['Hyperendoxa'],
  tempo_leitura: '3 min',
  ilustracao: `${BASE}/img/foto.jpg`,
  filtro: { tipo: tipoAgora(), escala: 0 },
});

http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
  };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const json = (o) => { res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };

  if (url.pathname === '/api/site') {
    return json({
      edicoes: [{ numero: 1, mes: 'janeiro de 2027', publicada_em: new Date().toISOString(), ensaios: [ensaio()] }],
      proxima: 2,
      podcast: null,
    });
  }
  if (url.pathname === '/api/ensaios/ensaio-de-teste') {
    return json({ ...ensaio(), texto: '## Primeiro intertítulo\n\nUm parágrafo qualquer.', edicao: 1, mes: 'janeiro de 2027' });
  }
  if (url.pathname === '/img/foto.jpg') {
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': foto.length, 'Access-Control-Allow-Origin': '*' });
    return res.end(foto);
  }

  // ---- rotas do painel (só para conferir a tela do editor localmente)
  if (url.pathname === '/api/admin/resumo') return json({ gerar: null, email_ligado: false, gh_token: false });
  if (url.pathname === '/api/admin/edicoes') return json([{ id: 'edc_1', numero: 1, mes: 'janeiro de 2027', status: 'publicada' }]);
  if (url.pathname === '/api/admin/ensaios') return json([]);
  if (url.pathname === '/api/admin/config') {
    return json({
      tipos: [{ nome: 'Ensaio', no_site: true }],
      remetente: { email: 'contato@hyperendoxa.com', nome: 'Hyperendoxa', responder_para: '' },
      envio_liberado: false,
      email_ligado: false,
      spotify_rss: '',
      filtro_padrao: { tipo: 'dither', escala: 0 },
    });
  }
  if (url.pathname === '/api/admin/ensaios/ens_1') {
    const e = ensaio();
    return json({ ...e, id: 'ens_1', edicao_id: 'edc_1', status: 'rascunho', atualizado_em: new Date().toISOString(), ilustracao: 'ilustracoes/teste.jpg', ilustracao_url: `${BASE}/img/foto.jpg`, texto: '', filtro: '', filtro_escala: 0 });
  }
  res.writeHead(404, { 'Access-Control-Allow-Origin': '*' });
  res.end('nada');
}).listen(PORTA, () => console.log('stub', BASE, 'filtro atual:', tipoAgora()));
