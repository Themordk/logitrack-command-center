-- Depois de aplicar (somente leitura). Esperado: hash_novo = 6a988cef96fb6dc0a1df11902637f586, anon_executa = false, authenticated_executa = false.
SELECT md5(regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', '', 'g')) AS hash_novo,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_executa,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_executa
  FROM pg_proc p WHERE p.oid = 'public._fn_abast_sugerir(uuid,uuid,uuid,text,uuid[],uuid[],numeric)'::regprocedure;
-- Tempo: chamar rpc_abastecimento_necessidades como usuário do cliente grande (begin; set local role authenticated; claims; ...; rollback).
-- Esperado: perto de 1 s (antes: 55 s).
