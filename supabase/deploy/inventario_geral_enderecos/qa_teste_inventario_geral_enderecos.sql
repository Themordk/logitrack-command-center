-- Bateria do inventário geral por endereço — SÓ QA. Tudo é desfeito no fim.
-- Uso: SELECT qa.fn_teste_inventario_geral_enderecos();   → {ok, falhas, casos[]} (esperado: 0 falhas)
-- Massa: tenant corelogitrack; estoque de teste em 9 endereços livres do armazém com mais
-- endereços livres; inventários próprios (os de atualização já abertos no armazém saem dele
-- só durante a bateria). Toda chamada de RPC roda com o papel authenticated e a sessão de um
-- usuário real (request.jwt.claims): supervisor = quem tem Supervisão e Encerrar contagem;
-- operadores = três usuários só com o coletor. Isolamento: um usuário do tenant qa-lms-alfa
-- ganha login e perfil dentro da transação (desfeita no fim).

CREATE SCHEMA IF NOT EXISTS qa;

-- Chama uma RPC como usuário logado (papel authenticated + jwt), nunca como administrador
CREATE OR REPLACE FUNCTION qa._ie_sql(p_auth uuid, p_sql text)
RETURNS jsonb LANGUAGE plpgsql AS $function$
DECLARE r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  EXECUTE p_sql INTO r;
  RESET ROLE;
  RETURN r;
EXCEPTION WHEN others THEN
  RESET ROLE;
  RETURN jsonb_build_object('sucesso', false, 'codigo', 'EXCECAO', 'erro', SQLERRM);
END $function$;

CREATE OR REPLACE FUNCTION qa._ie_abrir(p_auth uuid, p_inv uuid, p_cod numeric)
RETURNS jsonb LANGUAGE sql AS $f$
  SELECT qa._ie_sql(p_auth, format('SELECT public.rpc_coletor_inventario_endereco_abrir(%L::uuid, %L::numeric, %L::uuid)', p_inv, p_cod, gen_random_uuid()));
