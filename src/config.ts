// Configurações gerais do site. O conteúdo (edições, ensaios, podcast, assinantes) vem da API.
export const SITE = {
  nome: 'Hyperendoxa',
  descricao:
    'Ensaios sobre arquitetura, design, história e os símbolos que moldam o ambiente construído.',
  email: 'contato@hyperendoxa.com',
  odisse: 'https://odisse.com.br',
  cidade: 'João Pessoa, PB',
};

// Endereço da API (Cloudflare Worker "hyperendoxa"). Mesmo valor de public/config.js.
// Para testar com o Worker local: HYXA_API=http://localhost:8787 npm run dev
export const API =
  process.env.HYXA_API || 'https://hyperendoxa.reservaprojectbasework.workers.dev';
