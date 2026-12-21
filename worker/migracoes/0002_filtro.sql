-- 0002 · filtro de impressão das ilustrações
--
-- filtro: '' (usa o padrão do site), 'original' (sem filtro) ou 'halftone' | 'dither' | 'nuked'.
-- filtro_escala: 0 = padrão do filtro; acima disso, pontos/padrão maiores (meio-tom) ou mais brilho (nuked).
-- A imagem original continua no R2: o filtro é aplicado na montagem do site, então dá para trocar ou desligar
-- depois sem reenviar arquivo.

ALTER TABLE ensaios ADD COLUMN filtro TEXT NOT NULL DEFAULT '';
ALTER TABLE ensaios ADD COLUMN filtro_escala REAL NOT NULL DEFAULT 0;