$f$;
CREATE OR REPLACE FUNCTION qa._ie_parte(p_auth uuid, p_rod uuid, p_ean text, p_qtd numeric, p_op uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $f$
  SELECT qa._ie_sql(p_auth, format('SELECT public.rpc_coletor_inventario_endereco_parte(%L::uuid, %L, %L::numeric, NULL, NULL, NULL, %L::uuid)',
                                   p_rod, p_ean, p_qtd, coalesce(p_op, gen_random_uuid())));
$f$;
CREATE OR REPLACE FUNCTION qa._ie_fechar(p_auth uuid, p_rod uuid, p_op uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $f$
  SELECT qa._ie_sql(p_auth, format('SELECT public.rpc_coletor_inventario_endereco_fechar(%L::uuid, %L::uuid)', p_rod, coalesce(p_op, gen_random_uuid())));
$f$;
-- abre, lê (pares EAN/quantidade) e fecha; devolve o retorno do fechamento
CREATE OR REPLACE FUNCTION qa._ie_contar(p_auth uuid, p_inv uuid, p_cod numeric, p_eans text[], p_qtds numeric[])
RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE r jsonb; v_rod uuid; i int;
BEGIN
  r := qa._ie_abrir(p_auth, p_inv, p_cod);
  IF NOT coalesce((r->>'sucesso')::boolean, false) THEN RETURN r || jsonb_build_object('etapa', 'abrir'); END IF;
  v_rod := (r->'dados'->>'rodada_id')::uuid;
  FOR i IN 1 .. coalesce(array_length(p_eans, 1), 0) LOOP
    r := qa._ie_parte(p_auth, v_rod, p_eans[i], p_qtds[i]);
    IF NOT coalesce((r->>'sucesso')::boolean, false) THEN RETURN r || jsonb_build_object('etapa', 'parte'); END IF;
  END LOOP;
  RETURN qa._ie_fechar(p_auth, v_rod) || jsonb_build_object('rodada_id', v_rod);
END $f$;
CREATE OR REPLACE FUNCTION qa._ie_saldo(p_end uuid, p_prod uuid)
RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce(sum(quantidade_total), 0) FROM public.estoque_geral WHERE endereco_id = p_end AND produto_id = p_prod;
$f$;
CREATE OR REPLACE FUNCTION qa._ie_tarefa(p_inv uuid, p_end uuid, p_prod uuid)
RETURNS public.tarefa LANGUAGE sql AS $f$
  SELECT t.* FROM public.tarefa t JOIN public.inventario_endereco_item i ON i.tarefa_id = t.id
   WHERE i.inventario_id = p_inv AND i.endereco_id = p_end AND i.produto_id = p_prod AND i.substituido_em IS NULL;
$f$;
CREATE OR REPLACE FUNCTION qa._ie_sit(p_inv uuid, p_end uuid)
RETURNS text LANGUAGE sql AS $f$
  SELECT coalesce((SELECT s.situacao FROM public._fn_inv_end_enderecos(i.tenant_id, p_inv, p_end) s), 'NAO_CONTADO')
    FROM public.inventario i WHERE i.id = p_inv;
$f$;

CREATE OR REPLACE FUNCTION qa.fn_teste_inventario_geral_enderecos()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb;
  v_falhas int := 0;
  t uuid; emp uuid; arm uuid; sup uuid; sup_auth uuid; o1 uuid; o1a uuid; o2 uuid; o2a uuid; o3 uuid; o3a uuid;
  tb uuid; ub uuid; uba uuid; vperf uuid; vmod uuid; vperm uuid;
  prods uuid[]; ends uuid[]; cods numeric[]; eans text[];
  inv uuid; inv_b uuid; inv_c uuid; inv_d uuid; inv_e uuid;
  r jsonb; r2 jsonb; rod uuid; rod2 uuid; op uuid; ok boolean; n int; q numeric; tk tarefa; st text;
  i int;

BEGIN
  BEGIN
    -- ======================= arranjo =======================
    SELECT id INTO t FROM tenant WHERE slug = 'corelogitrack';
    SELECT u.id, u.auth_user_id, u.empresa_id INTO sup, sup_auth, emp
      FROM usuario u
     WHERE u.tenant_id = t AND u.auth_user_id IS NOT NULL AND u.ativo
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.supervisao', 'EXECUTE')
       AND fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.encerrar_contagem', 'EXECUTE')
       AND fn_usuario_tem_permissao(u.id, 'coletor.inventario', 'EXECUTE')
     ORDER BY u.login LIMIT 1;
    IF sup IS NULL THEN RAISE EXCEPTION 'QA: sem supervisor com Encerrar contagem'; END IF;
    SELECT (array_agg(u.id ORDER BY u.login))[1], (array_agg(u.auth_user_id ORDER BY u.login))[1],
           (array_agg(u.id ORDER BY u.login))[2], (array_agg(u.auth_user_id ORDER BY u.login))[2],
           (array_agg(u.id ORDER BY u.login))[3], (array_agg(u.auth_user_id ORDER BY u.login))[3]
      INTO o1, o1a, o2, o2a, o3, o3a
      FROM usuario u
     WHERE u.tenant_id = t AND u.empresa_id = emp AND u.auth_user_id IS NOT NULL AND u.ativo
       AND fn_usuario_tem_permissao(u.id, 'coletor.inventario', 'EXECUTE')
       AND NOT fn_usuario_tem_permissao(u.id, 'web.atividades.inventario.supervisao', 'EXECUTE');
    IF o3 IS NULL THEN RAISE EXCEPTION 'QA: precisa de 3 operadores só com o coletor na empresa'; END IF;

    SELECT a.id INTO arm FROM armazem a
     WHERE a.empresa_id = emp AND a.ativo
     ORDER BY (SELECT count(*) FROM endereco e WHERE e.armazem_id = a.id AND e.ativo AND e.situacao = 'LIVRE') DESC LIMIT 1;
    UPDATE inventario SET armazem_id = NULL
     WHERE tenant_id = t AND armazem_id = arm AND tipo_execucao = 'ATUALIZACAO'
       AND status IN ('CRIADO', 'GERANDO_TAREFAS', 'EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM', 'EM_ANALISE', 'EM_APURACAO');
    SELECT array_agg(x.id ORDER BY x.id) INTO prods FROM (
      SELECT p.id FROM produto p
       WHERE p.empresa_id = emp AND p.ativo
         AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.produto_id = p.id)
         AND (SELECT count(*) FROM produto_embalagem pe WHERE pe.produto_id = p.id AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '') >= 1
         AND NOT EXISTS (SELECT 1 FROM produto_embalagem pe JOIN produto_embalagem pe2 ON pe2.ean = pe.ean AND pe2.id <> pe.id
                          WHERE pe.produto_id = p.id AND pe.tenant_id = t)
       ORDER BY p.id LIMIT 3) x;
    SELECT array_agg(x.id ORDER BY x.codigo_endereco), array_agg(x.codigo_endereco ORDER BY x.codigo_endereco) INTO ends, cods FROM (
      SELECT e.id, e.codigo_endereco FROM endereco e
       WHERE e.armazem_id = arm AND e.ativo AND e.situacao = 'LIVRE' AND e.codigo_endereco IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM estoque_geral eg WHERE eg.endereco_id = e.id)
         AND (SELECT count(*) FROM endereco e2 WHERE e2.tenant_id = t AND e2.codigo_endereco = e.codigo_endereco) = 1
       ORDER BY e.codigo_endereco LIMIT 9) x;
    IF coalesce(array_length(prods, 1), 0) < 3 OR coalesce(array_length(ends, 1), 0) < 9 THEN
      RAISE EXCEPTION 'QA: massa insuficiente (3 produtos sem estoque, 9 endereços livres)';
    END IF;
    eans := ARRAY(SELECT (SELECT pe.ean FROM produto_embalagem pe
                           WHERE pe.produto_id = u.p AND pe.ativo AND pe.fator = 1 AND coalesce(pe.ean, '') <> '' ORDER BY pe.ean LIMIT 1)
                    FROM unnest(prods) WITH ORDINALITY AS u(p, o) ORDER BY u.o);

    -- E1 P1 10 · E2 P1 10 · E3 P1 10 + P2 5 · E4 P2 8 · E5 vazio · E6 P2 4 · E7 P1 2 · E8 P3 6 · E9 vazio
    INSERT INTO estoque_geral (tenant_id, empresa_id, produto_id, endereco_id, quantidade_disponivel, quantidade_total)
    VALUES (t, emp, prods[1], ends[1], 10, 10), (t, emp, prods[1], ends[2], 10, 10), (t, emp, prods[1], ends[3], 10, 10),
           (t, emp, prods[2], ends[3], 5, 5), (t, emp, prods[2], ends[4], 8, 8), (t, emp, prods[2], ends[6], 4, 4),
           (t, emp, prods[1], ends[7], 2, 2), (t, emp, prods[3], ends[8], 6, 6);
    UPDATE endereco SET situacao = 'OCUPADO' WHERE id = ANY (ARRAY[ends[1], ends[2], ends[3], ends[4], ends[6], ends[7], ends[8]]);

    -- Tenant B (isolamento): usuário com login e perfil de coletor/inventário só nesta transação
    SELECT id INTO tb FROM tenant WHERE slug = 'qa-lms-alfa';
    SELECT u.id INTO ub FROM usuario u WHERE u.tenant_id = tb ORDER BY u.login LIMIT 1;
    uba := gen_random_uuid();
    UPDATE usuario SET auth_user_id = uba, ativo = true WHERE id = ub;
    INSERT INTO perfil (tenant_id, nome) VALUES (tb, 'QA isolamento inventário') RETURNING id INTO vperf;
    INSERT INTO usuario_perfil (tenant_id, usuario_id, perfil_id) VALUES (tb, ub, vperf);
    FOR i IN 1..2 LOOP
      INSERT INTO modulo (tenant_id, codigo, descricao, ambiente, ativo, menu_grupo)
      SELECT tb, m.codigo, m.descricao, m.ambiente, true, m.menu_grupo FROM modulo m
       WHERE m.tenant_id = t AND m.codigo = (ARRAY['coletor.inventario', 'web.atividades.inventario'])[i]
      ON CONFLICT (tenant_id, codigo) DO NOTHING;
      SELECT id INTO vmod FROM modulo WHERE tenant_id = tb AND codigo = (ARRAY['coletor.inventario', 'web.atividades.inventario'])[i];
      INSERT INTO permissao (tenant_id, modulo_id, acao) VALUES (tb, vmod, (ARRAY['EXECUTE', 'READ'])[i]::enum_acao_permissao)
      ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING;
      SELECT id INTO vperm FROM permissao WHERE tenant_id = tb AND modulo_id = vmod AND acao::text = (ARRAY['EXECUTE', 'READ'])[i];
      INSERT INTO perfil_permissao (tenant_id, perfil_id, permissao_id) VALUES (tb, vperf, vperm);
    END LOOP;

    -- ======================= regra de apuração (função pura) =======================
    ok := (SELECT acao = 'FINAL' AND valor_final = 7 FROM _fn_inv_end_regra('UNICA', 1, 10, 7, NULL, NULL, 0, 0))
      AND (SELECT acao = 'FINAL' AND valor_final = 10 FROM _fn_inv_end_regra('SALDO', 1, 10, 10, NULL, NULL, 0, 0))
      AND (SELECT acao = 'DIVERGENTE' FROM _fn_inv_end_regra('SALDO', 1, 10, 9, NULL, NULL, 0, 0))
      AND (SELECT acao = 'FINAL' AND valor_final = 9 FROM _fn_inv_end_regra('SALDO', 1, 10, 9, NULL, NULL, 10, 0))
      AND (SELECT acao = 'DIVERGENTE' FROM _fn_inv_end_regra('SALDO', 1, 10, 8, NULL, NULL, 10, 0))
      AND (SELECT acao = 'FINAL' AND valor_final = 8 FROM _fn_inv_end_regra('SALDO', 1, 10, 8, NULL, NULL, 0, 2))
      AND (SELECT acao = 'FINAL' AND valor_final = 7 FROM _fn_inv_end_regra('SALDO', 2, 10, 7, 7, NULL, 0, 0))
      AND (SELECT acao = 'FINAL' AND valor_final = 10 FROM _fn_inv_end_regra('SALDO', 2, 10, 7, 10, NULL, 0, 0))
      AND (SELECT acao = 'DIVERGENTE' FROM _fn_inv_end_regra('SALDO', 2, 10, 7, 8, NULL, 0, 0))
      AND (SELECT acao = 'FINAL' AND valor_final = 8 FROM _fn_inv_end_regra('SALDO', 3, 10, 7, 8, 8, 0, 0))
      AND (SELECT acao = 'DIVERGENTE' FROM _fn_inv_end_regra('SALDO', 3, 10, 7, 8, 9, 0, 0));
    v_casos := v_casos || jsonb_build_object('caso', '01 · regra contagem × saldo e única: bate com o saldo ou com outra contagem (com tolerância) = valor final; senão divergente', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    ok := (SELECT acao = 'AGUARDAR' FROM _fn_inv_end_regra('CONTAGENS', 1, 10, 10, NULL, NULL, 0, 0))
      AND (SELECT acao = 'FINAL' AND valor_final = 9 FROM _fn_inv_end_regra('CONTAGENS', 2, 10, 9, 9, NULL, 0, 0))
      AND (SELECT acao = 'AGUARDAR' FROM _fn_inv_end_regra('CONTAGENS', 2, 10, 9, 8, NULL, 0, 0))
      AND (SELECT acao = 'FINAL' AND valor_final = 9 FROM _fn_inv_end_regra('CONTAGENS', 3, 10, 9, 8, 9, 0, 0))
      AND (SELECT acao = 'DIVERGENTE' FROM _fn_inv_end_regra('CONTAGENS', 3, 10, 9, 8, 7, 0, 0))
      AND (SELECT acao = 'FINAL' FROM _fn_inv_end_regra('CONTAGENS', 2, 100, 100, 95, NULL, 5, 0));
    v_casos := v_casos || jsonb_build_object('caso', '02 · regra contagem × contagem: 2ª sempre; 3ª só se 1ª e 2ª não baterem; o saldo não decide', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= criação =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA end · inválido', 'GERAL', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, p_modalidade_apuracao => 'XYZ')::jsonb$q$, t, emp, arm, sup));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA end · zona', 'ZONA', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, p_modalidade_apuracao => 'SALDO')::jsonb$q$, t, emp, arm, sup));
    ok := r->>'codigo' = 'MODALIDADE_INVALIDA' AND r2->>'codigo' = 'ESCOPO_ZONA_OBRIGATORIO';
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA end · tol', 'GERAL', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, p_modalidade_apuracao => 'SALDO', p_tolerancia_pct => -1)::jsonb$q$, t, emp, arm, sup));
    ok := ok AND r->>'codigo' = 'TOLERANCIA_INVALIDA';
    v_casos := v_casos || jsonb_build_object('caso', '03 · criar: modalidade inválida, zona por endereço sem a zona e tolerância negativa são recusadas', 'ok', ok,
                                             'retorno', jsonb_build_array(r2->>'codigo', r->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA end · A saldo', 'GERAL', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, p_modalidade_apuracao => 'saldo')::jsonb$q$, t, emp, arm, sup));
    inv := (r->>'inventario_id')::uuid;
    ok := inv IS NOT NULL AND EXISTS (SELECT 1 FROM inventario WHERE id = inv AND modalidade_apuracao = 'SALDO' AND status = 'EM_CONTAGEM'
                                      AND tolerancia_pct = 0 AND tolerancia_unidades = 0 AND NOT permite_mesmo_operador_recontagem);
    v_casos := v_casos || jsonb_build_object('caso', '04 · criar GERAL contagem × saldo: em contagem, tolerância 0 e "mesmo operador reconta" = não', 'ok', ok, 'retorno', r);
    IF NOT ok THEN RAISE EXCEPTION 'QA: criação falhou %', r; END IF;

    BEGIN
      UPDATE inventario SET modalidade_apuracao = 'UNICA' WHERE id = inv;
      ok := false; st := 'gravou';
    EXCEPTION WHEN others THEN
      ok := SQLERRM LIKE '%INVENTARIO_CONFIG_IMUTAVEL%'; st := SQLERRM;
    END;
    v_casos := v_casos || jsonb_build_object('caso', '05 · modalidade e tolerância não mudam depois de criadas (INVENTARIO_CONFIG_IMUTAVEL)', 'ok', ok, 'retorno', st);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(o1a, format('SELECT public.fn_inventario_contagem_livre(%L, %L, %L, %L::numeric, %L, 1, p_id_operacao => %L::uuid)::jsonb',
                                t, inv, o1, cods[1], eans[1], gen_random_uuid()));
    ok := r->>'codigo' = 'CONTAGEM_POR_ENDERECO';
    v_casos := v_casos || jsonb_build_object('caso', '06 · contagem livre antiga recusa inventário por endereço', 'ok', ok, 'retorno', r->>'codigo');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= coletor: abrir, partes, fechar =======================
    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_enderecos_situacao(%L)', inv));
    ok := r->'dados'->>'modo' = 'ENDERECO' AND r->'dados'->'minha_rodada' = 'null'::jsonb AND NOT (r->'dados'->>'pode_encerrar')::boolean;
    v_casos := v_casos || jsonb_build_object('caso', '07 · situação no coletor: modo por endereço, nada aberto, operador sem permissão de encerrar', 'ok', ok, 'retorno', r->'dados'->'totais');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o1a, inv, cods[1]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    ok := r->>'codigo' = 'ENDERECO_ABERTO' AND (r->'dados'->>'rodada')::int = 1
          AND (SELECT situacao::text FROM endereco WHERE id = ends[1]) = 'BLOQUEADO_INVENTARIO';
    v_casos := v_casos || jsonb_build_object('caso', '08 · abrir endereço: 1ª contagem e endereço bloqueado enquanto é contado', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o1a, inv, cods[2]);
    r2 := qa._ie_abrir(o1a, inv, cods[1]);
    ok := r->>'codigo' = 'OPERADOR_COM_ENDERECO_ABERTO' AND r2->>'codigo' = 'ENDERECO_JA_ABERTO' AND (r2->'dados'->>'rodada_id')::uuid = rod;
    r := qa._ie_abrir(o2a, inv, cods[1]);
    ok := ok AND r->>'codigo' = 'ENDERECO_EM_CONTAGEM';
    v_casos := v_casos || jsonb_build_object('caso', '09 · um endereço por operador e um operador por endereço (reabrir o próprio continua a mesma contagem)', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'mensagem'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    op := gen_random_uuid();
    r := qa._ie_parte(o1a, rod, eans[1], 4, op);
    r2 := qa._ie_parte(o1a, rod, eans[1], 6);
    ok := (r->>'sucesso')::boolean AND (r2->'dados'->>'total_produto')::numeric = 10 AND (r2->'dados'->>'partes_produto')::int = 2;
    r := qa._ie_parte(o1a, rod, eans[1], 4, op);
    SELECT count(*) INTO n FROM inventario_contagem_parte WHERE rodada_id = rod;
    ok := ok AND (r->>'reprocessado')::boolean AND n = 2;
    v_casos := v_casos || jsonb_build_object('caso', '10 · o mesmo produto em duas partes soma (4 + 6 = 10); reenvio da fila com o mesmo id não duplica', 'ok', ok, 'partes', n);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_parte(o1a, rod, eans[1], 0);
    r2 := qa._ie_parte(o1a, rod, 'QA-EAN-INEXISTENTE', 1);
    ok := r->>'codigo' = 'QUANTIDADE_INVALIDA' AND r2->>'codigo' = 'EAN_NAO_ENCONTRADO';
    r := qa._ie_parte(o2a, rod, eans[1], 1);
    ok := ok AND r->>'codigo' = 'RODADA_DE_OUTRO_OPERADOR';
    v_casos := v_casos || jsonb_build_object('caso', '11 · parte recusada: quantidade zero, EAN desconhecido, endereço aberto com outro operador', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_parte(o1a, rod, eans[2], 3);
    r2 := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_endereco_desfazer_parte(%L)', r->'dados'->>'parte_id'));
    r := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_endereco_resumo(%L)', rod));
    ok := r2->>'codigo' = 'PARTE_DESFEITA' AND (r->'dados'->>'total_produtos')::int = 1 AND (r->'dados'->>'total_partes')::int = 2
          AND (r->'dados'->'produtos'->0->>'quantidade')::numeric = 10 AND r::text NOT LIKE '%saldo%';
    v_casos := v_casos || jsonb_build_object('caso', '12 · desfazer leitura e resumo do endereço (1 produto, 10 un em 2 partes, sem saldo do sistema: contagem às cegas)', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    op := gen_random_uuid();
    r := qa._ie_fechar(o1a, rod, op);
    tk := qa._ie_tarefa(inv, ends[1], prods[1]);
    ok := r->>'codigo' = 'ENDERECO_FECHADO' AND r->'dados'->>'situacao' = 'CONCLUIDO' AND tk.status = 'CONCLUIDA'
          AND tk.quantidade_executada4 = 10 AND tk.quantidade_requerida = 10 AND qa._ie_saldo(ends[1], prods[1]) = 10
          AND (SELECT situacao::text FROM endereco WHERE id = ends[1]) = 'OCUPADO'
          AND (SELECT count(*) FROM estoque_movimento em JOIN tarefa_execucao te ON te.id = em.tarefa_execucao_id WHERE te.tarefa_id = tk.id) = 1;
    v_casos := v_casos || jsonb_build_object('caso', '13 · fechar endereço que bate com o saldo: item concluído com 10, estoque igual, endereço liberado', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o2a, inv, cods[1]);
    r2 := qa._ie_parte(o1a, rod, eans[1], 1);
    ok := r->>'codigo' = 'ENDERECO_JA_FECHADO' AND r->>'mensagem' LIKE '%já está fechado para contagem%'
          AND r2->>'codigo' = 'RODADA_FECHADA';
    r := qa._ie_fechar(o1a, rod, op);
    r2 := qa._ie_fechar(o1a, rod);
    ok := ok AND (r->>'reprocessado')::boolean AND r2->>'codigo' = 'RODADA_NAO_ABERTA';
    v_casos := v_casos || jsonb_build_object('caso', '14 · endereço fechado: abrir de novo mostra "já está fechado para contagem"; leitura da fila chega depois e é recusada; fechar reenviado não refaz', 'ok', ok,
                                             'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= contagem × saldo: divergências =======================
    r := qa._ie_contar(o1a, inv, cods[3], ARRAY[eans[1]], ARRAY[10]);          -- E3: P1 10 lido, P2 (saldo 5) não lido
    tk := qa._ie_tarefa(inv, ends[3], prods[2]);
    ok := r->'dados'->>'situacao' = 'EM_APURACAO' AND tk.status = 'DIVERGENTE' AND tk.quantidade_executada = 0
          AND (qa._ie_tarefa(inv, ends[3], prods[1])).status = 'CONCLUIDA' AND qa._ie_saldo(ends[3], prods[2]) = 5
          AND (SELECT situacao::text FROM endereco WHERE id = ends[3]) = 'BLOQUEADO_INVENTARIO'
          AND r->>'mensagem' LIKE '%supervisor%';
    v_casos := v_casos || jsonb_build_object('caso', '15 · produto com saldo não lido vale zero; diferença vai para o supervisor e o endereço continua bloqueado', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o2a, inv, cods[3]);
    ok := r->>'codigo' = 'ENDERECO_EM_APURACAO';
    v_casos := v_casos || jsonb_build_object('caso', '16 · endereço em apuração não abre no coletor', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_contar(o1a, inv, cods[2], ARRAY[eans[1]], ARRAY[7]);           -- E2: 7 de 10
    r2 := qa._ie_contar(o1a, inv, cods[4], ARRAY[eans[2], eans[3]], ARRAY[8, 2]);   -- E4: P2 8 ok, P3 2 sem saldo
    ok := r->'dados'->>'situacao' = 'EM_APURACAO' AND r2->'dados'->>'situacao' = 'EM_APURACAO'
          AND (qa._ie_tarefa(inv, ends[4], prods[2])).status = 'CONCLUIDA'
          AND (qa._ie_tarefa(inv, ends[4], prods[3])).status = 'DIVERGENTE' AND (qa._ie_tarefa(inv, ends[4], prods[3])).quantidade_requerida = 0;
    v_casos := v_casos || jsonb_build_object('caso', '17 · contagem menor que o saldo e produto encontrado onde não havia saldo vão para apuração', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= supervisor: apuração =======================
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_apuracao(%L)', inv));
    ok := (r->'dados'->'cards'->>'em_apuracao')::int = 3 AND (r->'dados'->'cards'->>'concluidos')::int = 1
          AND r->'dados'->'enderecos'->0->>'situacao' = 'EM_APURACAO' AND (r->'dados'->'enderecos'->0->>'pode_recontar')::boolean
          AND (r->'dados'->>'total')::int = 4 + (r->'dados'->'cards'->>'falta_contar')::int;  -- "Todos" inclui os que faltam contar
    r2 := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_apuracao_endereco(%L, %L)', inv, ends[3]));
    ok := ok AND jsonb_array_length(r2->'dados'->'itens') = 2 AND jsonb_array_length(r2->'dados'->'rodadas') = 1
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(r2->'dados'->'itens') x
                       WHERE x->>'status' = 'DIVERGENTE' AND (x->>'saldo_sistema')::numeric = 5 AND (x->>'diferenca')::numeric = -5);
    v_casos := v_casos || jsonb_build_object('caso', '18 · apuração na web: cards por situação, em apuração primeiro, detalhe com saldo × contagem e partes', 'ok', ok,
                                             'retorno', r->'dados'->'cards');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'RECONTAR', 'x')$q$, inv));
    r2 := qa._ie_sql(o1a, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'RECONTAR', 'QA sem permissão')$q$, inv));
    ok := r->>'codigo' = 'MOTIVO_OBRIGATORIO' AND r2->>'codigo' = 'SEM_PERMISSAO';
    r2 := qa._ie_sql(o1a, format('SELECT public.rpc_inventario_apuracao(%L)', inv));
    ok := ok AND r2->>'codigo' = 'SEM_PERMISSAO';
    v_casos := v_casos || jsonb_build_object('caso', '19 · decidir exige motivo e Supervisão; a apuração exige Inventário · Ver', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'RECONTAR', 'QA recontar E2 e E3', ARRAY[%L, %L]::uuid[])$q$, inv, ends[2], ends[3]));
    ok := (r->>'sucesso')::boolean AND (r->'dados'->>'enderecos')::int = 2
          AND qa._ie_sit(inv, ends[2]) = 'AGUARDANDO_RECONTAGEM' AND (qa._ie_tarefa(inv, ends[2], prods[1])).contagem_inventario = 2
          AND qa._ie_sit(inv, ends[4]) = 'EM_APURACAO'
          AND EXISTS (SELECT 1 FROM inventario_evento WHERE inventario_id = inv AND evento = 'APURACAO_DECIDIDA');
    v_casos := v_casos || jsonb_build_object('caso', '20 · recontar endereços escolhidos: vão para a 2ª contagem; os outros continuam em apuração; fica no histórico', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o1a, inv, cods[3]);
    r2 := qa._ie_sql(o1a, format('SELECT public.rpc_coletor_inventario_enderecos_situacao(%L)', inv));
    ok := r->>'codigo' = 'MESMO_OPERADOR_RECONTAGEM'
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(r2->'dados'->'recontagens') x WHERE (x->>'endereco_id')::uuid = ends[3] AND NOT (x->>'posso_recontar')::boolean);
    v_casos := v_casos || jsonb_build_object('caso', '21 · quem contou não reconta (padrão): recusa e a lista de recontagens mostra "não pode"', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_contar(o2a, inv, cods[3], ARRAY[eans[2]], ARRAY[5]);           -- 2ª: P2 5 = saldo
    r2 := qa._ie_contar(o2a, inv, cods[2], ARRAY[eans[1], eans[1]], ARRAY[3, 4]);   -- 2ª: 3 + 4 = 7 = 1ª
    ok := r->'dados'->>'situacao' = 'CONCLUIDO' AND (qa._ie_tarefa(inv, ends[3], prods[2])).quantidade_executada4 = 5
          AND qa._ie_saldo(ends[3], prods[2]) = 5
          AND r2->'dados'->>'situacao' = 'CONCLUIDO' AND (qa._ie_tarefa(inv, ends[2], prods[1])).quantidade_executada4 = 7
          AND (qa._ie_tarefa(inv, ends[2], prods[1])).quantidade_executada2 = 7
          AND qa._ie_saldo(ends[2], prods[1]) = 7
          AND (SELECT situacao::text FROM endereco WHERE id = ends[3]) = 'OCUPADO';
    v_casos := v_casos || jsonb_build_object('caso', '22 · 2ª contagem por outro operador: igual ao saldo fica o saldo; igual à 1ª (7) ajusta o estoque de 10 para 7', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_config_recontagem(%L, true, 'QA equipe pequena')$q$, inv));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'RECONTAR', 'QA recontar E4', ARRAY[%L]::uuid[])$q$, inv, ends[4]));
    r2 := qa._ie_contar(o1a, inv, cods[4], ARRAY[eans[3]], ARRAY[2]);          -- o1 reconta o que ele mesmo contou
    ok := r->>'codigo' = 'CONFIG_ALTERADA' AND r2->'dados'->>'situacao' = 'CONCLUIDO' AND qa._ie_saldo(ends[4], prods[3]) = 2
          AND EXISTS (SELECT 1 FROM inventario_evento WHERE inventario_id = inv AND evento = 'CONFIG_ALTERADA' AND motivo = 'QA equipe pequena');
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_config_recontagem(%L, false, 'QA volta ao padrão')$q$, inv));
    v_casos := v_casos || jsonb_build_object('caso', '23 · supervisor libera o mesmo operador (com registro): ele reconta e o produto achado entra no estoque (2 un)', 'ok', ok,
                                             'retorno', r2->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_contar(o2a, inv, cods[5], ARRAY[eans[1]], ARRAY[3]);           -- E5 vazio: 3 achados
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'ACEITAR', 'QA conferido no local', ARRAY[%L]::uuid[])$q$, inv, ends[5]));
    ok := r->'dados'->>'situacao' = 'EM_APURACAO' AND (r2->>'sucesso')::boolean AND qa._ie_sit(inv, ends[5]) = 'CONCLUIDO'
          AND qa._ie_saldo(ends[5], prods[1]) = 3 AND (SELECT situacao::text FROM endereco WHERE id = ends[5]) = 'OCUPADO';
    v_casos := v_casos || jsonb_build_object('caso', '24 · aceitar a última contagem: endereço vazio com 3 achados passa a ter 3 e é liberado', 'ok', ok, 'retorno', r2->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= supervisor: fechar, descartar, reabrir =======================
    r := qa._ie_abrir(o3a, inv, cods[6]);
    rod2 := (r->'dados'->>'rodada_id')::uuid;
    r := qa._ie_parte(o3a, rod2, eans[2], 4);
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv));
    ok := r->>'codigo' = 'ENDERECOS_ABERTOS' AND (r->'dados'->>'total')::int = 1;
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_endereco_supervisor(%L, %L, 'FECHAR', 'QA operador saiu do turno')$q$, inv, ends[6]));
    ok := ok AND r->>'codigo' = 'ENDERECO_FECHAR' AND qa._ie_sit(inv, ends[6]) = 'CONCLUIDO'
          AND (SELECT fechamento_origem FROM inventario_endereco_rodada WHERE id = rod2) = 'SUPERVISOR';
    v_casos := v_casos || jsonb_build_object('caso', '25 · encerrar com endereço aberto é recusado; o supervisor fecha o endereço pelo operador', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_abrir(o3a, inv, cods[7]);
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_endereco_supervisor(%L, %L, 'DESCARTAR', 'QA leitura errada')$q$, inv, ends[7]));
    ok := r->>'codigo' = 'ENDERECO_DESCARTAR' AND qa._ie_sit(inv, ends[7]) = 'NAO_CONTADO'
          AND (SELECT situacao::text FROM endereco WHERE id = ends[7]) = 'OCUPADO';
    r := qa._ie_contar(o3a, inv, cods[7], ARRAY[eans[1]], ARRAY[2]);
    ok := ok AND r->'dados'->>'situacao' = 'CONCLUIDO';
    v_casos := v_casos || jsonb_build_object('caso', '26 · descartar contagem aberta: endereço volta a "não contado", desbloqueia e pode ser contado de novo', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_endereco_supervisor(%L, %L, 'REABRIR', 'QA conferência visual')$q$, inv, ends[1]));
    r2 := qa._ie_contar(o2a, inv, cods[1], ARRAY[eans[1]], ARRAY[9]);
    ok := r->>'codigo' = 'ENDERECO_REABRIR' AND r2->'dados'->>'situacao' = 'EM_APURACAO'
          AND (SELECT ciclo FROM inventario_endereco_rodada WHERE id = (r2->>'rodada_id')::uuid) = 2
          AND (SELECT count(*) FROM inventario_endereco_item WHERE inventario_id = inv AND endereco_id = ends[1] AND substituido_em IS NOT NULL) = 1;
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'ACEITAR', 'QA recontado com o líder', ARRAY[%L]::uuid[])$q$, inv, ends[1]));
    ok := ok AND (r->>'sucesso')::boolean AND qa._ie_saldo(ends[1], prods[1]) = 9;
    v_casos := v_casos || jsonb_build_object('caso', '27 · reabrir endereço concluído: nova contagem (9) substitui a anterior e o estoque fica 9', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= encerrar e finalizar =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'FINALIZAR', 'QA')$q$, inv));
    r2 := qa._ie_sql(o1a, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv));
    ok := r->>'codigo' = 'CONTAGEM_NAO_ENCERRADA' AND r2->>'codigo' = 'SEM_PERMISSAO';
    v_casos := v_casos || jsonb_build_object('caso', '28 · finalizar antes de encerrar a contagem é recusado; operador sem a permissão não encerra', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv));
    r2 := qa._ie_abrir(o2a, inv, cods[8]);
    ok := r->>'codigo' = 'CONTAGEM_ENCERRADA' AND (SELECT status::text FROM inventario WHERE id = inv) = 'EM_APURACAO'
          AND r2->>'codigo' = 'CONTAGEM_ENCERRADA'
          AND EXISTS (SELECT 1 FROM inventario_evento WHERE inventario_id = inv AND status_novo = 'EM_APURACAO' AND dados->>'origem' = 'encerrar_contagem');
    v_casos := v_casos || jsonb_build_object('caso', '29 · encerrar contagem: inventário em apuração, coletor não abre mais endereços, histórico grava', 'ok', ok, 'retorno', r->'dados');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- retomar a contagem a partir da apuração (sem finalizar)
    r2 := qa._ie_sql(o1a, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'RETOMAR', 'QA')$q$, inv));
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'RETOMAR', 'QA')$q$, inv));
    ok := r->>'codigo' = 'STATUS_ALTERADO' AND r2->>'codigo' = 'SEM_PERMISSAO'
          AND (SELECT status::text FROM inventario WHERE id = inv) = 'EM_CONTAGEM'
          AND (SELECT contagem_encerrada_em IS NULL AND contagem_encerrada_por IS NULL FROM inventario WHERE id = inv)
          AND qa._ie_sit(inv, ends[1]) = 'CONCLUIDO';
    r2 := qa._ie_abrir(o2a, inv, cods[8]);
    ok := ok AND (r2->>'sucesso')::boolean;
    v_casos := v_casos || jsonb_build_object('caso', '29b · retomar em apuração: volta para em contagem, coletor abre outro endereço, concluídos continuam concluídos; operador sem permissão não retoma', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r->>'mensagem', r2->>'codigo', r2->>'mensagem'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_endereco_supervisor(%L, %L, 'DESCARTAR', 'QA volta ao roteiro')$q$, inv, ends[8]));
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv));

    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'FINALIZAR', 'QA fecha o inventário A')$q$, inv));
    ok := r->>'codigo' = 'STATUS_ALTERADO' AND (SELECT status::text FROM inventario WHERE id = inv) = 'FINALIZADO'
          AND (SELECT total_itens FROM inventario WHERE id = inv) = 9;
    v_casos := v_casos || jsonb_build_object('caso', '30 · finalizar em apuração: 9 itens no total (o item substituído do endereço reaberto não conta)', 'ok', ok,
                                             'retorno', jsonb_build_array(r->>'codigo', r->>'mensagem', (SELECT total_itens FROM inventario WHERE id = inv)));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= contagem × contagem =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA end · B contagens', 'GERAL', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, p_modalidade_apuracao => 'CONTAGENS')::jsonb$q$, t, emp, arm, sup));
    inv_b := (r->>'inventario_id')::uuid;
    r := qa._ie_contar(o1a, inv_b, cods[2], ARRAY[eans[1]], ARRAY[7]);   -- E2 saldo 7, 1ª = 7
    r2 := qa._ie_abrir(o1a, inv_b, cods[2]);
    ok := inv_b IS NOT NULL AND r->'dados'->>'situacao' = 'AGUARDANDO_RECONTAGEM' AND r2->>'codigo' = 'MESMO_OPERADOR_RECONTAGEM'
          AND r->>'mensagem' LIKE '%recontagem%';
    v_casos := v_casos || jsonb_build_object('caso', '31 · dupla contagem: a 2ª é sempre feita (mesmo batendo com o saldo) e por outro operador', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_contar(o2a, inv_b, cods[2], ARRAY[eans[1]], ARRAY[6]);   -- 2ª = 6 ≠ 7 → 3ª
    r2 := qa._ie_contar(o3a, inv_b, cods[2], ARRAY[eans[1]], ARRAY[6]);  -- 3ª = 6 = 2ª
    ok := r->'dados'->>'situacao' = 'AGUARDANDO_RECONTAGEM' AND (r->'dados'->>'proxima_rodada')::int = 3
          AND r2->'dados'->>'situacao' = 'CONCLUIDO' AND qa._ie_saldo(ends[2], prods[1]) = 6;
    v_casos := v_casos || jsonb_build_object('caso', '32 · 1ª e 2ª diferentes pedem a 3ª; 3ª igual à 2ª decide 6 e ajusta o estoque', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_contar(o1a, inv_b, cods[3], ARRAY[eans[1], eans[2]], ARRAY[10, 5]);
    r := qa._ie_contar(o2a, inv_b, cods[3], ARRAY[eans[1], eans[2]], ARRAY[9, 5]);
    r := qa._ie_contar(o3a, inv_b, cods[3], ARRAY[eans[1]], ARRAY[8]);
    ok := r->'dados'->>'situacao' = 'EM_APURACAO' AND (qa._ie_tarefa(inv_b, ends[3], prods[2])).quantidade_executada4 = 5
          AND (qa._ie_tarefa(inv_b, ends[3], prods[1])).status = 'DIVERGENTE';
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'RECONTAR', 'QA recontar')$q$, inv_b));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_apuracao_decidir(%L, 'ACEITAR', 'QA aceitar a 3ª')$q$, inv_b));
    ok := ok AND r->>'codigo' = 'RECONTAGEM_NAO_PERMITIDA' AND (r2->>'sucesso')::boolean AND qa._ie_saldo(ends[3], prods[1]) = 8;
    v_casos := v_casos || jsonb_build_object('caso', '33 · três contagens diferentes (10, 9, 8) vão para o supervisor: recontar recusado, aceitar a 3ª deixa 8', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_encerrar_contagem(%L)', inv_b));
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'FINALIZAR', 'QA fecha o B')$q$, inv_b));
    ok := r->>'codigo' = 'STATUS_ALTERADO';
    v_casos := v_casos || jsonb_build_object('caso', '34 · inventário contagem × contagem encerra e finaliza', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= contagem única =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA end · C única', 'GERAL', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, p_modalidade_apuracao => 'UNICA', p_tolerancia_pct => 50)::jsonb$q$, t, emp, arm, sup));
    inv_c := (r->>'inventario_id')::uuid;
    r := qa._ie_contar(o1a, inv_c, cods[4], ARRAY[eans[2]], ARRAY[7]);   -- E4: P2 8 → 7, P3 2 não lido → 0
    ok := (SELECT tolerancia_pct FROM inventario WHERE id = inv_c) = 0 AND r->'dados'->>'situacao' = 'CONCLUIDO'
          AND qa._ie_saldo(ends[4], prods[2]) = 7 AND qa._ie_saldo(ends[4], prods[3]) = 0
          AND (SELECT situacao::text FROM endereco WHERE id = ends[4]) = 'OCUPADO';
    v_casos := v_casos || jsonb_build_object('caso', '35 · contagem única: o contado vale na hora (8 → 7) e o não lido zera (2 → 0); tolerância não se aplica', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'CANCELAR', 'QA tentar cancelar')$q$, inv_c));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'ENCERRAR', 'QA encerrar com pendências')$q$, inv_c));
    ok := r->>'codigo' = 'INVENTARIO_COM_AJUSTE' AND r2->>'codigo' = 'STATUS_ALTERADO';
    v_casos := v_casos || jsonb_build_object('caso', '36 · com ajuste feito não cancela; encerrar com pendências fecha direto (mesmo sem encerrar a contagem)', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= tolerância =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA end · D tolerância', 'GERAL', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, p_modalidade_apuracao => 'SALDO',
           p_tolerancia_pct => 10, p_tolerancia_unidades => 1)::jsonb$q$, t, emp, arm, sup));
    inv_d := (r->>'inventario_id')::uuid;
    r := qa._ie_contar(o1a, inv_d, cods[3], ARRAY[eans[1], eans[2]], ARRAY[9, 3]);   -- P1 8 → 9 (1 un), P2 5 → 3 (2 un, 40%)
    ok := r->'dados'->>'situacao' = 'EM_APURACAO' AND (qa._ie_tarefa(inv_d, ends[3], prods[1])).status = 'CONCLUIDA'
          AND qa._ie_saldo(ends[3], prods[1]) = 9 AND (qa._ie_tarefa(inv_d, ends[3], prods[2])).status = 'DIVERGENTE'
          AND qa._ie_saldo(ends[3], prods[2]) = 5;
    v_casos := v_casos || jsonb_build_object('caso', '37 · tolerância 10% ou 1 un: 8 → 9 aceito sozinho; 5 → 3 vai para o supervisor', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'ENCERRAR', 'QA fecha o D')$q$, inv_d));
    ok := r->>'codigo' = 'STATUS_ALTERADO' AND (qa._ie_tarefa(inv_d, ends[3], prods[2])).status = 'CANCELADA'
          AND (SELECT situacao::text FROM endereco WHERE id = ends[3]) = 'OCUPADO';
    v_casos := v_casos || jsonb_build_object('caso', '38 · encerrar com divergência aberta: item cancelado, saldo não muda e o endereço é liberado', 'ok', ok);
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= cancelar com endereço aberto =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA end · E cancelar', 'GERAL', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, p_modalidade_apuracao => 'SALDO')::jsonb$q$, t, emp, arm, sup));
    inv_e := (r->>'inventario_id')::uuid;
    r := qa._ie_abrir(o1a, inv_e, cods[8]);
    rod := (r->'dados'->>'rodada_id')::uuid;
    r2 := qa._ie_parte(o1a, rod, eans[3], 6);
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_alterar_status(%L, 'CANCELAR', 'QA criado por engano')$q$, inv_e));
    ok := r->>'codigo' = 'STATUS_ALTERADO' AND (SELECT status FROM inventario_endereco_rodada WHERE id = rod) = 'DESCARTADO'
          AND (SELECT situacao::text FROM endereco WHERE id = ends[8]) = 'OCUPADO' AND qa._ie_saldo(ends[8], prods[3]) = 6
          AND (r->'dados'->>'enderecos_abertos_descartados')::int = 1;
    v_casos := v_casos || jsonb_build_object('caso', '39 · cancelar com endereço aberto: contagem descartada, endereço desbloqueado, estoque igual', 'ok', ok, 'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= supervisor abre e fecha na web =======================
    r := qa._ie_sql(sup_auth, format($q$SELECT public.fn_criar_inventario_v2(%L, %L, %L, %L, 'QA end · F supervisor', 'GERAL', 'ATUALIZACAO',
           false, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, NULL, NULL, p_modalidade_apuracao => 'SALDO')::jsonb$q$, t, emp, arm, sup));
    inv_e := (r->>'inventario_id')::uuid;   -- reaproveita a variável: o inventário E já foi cancelado
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_endereco_supervisor_abrir(%L, 999999999, false)', inv_e));
    r2 := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_endereco_supervisor_abrir(%L, %L, false)', inv_e, cods[8]));
    ok := r->>'codigo' = 'ENDERECO_NAO_ENCONTRADO' AND r2->>'codigo' = 'ENDERECO_CONFERIDO'
          AND (r2->'dados'->>'saldo_produtos')::int = 1 AND (r2->'dados'->>'saldo_quantidade')::numeric = 6
          AND r2->'dados'->>'situacao' = 'NAO_CONTADO'
          AND NOT EXISTS (SELECT 1 FROM inventario_endereco_rodada WHERE inventario_id = inv_e);
    r := qa._ie_sql(o1a, format('SELECT public.rpc_inventario_endereco_supervisor_abrir(%L, %L, false)', inv_e, cods[8]));
    ok := ok AND r->>'codigo' = 'SEM_PERMISSAO';
    v_casos := v_casos || jsonb_build_object('caso', '41 · supervisor confere o código: inexistente recusado; existente mostra saldo (1 produto, 6 un) sem abrir; operador sem Supervisão não usa', 'ok', ok,
                                             'retorno', jsonb_build_array(r2->>'mensagem', r->>'codigo'));
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_endereco_supervisor_abrir(%L, %L)', inv_e, cods[8]));
    r2 := qa._ie_abrir(o1a, inv_e, cods[8]);
    ok := r->>'codigo' = 'ENDERECO_ABERTO'
          AND (SELECT operador_id FROM inventario_endereco_rodada WHERE id = (r->'dados'->>'rodada_id')::uuid) = sup
          AND (SELECT situacao::text FROM endereco WHERE id = ends[8]) = 'BLOQUEADO_INVENTARIO'
          AND r2->>'codigo' = 'ENDERECO_EM_CONTAGEM'
          AND EXISTS (SELECT 1 FROM inventario_evento WHERE inventario_id = inv_e AND evento = 'ENDERECO_SUPERVISOR' AND dados->>'acao' = 'ABRIR');
    r2 := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_apuracao(%L)', inv_e));
    ok := ok AND (r2->'dados'->'enderecos'->0->>'aberto_por_mim')::boolean AND (r2->'dados'->'enderecos'->0->>'partes_abertas')::int = 0;
    v_casos := v_casos || jsonb_build_object('caso', '42 · supervisor abre com o próprio usuário: endereço bloqueado, operador não abre o mesmo, histórico grava, apuração mostra "aberto por mim"', 'ok', ok,
                                             'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    r2 := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_endereco_supervisor(%L, %L, 'FECHAR_ACEITAR', NULL)$q$, inv_e, ends[8]));
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_endereco_supervisor(%L, %L, 'FECHAR_ACEITAR', 'QA zerar transitório')$q$, inv_e, ends[8]));
    ok := r2->>'codigo' = 'MOTIVO_OBRIGATORIO' AND r->>'codigo' = 'ENDERECO_FECHAR_ACEITAR'
          AND r->'dados'->>'situacao' = 'CONCLUIDO' AND (r->'dados'->>'itens_aceitos')::int = 1
          AND qa._ie_saldo(ends[8], prods[3]) = 0
          AND (SELECT situacao::text FROM endereco WHERE id = ends[8]) <> 'BLOQUEADO_INVENTARIO'
          AND qa._ie_sit(inv_e, ends[8]) = 'CONCLUIDO';
    v_casos := v_casos || jsonb_build_object('caso', '43 · fechar e aceitar sem leitura (pede motivo): o saldo 6 vira 0 na hora e o endereço é liberado', 'ok', ok,
                                             'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    q := qa._ie_saldo(ends[7], prods[1]);
    r := qa._ie_sql(sup_auth, format('SELECT public.rpc_inventario_endereco_supervisor_abrir(%L, %L)', inv_e, cods[7]));
    rod := (r->'dados'->>'rodada_id')::uuid;
    r2 := qa._ie_parte(sup_auth, rod, eans[1], 1);
    r := qa._ie_sql(sup_auth, format($q$SELECT public.rpc_inventario_endereco_supervisor(%L, %L, 'FECHAR', NULL)$q$, inv_e, ends[7]));
    ok := (r2->>'sucesso')::boolean AND r->>'codigo' = 'ENDERECO_FECHAR' AND r->'dados'->>'situacao' = 'EM_APURACAO'
          AND (SELECT fechamento_origem FROM inventario_endereco_rodada WHERE id = rod) = 'OPERADOR'
          AND q <> 1 AND qa._ie_saldo(ends[7], prods[1]) = q;
    v_casos := v_casos || jsonb_build_object('caso', '44 · fechar a própria contagem sem motivo segue a regra: leitura diferente do saldo vai para o supervisor e o estoque não muda', 'ok', ok,
                                             'retorno', r->>'mensagem');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    -- ======================= isolamento e RLS =======================
    r := qa._ie_sql(uba, format('SELECT public.rpc_coletor_inventario_enderecos_situacao(%L)', inv));
    r2 := qa._ie_parte(uba, (SELECT id FROM inventario_endereco_rodada WHERE inventario_id = inv LIMIT 1), eans[1], 1);
    ok := r->>'codigo' = 'INVENTARIO_NAO_ENCONTRADO' AND r2->>'codigo' = 'RODADA_NAO_ENCONTRADA';
    r := qa._ie_sql(uba, format('SELECT public.rpc_inventario_apuracao(%L)', inv));
    r2 := qa._ie_sql(uba, format('SELECT public.rpc_inventario_apuracao_endereco(%L, %L)', inv, ends[1]));
    ok := ok AND r->>'codigo' = 'INVENTARIO_NAO_ENCONTRADO' AND r2->>'codigo' = 'INVENTARIO_NAO_ENCONTRADO';
    r := qa._ie_sql(uba, format($q$SELECT jsonb_build_object('n', (SELECT count(*) FROM public.inventario_contagem_parte WHERE inventario_id = %L)
                                                    + (SELECT count(*) FROM public.inventario_endereco_rodada WHERE inventario_id = %L)
                                                    + (SELECT count(*) FROM public.inventario_endereco_item WHERE inventario_id = %L))$q$, inv, inv, inv));
    r2 := qa._ie_sql(sup_auth, format($q$SELECT jsonb_build_object('n', (SELECT count(*) FROM public.inventario_contagem_parte WHERE inventario_id = %L))$q$, inv));
    ok := ok AND (r->>'n')::int = 0 AND (r2->>'n')::int > 0;
    r := qa._ie_sql(sup_auth, format($q$WITH w AS (INSERT INTO public.inventario_contagem_parte
           (tenant_id, inventario_id, rodada_id, produto_id, quantidade_informada, quantidade, usuario_id)
           SELECT tenant_id, inventario_id, rodada_id, produto_id, 1, 1, usuario_id FROM public.inventario_contagem_parte
            WHERE inventario_id = %L LIMIT 1 RETURNING 1) SELECT to_jsonb(count(*)) FROM w$q$, inv));
    ok := ok AND r->>'codigo' = 'EXCECAO' AND r->>'erro' LIKE '%permission denied%';
    v_casos := v_casos || jsonb_build_object('caso', '45 · outro cliente não vê nem grava: RPCs devolvem "não encontrado", tabelas sem linhas pela RLS, gravação direta negada', 'ok', ok,
                                             'retorno', r->>'erro');
    IF NOT ok THEN v_falhas := v_falhas + 1; END IF;

    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', SQLERRM);
      v_falhas := v_falhas + 1;
    END IF;
  END;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
END;
$function$;

REVOKE ALL ON FUNCTION qa.fn_teste_inventario_geral_enderecos() FROM PUBLIC, anon, authenticated;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['qa._ie_sql(uuid,text)', 'qa._ie_abrir(uuid,uuid,numeric)', 'qa._ie_parte(uuid,uuid,text,numeric,uuid)',
                           'qa._ie_fechar(uuid,uuid,uuid)', 'qa._ie_contar(uuid,uuid,numeric,text[],numeric[])',
                           'qa._ie_saldo(uuid,uuid)', 'qa._ie_tarefa(uuid,uuid,uuid)', 'qa._ie_sit(uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;
