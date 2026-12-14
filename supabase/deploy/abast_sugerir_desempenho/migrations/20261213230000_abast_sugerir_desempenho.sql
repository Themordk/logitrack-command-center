-- Desempenho de _fn_abast_sugerir (13/12/2026). Mesma regra, mesmo resultado:
-- 1) o fator da caixa vem de uma consulta agrupada (CTE fat) em vez de uma consulta por picking em produto_embalagem;
-- 2) a soma dos máximos do produto (preventivo) vira soma em janela, em vez de subconsulta linha a linha.
-- Medido em produção numa cópia temporária: 8.188 pickings, 3.334 com falta: 54,0 s -> 0,9 s, saída idêntica.
DO $g$
BEGIN
  IF md5(regexp_replace(regexp_replace((SELECT p.prosrc FROM pg_proc p
           WHERE p.oid = 'public._fn_abast_sugerir(uuid,uuid,uuid,text,uuid[],uuid[],numeric)'::regprocedure),
         '--[^\n]*', '', 'g'), '\s+', '', 'g')) <> '3adf36360fa89acdc65b72a774649751' THEN
    RAISE EXCEPTION '_fn_abast_sugerir mudou desde a release estoque-operacao; compare antes de aplicar.';
  END IF;
END $g$;

CREATE OR REPLACE FUNCTION public._fn_abast_sugerir(p_tenant uuid, p_empresa uuid, p_armazem uuid, p_tipo text,
  p_pickings uuid[] DEFAULT NULL, p_produtos uuid[] DEFAULT NULL, p_quantidade_minima numeric DEFAULT NULL)
RETURNS TABLE(
  ordem integer, produto_id uuid, picking_endereco_id uuid, picking_produto_id uuid, tipo text, prioridade text,
  saldo_picking numeric, est_minimo numeric, est_maximo numeric, a_caminho numeric, demanda numeric, alvo numeric,
  linha_id uuid, endereco_origem_id uuid, hu_id uuid, lote text, data_validade date, data_fabricacao date,
  quantidade numeric, unidade text, fator numeric, caminho text, exige_empilhadeira boolean, modo_execucao text,
  motivo text, sem_origem boolean)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  cfg record; n record; c record; v_usado jsonb := '{}'::jsonb; v_restante numeric; v_take numeric; v_disp numeric;
  v_fator numeric; v_unid text; v_cam text; v_exige boolean; v_modo text; v_motivo text; v_ok jsonb; v_rej jsonb;
  v_ordem integer := 0; v_hu_padrao uuid := public.hu_padrao(); v_achou boolean;
  v_lim_inteira numeric; v_pri text; v_regra record;
