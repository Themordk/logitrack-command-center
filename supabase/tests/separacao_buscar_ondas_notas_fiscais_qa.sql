-- =====================================================================
-- Teste (desfeito no final) · 20261201190000_separacao_buscar_ondas_notas_fiscais
-- Ambiente: branch-qa. Só QA: não vai para produção.
-- Roda as chamadas como role authenticated com request.jwt.claims (como o coletor).
--   1. sem NF: notas_fiscais = [] (array, nunca nulo)
--   2. NF autorizada aparece com número e chave; CANCELADA (com data) e INUTILIZADA
--      (sem data, caso real de produção) não aparecem; duas NF válidas = 2 itens
--   3. outras ondas da lista não recebem a NF
--   4. recusas mantidas: tenant de outra sessão, usuário de outra sessão; anon sem EXECUTE
-- Termina com RAISE de propósito: tudo o que foi inserido é desfeito. Ler o log na mensagem.
-- =====================================================================
DO $$
DECLARE
  v_auth uuid; v_usuario uuid; v_tenant uuid; v_empresa uuid; v_outro uuid;
  v_onda uuid; v_doc uuid; v_qtd int := 0;
  v_chave text := '23261212345678000190550010001717171000000017';
  v_chave2 text := '23261212345678000190550010001717201000000020';
  r jsonb; n int; log text := ''; falhas int := 0;
  u record;
BEGIN
  -- Usuário que enxerga pelo menos uma onda na separação
  FOR u IN
    SELECT us.id, us.auth_user_id, us.tenant_id, ms.empresa_id
      FROM usuario us
      JOIN movimento_saida ms ON ms.tenant_id = us.tenant_id AND ms.status IN ('LIBERADO', 'EM_PICKING')
     WHERE us.auth_user_id IS NOT NULL AND us.ativo
     GROUP BY us.id, us.auth_user_id, us.tenant_id, ms.empresa_id
  LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u.auth_user_id, 'role', 'authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n FROM separacao_buscar_ondas(u.tenant_id, u.empresa_id, u.id);
    RESET ROLE;
    IF n > 0 THEN
      v_usuario := u.id; v_auth := u.auth_user_id; v_tenant := u.tenant_id; v_empresa := u.empresa_id; v_qtd := n;
      EXIT;
    END IF;
  END LOOP;
  IF v_usuario IS NULL THEN RAISE EXCEPTION 'SEM MASSA: nenhum usuário com onda LIBERADO/EM_PICKING visível'; END IF;
  log := log || E'\nmassa: usuario=' || v_usuario || ' ondas=' || v_qtd;

  -- 1. sem NF nova: coluna sempre array
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM separacao_buscar_ondas(v_tenant, v_empresa, v_usuario)
   WHERE notas_fiscais IS NULL OR jsonb_typeof(notas_fiscais) <> 'array';
  SELECT movimento_saida_id INTO v_onda FROM separacao_buscar_ondas(v_tenant, v_empresa, v_usuario)
   ORDER BY numero_onda LIMIT 1;
  RESET ROLE;
  log := log || E'\n1. linhas sem array=' || n;
  IF n <> 0 THEN falhas := falhas + 1; log := log || ' <<FALHA'; END IF;

  -- 2. NFs no 1º pedido da onda escolhida (como postgres; desfeitas no fim)
  SELECT msd.documento_saida_id INTO v_doc FROM movimento_saida_documento msd
   WHERE msd.movimento_saida_id = v_onda ORDER BY msd.ordem NULLS LAST LIMIT 1;
  DELETE FROM documento_saida_nf WHERE documento_saida_id IN
    (SELECT documento_saida_id FROM movimento_saida_documento WHERE movimento_saida_id = v_onda);
  INSERT INTO documento_saida_nf (tenant_id, empresa_id, documento_saida_id, id_externo, numero_nf, chave_nfe, situacao, data_cancelamento)
  VALUES (v_tenant, v_empresa, v_doc, 'qa-nf-1', '000171717', v_chave, 'AUTORIZADA', NULL),
         (v_tenant, v_empresa, v_doc, 'qa-nf-2', '000171718', NULL, 'CANCELADA', now()),
         (v_tenant, v_empresa, v_doc, 'qa-nf-3', '000171719', NULL, 'INUTILIZADA', NULL);

  SET LOCAL ROLE authenticated;
  SELECT notas_fiscais INTO r FROM separacao_buscar_ondas(v_tenant, v_empresa, v_usuario) WHERE movimento_saida_id = v_onda;
  RESET ROLE;
  log := log || E'\n2a. onda com 1 válida + cancelada + inutilizada: ' || r::text;
  IF r IS DISTINCT FROM jsonb_build_array(jsonb_build_object('numero', '000171717', 'chave', v_chave)) THEN
    falhas := falhas + 1; log := log || ' <<FALHA';
  END IF;

  INSERT INTO documento_saida_nf (tenant_id, empresa_id, documento_saida_id, id_externo, numero_nf, chave_nfe, situacao)
  VALUES (v_tenant, v_empresa, v_doc, 'qa-nf-4', '000171720', v_chave2, 'AUTORIZADA');
  SET LOCAL ROLE authenticated;
  SELECT notas_fiscais INTO r FROM separacao_buscar_ondas(v_tenant, v_empresa, v_usuario) WHERE movimento_saida_id = v_onda;
  RESET ROLE;
  log := log || E'\n2b. duas válidas: itens=' || jsonb_array_length(r);
  IF jsonb_array_length(r) <> 2 OR NOT r @> jsonb_build_array(jsonb_build_object('numero', '000171720', 'chave', v_chave2)) THEN
    falhas := falhas + 1; log := log || ' <<FALHA';
  END IF;

  -- 3. as outras ondas não recebem as NFs de teste
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM separacao_buscar_ondas(v_tenant, v_empresa, v_usuario)
   WHERE movimento_saida_id <> v_onda AND notas_fiscais::text LIKE '%17171%';
  RESET ROLE;
  log := log || E'\n3. outras ondas com a NF de teste=' || n;
  IF n <> 0 THEN falhas := falhas + 1; log := log || ' <<FALHA'; END IF;

  -- 4. recusas
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM separacao_buscar_ondas(gen_random_uuid(), v_empresa, v_usuario);
    falhas := falhas + 1; log := log || E'\n4a. outro tenant: aceitou <<FALHA';
  EXCEPTION WHEN OTHERS THEN log := log || E'\n4a. outro tenant recusado: ' || left(SQLERRM, 60);
  END;
  RESET ROLE;
  SELECT id INTO v_outro FROM usuario WHERE tenant_id = v_tenant AND id <> v_usuario LIMIT 1;
  IF v_outro IS NOT NULL THEN
    SET LOCAL ROLE authenticated;
    BEGIN
      PERFORM separacao_buscar_ondas(v_tenant, v_empresa, v_outro);
      falhas := falhas + 1; log := log || E'\n4b. usuário de outra sessão: aceitou <<FALHA';
    EXCEPTION WHEN OTHERS THEN log := log || E'\n4b. usuário de outra sessão recusado: ' || left(SQLERRM, 60);
    END;
    RESET ROLE;
  END IF;
  IF has_function_privilege('anon', 'public.separacao_buscar_ondas(uuid,uuid,uuid)', 'EXECUTE') THEN
    falhas := falhas + 1; log := log || E'\n4c. anon com EXECUTE <<FALHA';
  ELSE
    log := log || E'\n4c. anon sem EXECUTE';
  END IF;

  RAISE EXCEPTION 'RESULTADO (desfeito): % falha(s)%', falhas, log;
END $$;
