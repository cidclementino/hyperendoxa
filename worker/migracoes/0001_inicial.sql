-- Hyperendoxa · banco D1 "hyperendoxa"

CREATE TABLE edicoes (
  id            TEXT PRIMARY KEY,               -- edc_…
  numero        INTEGER NOT NULL UNIQUE,
  mes           TEXT NOT NULL DEFAULT '',       -- "janeiro de 2027"
  status        TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'publicada')),
  publicada_em  TEXT,
  criada_em     TEXT NOT NULL,
  atualizada_em TEXT NOT NULL
);

CREATE TABLE ensaios (
  id            TEXT PRIMARY KEY,               -- ens_…
  slug          TEXT NOT NULL UNIQUE,
  edicao_id     TEXT REFERENCES edicoes(id) ON DELETE SET NULL,
  ordem         INTEGER NOT NULL DEFAULT 1,
  capa          INTEGER NOT NULL DEFAULT 0,
  tipo          TEXT NOT NULL DEFAULT 'Ensaio',
  titulo        TEXT NOT NULL DEFAULT '',
  linha_fina    TEXT NOT NULL DEFAULT '',
  autores       TEXT NOT NULL DEFAULT '[]',     -- JSON: ["Nome", …]
  tempo_leitura TEXT NOT NULL DEFAULT '',
  ilustracao    TEXT NOT NULL DEFAULT '',       -- chave no R2
  texto         TEXT NOT NULL DEFAULT '',       -- Markdown
  status        TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'pronto')),
  criado_em     TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX ensaios_edicao ON ensaios (edicao_id, ordem);

CREATE TABLE assinantes (
  id            TEXT PRIMARY KEY,               -- ass_…
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  status        TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'ativo', 'saiu')),
  token         TEXT NOT NULL,
  origem        TEXT NOT NULL DEFAULT 'site',
  criado_em     TEXT NOT NULL,
  confirmado_em TEXT,
  saiu_em       TEXT
);
CREATE INDEX assinantes_status ON assinantes (status);

CREATE TABLE envios (
  id            TEXT PRIMARY KEY,               -- env_…
  edicao_id     TEXT NOT NULL REFERENCES edicoes(id),
  modo          TEXT NOT NULL CHECK (modo IN ('teste', 'lista')),
  assunto       TEXT NOT NULL,
  criado_em     TEXT NOT NULL,
  concluido_em  TEXT,
  total         INTEGER NOT NULL DEFAULT 0,
  enviados      INTEGER NOT NULL DEFAULT 0,
  falhas        INTEGER NOT NULL DEFAULT 0,
  ultimo_erro   TEXT
);

CREATE TABLE envio_destinos (
  envio_id      TEXT NOT NULL REFERENCES envios(id) ON DELETE CASCADE,
  assinante_id  TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('enviado', 'falhou')),
  erro          TEXT,
  quando        TEXT NOT NULL,
  PRIMARY KEY (envio_id, assinante_id)
);

-- ajustes do painel: spotify_rss, tipos, remetente, envio_liberado, caches
CREATE TABLE config (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

INSERT INTO config (chave, valor) VALUES
  ('tipos', '[{"nome":"Ensaio","no_site":true},{"nome":"Crítica","no_site":true},{"nome":"Tradução","no_site":true},{"nome":"Entrevista","no_site":true},{"nome":"Ficção","no_site":false},{"nome":"Poesia","no_site":false}]'),
  ('remetente', '{"email":"edicoes@hyperendoxa.com","nome":"Hyperendoxa","responder_para":"contato@hyperendoxa.com"}'),
  ('envio_liberado', 'false'),
  ('spotify_rss', '');
