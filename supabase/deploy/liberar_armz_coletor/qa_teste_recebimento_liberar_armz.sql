-- Bateria: liberar armazenagem pelo coletor no fim da conferência. SÓ QA (nunca vai para produção).
-- Usa o movimento 333 do corelogitrack (Conferido, 3 itens iguais à NF, sem tarefa de armazenagem em 11/12/2026)
-- e o conferente dele (perfil de acesso total, que recebeu a permissão nova pelo gatilho). Chama como
-- role authenticated (qa._rc) e desfaz tudo no fim.
--   SELECT qa.fn_teste_recebimento_liberar_armz();
CREATE OR REPLACE FUNCTION qa.fn_teste_recebimento_liberar_armz()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_casos jsonb := '[]'::jsonb; v_falhas int := 0; v_ok boolean; r jsonb; r2 jsonb;
  v_tenant uuid; v_mov uuid; v_auth uuid; v_usuario uuid; v_item uuid; v_tipo_ent uuid; v_perm uuid;
  v_op uuid := gen_random_uuid(); v_outro_auth uuid := gen_random_uuid();
  c_resumo text; c_liberar text;
BEGIN
  BEGIN
    SELECT id INTO v_tenant FROM public.tenant WHERE slug = 'corelogitrack';
    SELECT me.id, me.conferencia_iniciada_por INTO v_mov, v_usuario FROM public.movimento_entrada me
     WHERE me.tenant_id = v_tenant AND me.numero_movimento = 333 AND me.status = 'CONFERIDO';
    SELECT auth_user_id INTO v_auth FROM public.usuario WHERE id = v_usuario;
    SELECT id INTO v_item FROM public.movimento_entrada_item WHERE movimento_entrada_id = v_mov ORDER BY id LIMIT 1;
    SELECT de.tipo_entrada_id INTO v_tipo_ent FROM public.movimento_entrada_documento med
      JOIN public.documento_entrada de ON de.id = med.documento_entrada_id WHERE med.movimento_entrada_id = v_mov LIMIT 1;
    SELECT p.id INTO v_perm FROM public.permissao p JOIN public.modulo m ON m.id = p.modulo_id
     WHERE m.tenant_id = v_tenant AND m.codigo = 'coletor.recebimento.liberar-armazenagem' AND p.acao = 'EXECUTE';
    IF v_mov IS NULL OR v_auth IS NULL OR v_perm IS NULL THEN
      RAISE EXCEPTION 'Massa do QA incompleta (movimento 333 Conferido com conferente e permissão nova).';
    END IF;
    c_resumo := format('SELECT public.rpc_coletor_recebimento_resumo(%L::uuid)', v_mov);
    c_liberar := 'SELECT public.rpc_coletor_recebimento_liberar_armazenagem(%L::uuid, %L::uuid)';

    -- 1 · sem diferença e com permissão: o resumo libera o botão, sem nada de esperado
    r := qa._rc(v_auth, c_resumo);
    v_ok := (r->'dados'->'liberar_armazenagem'->>'pode')::boolean AND r::text !~* 'esperad';
    v_casos := v_casos || jsonb_build_object('caso', '1 · resumo: pode liberar, sem quantidade esperada', 'ok', v_ok,
                 'liberar', r->'dados'->'liberar_armazenagem', 'pode_armazenar', r->'dados'->'pode_armazenar');
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 2 · sem a permissão: resumo esconde e a RPC recusa
    BEGIN
      DELETE FROM public.perfil_permissao WHERE permissao_id = v_perm;
      r := qa._rc(v_auth, c_resumo);
      r2 := qa._rc(v_auth, format(c_liberar, v_mov, gen_random_uuid()));
      v_ok := r->'dados'->'liberar_armazenagem'->>'codigo' = 'LIBERAR_SEM_PERMISSAO'
          AND r2->>'codigo' = 'LIBERAR_SEM_PERMISSAO' AND NOT (r2->>'sucesso')::boolean
          AND (SELECT status::text FROM public.movimento_entrada WHERE id = v_mov) = 'CONFERIDO';
      v_casos := v_casos || jsonb_build_object('caso', '2 · sem a permissão: não mostra e recusa', 'ok', v_ok, 'resposta', r2);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    -- 3 · com diferença na NF: recusa só com o código, sem dizer qual item
    BEGIN
      UPDATE public.movimento_entrada_item SET qtd_conferida = qtd_conferida - 1, status_item_movimento = 'DIVERGENTE' WHERE id = v_item;
      r2 := qa._rc(v_auth, format(c_liberar, v_mov, gen_random_uuid()));
      v_ok := r2->>'codigo' = 'LIBERAR_COM_DIVERGENCIA' AND r2::text !~* 'esperad' AND r2->'dados' IS NULL;
      v_casos := v_casos || jsonb_build_object('caso', '3 · item diferente da NF: recusa sem detalhar', 'ok', v_ok, 'resposta', r2);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    -- 4 · quantidade diferente mesmo com o item marcado Conferido também conta como diferença
    BEGIN
      UPDATE public.movimento_entrada_item SET qtd_conferida = qtd_conferida + 1 WHERE id = v_item;
      r2 := qa._rc(v_auth, format(c_liberar, v_mov, gen_random_uuid()));
      v_ok := r2->>'codigo' = 'LIBERAR_COM_DIVERGENCIA';
      v_casos := v_casos || jsonb_build_object('caso', '4 · quantidade conferida ≠ NF: recusa', 'ok', v_ok, 'resposta', r2);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    -- 5 · volumes contados diferentes da NF: fica com o supervisor
    BEGIN
      UPDATE public.movimento_entrada SET total_volume_conferido = coalesce(total_volume, 0) + 2 WHERE id = v_mov;
      r := qa._rc(v_auth, c_resumo);
      v_ok := r->'dados'->'liberar_armazenagem'->>'codigo' = 'LIBERAR_VOLUMES_DIVERGENTES';
      v_casos := v_casos || jsonb_build_object('caso', '5 · volumes diferentes da NF: não mostra', 'ok', v_ok, 'liberar', r->'dados'->'liberar_armazenagem');
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    -- 6 · tipo de entrada com armazenagem automática: não mostra
    BEGIN
      UPDATE public.tipo_entrada SET armazenagem_automatica = true WHERE id = v_tipo_ent;
      r := qa._rc(v_auth, c_resumo);
      v_ok := r->'dados'->'liberar_armazenagem'->>'codigo' = 'LIBERAR_AUTOMATICA';
      v_casos := v_casos || jsonb_build_object('caso', '6 · armazenagem automática: não mostra', 'ok', v_ok, 'liberar', r->'dados'->'liberar_armazenagem');
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    -- 7 · usuário de outro tenant não libera o movimento
    BEGIN
      UPDATE public.usuario SET auth_user_id = v_outro_auth
       WHERE id = (SELECT u.id FROM public.usuario u JOIN public.tenant t ON t.id = u.tenant_id
                    WHERE t.slug = 'qa-lms-alfa' AND u.ativo ORDER BY u.id LIMIT 1);
      r2 := qa._rc(v_outro_auth, format(c_liberar, v_mov, gen_random_uuid()));
      v_ok := NOT coalesce((r2->>'sucesso')::boolean, false)
          AND (SELECT status::text FROM public.movimento_entrada WHERE id = v_mov) = 'CONFERIDO';
      v_casos := v_casos || jsonb_build_object('caso', '7 · outro tenant: recusa e não mexe no movimento', 'ok', v_ok, 'resposta', r2);
      IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;
      RAISE EXCEPTION 'QA_SUB';
    EXCEPTION WHEN others THEN IF SQLERRM <> 'QA_SUB' THEN RAISE; END IF;
    END;

    -- 8 · caminho feliz: libera com a mesma função da web e grava quem liberou pelo coletor
    r2 := qa._rc(v_auth, format(c_liberar, v_mov, v_op));
    v_ok := (r2->>'sucesso')::boolean AND r2->>'codigo' = 'ARMAZENAGEM_LIBERADA'
        AND (r2->'dados'->>'tarefas_criadas')::int = 3
        AND (SELECT status::text FROM public.movimento_entrada WHERE id = v_mov) IN ('LIB_ARMAZENAGEM', 'ARMAZENAGEM_PARCIAL')
        AND (SELECT count(*) FROM public.tarefa t JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo = 'ENTR-ARMZ'
               JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem
              WHERE mei.movimento_entrada_id = v_mov AND t.status = 'CRIADA') = 3
        AND EXISTS (SELECT 1 FROM public.movimento_entrada WHERE id = v_mov AND armazenagem_liberada_origem = 'COLETOR'
                      AND armazenagem_liberada_por = v_usuario AND armazenagem_liberada_em IS NOT NULL);
    v_casos := v_casos || jsonb_build_object('caso', '8 · libera: 3 tarefas, status de armazenagem, origem COLETOR', 'ok', v_ok,
                 'resposta', r2, 'status', (SELECT status::text FROM public.movimento_entrada WHERE id = v_mov));
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 9 · mesmo toque de novo: mesma resposta, nenhuma tarefa a mais
    r2 := qa._rc(v_auth, format(c_liberar, v_mov, v_op));
    v_ok := (r2->>'sucesso')::boolean AND r2->>'codigo' = 'ARMAZENAGEM_LIBERADA'
        AND (SELECT count(*) FROM public.tarefa t JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo = 'ENTR-ARMZ'
               JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem WHERE mei.movimento_entrada_id = v_mov) = 3;
    v_casos := v_casos || jsonb_build_object('caso', '9 · repetir a operação não duplica', 'ok', v_ok, 'resposta', r2);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    -- 10 · outra operação depois de liberado: recusa; o resumo deixa de mostrar
    r2 := qa._rc(v_auth, format(c_liberar, v_mov, gen_random_uuid()));
    r := qa._rc(v_auth, c_resumo);
    v_ok := r2->>'codigo' = 'LIBERAR_JA_LIBERADO' AND r->'dados'->'liberar_armazenagem'->>'codigo' = 'LIBERAR_JA_LIBERADO';
    v_casos := v_casos || jsonb_build_object('caso', '10 · já liberado: recusa e esconde', 'ok', v_ok, 'resposta', r2);
    IF NOT v_ok THEN v_falhas := v_falhas + 1; END IF;

    RAISE EXCEPTION 'QA_DESFAZER';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> 'QA_DESFAZER' THEN
      v_casos := v_casos || jsonb_build_object('caso', 'erro inesperado', 'ok', false, 'erro', SQLERRM);
      v_falhas := v_falhas + 1;
    END IF;
  END;
  RETURN jsonb_build_object('ok', v_falhas = 0, 'falhas', v_falhas, 'casos', v_casos);
END $function$;
