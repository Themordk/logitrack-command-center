-- Acerto de dado (19/12/2026, recomendação aprovada pelo dono): o usuário ANTONIO (tenant CORE LogiTrack)
-- era da empresa "CORE Consultoria - FL02" com armazém (Armazem 01) e turno (Turno diurno) da "FL01".
-- Passa para a FL01, onde estão o armazém e o turno dele. Conferido antes: sem atribuição aberta e sem
-- histórico de produtividade (lms_metrica_diaria). Rodar depois da migration 20261219120000.
UPDATE public.usuario
   SET empresa_id = '2f27f355-5bf3-4cbc-84b5-186101d348c8'      -- CORE Consultoria - FL01
 WHERE id = 'db90f82e-b90a-4f14-af5a-61896c140512'              -- ANTONIO
   AND empresa_id = 'bdb77a1f-f953-4631-97d3-2d053748b672';     -- CORE Consultoria - FL02

-- Reversão:
-- UPDATE public.usuario SET empresa_id = 'bdb77a1f-f953-4631-97d3-2d053748b672'
--  WHERE id = 'db90f82e-b90a-4f14-af5a-61896c140512';
-- (a reversão volta ao estado incoerente; para gravá-la é preciso tirar o gatilho antes ou limpar armazém e turno)