BEGIN
  SELECT * INTO cfg FROM public._fn_abast_config(p_tenant, p_armazem);
  SELECT * INTO v_regra FROM public.regra_armazenagem ra WHERE ra.tenant_id = p_tenant AND ra.armazem_id = p_armazem AND ra.ativo LIMIT 1;

  FOR n IN
    WITH pk AS (
      SELECT pp.id AS pp_id, pp.produto_id, pp.endereco_id, pp.est_minimo, pp.est_maximo, pp.picking_adicional, pr.fator_caixa,
             row_number() OVER (PARTITION BY pp.produto_id ORDER BY pp.picking_adicional, e.rua, e.predio, e.nivel, e.apto) AS ordem_pk
        FROM public.picking_produto pp
        JOIN public.endereco e ON e.id = pp.endereco_id
        JOIN public.produto pr ON pr.id = pp.produto_id AND pr.ativo
       WHERE pp.tenant_id = p_tenant AND pp.armazem_id = p_armazem AND pp.ativo AND pp.empresa_id = p_empresa
         AND (p_pickings IS NULL OR pp.endereco_id = ANY (p_pickings))
         AND (p_produtos IS NULL OR pp.produto_id = ANY (p_produtos))),
    saldo AS (
      SELECT pk.pp_id, COALESCE(sum(eg.quantidade_total), 0) AS saldo
        FROM pk LEFT JOIN public.estoque_geral eg ON eg.tenant_id = p_tenant AND eg.endereco_id = pk.endereco_id AND eg.produto_id = pk.produto_id
       GROUP BY pk.pp_id),
    caminho AS (
      SELECT pk.pp_id, COALESCE(sum(GREATEST(t.quantidade_requerida - COALESCE(t.quantidade_executada, 0), 0)), 0) AS qtd
        FROM pk JOIN public.tarefa t ON t.tenant_id = p_tenant AND t.produto_id = pk.produto_id AND t.id_local_destino = pk.endereco_id
        JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id AND tt.codigo = 'ABAST'
       WHERE t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA')
       GROUP BY pk.pp_id),
    dem AS (
      SELECT i.produto_id, sum(GREATEST(i.qtd_esperada - COALESCE(i.qtd_separada, 0) - COALESCE(i.qtde_cortada, 0), 0)) AS demanda
        FROM public.movimento_saida_item i JOIN public.movimento_saida ms ON ms.id = i.movimento_saida_id
       WHERE i.tenant_id = p_tenant AND ms.empresa_id = p_empresa AND i.status = 'PENDENTE'
         AND i.produto_id IN (SELECT pk.produto_id FROM pk)
       GROUP BY i.produto_id),
    fat AS (
      SELECT pe.produto_id, max(pe.fator) AS fator
        FROM public.produto_embalagem pe
       WHERE pe.produto_id IN (SELECT pk.produto_id FROM pk) AND pe.ativo AND pe.fator > 1
       GROUP BY pe.produto_id),
    base AS (
      SELECT pk.*, s.saldo, COALESCE(cm.qtd, 0) AS a_caminho, COALESCE(d.demanda, 0) AS demanda,
             sum(pk.est_maximo) OVER (PARTITION BY pk.produto_id) AS soma_max,
             COALESCE(f.fator, NULLIF(pk.fator_caixa, 0), 1) AS fator_calc
        FROM pk JOIN saldo s ON s.pp_id = pk.pp_id LEFT JOIN caminho cm ON cm.pp_id = pk.pp_id
        LEFT JOIN dem d ON d.produto_id = pk.produto_id
        LEFT JOIN fat f ON f.produto_id = pk.produto_id)
    SELECT b.*,
      CASE
        WHEN p_tipo = 'CORRETIVO' THEN CASE WHEN b.saldo <= b.est_minimo THEN b.est_maximo - b.saldo - b.a_caminho END
        WHEN p_tipo = 'PREVENTIVO' THEN CASE WHEN b.demanda > 0 THEN
             GREATEST(b.est_maximo + CASE WHEN b.ordem_pk = 1 THEN GREATEST(b.demanda - b.soma_max, 0) ELSE 0 END, 0)
             - b.saldo - b.a_caminho END
        ELSE GREATEST(b.est_maximo - b.saldo - b.a_caminho, COALESCE(p_quantidade_minima, 0) - b.a_caminho)
      END AS alvo_calc
      FROM base b
     ORDER BY b.produto_id, b.ordem_pk
  LOOP
    CONTINUE WHEN n.alvo_calc IS NULL OR n.alvo_calc <= 0;
    v_pri := CASE WHEN p_tipo = 'REATIVO' THEN 'URGENTE'
                  WHEN p_tipo = 'PREVENTIVO' AND n.demanda > 0 THEN 'URGENTE'
                  WHEN n.saldo <= 0 THEN 'ALTA' ELSE 'NORMAL' END;
    v_restante := n.alvo_calc;
    v_lim_inteira := n.alvo_calc + n.est_maximo * cfg.tolerancia / 100;
    v_achou := false; v_rej := NULL;
    v_fator := n.fator_calc;

    FOR c IN
      SELECT eg.id, eg.endereco_id, eg.hu_id, eg.lote, eg.data_validade, eg.data_fabricacao, eg.quantidade_disponivel AS disp,
             e.nivel, (eg.hu_id <> v_hu_padrao) AS tem_hu,
             (eg.hu_id = v_hu_padrao OR EXISTS (SELECT 1 FROM public.hu_evento he WHERE he.hu_id = eg.hu_id AND he.evento = 'RETIRADA_ABASTECIMENTO')) AS aberta,
             CASE WHEN eg.hu_id = v_hu_padrao THEN NULL ELSE
               (SELECT sum(e2.quantidade_total) FROM public.estoque_geral e2 WHERE e2.hu_id = eg.hu_id AND e2.quantidade_total > 0) END AS hu_total,
             CASE WHEN eg.hu_id = v_hu_padrao THEN NULL ELSE
               (SELECT count(*) FROM public.estoque_geral e2 WHERE e2.hu_id = eg.hu_id AND e2.quantidade_total > 0) END AS hu_linhas,
             CASE WHEN eg.hu_id = v_hu_padrao THEN NULL ELSE
               (SELECT COALESCE(sum(e2.quantidade_bloqueada), 0) FROM public.estoque_geral e2 WHERE e2.hu_id = eg.hu_id) END AS hu_bloq,
             pr.tipo_controle::text IN ('LOTE', 'VALIDADE') AS controla
        FROM public.estoque_geral eg
        JOIN public.endereco e ON e.id = eg.endereco_id
        JOIN public.produto pr ON pr.id = eg.produto_id
        LEFT JOIN public.hu h ON h.id = eg.hu_id AND eg.hu_id <> v_hu_padrao
       WHERE eg.tenant_id = p_tenant AND eg.empresa_id = p_empresa AND eg.produto_id = n.produto_id
         AND e.armazem_id = p_armazem AND e.tipo_endereco = 'PULMAO' AND e.ativo
         AND e.situacao::text IN ('LIVRE', 'OCUPADO')
         AND NOT public._fn_endereco_eh_staging(e.id)
         AND eg.quantidade_disponivel > 0
         AND (eg.data_validade = DATE '1900-01-01' OR eg.data_validade >= current_date)
         AND (eg.hu_id = v_hu_padrao OR (h.status = 'ARMAZENADA' AND COALESCE(h.disponibilidade::text, 'DISPONIVEL') NOT IN ('EM_MOVIMENTO', 'BLOQUEADA', 'DESCARTADA')
              AND NOT EXISTS (SELECT 1 FROM public.abast_tarefa x WHERE x.hu_id = eg.hu_id
                                AND x.etapa IN ('AGUARDANDO_DESCIDA', 'PRONTA', 'AGUARDANDO_DEVOLUCAO'))))
       ORDER BY CASE WHEN pr.tipo_controle::text IN ('LOTE', 'VALIDADE') THEN NULLIF(eg.data_validade, DATE '1900-01-01') END ASC NULLS LAST,
                CASE WHEN eg.hu_id = v_hu_padrao
                       OR EXISTS (SELECT 1 FROM public.hu_evento he WHERE he.hu_id = eg.hu_id AND he.evento = 'RETIRADA_ABASTECIMENTO')
                     THEN 0 ELSE 1 END,
                CASE WHEN eg.quantidade_disponivel >= n.alvo_calc THEN 0 ELSE 1 END,
                CASE WHEN eg.quantidade_disponivel >= n.alvo_calc THEN eg.quantidade_disponivel END ASC,
                eg.quantidade_disponivel DESC,
                COALESCE((SELECT min(he.created_at) FROM public.hu_evento he WHERE he.hu_id = eg.hu_id AND he.status_novo = 'ARMAZENADA'),
                         h.created_at, eg.atualizado_em),
                eg.id
    LOOP
      EXIT WHEN v_restante <= 0;
      v_disp := c.disp - COALESCE((v_usado->>c.id::text)::numeric, 0);
      CONTINUE WHEN v_disp <= 0;
      -- (HU armazenada costuma ficar RESERVADA desde a conferência; só Em movimento/Bloqueada fica fora)
      -- Uma HU atende uma tarefa só (duas tarefas não disputam a mesma HU na descida)
      CONTINUE WHEN c.tem_hu AND v_usado ? ('hu:' || c.hu_id::text);

      v_ok := public._fn_picking_aceita(p_tenant, p_armazem, n.produto_id, n.endereco_id,
                NULLIF(c.lote, ''), NULLIF(c.data_validade, DATE '1900-01-01'), 0);
      IF NOT (v_ok->>'valido')::boolean THEN
        v_rej := COALESCE(v_rej, v_ok->'codigos');
        CONTINUE;
      END IF;

      -- HU inteira: a HU só tem esta linha, nada dela está reservado, e o conteúdo cabe no picking (com a tolerância)
      IF c.tem_hu AND c.hu_linhas = 1 AND COALESCE(c.hu_bloq, 0) = 0 AND v_disp = c.hu_total AND c.hu_total <= v_lim_inteira
         AND COALESCE((SELECT en.capacidade_unidades FROM public.endereco en WHERE en.id = n.endereco_id), 'Infinity'::numeric)
             >= n.saldo + n.a_caminho + c.hu_total THEN
        v_take := c.hu_total; v_unid := 'HU_INTEIRA';
      ELSE
        v_take := LEAST(v_disp, v_restante);
        IF p_tipo = 'REATIVO' AND v_fator > 1 AND ceil(v_restante / v_fator) * v_fator <= v_disp THEN
          -- Reativo: a separação está esperando; arredonda para cima em caixas fechadas
          v_take := ceil(v_restante / v_fator) * v_fator; v_unid := 'CAIXA';
        ELSIF v_fator > 1 AND v_take >= v_fator THEN
          v_take := floor(v_take / v_fator) * v_fator; v_unid := 'CAIXA';
        ELSE
          v_unid := 'UNIDADE';
        END IF;
      END IF;
      CONTINUE WHEN v_take <= 0;

      v_exige := c.nivel > cfg.nivel_sem;
      v_cam := CASE WHEN v_unid = 'HU_INTEIRA' THEN 'INTEIRA'
                    WHEN NOT c.tem_hu OR NOT v_exige THEN 'NO_LUGAR'
                    ELSE 'DESCER' END;
      v_modo := CASE WHEN NOT v_exige OR NOT c.tem_hu THEN 'DIRETO'
                     WHEN cfg.modo = 'STAGING' THEN 'STAGING'
                     WHEN cfg.modo = 'MISTO' THEN CASE WHEN v_cam = 'INTEIRA' THEN 'DIRETO' ELSE 'STAGING' END
                     ELSE 'DIRETO' END;
      v_motivo := CASE WHEN c.controla AND c.data_validade <> DATE '1900-01-01' THEN 'Validade mais curta'
                       WHEN NOT c.tem_hu THEN 'Saldo solto no pulmão'
                       WHEN c.aberta THEN 'HU já aberta'
                       WHEN v_unid = 'HU_INTEIRA' THEN 'HU inteira cabe no picking'
                       WHEN c.disp >= n.alvo_calc THEN 'Menor HU que cobre o alvo'
                       ELSE 'Entrada mais antiga' END
                  || CASE WHEN c.controla AND NOT COALESCE(v_regra.permite_mistura_lote, false) AND n.saldo > 0
                          THEN ' · mesmo lote do picking' ELSE '' END;

      v_usado := v_usado || jsonb_build_object(c.id::text, COALESCE((v_usado->>c.id::text)::numeric, 0) + v_take);
      IF c.tem_hu THEN v_usado := v_usado || jsonb_build_object('hu:' || c.hu_id::text, true); END IF;
      v_restante := v_restante - v_take;
      v_ordem := v_ordem + 1; v_achou := true;

      ordem := v_ordem; produto_id := n.produto_id; picking_endereco_id := n.endereco_id; picking_produto_id := n.pp_id;
      tipo := p_tipo; prioridade := v_pri; saldo_picking := n.saldo; est_minimo := n.est_minimo; est_maximo := n.est_maximo;
      a_caminho := n.a_caminho; demanda := n.demanda; alvo := n.alvo_calc;
      linha_id := c.id; endereco_origem_id := c.endereco_id; hu_id := c.hu_id; lote := c.lote;
      data_validade := c.data_validade; data_fabricacao := c.data_fabricacao;
      quantidade := v_take; unidade := v_unid; fator := v_fator; caminho := v_cam; exige_empilhadeira := v_exige;
      modo_execucao := v_modo; motivo := v_motivo; sem_origem := false;
      RETURN NEXT;
    END LOOP;

    IF v_restante > 0 THEN
      v_ordem := v_ordem + 1;
      ordem := v_ordem; produto_id := n.produto_id; picking_endereco_id := n.endereco_id; picking_produto_id := n.pp_id;
      tipo := p_tipo; prioridade := v_pri; saldo_picking := n.saldo; est_minimo := n.est_minimo; est_maximo := n.est_maximo;
      a_caminho := n.a_caminho; demanda := n.demanda; alvo := n.alvo_calc;
      linha_id := NULL; endereco_origem_id := NULL; hu_id := NULL; lote := NULL; data_validade := NULL; data_fabricacao := NULL;
      quantidade := v_restante; unidade := NULL; fator := v_fator; caminho := NULL; exige_empilhadeira := NULL; modo_execucao := NULL;
      motivo := CASE WHEN v_rej IS NOT NULL AND NOT v_achou THEN public._fn_abast_motivo_mistura(v_rej)
                     WHEN v_achou THEN 'Sem saldo no pulmão para o restante'
                     ELSE 'Sem saldo no pulmão' END;
      sem_origem := true;
      RETURN NEXT;
    END IF;
  END LOOP;
END $function$;
REVOKE ALL ON FUNCTION public._fn_abast_sugerir(uuid, uuid, uuid, text, uuid[], uuid[], numeric) FROM PUBLIC, anon, authenticated;
