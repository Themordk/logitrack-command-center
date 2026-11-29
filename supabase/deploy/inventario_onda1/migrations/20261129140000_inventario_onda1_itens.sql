-- =====================================================================
-- 2026-11-29 · Inventário · Onda 1 (5/5) · Itens do inventário calculados no banco
--
-- Antes: a tela "Itens do inventário" lia a view inventario_item_resumo, que
--   • chamava de "divergência" a 3ª contagem (quantidade_executada3): no inventário
--     101 mostrava 6 quando a diferença real era +5; em produção, de 2.927 itens
--     contados, 1.767 têm diferença e a tela mostrava valor em 2;
--   • não mostrava a 3ª contagem;
--   • mostrava 0 na 1ª contagem de item ainda não iniciado (a coluna é NOT NULL
--     DEFAULT 0), e o filtro "Não contados" nunca encontrava nada.
-- Agora: rpc_inventario_itens devolve, numa chamada, o cabeçalho do inventário, os
-- indicadores (sem filtro) e a página de itens com as regras abaixo, decididas só aqui:
--   • contagens: só as que existiram (1ª some enquanto o item não foi contado);
--   • final e diferença só quando o item está CONCLUIDA (diferença = final − esperado);
--   • resultado: PENDENTE | EM_RECONTAGEM | A_RESOLVER (DIVERGENTE) | CONFORME |
--     SOBRA | FALTA | CANCELADO;
--   • quem contou e quando: última execução não cancelada (só nas linhas da página).
-- A view inventario_item_resumo fica como está (nenhuma outra tela a usa); sai
-- numa limpeza futura.
-- Reversão: supabase/deploy/inventario_onda1/99_reversao.sql
-- =====================================================================

CREATE OR REPLACE FUNCTION public.rpc_inventario_itens(
  p_inventario_id uuid,
  p_sku           text    DEFAULT NULL,
  p_rua           integer DEFAULT NULL,
  p_predio        integer DEFAULT NULL,
  p_nivel         integer DEFAULT NULL,
  p_apto          integer DEFAULT NULL,
  p_resultado     text    DEFAULT NULL,   -- um resultado, ou DIVERGENTES (sobra + falta + a resolver)
  p_ordenar       text    DEFAULT 'endereco',
  p_desc          boolean DEFAULT false,
  p_limit         integer DEFAULT 30,
  p_offset        integer DEFAULT 0
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO 'public' AS $function$
DECLARE
  v_tenant uuid := public.get_current_tenant();
  v_inv    record;
  v_sku    text := NULLIF(btrim(p_sku), '');
  v_res    text := NULLIF(upper(btrim(p_resultado)), '');
  v_ord    text := lower(coalesce(NULLIF(btrim(p_ordenar), ''), 'endereco'));
  v_desc   boolean := coalesce(p_desc, false);
  v_kpis   jsonb;
  v_total  bigint;
  v_itens  jsonb;
BEGIN
  IF v_tenant IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_SESSAO', 'mensagem', 'Sessão sem tenant válido.');
  END IF;
  IF v_res IS NOT NULL AND v_res NOT IN ('PENDENTE', 'EM_RECONTAGEM', 'A_RESOLVER', 'CONFORME', 'SOBRA', 'FALTA', 'CANCELADO', 'DIVERGENTES') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'FILTRO_INVALIDO', 'mensagem', format('Resultado inválido: %s.', p_resultado));
  END IF;
  IF v_ord NOT IN ('endereco', 'sku', 'esperado', 'diferenca', 'resultado') THEN
    v_ord := 'endereco';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 200 OR p_offset IS NULL OR p_offset < 0 THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'FILTRO_INVALIDO', 'mensagem', 'Paginação inválida (até 200 itens por página).');
  END IF;

  SELECT i.id, i.numero_inventario, i.descricao, i.tipo_inventario::text AS tipo, i.tipo_execucao::text AS execucao,
         i.status::text AS status, i.criado_em, i.iniciado_em, i.finalizado_em, i.bloquear_movimentacao,
         (SELECT u.nome FROM usuario u WHERE u.id = i.criado_por) AS criado_por,
         (SELECT u.nome FROM usuario u WHERE u.id = i.finalizado_por) AS finalizado_por
    INTO v_inv
    FROM inventario i
   WHERE i.id = p_inventario_id AND i.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO', 'mensagem', 'Inventário não encontrado.');
  END IF;

  WITH base AS MATERIALIZED (
    SELECT t.id, t.status::text AS status_tarefa, t.id_local_origem,
           e.rua, e.predio, e.nivel, e.apto, e.descricao AS endereco_descricao,
           p.id AS produto_id, p.sku, p.referencia, p.descricao,
           t.quantidade_requerida AS esperado,
           COALESCE(t.contagem_inventario, 1)::integer AS contagem_atual,
           CASE WHEN t.status::text IN ('CRIADA', 'ATRIBUIDA') AND COALESCE(t.contagem_inventario, 1) <= 1
                THEN NULL ELSE t.quantidade_executada END AS c1,
           t.quantidade_executada2 AS c2,
           t.quantidade_executada3 AS c3,
           CASE WHEN t.status::text = 'CONCLUIDA' THEN t.quantidade_executada4 END AS final
      FROM tarefa t
      JOIN tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo IN ('INV-AUDIT', 'INV-ATU')
      JOIN produto p      ON p.id = t.produto_id
      JOIN endereco e     ON e.id = t.id_local_origem
     WHERE t.id_documento_origem = p_inventario_id
       AND t.tenant_id = v_tenant
  ),
  calc AS (
    SELECT b.*,
           b.final - b.esperado AS diferenca,
           CASE
             WHEN b.status_tarefa = 'CANCELADA'  THEN 'CANCELADO'
             WHEN b.status_tarefa = 'DIVERGENTE' THEN 'A_RESOLVER'
             WHEN b.status_tarefa = 'CONCLUIDA' THEN
               CASE WHEN b.final = b.esperado THEN 'CONFORME' WHEN b.final > b.esperado THEN 'SOBRA' ELSE 'FALTA' END
             WHEN b.contagem_atual > 1 THEN 'EM_RECONTAGEM'
             ELSE 'PENDENTE'
           END AS resultado
      FROM base b
  )
  SELECT
    jsonb_build_object(
      'itens',        count(*) FILTER (WHERE resultado <> 'CANCELADO'),
      'conformes',    count(*) FILTER (WHERE resultado = 'CONFORME'),
      'sobras',       count(*) FILTER (WHERE resultado = 'SOBRA'),
      'faltas',       count(*) FILTER (WHERE resultado = 'FALTA'),
      'a_resolver',   count(*) FILTER (WHERE resultado = 'A_RESOLVER'),
      'pendentes',    count(*) FILTER (WHERE resultado IN ('PENDENTE', 'EM_RECONTAGEM')),
      'em_recontagem',count(*) FILTER (WHERE resultado = 'EM_RECONTAGEM'),
      'cancelados',   count(*) FILTER (WHERE resultado = 'CANCELADO'),
      'acuracidade',  CASE WHEN count(*) FILTER (WHERE resultado IN ('CONFORME', 'SOBRA', 'FALTA')) > 0
                           THEN round(count(*) FILTER (WHERE resultado = 'CONFORME')::numeric * 100
                                      / count(*) FILTER (WHERE resultado IN ('CONFORME', 'SOBRA', 'FALTA')), 1) END,
      'unidades_sobra', COALESCE(sum(diferenca) FILTER (WHERE resultado = 'SOBRA'), 0),
      'unidades_falta', COALESCE(sum(-diferenca) FILTER (WHERE resultado = 'FALTA'), 0)),
    count(*) FILTER (WHERE (v_sku IS NULL OR sku ILIKE '%' || v_sku || '%')
                       AND (p_rua IS NULL OR rua = p_rua) AND (p_predio IS NULL OR predio = p_predio)
                       AND (p_nivel IS NULL OR nivel = p_nivel) AND (p_apto IS NULL OR apto = p_apto)
                       AND (v_res IS NULL OR resultado = v_res
                            OR (v_res = 'DIVERGENTES' AND resultado IN ('SOBRA', 'FALTA', 'A_RESOLVER')))),
    (SELECT coalesce(jsonb_agg(to_jsonb(pg) - 'rn' ORDER BY pg.rn), '[]'::jsonb)
       FROM (
         SELECT f.id, f.rua, f.predio, f.nivel, f.apto, f.endereco_descricao, f.produto_id, f.sku, f.referencia, f.descricao,
                f.esperado, f.c1, f.c2, f.c3, f.final, f.diferenca, f.resultado, f.status_tarefa,
                CASE WHEN f.resultado IN ('PENDENTE', 'EM_RECONTAGEM') THEN f.contagem_atual END AS proxima_contagem,
                uc.nome AS contado_por, uc.concluido_em AS contado_em,
                f.rn
           FROM (
             SELECT c.*,
                    row_number() OVER (ORDER BY
                      CASE WHEN v_ord = 'sku' AND NOT v_desc THEN c.sku END ASC,
                      CASE WHEN v_ord = 'sku' AND v_desc THEN c.sku END DESC,
                      CASE WHEN v_ord = 'esperado' AND NOT v_desc THEN c.esperado END ASC,
                      CASE WHEN v_ord = 'esperado' AND v_desc THEN c.esperado END DESC,
                      CASE WHEN v_ord = 'diferenca' AND NOT v_desc THEN c.diferenca END ASC NULLS LAST,
                      CASE WHEN v_ord = 'diferenca' AND v_desc THEN c.diferenca END DESC NULLS LAST,
                      CASE WHEN v_ord = 'resultado' THEN
                        (CASE c.resultado WHEN 'A_RESOLVER' THEN 1 WHEN 'FALTA' THEN 2 WHEN 'SOBRA' THEN 3
                                          WHEN 'EM_RECONTAGEM' THEN 4 WHEN 'PENDENTE' THEN 5 WHEN 'CONFORME' THEN 6 ELSE 7 END)
                        * CASE WHEN v_desc THEN -1 ELSE 1 END END ASC,
                      CASE WHEN v_ord = 'endereco' AND v_desc THEN c.rua END DESC,
                      CASE WHEN v_ord = 'endereco' AND v_desc THEN c.predio END DESC,
                      CASE WHEN v_ord = 'endereco' AND v_desc THEN c.nivel END DESC,
                      CASE WHEN v_ord = 'endereco' AND v_desc THEN c.apto END DESC,
                      c.rua, c.predio, c.nivel, c.apto, c.sku, c.id) AS rn
               FROM calc c
              WHERE (v_sku IS NULL OR c.sku ILIKE '%' || v_sku || '%')
                AND (p_rua IS NULL OR c.rua = p_rua) AND (p_predio IS NULL OR c.predio = p_predio)
                AND (p_nivel IS NULL OR c.nivel = p_nivel) AND (p_apto IS NULL OR c.apto = p_apto)
                AND (v_res IS NULL OR c.resultado = v_res
                     OR (v_res = 'DIVERGENTES' AND c.resultado IN ('SOBRA', 'FALTA', 'A_RESOLVER')))
           ) f
           LEFT JOIN LATERAL (
             SELECT u.nome, te.concluido_em
               FROM tarefa_execucao te
               JOIN usuario u ON u.id = te.usuario_id
              WHERE te.tarefa_id = f.id AND te.cancelado_em IS NULL AND te.status::text = 'CONCLUIDA'
              ORDER BY te.concluido_em DESC NULLS LAST
              LIMIT 1
           ) uc ON true
          WHERE f.rn > p_offset AND f.rn <= p_offset + p_limit
       ) pg)
    INTO v_kpis, v_total, v_itens
    FROM calc;

  RETURN jsonb_build_object(
    'sucesso', true,
    'inventario', jsonb_build_object(
      'id', v_inv.id, 'numero', v_inv.numero_inventario, 'descricao', v_inv.descricao,
      'tipo', v_inv.tipo, 'execucao', v_inv.execucao, 'status', v_inv.status,
      'criado_em', v_inv.criado_em, 'criado_por', v_inv.criado_por,
      'iniciado_em', v_inv.iniciado_em, 'finalizado_em', v_inv.finalizado_em, 'finalizado_por', v_inv.finalizado_por,
      'bloqueia_enderecos', v_inv.bloquear_movimentacao),
    'kpis', v_kpis,
    'total', v_total,
    'itens', v_itens);
END $function$;

REVOKE ALL ON FUNCTION public.rpc_inventario_itens(uuid, text, integer, integer, integer, integer, text, text, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_inventario_itens(uuid, text, integer, integer, integer, integer, text, text, boolean, integer, integer) TO authenticated, service_role;
