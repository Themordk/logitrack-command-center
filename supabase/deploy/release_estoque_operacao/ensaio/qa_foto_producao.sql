-- SÓ QA. Foto da produção de 13/12/2026 com os corpos literais, para o ensaio da reversão no QA.
CREATE SCHEMA IF NOT EXISTS deploy_estoque_operacao;
CREATE TABLE IF NOT EXISTS deploy_estoque_operacao.funcao (assinatura text PRIMARY KEY, definicao text NOT NULL, executam text[] NOT NULL, hash text NOT NULL, foto_em timestamptz NOT NULL DEFAULT now());
DELETE FROM deploy_estoque_operacao.funcao;
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('integracao.fn_retorno_contexto(text,uuid,text,uuid)', $foto$CREATE OR REPLACE FUNCTION integracao.fn_retorno_contexto(p_entidade text, p_documento_id uuid, p_evento text, p_movimento_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  v_base jsonb;
  v_emp  uuid;
BEGIN
  IF p_entidade = 'documento_saida' THEN
    v_base := fn_retorno_contexto_saida(p_documento_id, p_movimento_id);
    IF v_base IS NOT NULL THEN
      v_base := v_base || jsonb_build_object('carga', fn_retorno_contexto_carga(p_documento_id),
                                             'entrega', fn_retorno_contexto_entrega(p_documento_id));
    END IF;
    SELECT empresa_id INTO v_emp FROM documento_saida WHERE id = p_documento_id;
  ELSIF p_entidade = 'documento_entrada' THEN
    v_base := fn_retorno_contexto_entrada(p_documento_id, p_movimento_id);
    SELECT empresa_id INTO v_emp FROM documento_entrada WHERE id = p_documento_id;
  ELSIF p_entidade = 'movimentacao_interna' THEN
    v_base := fn_retorno_contexto_movimentacao(p_documento_id);
    SELECT empresa_id INTO v_emp FROM public.movimentacao_interna WHERE id = p_documento_id;
  ELSIF p_entidade = 'cadastro_importacao' THEN
    v_base := fn_retorno_contexto_importacao(p_documento_id);
    SELECT empresa_id INTO v_emp FROM integracao.retorno_importacao WHERE id = p_documento_id;
  ELSE
    RAISE EXCEPTION 'RETORNO_ENTIDADE_INVALIDA: %', p_entidade USING ERRCODE = '22023';
  END IF;
  IF v_base IS NULL THEN RETURN NULL; END IF;

  RETURN jsonb_build_object(
    'versao_contexto', 1,
    'evento', p_evento,
    'evento_nome', (SELECT c.nome FROM retorno_evento_catalogo c WHERE c.codigo = p_evento),
    'ocorrido_em', to_char(now() AT TIME ZONE 'America/Fortaleza', 'YYYY-MM-DD"T"HH24:MI:SS"-03:00"'),
    'ocorrido_em_utc', now(),
    'empresa', (SELECT jsonb_build_object('id', e.id, 'codigo', e.codigo, 'cnpj', e.cnpj, 'razao_social', e.razaosocial)
                FROM empresa e WHERE e.id = v_emp),
    'operador', (SELECT jsonb_build_object('id', u.id, 'login', u.login, 'nome', u.nome)
                 FROM usuario u WHERE u.auth_user_id = auth.uid() LIMIT 1)
  ) || v_base;
END;
$function$
$foto$, ARRAY['postgres', 'service_role']::text[], 'c27c7375c23b5c1378772df07cfc2c7d');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_conferencia_buscar_produto_por_barcode(uuid,uuid,text)', $foto$CREATE OR REPLACE FUNCTION public.fn_conferencia_buscar_produto_por_barcode(p_tenant_id uuid, p_movimento_entrada_id uuid, p_codigo_barras text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$declare
    v_result record;
begin

------------------------------------------------------------
-- 1️⃣ BUSCAR PRODUTO
------------------------------------------------------------
select
    p.id,
    p.sku,
    p.descricao,
    p.referencia,
    p.lastro,
    p.camada,
    p.tipo_controle::text as tipo_controle,
    p.peso_variavel,
    t.id as tarefa_id,
    pe.fator,
    pe.embalagem
into v_result
from produto_embalagem pe

join produto p
  on p.id = pe.produto_id
 and p.tenant_id = p_tenant_id

join movimento_entrada_item mei
  on mei.produto_id = p.id
 and mei.movimento_entrada_id = p_movimento_entrada_id
 and mei.tenant_id = p_tenant_id

left join tarefa t
  on t.id_documento_origem = mei.id
 and t.produto_id = p.id
 --and t.status in ('CRIADA','ATRIBUIDA','EM_ANDAMENTO')

where
      pe.ean = p_codigo_barras
  and pe.tenant_id = p_tenant_id
limit 1;

------------------------------------------------------------
-- 2️⃣ PRODUTO NÃO ENCONTRADO
------------------------------------------------------------
if not found then
    return jsonb_build_object(
        'success', false,
        'code', 'PRODUTO_NAO_ENCONTRADO',
        'message', 'Código de barras não localizado',
        'data', null
    );
end if;

------------------------------------------------------------
-- 3️⃣ SUCESSO
------------------------------------------------------------
return jsonb_build_object(
    'success', true,
    'code', 'OK',
    'message', 'Produto localizado',
    'data', jsonb_build_object(
        'id', v_result.id,
        'sku', v_result.sku,
        'descricao', v_result.descricao,
        'referencia', v_result.referencia,
        'lastro', v_result.lastro,
        'camada', v_result.camada,
        'tipo_controle', v_result.tipo_controle,
        'peso_variavel', v_result.peso_variavel,
        'Fator_embalagem', v_result.fator,
        'Embalagem', v_result.embalagem,
        'tarefa_id', v_result.tarefa_id
    )
);

end;$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '4ea67e9f4fa22933d31b89db46b1c39b');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_criar_inventario(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,uuid,uuid,uuid,uuid,integer,uuid)', $foto$CREATE OR REPLACE FUNCTION public.fn_criar_inventario(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_usuario_id uuid, p_descricao text, p_tipo_inventario enum_tipo_inventario, p_tipo_execucao enum_execucao_inventario, p_zona_atividade_id uuid DEFAULT NULL::uuid, p_endereco_id uuid DEFAULT NULL::uuid, p_produto_id uuid DEFAULT NULL::uuid, p_grupo_produto_id uuid DEFAULT NULL::uuid, p_chunk_size integer DEFAULT 1000, p_inventario_id uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$declare
    v_inventario_id uuid;
    v_tipo_tarefa_id uuid;
    v_total_itens integer := 0;
    v_cursor bigint := 0;
    v_last_codigo bigint;
    v_considerar_saldo boolean := true;
begin

    ------------------------------------------------------------
    -- 1️⃣ Buscar configuração do tipo de execução
    ------------------------------------------------------------
    select
        tipo_tarefa_id
        --coalesce(considerar_saldo_atual, true)
    into
        v_tipo_tarefa_id
        --v_considerar_saldo
    from inventario_tipo_tarefa
    where tipo_execucao = p_tipo_execucao
    limit 1;

    if v_tipo_tarefa_id is null then
        return json_build_object(
            'sucesso', false,
            'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO'
        );
    end if;

    ------------------------------------------------------------
    -- 2️⃣ Criar OU reutilizar inventário (IDEMPOTENTE)
    ------------------------------------------------------------
    if p_inventario_id is null then

        insert into inventario (
            tenant_id,
            empresa_id,
            armazem_id,
            descricao,
            tipo_inventario,
            origem,
            status,
            criado_por,
            --zona_atividade_id,
            --endereco_id,
            --produto_id,
            --grupo_produto_id,
            considerar_saldo_atual,
            cursor_processamento,
            tipo_execucao,
            iniciado_em
        )
        values (
            p_tenant_id,
            p_empresa_id,
            p_armazem_id,
            p_descricao,
            p_tipo_inventario,
            'MANUAL',
            'CRIADO',
            p_usuario_id,
            --p_zona_atividade_id,
            --p_endereco_id,
            --p_produto_id,
            --p_grupo_produto_id,
            v_considerar_saldo,
            0,
            p_tipo_execucao,
            now()
        )
        returning id into v_inventario_id;

        v_cursor := 0;

    else

        select
            id,
            coalesce(cursor_processamento,0),
            considerar_saldo_atual
        into
            v_inventario_id,
            v_cursor,
            v_considerar_saldo
        from inventario
        where id = p_inventario_id
        for update;

    end if;

    ------------------------------------------------------------
    -- 3️⃣ GERAR LOTE (CHUNK) + BLOQUEIO ATÔMICO
    ------------------------------------------------------------
    with dados_origem as (

        select
            eg.tenant_id,
            eg.empresa_id,
            eg.endereco_id,
            eg.produto_id,
            eg.quantidade_total,
            e.codigo_endereco,

            (
                coalesce(oe.sequencia,999) * 1000000 +
                coalesce(e.predio,0) * 10000 +
                coalesce(e.nivel,0) * 100 +
                coalesce(e.apto,0)
            )::numeric as ordem_execucao

        from estoque_geral eg
        join endereco e
            on e.id = eg.endereco_id

        left join endereco_zona_atividade eza
            on eza.endereco_id = e.id

        left join ordem_expedicao oe
            on oe.rua = e.rua
           and oe.tenant_id = eg.tenant_id

        where eg.tenant_id = p_tenant_id
          and eg.empresa_id = p_empresa_id
          and e.armazem_id = p_armazem_id
          and e.codigo_endereco > v_cursor
          and e.situacao <> 'BLOQUEADO_INVENTARIO'

          and (
                p_tipo_inventario = 'GERAL'
             or (p_tipo_inventario = 'ZONA'
                 and eza.zona_atividade_id = p_zona_atividade_id)
             or (p_tipo_inventario = 'ENDERECO'
                 and eg.endereco_id = p_endereco_id)
             or (p_tipo_inventario = 'PRODUTO'
                 and eg.produto_id = p_produto_id)
             or (p_tipo_inventario = 'GRUPO_PRODUTO'
                 and eg.produto_id in (
                        select id
                        from produto
                        where grupo_id = p_grupo_produto_id
                 ))
          )

        order by e.codigo_endereco, eg.produto_id
        limit p_chunk_size
        --for update skip locked
        for update of eg, e skip locked
    ),

    tarefas as (

        insert into tarefa (
            id,
            tenant_id,
            empresa_id,
            tipo_documento_origem,
            tipo_tarefa_id,
            id_local_origem,
            produto_id,
            quantidade_requerida,
            id_documento_origem,
            ordem_tarefa,
            contagem_inventario,
            status
        )
        select
            gen_random_uuid(),
            tenant_id,
            empresa_id,
            'INVENTARIO',
            v_tipo_tarefa_id,
            endereco_id,
            produto_id,
            case
                when v_considerar_saldo then quantidade_total
                else 0
            end,
            v_inventario_id,
            ordem_execucao,
            1,
            'CRIADA'
        from dados_origem
        returning id_local_origem
    ),

    bloqueio as (

        update endereco e
        set situacao = 'BLOQUEADO_INVENTARIO'
        where e.id in (
            select distinct id_local_origem from tarefas
        )
    )

    select
        max(codigo_endereco),
        count(*)
    into
        v_last_codigo,
        v_total_itens
    from dados_origem;

    ------------------------------------------------------------
    -- 4️⃣ Atualizar progresso do inventário
    ------------------------------------------------------------
    if v_total_itens > 0 then

        update inventario
        set
            total_itens = coalesce(total_itens,0) + v_total_itens,
            cursor_processamento = v_last_codigo
        where id = v_inventario_id;

    end if;

    ------------------------------------------------------------
    -- 5️⃣ Finalização automática
    ------------------------------------------------------------
    if v_total_itens < p_chunk_size then
        update inventario
        set status = 'EM_CONTAGEM'
        where id = v_inventario_id;
    end if;

    ------------------------------------------------------------
    -- 6️⃣ Retorno operacional
    ------------------------------------------------------------
    return json_build_object(
        'sucesso', true,
        'inventario_id', v_inventario_id,
        'tarefas_geradas', v_total_itens,
        'proximo_cursor', coalesce(v_last_codigo, v_cursor),
        'finalizado', (v_total_itens < p_chunk_size)
    );

end;$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'c6160c45daf35577d79e21944e74c511');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_criar_inventario_v2(uuid,uuid,uuid,uuid,text,enum_tipo_inventario,enum_execucao_inventario,boolean,date,uuid,uuid,uuid,uuid,enum_criterio_selecao_inventario,enum_curva,integer,boolean,date,date)', $foto$CREATE OR REPLACE FUNCTION public.fn_criar_inventario_v2(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_usuario_id uuid, p_descricao text, p_tipo_inventario enum_tipo_inventario, p_tipo_execucao enum_execucao_inventario, p_bloquear_movimentacao boolean DEFAULT true, p_data_planejada date DEFAULT NULL::date, p_zona_atividade_id uuid DEFAULT NULL::uuid, p_endereco_id uuid DEFAULT NULL::uuid, p_produto_id uuid DEFAULT NULL::uuid, p_grupo_produto_id uuid DEFAULT NULL::uuid, p_criterio_selecao enum_criterio_selecao_inventario DEFAULT NULL::enum_criterio_selecao_inventario, p_curva enum_curva DEFAULT NULL::enum_curva, p_max_enderecos_dia integer DEFAULT NULL::integer, p_priorizar_picking boolean DEFAULT false, p_data_inicio_analise date DEFAULT NULL::date, p_data_fim_analise date DEFAULT NULL::date)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_inventario_id uuid;
  v_considerar_saldo boolean;
  v_status_inicial public.enum_status_inventario;
  v_bloquear boolean;
  v_proximo_passo text;
  v_auth_tenant uuid;
BEGIN
  v_auth_tenant := public.get_current_tenant();
  IF auth.uid() IS NULL OR v_auth_tenant IS NULL OR v_auth_tenant <> p_tenant_id THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'CONTEXTO_TENANT_INVALIDO');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.empresa e WHERE e.id=p_empresa_id AND e.tenant_id=p_tenant_id AND e.ativo=true) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'EMPRESA_INVALIDA');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.armazem a WHERE a.id=p_armazem_id AND a.tenant_id=p_tenant_id AND a.empresa_id=p_empresa_id AND a.ativo=true) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'ARMAZEM_INVALIDO');
  END IF;
  IF p_usuario_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.usuario u
    WHERE u.id=p_usuario_id AND u.auth_user_id=auth.uid()
      AND u.tenant_id=p_tenant_id AND u.empresa_id=p_empresa_id AND u.ativo=true
  ) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'USUARIO_INVALIDO');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.inventario_tipo_tarefa itt
    JOIN public.tipo_tarefa tt ON tt.id=itt.tipo_tarefa_id
    WHERE itt.tenant_id=p_tenant_id AND itt.tipo_execucao=p_tipo_execucao
      AND tt.tenant_id=p_tenant_id AND tt.ativo=true
  ) THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO');
  END IF;

  IF p_tipo_inventario='ZONA' AND p_zona_atividade_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_ZONA_OBRIGATORIO'); END IF;
  IF p_tipo_inventario='ENDERECO' AND p_endereco_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_ENDERECO_OBRIGATORIO'); END IF;
  IF p_tipo_inventario='PRODUTO' AND p_produto_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_PRODUTO_OBRIGATORIO'); END IF;
  IF p_tipo_inventario='GRUPO_PRODUTO' AND p_grupo_produto_id IS NULL THEN RETURN json_build_object('sucesso',false,'codigo','ESCOPO_GRUPO_OBRIGATORIO'); END IF;

  IF p_tipo_inventario='ROTATIVO' THEN
    IF p_criterio_selecao IS NULL THEN
      RETURN json_build_object('sucesso',false,'codigo','CRITERIO_ROTATIVO_OBRIGATORIO');
    END IF;
    IF p_criterio_selecao NOT IN ('SAIDAS','CORTES','ESTORNOS','DEVOLUCOES') THEN
      RETURN json_build_object('sucesso',false,'codigo','CRITERIO_DESCONTINUADO');
    END IF;
    IF p_data_inicio_analise IS NULL OR p_data_fim_analise IS NULL THEN
      RETURN json_build_object('sucesso',false,'codigo','PERIODO_OBRIGATORIO');
    END IF;
    IF p_data_inicio_analise > p_data_fim_analise THEN
      RETURN json_build_object('sucesso',false,'codigo','PERIODO_INVALIDO');
    END IF;
  END IF;

  IF p_tipo_inventario <> 'GERAL' AND NOT EXISTS (
    SELECT 1 FROM public.fn_inventario_itens_elegiveis(
      p_tenant_id, p_empresa_id, p_armazem_id, p_tipo_inventario,
      p_zona_atividade_id, p_endereco_id, p_produto_id, p_grupo_produto_id,
      CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_criterio_selecao END, NULL,
      p_data_inicio_analise, p_data_fim_analise)
  ) THEN
    RETURN json_build_object('sucesso',false,'codigo','SEM_ITENS_ELEGIVEIS',
      'mensagem','Nenhum endereço com saldo atende aos critérios do inventário.');
  END IF;

  v_considerar_saldo := (p_tipo_execucao='ATUALIZACAO');
  IF p_tipo_inventario='GERAL' THEN
    v_status_inicial := 'EM_CONTAGEM'; v_bloquear := false; v_proximo_passo := 'PRONTO';
  ELSE
    v_status_inicial := 'CRIADO'; v_bloquear := p_bloquear_movimentacao; v_proximo_passo := 'fn_gerar_tarefas_inventario';
  END IF;

  INSERT INTO public.inventario (
    tenant_id,empresa_id,armazem_id,descricao,tipo_inventario,tipo_execucao,origem,status,
    criado_por,bloquear_movimentacao,considerar_saldo_atual,data_planejada,zona_atividade_id,
    endereco_id,produto_id,grupo_produto_id,criterio_selecao,curva,max_enderecos_dia,
    priorizar_picking,data_inicio_analise,data_fim_analise,total_itens,cursor_processamento,iniciado_em
  ) VALUES (
    p_tenant_id,p_empresa_id,p_armazem_id,p_descricao,p_tipo_inventario,p_tipo_execucao,'MANUAL',v_status_inicial,
    p_usuario_id,v_bloquear,v_considerar_saldo,p_data_planejada,p_zona_atividade_id,p_endereco_id,
    p_produto_id,p_grupo_produto_id,
    CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_criterio_selecao END,
    NULL,
    p_max_enderecos_dia,p_priorizar_picking,
    CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_data_inicio_analise END,
    CASE WHEN p_tipo_inventario='ROTATIVO' THEN p_data_fim_analise END,
    0,0,now()
  ) RETURNING id INTO v_inventario_id;

  RETURN json_build_object('sucesso',true,'inventario_id',v_inventario_id,'proximo_passo',v_proximo_passo);
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '99191fc8409345718f8a9eaaf8c283e3');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_gerar_abastecimento(uuid,uuid,uuid,text,uuid,boolean,jsonb)', $foto$CREATE OR REPLACE FUNCTION public.fn_gerar_abastecimento(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_tipo text, p_usuario_id uuid, p_simular boolean DEFAULT true, p_itens jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_abast_id         uuid;
  v_tipo             enum_tipo_abastecimento;
  v_tipo_tarefa_abast uuid;
  v_tipo_tarefa_sep   uuid;
  v_result           jsonb;
  v_count            integer;
  v_total_itens      numeric;
BEGIN
  IF NOT coalesce(p_simular, false) THEN PERFORM public._fn_exigir_acao('fn_gerar_abastecimento', '{web.atividades.abastecimento.gerar:EXECUTE,web.atividades.mov-saida.abastecer:EXECUTE}'::text[], 'gerar abastecimento'); END IF; -- acao-operacao
  PERFORM public.assert_tenant_match(p_tenant_id);

  -- =====================================================
  -- 1. VALIDAR TIPOS (com tenant_id) — sem RAISE
  -- =====================================================
  SELECT id INTO v_tipo_tarefa_sep
  FROM tipo_tarefa
  WHERE codigo    = 'SEP'
    AND tenant_id = p_tenant_id
  LIMIT 1;

  SELECT id INTO v_tipo_tarefa_abast
  FROM tipo_tarefa
  WHERE codigo    = 'ABAST'
    AND tenant_id = p_tenant_id
  LIMIT 1;

  IF v_tipo_tarefa_sep IS NULL OR v_tipo_tarefa_abast IS NULL THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'CONFIG_AUSENTE',
      'mensagem', 'Tipos de tarefa SEP e/ou ABAST não estão configurados para este tenant.'
    );
  END IF;

  v_tipo := p_tipo::enum_tipo_abastecimento;

  -- =====================================================
  -- 2. CRIAR DOCUMENTO (somente execução)
  -- =====================================================
  IF NOT p_simular THEN
    INSERT INTO abastecimento (tenant_id, empresa_id, armazem_id, tipo, criado_por)
    VALUES (p_tenant_id, p_empresa_id, p_armazem_id, v_tipo, p_usuario_id)
    RETURNING id INTO v_abast_id;
  END IF;

  -- =====================================================
  -- 3. SE p_itens INFORMADO E NÃO SIMULAR
  -- =====================================================
  IF NOT p_simular AND p_itens IS NOT NULL THEN

    WITH selected_items AS (
      SELECT
        (item->>'produto_id')::uuid  AS produto_id,
        (item->>'origem')::uuid      AS origem,
        (item->>'destino')::uuid     AS destino,
        (item->>'quantidade')::numeric AS qtd
      FROM jsonb_array_elements(p_itens) AS item
    ),
    inserted AS (
      INSERT INTO tarefa (
        tenant_id, empresa_id, tipo_tarefa_id, produto_id,
        id_local_origem, id_local_destino, quantidade_requerida,
        armazem_id, id_documento_origem, prioridade_tarefa
      )
      SELECT
        p_tenant_id, p_empresa_id, v_tipo_tarefa_abast, si.produto_id,
        si.origem, si.destino, si.qtd,
        p_armazem_id, v_abast_id,
        CASE WHEN v_tipo = 'PREVENTIVO'
             THEN 'URGENTE'::enum_prioridade_onda
             ELSE 'NORMAL'::enum_prioridade_onda
        END
      FROM selected_items si
      RETURNING id, quantidade_requerida
    )
    SELECT COUNT(*), COALESCE(SUM(quantidade_requerida), 0)
    INTO v_count, v_total_itens
    FROM inserted;

    UPDATE abastecimento
    SET total_tarefas = v_count,
        total_itens   = v_total_itens
    WHERE id        = v_abast_id
      AND tenant_id = p_tenant_id;

    RETURN jsonb_build_object(
      'sucesso', true,
      'codigo', 'ABASTECIMENTO_GERADO',
      'mensagem', v_count || ' tarefa(s) de abastecimento gerada(s).',
      'dados', jsonb_build_object(
        'abastecimento_id', v_abast_id,
        'total_tarefas',    v_count,
        'total_itens',      v_total_itens
      )
    );

  END IF;

  -- =====================================================
  -- 4. ENGINE FIFO MULTI-PULMÃO
  -- =====================================================
  WITH
  tarefas_pendentes AS (
    SELECT produto_id, id_local_destino
    FROM tarefa
    WHERE tenant_id      = p_tenant_id
      AND empresa_id     = p_empresa_id
      AND tipo_tarefa_id = v_tipo_tarefa_abast
      AND status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO')
  ),
  saldo_picking AS (
    SELECT
      pp.produto_id, pp.endereco_id,
      pp.est_minimo, pp.est_maximo,
      COALESCE(SUM(eg.quantidade_disponivel), 0) AS saldo_atual
    FROM picking_produto pp
    LEFT JOIN estoque_geral eg
        ON eg.endereco_id = pp.endereco_id
       AND eg.produto_id  = pp.produto_id
       AND eg.tenant_id   = p_tenant_id
       AND eg.empresa_id  = p_empresa_id
    WHERE pp.tenant_id  = p_tenant_id
      AND pp.armazem_id = p_armazem_id
      AND pp.ativo      = true
    GROUP BY 1, 2, 3, 4
  ),
  demanda_sep AS (
    SELECT produto_id, SUM(qtd_esperada) AS demanda
    FROM movimento_saida_item
    WHERE tenant_id = p_tenant_id
      AND status IN ('PENDENTE')
    GROUP BY produto_id
  ),
  necessidade AS (
    SELECT
      sp.produto_id, sp.endereco_id,
      GREATEST(
        CASE
          WHEN ds.demanda > sp.est_maximo THEN ds.demanda
          ELSE sp.est_maximo
        END - sp.saldo_atual,
        0
      ) AS qtd_necessaria,
      sp.est_minimo, sp.est_maximo, sp.saldo_atual
    FROM saldo_picking sp
    JOIN demanda_sep ds USING (produto_id)
    WHERE v_tipo = 'PREVENTIVO'

    UNION ALL

    SELECT produto_id, endereco_id,
      (est_maximo - saldo_atual),
      est_minimo, est_maximo, saldo_atual
    FROM saldo_picking
    WHERE v_tipo        = 'CORRETIVO'
      AND saldo_atual  <= est_minimo
  ),
  pulmao_fifo AS (
    SELECT
      eg.produto_id, eg.endereco_id,
      eg.quantidade_disponivel, eg.atualizado_em,
      SUM(eg.quantidade_disponivel) OVER (
        PARTITION BY eg.produto_id
        ORDER BY eg.atualizado_em, eg.endereco_id
        ROWS UNBOUNDED PRECEDING
      ) AS acumulado_fifo
    FROM estoque_geral eg
    JOIN endereco e ON e.id = eg.endereco_id
    WHERE eg.tenant_id   = p_tenant_id
      AND eg.empresa_id  = p_empresa_id
      AND e.armazem_id   = p_armazem_id
      AND e.tipo_endereco = 'PULMAO'
      AND eg.quantidade_disponivel > 0
  ),
  abastecer AS (
    SELECT
      n.produto_id,
      pf.endereco_id AS origem,
      n.endereco_id  AS destino,
      n.est_minimo, n.est_maximo,
      n.saldo_atual  AS saldo_picking,
      GREATEST(
        LEAST(
          pf.quantidade_disponivel,
          n.qtd_necessaria
          - COALESCE(
              LAG(pf.acumulado_fifo) OVER (
                PARTITION BY n.produto_id, n.endereco_id
                ORDER BY pf.atualizado_em, pf.endereco_id
              ), 0
            )
        ), 0
      ) AS qtd
    FROM necessidade n
    JOIN pulmao_fifo pf ON pf.produto_id = n.produto_id
    LEFT JOIN tarefas_pendentes tp
        ON tp.produto_id      = n.produto_id
       AND tp.id_local_destino = n.endereco_id
    WHERE n.qtd_necessaria > 0
      AND tp.produto_id IS NULL
  ),
  abastecer_final AS (
    SELECT * FROM abastecer WHERE qtd > 0
  ),
  inserted AS (
    INSERT INTO tarefa (
      tenant_id, empresa_id, tipo_tarefa_id, produto_id,
      id_local_origem, id_local_destino, quantidade_requerida,
      armazem_id, id_documento_origem, prioridade_tarefa
    )
    SELECT
      p_tenant_id, p_empresa_id, v_tipo_tarefa_abast, produto_id,
      origem, destino, qtd,
      p_armazem_id, v_abast_id,
      CASE WHEN v_tipo = 'PREVENTIVO'
           THEN 'URGENTE'::enum_prioridade_onda
           ELSE 'NORMAL'::enum_prioridade_onda
      END
    FROM abastecer_final
    WHERE NOT p_simular
    RETURNING produto_id, quantidade_requerida
  ),
  totals AS (
    SELECT COUNT(*) AS cnt, COALESCE(SUM(quantidade_requerida), 0) AS tot
    FROM inserted
  ),
  em_sep AS (
    SELECT produto_id, SUM(qtd_esperada) AS total_sep
    FROM movimento_saida_item
    WHERE tenant_id = p_tenant_id
      AND status IN ('PENDENTE')
    GROUP BY produto_id
  ),
  saldo_pulmao_total AS (
    SELECT eg.produto_id, SUM(eg.quantidade_disponivel) AS saldo
    FROM estoque_geral eg
    JOIN endereco e ON e.id = eg.endereco_id
    WHERE eg.tenant_id   = p_tenant_id
      AND eg.empresa_id  = p_empresa_id
      AND e.armazem_id   = p_armazem_id
      AND e.tipo_endereco = 'PULMAO'
      AND eg.quantidade_disponivel > 0
    GROUP BY eg.produto_id
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'produto_id',            af.produto_id,
      'origem',                af.origem,
      'destino',               af.destino,
      'quantidade',            af.qtd,
      'sku',                   p.sku,
      'descricao',             p.descricao,
      'endereco_origem_desc',  eo.descricao,
      'endereco_destino_desc', ed.descricao,
      'saldo_picking',         af.saldo_picking,
      'saldo_pulmao',          COALESCE(spt.saldo, 0),
      'est_minimo',            af.est_minimo,
      'est_maximo',            af.est_maximo,
      'em_separacao',          COALESCE(es.total_sep, 0),
      'setor_id',              ed.setor_id,
      'setor_descricao',       s.descricao
    )
  )
  INTO v_result
  FROM abastecer_final af
  JOIN produto p             ON p.id  = af.produto_id
  JOIN endereco eo           ON eo.id = af.origem
  JOIN endereco ed           ON ed.id = af.destino
  LEFT JOIN setor s          ON s.id  = ed.setor_id
  LEFT JOIN em_sep es        ON es.produto_id = af.produto_id
  LEFT JOIN saldo_pulmao_total spt ON spt.produto_id = af.produto_id;

  -- update totais com tenant
  IF NOT p_simular AND v_abast_id IS NOT NULL THEN
    UPDATE abastecimento
    SET total_tarefas = (SELECT cnt FROM totals),
        total_itens   = (SELECT tot FROM totals)
    WHERE id        = v_abast_id
      AND tenant_id = p_tenant_id;
  END IF;

  -- Retorno padronizado
  IF p_simular THEN
    RETURN jsonb_build_object(
      'sucesso', true,
      'codigo', 'SIMULACAO_OK',
      'mensagem', COALESCE(jsonb_array_length(v_result), 0) || ' item(ns) identificado(s) para abastecimento.',
      'dados', COALESCE(v_result, '[]'::jsonb)
    );
  ELSE
    RETURN jsonb_build_object(
      'sucesso', true,
      'codigo', 'ABASTECIMENTO_GERADO',
      'mensagem', COALESCE(jsonb_array_length(v_result), 0) || ' tarefa(s) de abastecimento gerada(s).',
      'dados', jsonb_build_object(
        'abastecimento_id', v_abast_id,
        'itens', COALESCE(v_result, '[]'::jsonb)
      )
    );
  END IF;

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object(
    'sucesso', false,
    'codigo', 'ERRO_INTERNO',
    'mensagem', SQLERRM
  );
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '3d44de5caa28e7eb2415bd35c51bb802');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_gerar_abastecimento_old(uuid,uuid,uuid,uuid,text,boolean)', $foto$CREATE OR REPLACE FUNCTION public.fn_gerar_abastecimento_old(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_usuario_id uuid, p_tipo text, p_simular boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$DECLARE
    v_abast_id uuid;
    v_tipo enum_tipo_abastecimento;
    v_tipo_tarefa_abast uuid;
    v_tipo_tarefa_sep uuid;
    v_result jsonb;
BEGIN

-- =====================================================
-- 1️⃣ VALIDAR TIPOS
-- =====================================================

SELECT id INTO v_tipo_tarefa_sep
FROM tipo_tarefa
WHERE codigo = 'SEP'
LIMIT 1;

SELECT id INTO v_tipo_tarefa_abast
FROM tipo_tarefa
WHERE codigo = 'ABAST'
LIMIT 1;

IF v_tipo_tarefa_sep IS NULL OR v_tipo_tarefa_abast IS NULL THEN
    RAISE EXCEPTION 'Tipos SEP/ABAST não configurados.';
END IF;

v_tipo := p_tipo::enum_tipo_abastecimento;

-- =====================================================
-- 2️⃣ CRIAR DOCUMENTO
-- =====================================================

IF NOT p_simular THEN
    INSERT INTO abastecimento (
        tenant_id,
        empresa_id,
        armazem_id,
        tipo,
        criado_por
    )
    VALUES (
        p_tenant_id,
        p_empresa_id,
        p_armazem_id,
        v_tipo,
        p_usuario_id
    )
    RETURNING id INTO v_abast_id;
END IF;

-- =====================================================
-- 3️⃣ ENGINE FIFO MULTI-PULMÃO
-- =====================================================

WITH

-- tarefas já existentes
tarefas_pendentes AS (
    SELECT produto_id, id_local_destino
    FROM tarefa
    WHERE tenant_id = p_tenant_id
      AND empresa_id = p_empresa_id
      AND tipo_tarefa_id = v_tipo_tarefa_abast
      AND status IN ('CRIADA','ATRIBUIDA','EM_ANDAMENTO')
),

-- saldo picking
saldo_picking AS (
    SELECT
        pp.produto_id,
        pp.endereco_id,
        pp.est_minimo,
        pp.est_maximo,
        COALESCE(SUM(eg.quantidade_disponivel),0) saldo_atual
    FROM picking_produto pp
    LEFT JOIN estoque_geral eg
        ON eg.endereco_id = pp.endereco_id
       AND eg.produto_id = pp.produto_id
       AND eg.tenant_id = p_tenant_id
       AND eg.empresa_id = p_empresa_id
    WHERE pp.tenant_id = p_tenant_id
      AND pp.armazem_id = p_armazem_id
      AND pp.ativo = true
    GROUP BY 1,2,3,4
),

-- demanda separação
demanda_sep AS (
    SELECT produto_id,
           SUM(quantidade_requerida) demanda
    FROM tarefa
    WHERE tenant_id = p_tenant_id
      AND empresa_id = p_empresa_id
      AND armazem_id = p_armazem_id
      AND tipo_tarefa_id = v_tipo_tarefa_sep
      AND status IN ('CRIADA','ATRIBUIDA','EM_ANDAMENTO')
    GROUP BY produto_id
),

-- cálculo necessidade
necessidade AS (

    SELECT
        sp.produto_id,
        sp.endereco_id,
        GREATEST(ds.demanda - sp.saldo_atual,0) qtd_necessaria
    FROM saldo_picking sp
    JOIN demanda_sep ds USING(produto_id)
    WHERE v_tipo = 'PREVENTIVO'

    UNION ALL

    SELECT
        produto_id,
        endereco_id,
        (est_maximo - saldo_atual)
    FROM saldo_picking
    WHERE v_tipo = 'CORRETIVO'
      AND saldo_atual <= est_minimo
),

-- FIFO REAL DOS PULMÕES
pulmao_fifo AS (
    SELECT
        eg.produto_id,
        eg.endereco_id,
        eg.quantidade_disponivel,
        eg.atualizado_em,

        SUM(eg.quantidade_disponivel) OVER (
            PARTITION BY eg.produto_id
            ORDER BY eg.atualizado_em, eg.endereco_id
            ROWS UNBOUNDED PRECEDING
        ) acumulado_fifo

    FROM estoque_geral eg
    JOIN endereco e ON e.id = eg.endereco_id
    WHERE eg.tenant_id = p_tenant_id
      AND eg.empresa_id = p_empresa_id
      AND e.armazem_id = p_armazem_id
      AND e.tipo_endereco = 'PULMAO'
      AND eg.quantidade_disponivel > 0
),

-- ALOCAÇÃO PROGRESSIVA FIFO
abastecer AS (

    SELECT
        n.produto_id,
        pf.endereco_id AS origem,
        n.endereco_id AS destino,

        GREATEST(
            LEAST(
                pf.quantidade_disponivel,
                n.qtd_necessaria
                - COALESCE(
                    LAG(pf.acumulado_fifo)
                    OVER (
                        PARTITION BY n.produto_id, n.endereco_id
                        ORDER BY pf.atualizado_em, pf.endereco_id
                    ),0
                )
            ),
            0
        ) AS qtd

    FROM necessidade n
    JOIN pulmao_fifo pf
        ON pf.produto_id = n.produto_id

    LEFT JOIN tarefas_pendentes tp
        ON tp.produto_id = n.produto_id
       AND tp.id_local_destino = n.endereco_id

    WHERE n.qtd_necessaria > 0
      AND tp.produto_id IS NULL
),

-- remove alocações zeradas
abastecer_final AS (
    SELECT *
    FROM abastecer
    WHERE qtd > 0
),

-- INSERT REAL
inserted AS (

    INSERT INTO tarefa (
        tenant_id,
        empresa_id,
        tipo_tarefa_id,
        produto_id,
        id_local_origem,
        id_local_destino,
        quantidade_requerida,
        armazem_id,
        id_documento_origem,
        prioridade
    )
    SELECT
        p_tenant_id,
        p_empresa_id,
        v_tipo_tarefa_abast,
        produto_id,
        origem,
        destino,
        qtd,
        p_armazem_id,
        v_abast_id,
        CASE WHEN v_tipo = 'PREVENTIVO' THEN 1 ELSE 2 END
    FROM abastecer_final
    WHERE NOT p_simular
    RETURNING produto_id
)

-- RESULTADO JSON
SELECT jsonb_agg(
    jsonb_build_object(
        'produto_id', produto_id,
        'origem', origem,
        'destino', destino,
        'quantidade', qtd
    )
)
INTO v_result
FROM abastecer_final;

RETURN COALESCE(v_result, '[]'::jsonb);

END;$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '52e16d113e73e01d6723ad0a9dbb95ef');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_gerar_tarefas_inventario_internal(uuid,uuid,integer)', $foto$CREATE OR REPLACE FUNCTION public.fn_gerar_tarefas_inventario_internal(p_tenant_id uuid, p_inventario_id uuid, p_chunk_size integer DEFAULT 200)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_inv              RECORD;
  v_tipo_tarefa_id   uuid;
  v_distintos_atual  integer := 0;
  v_vagas_enderecos  integer;
  v_total_gerado     integer := 0;
  v_enderecos_gerados integer := 0;
  v_tarefas_existentes integer := 0;
BEGIN
  SELECT inv.*
    INTO v_inv
    FROM public.inventario inv
   WHERE inv.id = p_inventario_id
     AND inv.tenant_id = p_tenant_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO');
  END IF;

  IF v_inv.status NOT IN ('CRIADO', 'GERANDO_TAREFAS') THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO');
  END IF;

  SELECT itt.tipo_tarefa_id
    INTO v_tipo_tarefa_id
    FROM public.inventario_tipo_tarefa itt
    JOIN public.tipo_tarefa tt
      ON tt.id = itt.tipo_tarefa_id
     AND tt.tenant_id = itt.tenant_id
   WHERE itt.tipo_execucao = v_inv.tipo_execucao
     AND itt.tenant_id = p_tenant_id
     AND tt.ativo = true
   LIMIT 1;

  IF v_tipo_tarefa_id IS NULL THEN
    RETURN json_build_object('sucesso', false, 'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO');
  END IF;

  SELECT COUNT(*)::integer, COUNT(DISTINCT t.id_local_origem)::integer
    INTO v_tarefas_existentes, v_distintos_atual
    FROM public.tarefa t
   WHERE t.id_documento_origem = p_inventario_id
     AND t.tenant_id = p_tenant_id;

  v_vagas_enderecos := CASE
    WHEN v_inv.max_enderecos_dia IS NULL THEN NULL
    ELSE GREATEST(v_inv.max_enderecos_dia - v_distintos_atual, 0)
  END;

  WITH elegiveis AS (
    SELECT el.*,
           CASE WHEN v_inv.priorizar_picking AND el.tipo_endereco = 'PICKING' THEN 0 ELSE 1 END AS prioridade
      FROM public.fn_inventario_itens_elegiveis(
             p_tenant_id, v_inv.empresa_id, v_inv.armazem_id, v_inv.tipo_inventario,
             v_inv.zona_atividade_id, v_inv.endereco_id, v_inv.produto_id, v_inv.grupo_produto_id,
             v_inv.criterio_selecao, v_inv.curva, v_inv.data_inicio_analise, v_inv.data_fim_analise
           ) el
     WHERE NOT EXISTS (
             SELECT 1 FROM public.tarefa t
              WHERE t.tenant_id = p_tenant_id
                AND t.id_documento_origem = p_inventario_id
                AND t.id_local_origem = el.endereco_id
                AND t.produto_id = el.produto_id)
  ),
  ranqueados AS (
    SELECT e.*,
           DENSE_RANK() OVER (ORDER BY e.prioridade, e.codigo_endereco, e.endereco_id) AS rank_endereco
      FROM elegiveis e
  ),
  selecionados AS (
    SELECT r.*
      FROM ranqueados r
     WHERE v_vagas_enderecos IS NULL
        OR r.rank_endereco <= v_vagas_enderecos
  ),
  tarefas_inseridas AS (
    INSERT INTO public.tarefa (
      id, tenant_id, empresa_id, armazem_id, tipo_documento_origem, tipo_tarefa_id,
      id_local_origem, produto_id, quantidade_requerida, id_documento_origem,
      ordem_tarefa, contagem_inventario, status, criado_em, criado_por
    )
    SELECT
      gen_random_uuid(), p_tenant_id, v_inv.empresa_id, v_inv.armazem_id,
      'INVENTARIO', v_tipo_tarefa_id, s.endereco_id, s.produto_id, s.quantidade_total,
      p_inventario_id, s.ordem_execucao, 1, 'CRIADA', now(), NULL
    FROM selecionados s
    ORDER BY s.prioridade, s.codigo_endereco, s.produto_id
    RETURNING id_local_origem
  ),
  bloqueio AS (
    UPDATE public.endereco e
       SET situacao = 'BLOQUEADO_INVENTARIO'
     WHERE v_inv.bloquear_movimentacao = true
       AND e.tenant_id = p_tenant_id
       AND e.id IN (SELECT DISTINCT id_local_origem FROM tarefas_inseridas)
    RETURNING e.id
  )
  SELECT COUNT(*)::integer, COUNT(DISTINCT id_local_origem)::integer
    INTO v_total_gerado, v_enderecos_gerados
    FROM tarefas_inseridas;

  IF v_total_gerado = 0 AND v_tarefas_existentes = 0 THEN
    UPDATE public.inventario
       SET status = 'CRIADO', updated_at = now()
     WHERE id = p_inventario_id;

    RETURN json_build_object(
      'sucesso', false,
      'codigo', 'SEM_ITENS_ELEGIVEIS',
      'mensagem', 'Nenhum endereço com saldo atende aos critérios do inventário.',
      'inventario_id', p_inventario_id,
      'tarefas_geradas', 0,
      'proximo_cursor', 0,
      'finalizado', true
    );
  END IF;

  UPDATE public.inventario
     SET total_itens = COALESCE(total_itens, 0) + v_total_gerado,
         status = 'EM_CONTAGEM',
         updated_at = now()
   WHERE id = p_inventario_id;

  RETURN json_build_object(
    'sucesso', true,
    'inventario_id', p_inventario_id,
    'tarefas_geradas', v_total_gerado,
    'enderecos_gerados', v_enderecos_gerados,
    'proximo_cursor', 0,
    'finalizado', true
  );
END;
$function$
$foto$, ARRAY['postgres', 'service_role']::text[], 'ecb253d5a4ec4594c57c0e5d0873507d');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_inventario_buscar_tarefas(uuid,uuid,uuid,uuid,integer)', $foto$CREATE OR REPLACE FUNCTION public.fn_inventario_buscar_tarefas(p_tenant_id uuid, p_empresa_id uuid, p_usuario_id uuid, p_inventario_id uuid, p_contagem_inventario integer)
 RETURNS TABLE(id uuid, ordem_tarefa integer, sku text, descricao text, fator_caixa numeric, quantidade_requerida numeric, conferido numeric, id_local_origem uuid, status text, produto_id uuid)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
    v_tipo_inventario enum_tipo_inventario;
BEGIN
  PERFORM set_config('logitrack.escrita_rpc', 'on', true); -- Fase 1.2
    -- Verificar tipo do inventário
    SELECT inv.tipo_inventario INTO v_tipo_inventario
      FROM public.inventario inv
     WHERE inv.id = p_inventario_id
       AND inv.tenant_id = p_tenant_id;

    -- GERAL: contagem livre
    IF v_tipo_inventario = 'GERAL' THEN
        UPDATE public.inventario
           SET status = 'EM_CONTAGEM'::enum_status_inventario
         WHERE inventario.id = p_inventario_id
           AND inventario.status IN ('CRIADO', 'EM_CONTAGEM');

        RETURN QUERY
        SELECT
            p_inventario_id,
            0::integer,
            'CONTAGEM_LIVRE'::text,
            'CONTAGEM_LIVRE'::text,
            0::numeric,
            0::numeric,
            0::numeric,
            NULL::uuid,
            'CONTAGEM_LIVRE'::text,
            NULL::uuid;
        RETURN;
    END IF;

    -- FLUXO ORIGINAL (demais tipos)
    WITH tarefas_disponiveis AS (
        SELECT t.id
          FROM tarefa t
          JOIN inventario msi ON msi.id = t.id_documento_origem
          JOIN tipo_tarefa tt ON tt.id = t.tipo_tarefa_id
         WHERE tt.codigo IN ('INV-AUDIT', 'INV-ATU')
           AND t.status IN (
                'CRIADA'::enum_status_tarefa,
                'ATRIBUIDA'::enum_status_tarefa,
                'EM_ANDAMENTO'::enum_status_tarefa
           )
           AND msi.id = p_inventario_id
           AND t.contagem_inventario = p_contagem_inventario
           AND t.quantidade_requerida > COALESCE(t.quantidade_executada, 0)
         ORDER BY t.ordem_tarefa
    ),
    tarefas_atribuidas AS (
        INSERT INTO tarefa_atribuicao (
            tenant_id, empresa_id, tarefa_id,
            usuario_id, tipo_convocacao, status
        )
        SELECT
            p_tenant_id, p_empresa_id, td.id,
            p_usuario_id, 'AUTO_CONVOCADO', 'ATRIBUIDA'
          FROM tarefas_disponiveis td
          ON CONFLICT DO NOTHING
          RETURNING tarefa_id
    )
    UPDATE tarefa t
       SET status = 'ATRIBUIDA'
      FROM tarefas_atribuidas ta
     WHERE t.id = ta.tarefa_id
       AND t.status = 'CRIADA';

    -- Atualizar status do inventário
    -- FIX #7: usar AGUARDANDO_RECONTAGEM se p_contagem > 1
    IF p_contagem_inventario = 1 THEN
        UPDATE inventario i
           SET status = 'EM_CONTAGEM'::enum_status_inventario
         WHERE i.id = p_inventario_id
           AND i.status IN ('CRIADO', 'AGUARDANDO_RECONTAGEM');
    ELSE
        UPDATE inventario i
           SET status = 'EM_CONTAGEM'::enum_status_inventario
         WHERE i.id = p_inventario_id;
    END IF;

    RETURN QUERY
    SELECT
        t.id,
        t.ordem_tarefa::integer,
        p.sku,
        p.descricao,
        p.fator_caixa::numeric,
        t.quantidade_requerida::numeric,
        COALESCE(t.quantidade_executada, 0)::numeric AS conferido,
        t.id_local_origem,
        t.status::text,
        t.produto_id                                  -- FIX #1
      FROM tarefa t
      JOIN tarefa_atribuicao ta
        ON ta.tarefa_id = t.id
       AND ta.usuario_id = p_usuario_id
       AND ta.status IN ('ATRIBUIDA', 'EM_EXECUCAO')
      JOIN inventario msi
        ON msi.id = t.id_documento_origem
      JOIN tipo_tarefa tt
        ON tt.id = t.tipo_tarefa_id
      JOIN produto p
        ON p.id = t.produto_id
     WHERE msi.id = p_inventario_id
       AND t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO')
       AND t.contagem_inventario = p_contagem_inventario
     ORDER BY t.ordem_tarefa;
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'd8c4c5fd281a86e3cac84ff91a561c71');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_inventario_contagem_livre(uuid,uuid,uuid,numeric,text,numeric)', $foto$CREATE OR REPLACE FUNCTION public.fn_inventario_contagem_livre(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid, p_endereco_codigo numeric, p_ean text, p_quantidade numeric)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_inv              RECORD;
    v_endereco         RECORD;
    v_embalagem        RECORD;
    v_produto          RECORD;
    v_tarefa_existente RECORD;
    v_tipo_tarefa_id   uuid;
    v_saldo_sistema    numeric := 0;
    v_qtd_final        numeric;
    v_tarefa_id        uuid;
    v_execucao_id      uuid;
    v_resultado        text;
    v_divergencia      numeric;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id); -- seguranca 2026-10-12 L2
    -- 1. VALIDAÇÕES
    IF p_tenant_id IS NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'TENANT_OBRIGATORIO');
    END IF;

    -- 2. BUSCAR INVENTÁRIO
    SELECT inv.id, inv.tenant_id, inv.empresa_id, inv.armazem_id,
           inv.tipo_inventario, inv.tipo_execucao, inv.status,
           inv.considerar_saldo_atual
      INTO v_inv
      FROM public.inventario inv
     WHERE inv.id = p_inventario_id
       AND inv.tenant_id = p_tenant_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO');
    END IF;
    IF v_inv.tipo_inventario <> 'GERAL' THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_GERAL',
               'mensagem', 'Esta função é exclusiva para inventários do tipo GERAL');
    END IF;
    IF v_inv.status <> 'EM_CONTAGEM' THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
               'mensagem', 'Inventário não está em contagem');
    END IF;

    -- 3. RESOLVER ENDEREÇO
    SELECT e.id, e.codigo_endereco, e.descricao, e.armazem_id
      INTO v_endereco
      FROM public.endereco e
     WHERE e.codigo_endereco = p_endereco_codigo
       AND e.tenant_id = p_tenant_id
       AND e.ativo = true
     LIMIT 1;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
               'mensagem', 'Endereço não encontrado ou inativo');
    END IF;
    IF v_endereco.armazem_id <> v_inv.armazem_id THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'ENDERECO_ARMAZEM_INVALIDO',
               'mensagem', 'Endereço não pertence ao armazém deste inventário');
    END IF;

    -- 4. RESOLVER PRODUTO pelo EAN
    SELECT pe.produto_id, pe.fator, pe.embalagem, pe.ean
      INTO v_embalagem
      FROM public.produto_embalagem pe
     WHERE pe.ean = p_ean
       AND pe.tenant_id = p_tenant_id
       AND pe.ativo = true
     LIMIT 1;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'EAN_NAO_ENCONTRADO',
               'mensagem', 'EAN não cadastrado ou inativo');
    END IF;

    SELECT p.id, p.sku, p.descricao
      INTO v_produto
      FROM public.produto p
     WHERE p.id = v_embalagem.produto_id
       AND p.tenant_id = p_tenant_id
       AND p.empresa_id = v_inv.empresa_id
       AND p.ativo = true;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'PRODUTO_EMPRESA_INVALIDO',
               'mensagem', 'Produto não pertence à empresa deste inventário');
    END IF;

    v_qtd_final := p_quantidade * COALESCE(v_embalagem.fator, 1);

    -- 5. TIPO DE TAREFA
    SELECT tipo_tarefa_id INTO v_tipo_tarefa_id
      FROM public.inventario_tipo_tarefa
     WHERE tipo_execucao = v_inv.tipo_execucao
       AND tenant_id     = p_tenant_id
     LIMIT 1;

    IF v_tipo_tarefa_id IS NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO');
    END IF;

    -- 6. SALDO ATUAL (referência para divergência)
    SELECT COALESCE(SUM(eg.quantidade_total), 0)
      INTO v_saldo_sistema
      FROM public.estoque_geral eg
     WHERE eg.endereco_id = v_endereco.id
       AND eg.produto_id  = v_embalagem.produto_id
       AND eg.tenant_id   = p_tenant_id
       AND eg.empresa_id  = v_inv.empresa_id;

    -- 7. VERIFICAR DUPLICATA
    SELECT t.id, t.status, t.quantidade_executada
      INTO v_tarefa_existente
      FROM public.tarefa t
     WHERE t.id_documento_origem   = p_inventario_id
       AND t.tipo_documento_origem = 'INVENTARIO'
       AND t.id_local_origem       = v_endereco.id
       AND t.produto_id            = v_embalagem.produto_id
       AND t.tenant_id             = p_tenant_id
       FOR UPDATE;

    IF FOUND THEN
        IF v_tarefa_existente.status IN ('CONCLUIDA', 'DIVERGENTE') THEN
            RETURN json_build_object(
                'sucesso', false,
                'codigo', 'JA_CONTADO',
                'mensagem', 'Este produto já foi contado neste endereço',
                'tarefa_id', v_tarefa_existente.id,
                'quantidade_anterior', v_tarefa_existente.quantidade_executada
            );
        END IF;
        v_tarefa_id := v_tarefa_existente.id;
    ELSE
        -- 8. CRIAR TAREFA ON-THE-FLY
        INSERT INTO public.tarefa (
            id, tenant_id, empresa_id, armazem_id,
            tipo_documento_origem, tipo_tarefa_id,
            id_local_origem, produto_id,
            quantidade_requerida, id_documento_origem,
            ordem_tarefa, contagem_inventario,
            status, criado_em, criado_por
        )
        VALUES (
            gen_random_uuid(), p_tenant_id, v_inv.empresa_id, v_inv.armazem_id,
            'INVENTARIO', v_tipo_tarefa_id,
            v_endereco.id, v_embalagem.produto_id,
            v_saldo_sistema, p_inventario_id,
            0, 1,
            'ATRIBUIDA', now(), p_usuario_id
        )
        RETURNING id INTO v_tarefa_id;

        INSERT INTO public.tarefa_atribuicao (
            tenant_id, empresa_id, tarefa_id,
            usuario_id, tipo_convocacao, status
        )
        VALUES (
            p_tenant_id, v_inv.empresa_id, v_tarefa_id,
            p_usuario_id, 'AUTO_CONVOCADO', 'ATRIBUIDA'
        );
    END IF;

    -- 9. REGISTRAR CONTAGEM ÚNICA + CONCLUIR
    v_divergencia := v_qtd_final - v_saldo_sistema;

    IF v_divergencia = 0 THEN
        v_resultado := 'SEM_DIVERGENCIA';
    ELSE
        v_resultado := 'DIVERGENCIA';
    END IF;

    UPDATE public.tarefa
       SET quantidade_executada  = v_qtd_final,
           quantidade_executada4 = v_qtd_final,
           contagem_inventario   = 1,
           status                = 'CONCLUIDA',
           concluido_em          = now()
     WHERE id = v_tarefa_id
       AND tenant_id = p_tenant_id;

    -- 10. REGISTRAR EXECUÇÃO
    INSERT INTO public.tarefa_execucao (
        tenant_id, tarefa_id, usuario_id, status,
        atribuido_em, iniciado_em, concluido_em,
        quantidade_executada, endereco_origem_id
    )
    VALUES (
        p_tenant_id, v_tarefa_id, p_usuario_id, 'CONCLUIDA',
        now(), now(), now(),
        v_qtd_final, v_endereco.id
    )
    RETURNING id INTO v_execucao_id;

    -- 11. PROCESSAR MOVIMENTO DE ESTOQUE (se ATUALIZACAO)
    IF v_inv.tipo_execucao = 'ATUALIZACAO' THEN
        PERFORM public.processar_movimento_estoque(v_execucao_id);
    END IF;

    -- 12. ATUALIZAR CONTADORES DO INVENTÁRIO
    UPDATE public.inventario
       SET total_itens         = COALESCE(total_itens, 0) + 1,
           total_divergencias  = COALESCE(total_divergencias, 0) +
                                 CASE WHEN v_divergencia <> 0 THEN 1 ELSE 0 END,
           updated_at          = now()
     WHERE id = p_inventario_id
       AND tenant_id = p_tenant_id;

    -- 13. RETORNO
    RETURN json_build_object(
        'sucesso',            true,
        'tarefa_id',          v_tarefa_id,
        'resultado',          v_resultado,
        'produto_sku',        v_produto.sku,
        'produto_descricao',  v_produto.descricao,
        'embalagem',          v_embalagem.embalagem,
        'fator',              v_embalagem.fator,
        'quantidade_contada', v_qtd_final,
        'saldo_sistema',      v_saldo_sistema,
        'divergencia',        v_divergencia
    );
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '87ff61a4d0447dc6e05a39aacc12c112');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_inventario_contagem_livre(uuid,uuid,uuid,numeric,text,numeric,text,date,date)', $foto$CREATE OR REPLACE FUNCTION public.fn_inventario_contagem_livre(p_tenant_id uuid, p_inventario_id uuid, p_usuario_id uuid, p_endereco_codigo numeric, p_ean text, p_quantidade numeric, p_lote text DEFAULT ''::text, p_validade date DEFAULT '1900-01-01'::date, p_fabricacao date DEFAULT '1900-01-01'::date)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_inv              RECORD;
    v_endereco         RECORD;
    v_embalagem        RECORD;
    v_produto          RECORD;
    v_tarefa_existente RECORD;
    v_tipo_tarefa_id   uuid;
    v_saldo_sistema    numeric := 0;
    v_qtd_final        numeric;
    v_tarefa_id        uuid;
    v_execucao_id      uuid;
    v_resultado        text;
    v_divergencia      numeric;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id); -- seguranca 2026-10-12 L2
    IF p_tenant_id IS NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'TENANT_OBRIGATORIO');
    END IF;

    SELECT inv.id, inv.tenant_id, inv.empresa_id, inv.armazem_id,
           inv.tipo_inventario, inv.tipo_execucao, inv.status,
           inv.considerar_saldo_atual
      INTO v_inv
      FROM public.inventario inv
     WHERE inv.id = p_inventario_id
       AND inv.tenant_id = p_tenant_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_ENCONTRADO');
    END IF;
    IF v_inv.tipo_inventario <> 'GERAL' THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_NAO_GERAL',
               'mensagem', 'Esta função é exclusiva para inventários do tipo GERAL');
    END IF;
    IF v_inv.status <> 'EM_CONTAGEM' THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'INVENTARIO_STATUS_INVALIDO',
               'mensagem', 'Inventário não está em contagem');
    END IF;

    SELECT e.id, e.codigo_endereco, e.descricao, e.armazem_id
      INTO v_endereco
      FROM public.endereco e
     WHERE e.codigo_endereco = p_endereco_codigo
       AND e.tenant_id = p_tenant_id
       AND e.ativo = true
     LIMIT 1;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO',
               'mensagem', 'Endereço não encontrado ou inativo');
    END IF;
    IF v_endereco.armazem_id <> v_inv.armazem_id THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'ENDERECO_ARMAZEM_INVALIDO',
               'mensagem', 'Endereço não pertence ao armazém deste inventário');
    END IF;

    SELECT pe.produto_id, pe.fator, pe.embalagem, pe.ean
      INTO v_embalagem
      FROM public.produto_embalagem pe
     WHERE pe.ean = p_ean
       AND pe.tenant_id = p_tenant_id
       AND pe.ativo = true
     LIMIT 1;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'EAN_NAO_ENCONTRADO',
               'mensagem', 'EAN não cadastrado ou inativo');
    END IF;

    SELECT p.id, p.sku, p.descricao
      INTO v_produto
      FROM public.produto p
     WHERE p.id = v_embalagem.produto_id
       AND p.tenant_id = p_tenant_id
       AND p.empresa_id = v_inv.empresa_id
       AND p.ativo = true;

    IF NOT FOUND THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'PRODUTO_EMPRESA_INVALIDO',
               'mensagem', 'Produto não pertence à empresa deste inventário');
    END IF;

    v_qtd_final := p_quantidade * COALESCE(v_embalagem.fator, 1);

    SELECT tipo_tarefa_id INTO v_tipo_tarefa_id
      FROM public.inventario_tipo_tarefa
     WHERE tipo_execucao = v_inv.tipo_execucao
       AND tenant_id     = p_tenant_id
     LIMIT 1;

    IF v_tipo_tarefa_id IS NULL THEN
        RETURN json_build_object('sucesso', false, 'codigo', 'TIPO_TAREFA_NAO_CONFIGURADO');
    END IF;

    SELECT COALESCE(SUM(eg.quantidade_total), 0)
      INTO v_saldo_sistema
      FROM public.estoque_geral eg
     WHERE eg.endereco_id = v_endereco.id
       AND eg.produto_id  = v_embalagem.produto_id
       AND eg.tenant_id   = p_tenant_id
       AND eg.empresa_id  = v_inv.empresa_id;

    SELECT t.id, t.status, t.quantidade_executada
      INTO v_tarefa_existente
      FROM public.tarefa t
     WHERE t.id_documento_origem   = p_inventario_id
       AND t.tipo_documento_origem = 'INVENTARIO'
       AND t.id_local_origem       = v_endereco.id
       AND t.produto_id            = v_embalagem.produto_id
       AND t.tenant_id             = p_tenant_id
       FOR UPDATE;

    IF FOUND THEN
        IF v_tarefa_existente.status IN ('CONCLUIDA', 'DIVERGENTE') THEN
            RETURN json_build_object(
                'sucesso', false,
                'codigo', 'JA_CONTADO',
                'mensagem', 'Este produto já foi contado neste endereço',
                'tarefa_id', v_tarefa_existente.id,
                'quantidade_anterior', v_tarefa_existente.quantidade_executada
            );
        END IF;
        v_tarefa_id := v_tarefa_existente.id;
    ELSE
        INSERT INTO public.tarefa (
            id, tenant_id, empresa_id, armazem_id,
            tipo_documento_origem, tipo_tarefa_id,
            id_local_origem, produto_id,
            quantidade_requerida, id_documento_origem,
            ordem_tarefa, contagem_inventario,
            status, criado_em, criado_por
        )
        VALUES (
            gen_random_uuid(), p_tenant_id, v_inv.empresa_id, v_inv.armazem_id,
            'INVENTARIO', v_tipo_tarefa_id,
            v_endereco.id, v_embalagem.produto_id,
            v_saldo_sistema, p_inventario_id,
            0, 1,
            'ATRIBUIDA', now(), p_usuario_id
        )
        RETURNING id INTO v_tarefa_id;

        INSERT INTO public.tarefa_atribuicao (
            tenant_id, empresa_id, tarefa_id,
            usuario_id, tipo_convocacao, status
        )
        VALUES (
            p_tenant_id, v_inv.empresa_id, v_tarefa_id,
            p_usuario_id, 'AUTO_CONVOCADO', 'ATRIBUIDA'
        );
    END IF;

    v_divergencia := v_qtd_final - v_saldo_sistema;

    IF v_divergencia = 0 THEN
        v_resultado := 'SEM_DIVERGENCIA';
    ELSE
        v_resultado := 'DIVERGENCIA';
    END IF;

    UPDATE public.tarefa
       SET quantidade_executada  = v_qtd_final,
           quantidade_executada4 = v_qtd_final,
           contagem_inventario   = 1,
           status                = 'CONCLUIDA',
           concluido_em          = now()
     WHERE id = v_tarefa_id
       AND tenant_id = p_tenant_id;

    INSERT INTO public.tarefa_execucao (
        tenant_id, tarefa_id, usuario_id, status,
        atribuido_em, iniciado_em, concluido_em,
        quantidade_executada, endereco_origem_id,
        lote, validade, fabricacao
    )
    VALUES (
        p_tenant_id, v_tarefa_id, p_usuario_id, 'CONCLUIDA',
        now(), now(), now(),
        v_qtd_final, v_endereco.id,
        COALESCE(NULLIF(p_lote, ''), NULL),
        NULLIF(p_validade, DATE '1900-01-01'),
        NULLIF(p_fabricacao, DATE '1900-01-01')
    )
    RETURNING id INTO v_execucao_id;

    IF v_inv.tipo_execucao = 'ATUALIZACAO' THEN
        PERFORM public.processar_movimento_estoque(v_execucao_id);
    END IF;

    UPDATE public.inventario
       SET total_itens         = COALESCE(total_itens, 0) + 1,
           total_divergencias  = COALESCE(total_divergencias, 0) +
                                 CASE WHEN v_divergencia <> 0 THEN 1 ELSE 0 END,
           updated_at          = now()
     WHERE id = p_inventario_id
       AND tenant_id = p_tenant_id;

    RETURN json_build_object(
        'sucesso',            true,
        'tarefa_id',          v_tarefa_id,
        'resultado',          v_resultado,
        'produto_sku',        v_produto.sku,
        'produto_descricao',  v_produto.descricao,
        'embalagem',          v_embalagem.embalagem,
        'fator',              v_embalagem.fator,
        'quantidade_contada', v_qtd_final,
        'saldo_sistema',      v_saldo_sistema,
        'divergencia',        v_divergencia
    );
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '699525e9293cabeb31a30f1ed6e16c5f');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_inventario_finalizar_conferencia_endereco(uuid,uuid,uuid,numeric,text,date,date,uuid,uuid)', $foto$CREATE OR REPLACE FUNCTION public.fn_inventario_finalizar_conferencia_endereco(p_tenant_id uuid, p_tarefa_id uuid, p_usuario uuid, p_quantidade numeric, p_lote text, p_validade date, p_fabricacao date, p_hu uuid, p_endereco_origem_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$DECLARE
  v_qtd_requerida numeric;
  v_qtd_executada numeric;
  v_tenant_id     uuid;
BEGIN
  PERFORM set_config('logitrack.escrita_rpc', 'on', true); -- Fase 1.2

  PERFORM public.assert_tenant_match(p_tenant_id);

  -- =====================================================
  -- 1. LOCK + LEITURA DA TAREFA (com tenant)
  -- =====================================================
  SELECT
    tenant_id,
    quantidade_requerida,
    COALESCE(quantidade_executada, 0)
  INTO
    v_tenant_id,
    v_qtd_requerida,
    v_qtd_executada
  FROM tarefa
  WHERE id        = p_tarefa_id
    AND tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tarefa não encontrada';
  END IF;

  -- =====================================================
  -- 2. REGISTRAR EXECUÇÃO
  -- =====================================================
 INSERT INTO tarefa_execucao (
    tenant_id, tarefa_id, usuario_id, status,
    atribuido_em, iniciado_em, concluido_em,
    quantidade_executada, endereco_origem_id,
    lote, validade, fabricacao, hu
) VALUES (
    v_tenant_id, p_tarefa_id, p_usuario, 'CONCLUIDA',
    COALESCE((SELECT ta.atribuido_em::timestamptz FROM tarefa_atribuicao ta WHERE ta.tarefa_id = p_tarefa_id ORDER BY ta.atribuido_em DESC LIMIT 1), now()),
    COALESCE((SELECT MIN(te.iniciado_em) FROM tarefa_execucao te WHERE te.tarefa_id = p_tarefa_id AND te.status = 'CONCLUIDA'), now()),
    now(),
    p_quantidade, p_endereco_origem_id,
    p_lote, p_validade, p_fabricacao, p_hu
);

  -- =====================================================
  -- 3. ATUALIZAR EXECUÇÃO DA TAREFA (com tenant)
  -- =====================================================
  UPDATE tarefa
  SET quantidade_executada = quantidade_executada + p_quantidade
  WHERE id        = p_tarefa_id
    AND tenant_id = p_tenant_id;

  RETURN 'CONFERENCIA_REGISTRADA';

END;$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '08f38b9a5d4eae113a4e0c9109c7d849');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_inventario_registrar_contagem(uuid,uuid,uuid,integer,numeric,uuid,text,date,date,uuid)', $foto$CREATE OR REPLACE FUNCTION public.fn_inventario_registrar_contagem(p_tenant_id uuid, p_tarefa_id uuid, p_usuario uuid, p_contagem integer, p_quantidade numeric, p_endereco_origem_id uuid DEFAULT NULL::uuid, p_lote text DEFAULT NULL::text, p_validade date DEFAULT NULL::date, p_fabricacao date DEFAULT NULL::date, p_hu uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_tarefa             record;
    v_final              numeric;
    v_resultado          text;
    v_inventario_id      uuid;
    v_endereco_id        uuid;
    v_tarefa_terminal    boolean := false;
    v_execucao_id        uuid;
    v_inv_status         enum_status_inventario;
    v_total_tarefas      integer;
    v_total_divergencias integer;
    v_acuracidade        numeric;
    v_has_pending_recount boolean;
BEGIN

    PERFORM public.assert_tenant_match(p_tenant_id);

    -- =====================================================
    -- 1. LOCK DA TAREFA
    -- =====================================================
    SELECT *
      INTO v_tarefa
      FROM tarefa
     WHERE id = p_tarefa_id AND tenant_id = p_tenant_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
          'sucesso', false,
          'codigo', 'TAREFA_NAO_ENCONTRADA',
          'mensagem', 'Tarefa não encontrada.'
        );
    END IF;

    v_inventario_id := v_tarefa.id_documento_origem;
    v_endereco_id   := v_tarefa.id_local_origem;

    -- =====================================================
    -- FIX #3: VALIDAR STATUS DO INVENTÁRIO
    -- =====================================================
    SELECT status INTO v_inv_status
      FROM inventario
     WHERE id = v_inventario_id AND tenant_id = p_tenant_id;

    IF v_inv_status NOT IN ('EM_CONTAGEM', 'AGUARDANDO_RECONTAGEM') THEN
        RETURN jsonb_build_object(
          'sucesso', false,
          'codigo', 'INVENTARIO_STATUS_INVALIDO',
          'mensagem', format('Inventário não está em contagem (status atual: %s).', v_inv_status),
          'dados', jsonb_build_object(
            'status_atual', v_inv_status::text
          )
        );
    END IF;

    -- =====================================================
    -- 2. REGISTRAR EXECUCAO
    -- =====================================================
    INSERT INTO tarefa_execucao (
        tenant_id, tarefa_id, usuario_id, status,
        atribuido_em, iniciado_em, concluido_em,
        quantidade_executada, endereco_origem_id,
        lote, validade, fabricacao, hu
    ) VALUES (
        v_tarefa.tenant_id, p_tarefa_id, p_usuario, 'CONCLUIDA',
        COALESCE((SELECT ta.atribuido_em::timestamptz FROM tarefa_atribuicao ta WHERE ta.tarefa_id = p_tarefa_id ORDER BY ta.atribuido_em DESC LIMIT 1), now()),
        COALESCE((SELECT MIN(te.iniciado_em) FROM tarefa_execucao te WHERE te.tarefa_id = p_tarefa_id AND te.status = 'CONCLUIDA'), now()),
        now(),
        p_quantidade, p_endereco_origem_id,
        p_lote, p_validade, p_fabricacao, p_hu
    )
    RETURNING id INTO v_execucao_id;

    -- =====================================================
    -- 3. GRAVAR CONTAGEM
    -- =====================================================
    IF p_contagem = 1 THEN
        UPDATE tarefa
           SET quantidade_executada = p_quantidade, contagem_inventario = 1
         WHERE id = p_tarefa_id AND tenant_id = p_tenant_id;
    ELSIF p_contagem = 2 THEN
        UPDATE tarefa
           SET quantidade_executada2 = p_quantidade, contagem_inventario = 2
         WHERE id = p_tarefa_id AND tenant_id = p_tenant_id;
    ELSE
        UPDATE tarefa
           SET quantidade_executada3 = p_quantidade, contagem_inventario = 3
         WHERE id = p_tarefa_id AND tenant_id = p_tenant_id;
    END IF;

    -- =====================================================
    -- 4. RECARREGAR
    -- =====================================================
    SELECT *
      INTO v_tarefa
      FROM tarefa
     WHERE id = p_tarefa_id AND tenant_id = p_tenant_id;

    -- =====================================================
    -- 5. CONVERGENCIA
    -- =====================================================
    v_final := NULL;

    -- Alguma contagem bate com o requerido?
    IF v_tarefa.quantidade_executada IS NOT NULL
       AND v_tarefa.quantidade_executada = v_tarefa.quantidade_requerida THEN
        v_final := v_tarefa.quantidade_requerida;
    ELSIF v_tarefa.quantidade_executada2 IS NOT NULL
       AND v_tarefa.quantidade_executada2 = v_tarefa.quantidade_requerida THEN
        v_final := v_tarefa.quantidade_requerida;
    ELSIF v_tarefa.quantidade_executada3 IS NOT NULL
       AND v_tarefa.quantidade_executada3 = v_tarefa.quantidade_requerida THEN
        v_final := v_tarefa.quantidade_requerida;
    -- Duas contagens batem entre si?
    ELSIF v_tarefa.quantidade_executada IS NOT NULL
       AND v_tarefa.quantidade_executada2 IS NOT NULL
       AND v_tarefa.quantidade_executada = v_tarefa.quantidade_executada2 THEN
        v_final := v_tarefa.quantidade_executada;
    ELSIF v_tarefa.quantidade_executada IS NOT NULL
       AND v_tarefa.quantidade_executada3 IS NOT NULL
       AND v_tarefa.quantidade_executada = v_tarefa.quantidade_executada3 THEN
        v_final := v_tarefa.quantidade_executada;
    ELSIF v_tarefa.quantidade_executada2 IS NOT NULL
       AND v_tarefa.quantidade_executada3 IS NOT NULL
       AND v_tarefa.quantidade_executada2 = v_tarefa.quantidade_executada3 THEN
        v_final := v_tarefa.quantidade_executada2;
    END IF;

    IF v_final IS NOT NULL THEN
        UPDATE tarefa
           SET status = 'CONCLUIDA', quantidade_executada4 = v_final, concluido_em = now()
         WHERE id = p_tarefa_id AND tenant_id = p_tenant_id;

        v_tarefa_terminal := true;
        v_resultado := 'INVENTARIO_CONCLUIDO';

        PERFORM public.processar_movimento_estoque(v_execucao_id);

    -- =====================================================
    -- 6. AUTO GERAR SEGUNDA CONTAGEM
    -- =====================================================
    ELSIF v_tarefa.contagem_inventario = 1
      AND v_tarefa.quantidade_executada IS NOT NULL
      AND v_tarefa.quantidade_executada <> v_tarefa.quantidade_requerida
    THEN
        UPDATE tarefa
           SET status = 'EM_ANDAMENTO', contagem_inventario = 2
         WHERE id = p_tarefa_id AND tenant_id = p_tenant_id;
        v_resultado := 'SEGUNDA_CONTAGEM_GERADA';

    ELSIF v_tarefa.contagem_inventario = 2
      AND v_tarefa.quantidade_executada2 <> v_tarefa.quantidade_executada
      AND v_tarefa.quantidade_executada2 <> v_tarefa.quantidade_requerida
    THEN
        UPDATE tarefa
           SET status = 'EM_ANDAMENTO', contagem_inventario = 3
         WHERE id = p_tarefa_id AND tenant_id = p_tenant_id;
        v_resultado := 'TERCEIRA_CONTAGEM_GERADA';

    -- =====================================================
    -- 7. DIVERGENCIA FINAL
    -- =====================================================
    ELSIF v_tarefa.contagem_inventario = 3 THEN
        UPDATE tarefa
           SET status = 'DIVERGENTE',
               quantidade_executada4 = v_tarefa.quantidade_executada3
         WHERE id = p_tarefa_id AND tenant_id = p_tenant_id;
        v_tarefa_terminal := true;
        v_resultado := 'DIVERGENCIA_FINAL';

    ELSE
        v_resultado := 'CONTAGEM_REGISTRADA';
    END IF;

    -- =====================================================
    -- FIX #7: SINALIZAR AGUARDANDO_RECONTAGEM
    -- =====================================================
    IF v_resultado IN ('SEGUNDA_CONTAGEM_GERADA', 'TERCEIRA_CONTAGEM_GERADA') THEN
        IF NOT EXISTS (
            SELECT 1 FROM tarefa t
             WHERE t.id_documento_origem   = v_inventario_id
               AND t.tipo_documento_origem = 'INVENTARIO'
               AND t.tenant_id            = p_tenant_id
               AND t.status IN ('CRIADA', 'ATRIBUIDA')
               AND t.contagem_inventario  = 1
        ) THEN
            UPDATE inventario
               SET status = 'AGUARDANDO_RECONTAGEM'
             WHERE id = v_inventario_id
               AND tenant_id = p_tenant_id
               AND status = 'EM_CONTAGEM';
        END IF;
    END IF;

    -- =====================================================
    -- 8. DESBLOQUEAR ENDERECO DE INVENTARIO
    -- =====================================================
    IF v_tarefa_terminal AND v_endereco_id IS NOT NULL THEN
        UPDATE endereco
           SET situacao = (CASE
                 WHEN EXISTS (
                     SELECT 1 FROM estoque_geral eg
                      WHERE eg.endereco_id = v_endereco_id
                        AND eg.quantidade_total > 0
                 ) THEN 'OCUPADO'
                 ELSE 'LIVRE'
               END)::enum_situacao_endereco
         WHERE id        = v_endereco_id
           AND tenant_id = p_tenant_id
           AND situacao  = 'BLOQUEADO_INVENTARIO'
           AND NOT EXISTS (
               SELECT 1 FROM tarefa t2
                WHERE t2.id_local_origem       = v_endereco_id
                  AND t2.tipo_documento_origem = 'INVENTARIO'
                  AND t2.tenant_id            = p_tenant_id
                  AND t2.id                   <> p_tarefa_id
                  AND t2.status NOT IN ('CONCLUIDA', 'DIVERGENTE')
           );
    END IF;

    -- =====================================================
    -- 9. FINALIZAR INVENTARIO
    -- =====================================================
    IF v_tarefa_terminal AND v_inventario_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM tarefa t
             WHERE t.id_documento_origem   = v_inventario_id
               AND t.tipo_documento_origem = 'INVENTARIO'
               AND t.tenant_id            = p_tenant_id
               AND t.status NOT IN ('CONCLUIDA', 'DIVERGENTE')
        ) THEN
            -- Calcular métricas
            SELECT COUNT(*),
                   COUNT(*) FILTER (
                       WHERE t.quantidade_executada4 IS DISTINCT FROM t.quantidade_requerida
                   )
              INTO v_total_tarefas, v_total_divergencias
              FROM tarefa t
             WHERE t.id_documento_origem   = v_inventario_id
               AND t.tipo_documento_origem = 'INVENTARIO'
               AND t.tenant_id            = p_tenant_id
               AND t.status IN ('CONCLUIDA', 'DIVERGENTE');

            IF v_total_tarefas > 0 THEN
                v_acuracidade := ROUND(
                    ((v_total_tarefas - v_total_divergencias)::numeric / v_total_tarefas) * 100, 2
                );
            ELSE
                v_acuracidade := 0;
            END IF;

            UPDATE inventario
               SET status             = 'FINALIZADO',
                   total_itens        = v_total_tarefas,
                   total_divergencias = v_total_divergencias,
                   acuracidade        = v_acuracidade,
                   finalizado_em      = now(),
                   finalizado_por     = p_usuario,
                   updated_at         = now()
             WHERE id = v_inventario_id
               AND tenant_id = p_tenant_id;
        END IF;
    END IF;

    RETURN jsonb_build_object(
      'sucesso', true,
      'codigo', v_resultado,
      'mensagem', CASE v_resultado
        WHEN 'INVENTARIO_CONCLUIDO' THEN 'Contagem convergiu. Item do inventário concluído.'
        WHEN 'SEGUNDA_CONTAGEM_GERADA' THEN 'Divergência na 1ª contagem. Segunda contagem necessária.'
        WHEN 'TERCEIRA_CONTAGEM_GERADA' THEN 'Divergência na 2ª contagem. Terceira contagem necessária.'
        WHEN 'DIVERGENCIA_FINAL' THEN 'Três contagens divergentes. Divergência final registrada.'
        ELSE 'Contagem registrada com sucesso.'
      END,
      'dados', jsonb_build_object(
        'execucao_id', v_execucao_id,
        'contagem', p_contagem,
        'quantidade', p_quantidade,
        'tarefa_terminal', v_tarefa_terminal
      )
    );
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'e1adbf2df47431aedbe1d30931ac3d87');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('fn_provisionar_tenant_completo(uuid)', $foto$CREATE OR REPLACE FUNCTION public.fn_provisionar_tenant_completo(p_tenant_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  -- IDs de referência
  v_mod_id uuid;
  v_perm_id uuid;
  v_perfil_admin_id uuid;
  v_perfil_supervisor_id uuid;
  v_perfil_operador_id uuid;
  v_tipo_tarefa_id uuid;
  v_empresa_id uuid;

  -- Contadores
  v_cnt_modulos integer := 0;
  v_cnt_perfis integer := 0;
  v_cnt_permissoes integer := 0;
  v_cnt_perfil_permissao integer := 0;
  v_cnt_tipo_tarefa integer := 0;
  v_cnt_tipo_estoque integer := 0;
  v_cnt_tipo_entrada integer := 0;
  v_cnt_tipo_saida integer := 0;
  v_cnt_motivo_ocorrencia integer := 0;
  v_cnt_inventario_tipo_tarefa integer := 0;
  v_cnt_agrupamento_separacao integer := 0;
  v_cnt_agrupamento_conferencia integer := 0;
  v_cnt_sequencia integer := 0;
  v_cnt_erp_conexao integer := 0;
  v_rows integer;

  -- Iteradores
  v_m text[];
  v_acao text;
  v_motivo record;

  -- Arrays de módulos: [codigo, descricao, ambiente]
  v_modulos text[][] := ARRAY[
    ARRAY['web.dashboard', 'Dashboard', 'WEB'],
    ARRAY['web.armazem.armazens', 'Cadastro de Armazéns', 'WEB'],
    ARRAY['web.armazem.setores', 'Setores', 'WEB'],
    ARRAY['web.armazem.tipos-estoque', 'Tipos de Estoque', 'WEB'],
    ARRAY['web.armazem.enderecos', 'Endereços', 'WEB'],
    ARRAY['web.armazem.box', 'Box', 'WEB'],
    ARRAY['web.armazem.turnos', 'Turnos', 'WEB'],
    ARRAY['web.armazem.veiculos', 'Veículos', 'WEB'],
    ARRAY['web.armazem.zonas', 'Zonas de Atividade', 'WEB'],
    ARRAY['web.config.fluxo-expedicao', 'Fluxo de Expedição', 'WEB'],
    ARRAY['web.dados-mestres.produtos', 'Produtos', 'WEB'],
    ARRAY['web.dados-mestres.grupos', 'Grupos de Produtos', 'WEB'],
    ARRAY['web.dados-mestres.subgrupos', 'Subgrupos', 'WEB'],
    ARRAY['web.dados-mestres.parceiros', 'Parceiros', 'WEB'],
    ARRAY['web.dados-mestres.rotas', 'Rotas', 'WEB'],
    ARRAY['web.dados-mestres.tipos-entrada', 'Tipos de Entrada', 'WEB'],
    ARRAY['web.dados-mestres.tipos-saida', 'Tipos de Saída', 'WEB'],
    ARRAY['web.atividades.entradas', 'Gerar Entradas', 'WEB'],
    ARRAY['web.atividades.movimentos', 'Movimento de Entrada', 'WEB'],
    ARRAY['web.atividades.hus', 'Gerar HU', 'WEB'],
    ARRAY['web.atividades.saidas', 'Documentos de Saída', 'WEB'],
    ARRAY['web.atividades.mov-saida', 'Ondas de Carregamento', 'WEB'],
    ARRAY['web.atividades.montagem-carga', 'Montagem de Carga', 'WEB'],
    ARRAY['web.atividades.volumes', 'Volumes', 'WEB'],
    ARRAY['web.atividades.inventario', 'Inventário', 'WEB'],
    ARRAY['web.atividades.abastecimento', 'Abastecimento', 'WEB'],
    ARRAY['web.atividades.ocorrencias', 'Ocorrências', 'WEB'],
    ARRAY['web.atividades.operadores-ativos', 'Operadores Ativos', 'WEB'],
    ARRAY['web.atividades.tarefas-ativas', 'Tarefas Ativas', 'WEB'],
    ARRAY['web.config.empresas', 'Empresas', 'WEB'],
    ARRAY['web.config.usuarios', 'Usuários', 'WEB'],
    ARRAY['web.config.perfis', 'Perfis de Acesso', 'WEB'],
    ARRAY['web.config.integracao', 'Integração ERP', 'WEB'],
    ARRAY['web.config.integracao.retornos', 'Retornos ao ERP', 'WEB'],
    ARRAY['web.config.motivos-ocorrencia', 'Motivos de Ocorrência', 'WEB'],
    ARRAY['web.config.ocorrencia-sla', 'Configuração de SLA de Ocorrências', 'WEB'],
    ARRAY['web.config.etiquetas', 'Templates de Etiqueta', 'WEB'],
    ARRAY['web.config.impressao', 'Impressão', 'WEB'],
    ARRAY['web.relatorios.estoque', 'Posição de Estoque', 'WEB'],
    ARRAY['web.relatorios.movimentacoes', 'Histórico de Movimentos', 'WEB'],
    ARRAY['web.relatorios.produtividade', 'Produtividade Operacional', 'WEB'],
    ARRAY['web.relatorios.recebimento', 'Recebimento (Dock-to-Stock)', 'WEB'],
    ARRAY['web.relatorios.ocupacao', 'Ocupação de Endereços', 'WEB'],
    ARRAY['web.relatorios.validade-lote', 'Validade & Lote', 'WEB'],
    ARRAY['web.relatorios.curva-abc', 'Curva ABC', 'WEB'],
    ARRAY['web.relatorios.inventario', 'Acuracidade de Inventário', 'WEB'],
    ARRAY['web.relatorios.cancelamentos', 'Cancelamentos de Tarefas', 'WEB'],
    ARRAY['web.relatorios.documentos-cancelados', 'Documentos Cancelados', 'WEB'],
    ARRAY['web.relatorios.cortes', 'Cortes de Separação', 'WEB'],
    ARRAY['web.relatorios.ciclo-pedido', 'Tempo de Ciclo de Pedido', 'WEB'],
    ARRAY['web.relatorios.baixo-giro', 'Baixo Giro / Obsoletos', 'WEB'],
    ARRAY['web.relatorios.picking-nao-cadastrado', 'Picking Não Cadastrado', 'WEB'],
    ARRAY['coletor.recebimento', 'Recebimento', 'COLETOR'],
    ARRAY['coletor.armazenagem', 'Armazenagem', 'COLETOR'],
    ARRAY['coletor.movimentos', 'Movimentos', 'COLETOR'],
    ARRAY['coletor.separacao', 'Separação', 'COLETOR'],
    ARRAY['coletor.conferencia', 'Conferência', 'COLETOR'],
    ARRAY['coletor.embarque', 'Embarque', 'COLETOR'],
    ARRAY['coletor.inventario', 'Inventário', 'COLETOR'],
    ARRAY['coletor.consulta', 'Consultas', 'COLETOR'],
    ARRAY['web.atividades.movimentos.remover-documento', 'Remover documento do movimento de entrada', 'WEB'],
    ARRAY['web.atividades.mov-saida.remover-documento', 'Remover documento da onda de carregamento', 'WEB']
  ];

  v_acoes_web text[] := ARRAY['CREATE', 'READ', 'UPDATE', 'DELETE'];
  v_acoes_coletor text[] := ARRAY['READ', 'EXECUTE'];
  v_acoes_web_execute text[] := ARRAY['CREATE', 'READ', 'UPDATE', 'DELETE', 'EXECUTE'];
  v_modulos_readonly text[] := ARRAY[
    'web.atividades.operadores-ativos',
    'web.atividades.tarefas-ativas',
    'web.relatorios.picking-nao-cadastrado'
  ];

BEGIN
  -- ═══════════════════════════════════════════════════════════════════════════
  -- ETAPA 1: Validação do Tenant
  -- ═══════════════════════════════════════════════════════════════════════════
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id é obrigatório';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.tenant WHERE id = p_tenant_id AND ativo = true) THEN
    RAISE EXCEPTION 'Tenant % não encontrado ou inativo', p_tenant_id;
  END IF;

  -- ═══════════════════════════════════════════════════════════════════════════
  -- ETAPA 2: Módulos do Sistema (58 módulos)
  -- ═══════════════════════════════════════════════════════════════════════════
  FOREACH v_m SLICE 1 IN ARRAY v_modulos LOOP
    INSERT INTO public.modulo (tenant_id, codigo, descricao, ambiente, ativo)
    VALUES (p_tenant_id, v_m[1], v_m[2], v_m[3]::enum_ambiente_modulo, true)
    ON CONFLICT (tenant_id, codigo) DO NOTHING;

    IF FOUND THEN
      v_cnt_modulos := v_cnt_modulos + 1;
    END IF;
  END LOOP;

  -- ═══════════════════════════════════════════════════════════════════════════
  -- ETAPA 3: Perfis de Acesso (3 perfis)
  -- ═══════════════════════════════════════════════════════════════════════════
  INSERT INTO public.perfil (tenant_id, nome, descricao, sistema, ativo)
  VALUES (p_tenant_id, 'ADMINISTRADOR', 'Acesso total ao sistema', true, true)
  ON CONFLICT (tenant_id, nome) DO NOTHING
  RETURNING id INTO v_perfil_admin_id;
  IF v_perfil_admin_id IS NOT NULL THEN v_cnt_perfis := v_cnt_perfis + 1; END IF;
  IF v_perfil_admin_id IS NULL THEN
    SELECT id INTO v_perfil_admin_id FROM public.perfil WHERE tenant_id = p_tenant_id AND nome = 'ADMINISTRADOR';
  END IF;

  INSERT INTO public.perfil (tenant_id, nome, descricao, sistema, ativo)
  VALUES (p_tenant_id, 'SUPERVISOR', 'Acompanhamento e relatórios', true, true)
  ON CONFLICT (tenant_id, nome) DO NOTHING
  RETURNING id INTO v_perfil_supervisor_id;
  IF v_perfil_supervisor_id IS NOT NULL THEN v_cnt_perfis := v_cnt_perfis + 1; END IF;
  IF v_perfil_supervisor_id IS NULL THEN
    SELECT id INTO v_perfil_supervisor_id FROM public.perfil WHERE tenant_id = p_tenant_id AND nome = 'SUPERVISOR';
  END IF;

  INSERT INTO public.perfil (tenant_id, nome, descricao, sistema, ativo)
  VALUES (p_tenant_id, 'OPERADOR', 'Execução de tarefas operacionais', true, true)
  ON CONFLICT (tenant_id, nome) DO NOTHING
  RETURNING id INTO v_perfil_operador_id;
  IF v_perfil_operador_id IS NOT NULL THEN v_cnt_perfis := v_cnt_perfis + 1; END IF;
  IF v_perfil_operador_id IS NULL THEN
    SELECT id INTO v_perfil_operador_id FROM public.perfil WHERE tenant_id = p_tenant_id AND nome = 'OPERADOR';
  END IF;

  -- ═══════════════════════════════════════════════════════════════════════════
  -- ETAPA 4 & 5: Permissões + Vínculo Perfil↔Permissão
  -- ═══════════════════════════════════════════════════════════════════════════
  FOREACH v_m SLICE 1 IN ARRAY v_modulos LOOP
    SELECT id INTO v_mod_id FROM public.modulo
    WHERE tenant_id = p_tenant_id AND codigo = v_m[1];

    IF v_mod_id IS NULL THEN CONTINUE; END IF;

    IF v_m[3] = 'COLETOR' THEN
      FOREACH v_acao IN ARRAY v_acoes_coletor LOOP
        INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
        VALUES (p_tenant_id, v_mod_id, v_acao::enum_acao_permissao, v_m[2] || ' - ' || v_acao)
        ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING
        RETURNING id INTO v_perm_id;

        IF v_perm_id IS NOT NULL THEN
          v_cnt_permissoes := v_cnt_permissoes + 1;
        ELSE
          SELECT id INTO v_perm_id FROM public.permissao
          WHERE tenant_id = p_tenant_id AND modulo_id = v_mod_id AND acao = v_acao::enum_acao_permissao;
        END IF;

        INSERT INTO public.perfil_permissao (tenant_id, perfil_id, permissao_id)
        VALUES (p_tenant_id, v_perfil_admin_id, v_perm_id)
        ON CONFLICT (tenant_id, perfil_id, permissao_id) DO NOTHING;
        IF FOUND THEN v_cnt_perfil_permissao := v_cnt_perfil_permissao + 1; END IF;

        INSERT INTO public.perfil_permissao (tenant_id, perfil_id, permissao_id)
        VALUES (p_tenant_id, v_perfil_supervisor_id, v_perm_id)
        ON CONFLICT (tenant_id, perfil_id, permissao_id) DO NOTHING;
        IF FOUND THEN v_cnt_perfil_permissao := v_cnt_perfil_permissao + 1; END IF;

        INSERT INTO public.perfil_permissao (tenant_id, perfil_id, permissao_id)
        VALUES (p_tenant_id, v_perfil_operador_id, v_perm_id)
        ON CONFLICT (tenant_id, perfil_id, permissao_id) DO NOTHING;
        IF FOUND THEN v_cnt_perfil_permissao := v_cnt_perfil_permissao + 1; END IF;
      END LOOP;

    ELSE
      DECLARE
        v_acoes_usar text[];
      BEGIN
        IF v_m[1] = ANY(v_modulos_readonly) THEN
          v_acoes_usar := ARRAY['READ'];
        ELSIF v_m[1] LIKE '%.remover-documento' THEN
          v_acoes_usar := ARRAY['EXECUTE'];  -- v-remocao-doc: só ADMINISTRADOR
        ELSIF v_m[1] = 'web.config.integracao.retornos' THEN
          v_acoes_usar := ARRAY['READ', 'UPDATE'];
        ELSIF v_m[1] = 'web.config.impressao' THEN
          v_acoes_usar := v_acoes_web_execute;
        ELSE
          v_acoes_usar := v_acoes_web;
        END IF;

        FOREACH v_acao IN ARRAY v_acoes_usar LOOP
          INSERT INTO public.permissao (tenant_id, modulo_id, acao, descricao)
          VALUES (p_tenant_id, v_mod_id, v_acao::enum_acao_permissao, v_m[2] || ' - ' || v_acao)
          ON CONFLICT (tenant_id, modulo_id, acao) DO NOTHING
          RETURNING id INTO v_perm_id;

          IF v_perm_id IS NOT NULL THEN
            v_cnt_permissoes := v_cnt_permissoes + 1;
          ELSE
            SELECT id INTO v_perm_id FROM public.permissao
            WHERE tenant_id = p_tenant_id AND modulo_id = v_mod_id AND acao = v_acao::enum_acao_permissao;
          END IF;

          INSERT INTO public.perfil_permissao (tenant_id, perfil_id, permissao_id)
          VALUES (p_tenant_id, v_perfil_admin_id, v_perm_id)
          ON CONFLICT (tenant_id, perfil_id, permissao_id) DO NOTHING;
          IF FOUND THEN v_cnt_perfil_permissao := v_cnt_perfil_permissao + 1; END IF;

          IF v_acao = 'READ' AND (
            v_m[1] LIKE 'web.dashboard%' OR
            v_m[1] LIKE 'web.relatorios%' OR
            v_m[1] LIKE 'web.atividades%'
          ) THEN
            INSERT INTO public.perfil_permissao (tenant_id, perfil_id, permissao_id)
            VALUES (p_tenant_id, v_perfil_supervisor_id, v_perm_id)
            ON CONFLICT (tenant_id, perfil_id, permissao_id) DO NOTHING;
            IF FOUND THEN v_cnt_perfil_permissao := v_cnt_perfil_permissao + 1; END IF;
          END IF;
        END LOOP;
      END;
    END IF;
  END LOOP;

  -- ═══════════════════════════════════════════════════════════════════════════
  -- ETAPA 6: Tipos de Tarefa (10 tipos)
  -- ═══════════════════════════════════════════════════════════════════════════
  INSERT INTO public.tipo_tarefa (tenant_id, codigo, descricao, categoria, prioridade_padrao, tempo_estimado_segundos, gera_movimento_estoque, bloqueia_estoque, exige_conferencia, tipo_movimento, ativo, peso_produtividade)
  VALUES
    (p_tenant_id, 'ENTR-CONF', 'CONFERENCIA_ENTRADA', 'RECEBIMENTO', 3, 120, false, false, false, null, true, '1.0'),
    (p_tenant_id, 'ENTR-ARMZ', 'ARMAZENAGEM_ENTRADA', 'ARMAZENAGEM', 3, 120, true, false, false, 1, true, '1.0'),
    (p_tenant_id, 'SEP', 'SEPARAÇÃO', 'SEPARACAO', 3, 120, true, false, true, 2, true, '1.2'),
    (p_tenant_id, 'SEP-AUT', 'SEPARAÇÃO AUTOMÁTICA', 'SEPARACAO', 3, 120, true, false, true, 2, true, '1.0'),
    (p_tenant_id, 'SEP-CONF', 'CONFERÊNCIA DE ONDA', 'CONFERENCIA', 3, 120, false, false, false, null, true, '1.0'),
    (p_tenant_id, 'EMB', 'EMBARQUE', 'EXPEDICAO', 3, 60, false, false, false, null, true, '1.0'),
    (p_tenant_id, 'ABAST', 'ABASTECIMENTO', 'ABASTECIMENTO', 3, 120, true, false, false, 3, true, '1.0'),
    (p_tenant_id, 'INV-ATU', 'INVENTÁRIO-ATUALIZAÇÃO', 'INVENTARIO', 3, 120, true, false, false, 3, true, '1.0'),
    (p_tenant_id, 'INV-AUDIT', 'INVENTÁRIO-AUDITORIA', 'INVENTARIO', 3, 120, false, false, false, null, true, '1.0'),
    (p_tenant_id, 'TRANF', 'TRANSFERÊNCIA', 'MOVIMENTACAO', 3, 120, true, false, false, 3, true, '1.0'),
    (p_tenant_id, 'PED-CAN', 'PEDIDO CANCELADO', 'OUTROS', 3, 120, false, false, false, 99, true, '1.0')
  ON CONFLICT (tenant_id, codigo) DO NOTHING;
  GET DIAGNOSTICS v_cnt_tipo_tarefa = ROW_COUNT;

  -- ═══════════════════════════════════════════════════════════════════════════
  -- ETAPA 7: Tipos de Estoque, Entrada, Saída e Conexão ERP (POR EMPRESA)
  -- ═══════════════════════════════════════════════════════════════════════════
  FOR v_empresa_id IN
    SELECT id FROM public.empresa WHERE tenant_id = p_tenant_id AND ativo = true
  LOOP
    -- tipo_estoque (empresa_id + codigo_erp obrigatórios)
    INSERT INTO public.tipo_estoque (tenant_id, empresa_id, codigo_erp, descricao, sigla, ativo)
    SELECT p_tenant_id, v_empresa_id, v.codigo_erp, v.descricao, v.sigla, true
    FROM (VALUES
      ('1000', 'ESTOQUE DE VENDAS', 'VEND'),
      ('1510', 'AVARIA', 'AVA')
    ) AS v(codigo_erp, descricao, sigla)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.tipo_estoque te
      WHERE te.tenant_id = p_tenant_id AND te.empresa_id = v_empresa_id AND te.sigla = v.sigla
    );
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_cnt_tipo_estoque := v_cnt_tipo_estoque + v_rows;

    -- tipo_entrada (empresa_id obrigatório, prioridade = enum_prioridade_onda)
    INSERT INTO public.tipo_entrada (tenant_id, empresa_id, descricao, realiza_conferencia, gera_mov_automatico, libera_mov_automatico, ativo, prioridade)
    SELECT p_tenant_id, v_empresa_id, v.descricao, v.realiza_conferencia, v.gera_mov_automatico, v.libera_mov_automatico, true, v.prioridade::enum_prioridade_onda
    FROM (VALUES
      ('COMPRAS', true, true, false, 'NORMAL'),
      ('DEVOLUÇÃO', false, true, false, 'BAIXA'),
      ('TRANSFERENCIA', true, true, false, 'NORMAL'),
      ('PEDIDO CANCELADO', false, true, false, 'BAIXA')
    ) AS v(descricao, realiza_conferencia, gera_mov_automatico, libera_mov_automatico, prioridade)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.tipo_entrada te
      WHERE te.tenant_id = p_tenant_id AND te.empresa_id = v_empresa_id AND te.descricao = v.descricao
    );
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_cnt_tipo_entrada := v_cnt_tipo_entrada + v_rows;

    -- tipo_saida (empresa_id obrigatório, prioridade = enum_prioridade_onda)
    INSERT INTO public.tipo_saida (tenant_id, empresa_id, descricao, realiza_conferencia, gera_mov_automatico, libera_mov_automatico, ativo, prioridade)
    SELECT p_tenant_id, v_empresa_id, v.descricao, v.realiza_conferencia, v.gera_mov_automatico, v.libera_mov_automatico, true, v.prioridade::enum_prioridade_onda
    FROM (VALUES
      ('VENDAS', true, true, false, 'NORMAL'),
      ('DEVOLUÇÃO DE COMPRA', true, true, false, 'BAIXA')
    ) AS v(descricao, realiza_conferencia, gera_mov_automatico, libera_mov_automatico, prioridade)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.tipo_saida ts
      WHERE ts.tenant_id = p_tenant_id AND ts.empresa_id = v_empresa_id AND ts.descricao = v.descricao
    );
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_cnt_tipo_saida := v_cnt_tipo_saida + v_rows;

    -- ─────────────────────────────────────────────────────────────────────────
    -- Conexão ERP webhook_generico (chave API para integration-gateway)
    -- ─────────────────────────────────────────────────────────────────────────
    IF NOT EXISTS (
      SELECT 1 FROM integracao.erp_conexao ec
      WHERE ec.tenant_id = p_tenant_id
        AND ec.empresa_id = v_empresa_id
        AND ec.erp_provedor_id = 'webhook_generico'
    ) THEN
      INSERT INTO integracao.erp_conexao (
        tenant_id,
        empresa_id,
        erp_provedor_id,
        tipo_integracao,
        webhook_secret,
        webhook_ativo,
        ativo,
        status,
        credenciais,
        config_extra
      ) VALUES (
        p_tenant_id,
        v_empresa_id,
        'webhook_generico',
        'webhook',
        gen_random_uuid()::text,
        true,
        true,
        'ativo',
        '{}'::jsonb,
        '{}'::jsonb
      );
      v_cnt_erp_conexao := v_cnt_erp_conexao + 1;
    END IF;
  END LOOP;

  -- ═══════════════════════════════════════════════════════════════════════════
  -- ETAPA 8: Motivos de Ocorrência (41 motivos)
  -- ═══════════════════════════════════════════════════════════════════════════
  FOR v_motivo IN
    SELECT * FROM (VALUES
      ('FALTA DE MERCADORIA',   'RECEBIMENTO',   'NENHUMA', 'NORMAL',  'CORRETIVA', 'FALTA'),
      ('FALTA DE VOLUME',       'RECEBIMENTO',   'NENHUMA', 'NORMAL',  'CORRETIVA', 'FALTA'),
      ('SOBRA DE MERCADORIA',   'RECEBIMENTO',   'NENHUMA', 'NORMAL',  'CORRETIVA', 'SOBRA'),
      ('VOLUME AVARIADO',       'RECEBIMENTO',   'NENHUMA', 'NORMAL',  'CORRETIVA', 'AVARIA'),
      ('ENDEREÇO INCORRETO',    'ARMAZENAGEM',   'NENHUMA', 'NORMAL',  'CORRETIVA', 'OUTROS'),
      ('ENDEREÇO OCUPADO',      'ARMAZENAGEM',   'NENHUMA', 'NORMAL',  'CORRETIVA', 'OUTROS'),
      ('PRODUTO NÃO IDENTIFICADO', 'ARMAZENAGEM','NENHUMA', 'ALTA',    'CORRETIVA', 'OUTROS'),
      ('DIVERGÊNCIA DE QUANTIDADE', 'ABASTECIMENTO','NENHUMA','NORMAL', 'CORRETIVA', 'OUTROS'),
      ('ENDEREÇO BLOQUEADO',    'ABASTECIMENTO', 'NENHUMA', 'ALTA',    'CORRETIVA', 'OUTROS'),
      ('PRODUTO AVARIADO',      'ABASTECIMENTO', 'NENHUMA', 'NORMAL',  'CORRETIVA', 'AVARIA'),
      ('PRODUTO INDISPONÍVEL',  'ABASTECIMENTO', 'NENHUMA', 'ALTA',    'CORRETIVA', 'FALTA'),
      ('ENDEREÇO NÃO ENCONTRADO','MOVIMENTACAO', 'NENHUMA', 'NORMAL',  'CORRETIVA', 'OUTROS'),
      ('ENDEREÇO OCUPADO',      'MOVIMENTACAO',  'NENHUMA', 'NORMAL',  'CORRETIVA', 'OUTROS'),
      ('EQUIPAMENTO INDISPONÍVEL','MOVIMENTACAO','NENHUMA',  'NORMAL',  'CORRETIVA', 'OUTROS'),
      ('PRODUTO AVARIADO',      'MOVIMENTACAO',  'NENHUMA', 'NORMAL',  'CORRETIVA', 'AVARIA'),
      ('ERRO NO PICKING',       'SEPARACAO',     'NENHUMA', 'NORMAL',  'CORRETIVA', 'PRODUTO_INCORRETO'),
      ('PRODUTO AVARIADO',      'SEPARACAO',     'NENHUMA', 'NORMAL',  'CORRETIVA', 'AVARIA'),
      ('PRODUTO EM FALTA',      'SEPARACAO',     'NENHUMA', 'ALTA',    'CORRETIVA', 'FALTA'),
      ('PRODUTO NÃO ENCONTRADO','SEPARACAO',     'NENHUMA', 'ALTA',    'CORRETIVA', 'EXTRAVIO'),
      ('PRODUTO VENCIDO',       'SEPARACAO',     'NENHUMA', 'NORMAL',  'CORRETIVA', 'VALIDADE_INCORRETA'),
      ('SOBRA DE MERCADORIA',   'SEPARACAO',     'NENHUMA', 'NORMAL',  'CORRETIVA', 'SOBRA'),
      ('DOCUMENTO INCORRETO',   'EXPEDICAO',     'NENHUMA', 'ALTA',    'CORRETIVA', 'OUTROS'),
      ('ERRO SEPARADOR',        'EXPEDICAO',     'NENHUMA', 'NORMAL',  'CORRETIVA', 'PRODUTO_INCORRETO'),
      ('FALTA DE VOLUME',       'EXPEDICAO',     'NENHUMA', 'ALTA',    'CORRETIVA', 'FALTA'),
      ('PRODUTO AVARIADO',      'EXPEDICAO',     'NENHUMA', 'NORMAL',  'CORRETIVA', 'AVARIA'),
      ('DIVERGÊNCIA DE CONTAGEM','INVENTARIO',   'NENHUMA', 'NORMAL',  'CORRETIVA', 'DIVERGENCIA_INVENTARIO'),
      ('ENDEREÇO INCORRETO',    'INVENTARIO',    'NENHUMA', 'NORMAL',  'CORRETIVA', 'OUTROS'),
      ('PRODUTO AVARIADO',      'INVENTARIO',    'NENHUMA', 'NORMAL',  'CORRETIVA', 'AVARIA'),
      ('PRODUTO NÃO LOCALIZADO','INVENTARIO',    'NENHUMA', 'ALTA',    'CORRETIVA', 'EXTRAVIO'),
      ('PRODUTO VENCIDO',       'INVENTARIO',    'NENHUMA', 'ALTA',    'CORRETIVA', 'VALIDADE_INCORRETA'),
      ('FALTA DE MERCADORIA',   'CONFERENCIA',   'NENHUMA', 'NORMAL',  'CORRETIVA', 'FALTA'),
      ('LOTE INCORRETO',        'CONFERENCIA',   'NENHUMA', 'ALTA',    'CORRETIVA', 'LOTE_INCORRETO'),
      ('PRODUTO AVARIADO',      'CONFERENCIA',   'NENHUMA', 'NORMAL',  'CORRETIVA', 'AVARIA'),
      ('PRODUTO INCORRETO',     'CONFERENCIA',   'NENHUMA', 'ALTA',    'CORRETIVA', 'PRODUTO_INCORRETO'),
      ('SOBRA DE MERCADORIA',   'CONFERENCIA',   'NENHUMA', 'NORMAL',  'CORRETIVA', 'SOBRA'),
      ('Exclusão de documento para reimportação', 'EXCLUSAO', 'NENHUMA', 'NORMAL', 'CORRETIVA', 'EXCLUSAO_DOCUMENTO'),
      ('NF chegou em outro veículo', 'RECEBIMENTO', 'NENHUMA', 'NORMAL', 'CORRETIVA', 'REMOCAO_DOCUMENTO_MOVIMENTO'),
      ('Agrupamento incorreto de NFs', 'RECEBIMENTO', 'NENHUMA', 'NORMAL', 'CORRETIVA', 'REMOCAO_DOCUMENTO_MOVIMENTO'),
      ('NF sem mercadoria física no recebimento', 'RECEBIMENTO', 'NENHUMA', 'NORMAL', 'CORRETIVA', 'REMOCAO_DOCUMENTO_MOVIMENTO'),
      ('Solicitação do fornecedor ou do comercial', 'RECEBIMENTO', 'NENHUMA', 'NORMAL', 'CORRETIVA', 'REMOCAO_DOCUMENTO_MOVIMENTO'),
      ('Pedido reprogramado para outra data ou rota', 'EXPEDICAO', 'NENHUMA', 'NORMAL', 'CORRETIVA', 'REMOCAO_DOCUMENTO_MOVIMENTO'),
      ('Agrupamento incorreto de pedidos', 'EXPEDICAO', 'NENHUMA', 'NORMAL', 'CORRETIVA', 'REMOCAO_DOCUMENTO_MOVIMENTO'),
      ('Troca de veículo ou capacidade excedida', 'EXPEDICAO', 'NENHUMA', 'NORMAL', 'CORRETIVA', 'REMOCAO_DOCUMENTO_MOVIMENTO'),
      ('Solicitação do cliente ou do comercial', 'EXPEDICAO', 'NENHUMA', 'NORMAL', 'CORRETIVA', 'REMOCAO_DOCUMENTO_MOVIMENTO'),
      ('EQUIPAMENTO DANIFICADO','OUTROS',        'NENHUMA', 'ALTA',    'CORRETIVA', 'OUTROS'),
      ('INCIDENTE DE SEGURANÇA','OUTROS',        'NENHUMA', 'CRITICA', 'CORRETIVA', 'OUTROS'),
      ('OUTROS',                'OUTROS',        'NENHUMA', 'NORMAL',  'CORRETIVA', 'OUTROS'),
      ('PROBLEMA DE INFRAESTRUTURA','OUTROS',    'NENHUMA', 'NORMAL',  'CORRETIVA', 'OUTROS'),
      ('PROBLEMA DE SISTEMA',   'OUTROS',        'NENHUMA', 'ALTA',    'CORRETIVA', 'OUTROS')
    ) AS t(descricao, etapa, acao_auto, prioridade, categoria, tipo_oc)
  LOOP
    INSERT INTO public.motivo_ocorrencia (
      tenant_id, descricao, etapa_ocorrencia, acao_automatica,
      prioridade_padrao, categoria_padrao, tipo_ocorrencia_padrao, ativo
    )
    SELECT
      p_tenant_id,
      v_motivo.descricao,
      v_motivo.etapa::enum_etapa_ocorrencia,
      v_motivo.acao_auto,
      v_motivo.prioridade::enum_prioridade_ocorrencia,
      v_motivo.categoria::enum_categoria_ocorrencia,
      v_motivo.tipo_oc::enum_tipo_ocorrencia,
      true
    WHERE NOT EXISTS (
      SELECT 1 FROM public.motivo_ocorrencia mo
      WHERE mo.tenant_id = p_tenant_id
        AND mo.etapa_ocorrencia = v_motivo.etapa::enum_etapa_ocorrencia
        AND mo.descricao = v_motivo.descricao
        AND mo.armazem_id IS NOT DISTINCT FROM NULL
    );

    IF FOUND THEN
      v_cnt_motivo_ocorrencia := v_cnt_motivo_ocorrencia + 1;
    END IF;
  END LOOP;

  -- ═══════════════════════════════════════════════════════════════════════════
  -- ETAPA 9: Configurações de Automação
  -- ═══════════════════════════════════════════════════════════════════════════

  SELECT id INTO v_tipo_tarefa_id FROM public.tipo_tarefa
  WHERE tenant_id = p_tenant_id AND codigo = 'INV-ATU';

  IF v_tipo_tarefa_id IS NOT NULL THEN
    INSERT INTO public.inventario_tipo_tarefa (tenant_id, tipo_execucao, tipo_tarefa_id)
    VALUES (p_tenant_id, 'ATUALIZACAO'::enum_execucao_inventario, v_tipo_tarefa_id)
    ON CONFLICT (tenant_id, tipo_execucao) DO NOTHING;
    IF FOUND THEN v_cnt_inventario_tipo_tarefa := v_cnt_inventario_tipo_tarefa + 1; END IF;
  END IF;

  SELECT id INTO v_tipo_tarefa_id FROM public.tipo_tarefa
  WHERE tenant_id = p_tenant_id AND codigo = 'INV-AUDIT';

  IF v_tipo_tarefa_id IS NOT NULL THEN
    INSERT INTO public.inventario_tipo_tarefa (tenant_id, tipo_execucao, tipo_tarefa_id)
    VALUES (p_tenant_id, 'AUDITORIA'::enum_execucao_inventario, v_tipo_tarefa_id)
    ON CONFLICT (tenant_id, tipo_execucao) DO NOTHING;
    IF FOUND THEN v_cnt_inventario_tipo_tarefa := v_cnt_inventario_tipo_tarefa + 1; END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.agrupamento_separacao WHERE tenant_id = p_tenant_id
  ) THEN
    INSERT INTO public.agrupamento_separacao (tenant_id, tipo_agrupamento, sequencia)
    VALUES (p_tenant_id, 'DOCUMENTO'::enum_agrupar_sep_por, '1');
    v_cnt_agrupamento_separacao := 1;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.agrupamento_conferencia WHERE tenant_id = p_tenant_id
  ) THEN
    INSERT INTO public.agrupamento_conferencia (tenant_id, tipo_agrupamento, sequencia)
    VALUES (p_tenant_id, 'DOCUMENTO'::enum_agrupar_conf_por, '1');
    v_cnt_agrupamento_conferencia := 1;
  END IF;

  -- F8.1 (2026-11-14): Fluxo de Expedição nasce com "Movimento por Documento" em cada empresa
  INSERT INTO public.roteiro_saida_criterio (tenant_id, empresa_id, nivel, criterio, sequencia)
  SELECT p_tenant_id, e.id, 'MOVIMENTO', 'DOCUMENTO', 1
    FROM public.empresa e
   WHERE e.tenant_id = p_tenant_id
     AND NOT EXISTS (SELECT 1 FROM public.roteiro_saida_criterio rc
                      WHERE rc.tenant_id = p_tenant_id AND rc.empresa_id = e.id AND rc.nivel = 'MOVIMENTO');

  IF NOT EXISTS (
    SELECT 1 FROM public.sequencia WHERE tenant_id = p_tenant_id
  ) THEN
    INSERT INTO public.sequencia (tenant_id, endereco, hu)
    VALUES (p_tenant_id, 1, 1);
    v_cnt_sequencia := 1;
  END IF;

  -- ═══════════════════════════════════════════════════════════════════════════
  PERFORM public.fn_seed_permissoes_corte(p_tenant_id);
  PERFORM public.fn_seed_permissoes_acoes_operacao(p_tenant_id); -- permissões por ação da Operação -- corte fase 1
  PERFORM public.fn_seed_modulos_lms(p_tenant_id); -- módulo LMS (fase 6)
  -- ETAPA 10: Retorno com Relatório
  -- ═══════════════════════════════════════════════════════════════════════════
  RETURN jsonb_build_object(
    'sucesso', true,
    'tenant_id', p_tenant_id,
    'registros_criados', jsonb_build_object(
      'modulos', v_cnt_modulos,
      'perfis', v_cnt_perfis,
      'permissoes', v_cnt_permissoes,
      'perfil_permissao', v_cnt_perfil_permissao,
      'tipo_tarefa', v_cnt_tipo_tarefa,
      'tipo_estoque', v_cnt_tipo_estoque,
      'tipo_entrada', v_cnt_tipo_entrada,
      'tipo_saida', v_cnt_tipo_saida,
      'erp_conexao', v_cnt_erp_conexao,
      'motivo_ocorrencia', v_cnt_motivo_ocorrencia,
      'inventario_tipo_tarefa', v_cnt_inventario_tipo_tarefa,
      'agrupamento_separacao', v_cnt_agrupamento_separacao,
      'agrupamento_conferencia', v_cnt_agrupamento_conferencia,
      'sequencia', v_cnt_sequencia
    ),
    'total_criados', (
      v_cnt_modulos + v_cnt_perfis + v_cnt_permissoes + v_cnt_perfil_permissao +
      v_cnt_tipo_tarefa + v_cnt_tipo_estoque + v_cnt_tipo_entrada + v_cnt_tipo_saida +
      v_cnt_erp_conexao + v_cnt_motivo_ocorrencia + v_cnt_inventario_tipo_tarefa +
      v_cnt_agrupamento_separacao + v_cnt_agrupamento_conferencia + v_cnt_sequencia
    )
  );

EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object(
    'sucesso', false,
    'tenant_id', p_tenant_id,
    'erro', SQLERRM,
    'detalhe', SQLSTATE
  );
END;
$function$
$foto$, ARRAY['postgres', 'service_role']::text[], '7c54af31690a485cf0329ad97787d550');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('integracao_retorno_contexto_documento(uuid,uuid,text,uuid,text)', $foto$CREATE OR REPLACE FUNCTION public.integracao_retorno_contexto_documento(p_tenant_id uuid, p_empresa_id uuid, p_entidade text, p_documento_id uuid, p_evento text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
BEGIN
  PERFORM integracao.fn_retorno_autorizar(p_tenant_id, p_empresa_id, 'READ');
  IF (p_entidade = 'documento_saida' AND NOT EXISTS (SELECT 1 FROM documento_saida WHERE id = p_documento_id AND tenant_id = p_tenant_id AND empresa_id = p_empresa_id))
     OR (p_entidade = 'documento_entrada' AND NOT EXISTS (SELECT 1 FROM documento_entrada WHERE id = p_documento_id AND tenant_id = p_tenant_id AND empresa_id = p_empresa_id))
     OR (p_entidade = 'movimentacao_interna' AND NOT EXISTS (SELECT 1 FROM public.movimentacao_interna WHERE id = p_documento_id AND tenant_id = p_tenant_id AND empresa_id = p_empresa_id))
     OR (p_entidade = 'cadastro_importacao' AND NOT EXISTS (SELECT 1 FROM integracao.retorno_importacao WHERE id = p_documento_id AND tenant_id = p_tenant_id AND empresa_id = p_empresa_id))
     OR p_entidade NOT IN ('documento_saida', 'documento_entrada', 'movimentacao_interna', 'cadastro_importacao') THEN
    RAISE EXCEPTION 'RETORNO_DOCUMENTO_NAO_ENCONTRADO' USING ERRCODE = 'P0002';
  END IF;
  RETURN integracao.fn_retorno_contexto(p_entidade, p_documento_id, coalesce(p_evento, CASE WHEN p_entidade IN ('documento_saida', 'documento_entrada') THEN 'manual.' || p_entidade END), NULL);
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '27dbcbe21ea63952e1ac97eb6d228704');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('integracao_retorno_documentos_recentes(uuid,uuid,text,jsonb,text,integer,text)', $foto$CREATE OR REPLACE FUNCTION public.integracao_retorno_documentos_recentes(p_tenant_id uuid, p_empresa_id uuid, p_evento text, p_filtros jsonb DEFAULT NULL::jsonb, p_combinador text DEFAULT 'e'::text, p_limite integer DEFAULT 10, p_busca text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  c        integracao.retorno_evento_catalogo;
  v_lim    int := least(greatest(coalesce(p_limite, 10), 1), 50);
  v_docs   jsonb := '[]'::jsonb;
  r        record;
  v_ctx    jsonb;
  v_regra  jsonb;
  v_motivo text;
BEGIN
  PERFORM integracao.fn_retorno_autorizar(p_tenant_id, p_empresa_id, 'READ');
  SELECT * INTO c FROM integracao.retorno_evento_catalogo WHERE codigo = p_evento;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETORNO_EVENTO_INVALIDO' USING ERRCODE = '22023'; END IF;

  FOR r IN
    SELECT * FROM (
      SELECT ds.id, ms.id AS mov_id, coalesce(ms.finalizado_em, ds.data_emissao) AS quando
      FROM movimento_saida ms
      JOIN movimento_saida_documento msd ON msd.movimento_saida_id = ms.id
      JOIN documento_saida ds ON ds.id = msd.documento_saida_id
      WHERE c.origem_tabela = 'movimento_saida' AND ms.tenant_id = p_tenant_id AND ms.empresa_id = p_empresa_id
        AND ms.status::text = c.status_origem
        AND (p_busca IS NULL OR ds.numero_pedido::text = p_busca OR ds.codigo_erp = p_busca)
      UNION ALL
      SELECT de.id, me.id, coalesce(me.finalizado_em, me.created_at)
      FROM movimento_entrada me
      JOIN movimento_entrada_documento med ON med.movimento_entrada_id = me.id
      JOIN documento_entrada de ON de.id = med.documento_entrada_id
      WHERE c.origem_tabela = 'movimento_entrada' AND me.tenant_id = p_tenant_id AND me.empresa_id = p_empresa_id
        AND me.status::text = c.status_origem
        AND (p_busca IS NULL OR de.numero_nota = p_busca OR de.codigo_erp = p_busca)
      UNION ALL
      SELECT ds.id, NULL, coalesce(ds.cancelamento_solicitado_em, ds.data_emissao)
      FROM documento_saida ds
      WHERE ((c.origem_tabela = 'documento_saida' AND ds.status::text = c.status_origem) OR c.codigo = 'manual.documento_saida')
        AND ds.tenant_id = p_tenant_id AND ds.empresa_id = p_empresa_id AND ds.status <> 99
        AND (p_busca IS NULL OR ds.numero_pedido::text = p_busca OR ds.codigo_erp = p_busca)
      UNION ALL
      SELECT de.id, NULL, coalesce(de.cancelamento_solicitado_em, de.data_entrada, de.created_at)
      FROM documento_entrada de
      WHERE ((c.origem_tabela = 'documento_entrada' AND de.status::text = c.status_origem) OR c.codigo = 'manual.documento_entrada')
        AND de.tenant_id = p_tenant_id AND de.empresa_id = p_empresa_id AND de.status <> 99
        AND (p_busca IS NULL OR de.numero_nota = p_busca OR de.codigo_erp = p_busca)
      UNION ALL
      SELECT mi.id, NULL, mi.ocorrida_em
      FROM public.movimentacao_interna mi
      WHERE c.entidade = 'movimentacao_interna'
        AND mi.tenant_id = p_tenant_id AND mi.empresa_id = p_empresa_id
        AND (p_busca IS NULL OR 'MI-' || lpad(mi.numero::text, 6, '0') = upper(p_busca) OR mi.numero::text = ltrim(p_busca, '0'))
      UNION ALL
      SELECT ri.id, NULL, ri.created_at
      FROM integracao.retorno_importacao ri
      WHERE c.entidade = 'cadastro_importacao' AND ri.evento = c.codigo
        AND ri.tenant_id = p_tenant_id AND ri.empresa_id = p_empresa_id
        AND (p_busca IS NULL OR ri.valor = p_busca)
    ) x
    ORDER BY quando DESC NULLS LAST
    LIMIT v_lim
  LOOP
    v_ctx := integracao.fn_retorno_contexto(c.entidade, r.id, p_evento, r.mov_id);
    v_motivo := NULL;
    IF p_filtros IS NOT NULL AND jsonb_typeof(p_filtros) = 'array' THEN
      SELECT x INTO v_regra FROM jsonb_array_elements(p_filtros) x
      WHERE NOT integracao.fn_retorno_avaliar_regra(v_ctx, x) LIMIT 1;
      v_motivo := v_regra->>'campo';
    END IF;
    v_docs := v_docs || jsonb_build_object(
      'documento_id', r.id, 'movimento_id', r.mov_id, 'entidade', c.entidade, 'quando', r.quando,
      'numero', coalesce(v_ctx #>> '{documento,numero}', v_ctx #>> '{movimentacao,numero}', v_ctx #>> '{importacao,valor}'),
      'codigo_erp', v_ctx #>> '{documento,codigo_erp}',
      'tipo', v_ctx #>> '{documento,tipo,descricao}', 'sistema_origem', v_ctx #>> '{documento,sistema_origem}',
      'passa_filtro', CASE WHEN p_filtros IS NULL THEN NULL
                           ELSE integracao.fn_retorno_avaliar_filtros(v_ctx, p_filtros, p_combinador) END,
      'barrado_por', v_motivo,
      'contexto', v_ctx);
  END LOOP;
  RETURN v_docs;
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '0b574ebdb8a846f73bf80bd1842356a5');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('integracao_retorno_executar(uuid,uuid,text,boolean,boolean)', $foto$CREATE OR REPLACE FUNCTION public.integracao_retorno_executar(p_fluxo_id uuid, p_documento_id uuid, p_modo text DEFAULT 'manual'::text, p_usar_rascunho boolean DEFAULT false, p_descartar_bloqueios boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  f            integracao.retorno_fluxo;
  v_usuario    uuid;
  v_def        jsonb;
  v_val        jsonb;
  v_gat        jsonb;
  v_evento     text;
  v_entidade   text;
  v_ctx        jsonb;
  v_ok         boolean;
  v_id         uuid;
  v_status     text;
  v_chave      text;
  v_bloq       jsonb;
  v_descartadas uuid[] := '{}';
BEGIN
  IF p_modo NOT IN ('manual', 'teste', 'simulacao') THEN
    RAISE EXCEPTION 'RETORNO_MODO_INVALIDO' USING ERRCODE = '22023';
  END IF;
  f := integracao.fn_retorno_fluxo_autorizado(p_fluxo_id, CASE WHEN p_modo = 'simulacao' THEN 'READ' ELSE 'UPDATE' END);
  v_usuario := integracao.fn_retorno_autorizar(f.tenant_id, f.empresa_id, CASE WHEN p_modo = 'simulacao' THEN 'READ' ELSE 'UPDATE' END);

  IF p_modo = 'manual' AND p_usar_rascunho THEN
    RAISE EXCEPTION 'RETORNO_MANUAL_RASCUNHO: execução manual usa a versão publicada; use teste ou simulação para o rascunho' USING ERRCODE = '22023';
  END IF;
  v_def := CASE WHEN p_usar_rascunho THEN f.definicao_rascunho ELSE f.definicao_publicada END;
  IF v_def IS NULL THEN
    RAISE EXCEPTION 'RETORNO_FLUXO_NAO_PUBLICADO' USING ERRCODE = '22023';
  END IF;
  v_val := integracao.fn_retorno_validar_definicao(v_def, f.tenant_id, f.empresa_id);
  IF NOT (v_val->>'valido')::boolean THEN
    RAISE EXCEPTION 'RETORNO_FLUXO_INVALIDO: %', v_val->'erros' USING ERRCODE = '22023', DETAIL = v_val::text;
  END IF;
  v_evento   := v_val #>> '{gatilho,evento}';
  v_entidade := v_val #>> '{gatilho,entidade}';
  v_gat      := integracao.fn_retorno_no_gatilho(v_def);

  IF v_entidade = 'cadastro_importacao' THEN
    RAISE EXCEPTION 'RETORNO_IMPORTACAO_EXECUTAR: fluxos de Importar do ERP rodam pelo botão ou por integracao_retorno_importacao_testar' USING ERRCODE = '22023';
  END IF;
  IF (v_entidade = 'documento_saida' AND NOT EXISTS (SELECT 1 FROM documento_saida WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id))
     OR (v_entidade = 'documento_entrada' AND NOT EXISTS (SELECT 1 FROM documento_entrada WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id))
     OR (v_entidade = 'movimentacao_interna' AND NOT EXISTS (SELECT 1 FROM public.movimentacao_interna WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id)) THEN
    RAISE EXCEPTION 'RETORNO_DOCUMENTO_NAO_ENCONTRADO' USING ERRCODE = 'P0002';
  END IF;

  v_ctx := integracao.fn_retorno_contexto(v_entidade, p_documento_id, v_evento, NULL);
  v_ok  := integracao.fn_retorno_avaliar_filtros(v_ctx, v_gat #> '{config,filtros}', v_gat #>> '{config,combinador}');
  v_status := CASE WHEN v_ok THEN 'pendente' ELSE 'filtrado' END;

  IF p_modo = 'manual' THEN
    v_chave := f.id || ':' || v_entidade || ':' || p_documento_id;
  END IF;
  IF p_modo = 'manual' AND v_ok THEN
    PERFORM 1 FROM integracao.retorno_execucao e
     WHERE e.tenant_id = f.tenant_id AND e.chave_ordenacao = v_chave
       AND e.status IN ('pendente', 'executando', 'aguardando_retry', 'erro')
       AND e.modo NOT IN ('teste', 'simulacao')
     FOR UPDATE;

    v_bloq := integracao.fn_retorno_bloqueios_envio(f.tenant_id, v_chave);

    IF jsonb_array_length(v_bloq) > 0 THEN
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_bloq) b WHERE b->>'status' = 'executando') THEN
        RAISE EXCEPTION 'RETORNO_ENVIO_EM_ANDAMENTO: há um retorno deste documento sendo enviado agora'
          USING ERRCODE = '55P03', DETAIL = v_bloq::text;
      END IF;
      IF NOT coalesce(p_descartar_bloqueios, false) THEN
        RAISE EXCEPTION 'RETORNO_DOCUMENTO_BLOQUEADO: existe retorno anterior pendente ou com erro para este documento'
          USING ERRCODE = '22023', DETAIL = v_bloq::text;
      END IF;

      WITH d AS (
        UPDATE integracao.retorno_execucao x SET
          status = 'descartado',
          finalizado_em = now(),
          reservado_ate = NULL,
          erro = 'Substituído por envio manual (v' || coalesce(f.versao_publicada::text, '?') || ')'
                 || CASE WHEN x.erro IS NOT NULL THEN '. Erro original: ' || x.erro ELSE '' END,
          disparado_por = 'user:' || coalesce(v_usuario::text, 'suporte')
        WHERE x.tenant_id = f.tenant_id AND x.chave_ordenacao = v_chave
          AND x.status IN ('pendente', 'aguardando_retry', 'erro')
          AND x.modo NOT IN ('teste', 'simulacao')
        RETURNING x.id
      )
      SELECT coalesce(array_agg(id), '{}') INTO v_descartadas FROM d;
    END IF;
  END IF;

  INSERT INTO integracao.retorno_execucao (tenant_id, empresa_id, fluxo_id, fluxo_versao, definicao_teste, evento, entidade,
    documento_id, documento_numero, chave_ordenacao, contexto, modo, status, proximo_no, finalizado_em, erro, disparado_por)
  VALUES (f.tenant_id, f.empresa_id, f.id, CASE WHEN p_usar_rascunho THEN NULL ELSE f.versao_publicada END,
    CASE WHEN p_usar_rascunho THEN v_def END, v_evento, v_entidade, p_documento_id, coalesce(v_ctx #>> '{documento,numero}', v_ctx #>> '{movimentacao,numero}'),
    CASE WHEN p_modo = 'manual' THEN v_chave ELSE p_modo || ':' || gen_random_uuid() END,
    v_ctx, p_modo, v_status, v_gat->>'id',
    CASE WHEN NOT v_ok THEN now() END, CASE WHEN NOT v_ok THEN 'Barrado pelos filtros do gatilho' END,
    'user:' || coalesce(v_usuario::text, 'suporte'))
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('execucao_id', v_id, 'status', v_status, 'modo', p_modo, 'evento', v_evento,
                            'descartadas', to_jsonb(v_descartadas));
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '8c2b95db997af9c6d20a5c5aa54d7aa3');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('integracao_retorno_svc_atualizar_documento(uuid,text,boolean,text,text)', $foto$CREATE OR REPLACE FUNCTION public.integracao_retorno_svc_atualizar_documento(p_execucao_id uuid, p_status_integracao text, p_marcar_exportado boolean DEFAULT false, p_resultado text DEFAULT NULL::text, p_mensagem text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  e      integracao.retorno_execucao;
  v_doc  uuid;
  v_n    int := 0;
BEGIN
  SELECT * INTO e FROM integracao.retorno_execucao WHERE id = p_execucao_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETORNO_EXECUCAO_NAO_ENCONTRADA' USING ERRCODE = 'P0002'; END IF;
  IF p_resultado IS NOT NULL AND p_resultado NOT IN ('integrado', 'ignorado', 'erro', 'nao_alterar') THEN
    RAISE EXCEPTION 'RETORNO_RESULTADO_INVALIDO: %', p_resultado USING ERRCODE = '22023';
  END IF;
  IF e.modo IN ('simulacao', 'teste') THEN RETURN jsonb_build_object('documentos', 0, 'simulado', true); END IF;

  -- Resultado e "marcar exportado" ficam na execução; o status do documento e do movimento
  -- é recalculado quando a execução termina (gatilho trg_zz_retorno_execucao_integracao_upd).
  UPDATE integracao.retorno_execucao SET
    integracao_resultado = coalesce(p_resultado, integracao_resultado),
    integracao_mensagem  = CASE WHEN p_resultado IS NOT NULL THEN nullif(btrim(p_mensagem), '') ELSE integracao_mensagem END,
    marcar_exportado     = marcar_exportado OR coalesce(p_marcar_exportado, false)
  WHERE id = e.id;

  FOR v_doc IN
    SELECT e.documento_id WHERE e.documento_id IS NOT NULL
    UNION SELECT m.documento_id FROM integracao.retorno_execucao m WHERE m.lote_execucao_id = e.id AND m.documento_id IS NOT NULL
  LOOP
    IF e.entidade = 'cadastro_importacao' THEN
      CONTINUE;  -- importação não tem documento para atualizar
    ELSIF e.entidade = 'movimentacao_interna' THEN
      -- o status da movimentação é recalculado pelo gatilho trg_zz_retorno_execucao_movimentacao
      UPDATE public.movimentacao_interna SET integracao_atualizado_em = now()
      WHERE id = v_doc AND tenant_id = e.tenant_id AND empresa_id = e.empresa_id;
    ELSIF e.entidade = 'documento_saida' THEN
      UPDATE documento_saida SET status_integracao = coalesce(nullif(p_status_integracao, ''), status_integracao), sincronizado_em = now()
      WHERE id = v_doc AND tenant_id = e.tenant_id AND empresa_id = e.empresa_id;
    ELSIF e.entidade = 'documento_entrada' THEN
      UPDATE documento_entrada SET status_integracao = coalesce(nullif(p_status_integracao, ''), status_integracao), sincronizado_em = now()
      WHERE id = v_doc AND tenant_id = e.tenant_id AND empresa_id = e.empresa_id;
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('documentos', v_n, 'resultado', p_resultado,
                            'marcar_exportado', coalesce(p_marcar_exportado, false));
END;
$function$
$foto$, ARRAY['postgres', 'service_role']::text[], '452b38ef783eec39160fd4f5fc753631');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('integracao_retorno_verificar_envio(uuid,uuid)', $foto$CREATE OR REPLACE FUNCTION public.integracao_retorno_verificar_envio(p_fluxo_id uuid, p_documento_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'integracao'
AS $function$
DECLARE
  f          integracao.retorno_fluxo;
  v_val      jsonb;
  v_evento   text;
  v_entidade text;
  v_ctx      jsonb;
  v_bloq     jsonb;
BEGIN
  f := integracao.fn_retorno_fluxo_autorizado(p_fluxo_id, 'READ');
  PERFORM integracao.fn_retorno_autorizar(f.tenant_id, f.empresa_id, 'READ');

  IF f.definicao_publicada IS NULL THEN
    RAISE EXCEPTION 'RETORNO_FLUXO_NAO_PUBLICADO' USING ERRCODE = '22023';
  END IF;
  v_val      := integracao.fn_retorno_validar_definicao(f.definicao_publicada, f.tenant_id, f.empresa_id);
  v_evento   := v_val #>> '{gatilho,evento}';
  v_entidade := v_val #>> '{gatilho,entidade}';

  IF v_entidade = 'cadastro_importacao' THEN
    RAISE EXCEPTION 'RETORNO_IMPORTACAO_EXECUTAR: fluxos de Importar do ERP rodam pelo botão' USING ERRCODE = '22023';
  END IF;
  IF (v_entidade = 'documento_saida' AND NOT EXISTS (SELECT 1 FROM documento_saida WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id))
     OR (v_entidade = 'documento_entrada' AND NOT EXISTS (SELECT 1 FROM documento_entrada WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id))
     OR (v_entidade = 'movimentacao_interna' AND NOT EXISTS (SELECT 1 FROM public.movimentacao_interna WHERE id = p_documento_id AND tenant_id = f.tenant_id AND empresa_id = f.empresa_id)) THEN
    RAISE EXCEPTION 'RETORNO_DOCUMENTO_NAO_ENCONTRADO' USING ERRCODE = 'P0002';
  END IF;

  v_ctx  := integracao.fn_retorno_contexto(v_entidade, p_documento_id, v_evento, NULL);
  v_bloq := integracao.fn_retorno_bloqueios_envio(f.tenant_id, f.id || ':' || v_entidade || ':' || p_documento_id);

  RETURN jsonb_build_object(
    'fluxo_id', f.id,
    'fluxo_versao', f.versao_publicada,
    'evento', v_evento,
    'entidade', v_entidade,
    'movimento_status', v_ctx #>> '{movimento,status}',
    'documento_status_wms', v_ctx #>> '{documento,status_wms}',
    'bloqueios', v_bloq,
    'em_andamento', EXISTS (SELECT 1 FROM jsonb_array_elements(v_bloq) b WHERE b->>'status' = 'executando')
  );
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'f39e1f62806868126b0d496b99ae7e77');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('processar_movimento_estoque(uuid)', $foto$CREATE OR REPLACE FUNCTION public.processar_movimento_estoque(p_tarefa_execucao_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_reg record;
BEGIN
  -- 1. Carrega a execução (join te/t/tt) + normaliza chaves de estoque
  SELECT * INTO v_reg FROM fn_pme_carregar_execucao(p_tarefa_execucao_id);

  -- 2. Guarda de tenant (idêntica ao original)
  PERFORM public.assert_tenant_match(v_reg.tenant_id);

  -- 3. Só processa se o tipo de tarefa gera movimento de estoque
  IF v_reg.gera_movimento_estoque IS DISTINCT FROM TRUE THEN
    RETURN;
  END IF;

  -- 4. Idempotência: se já há lançamento no ledger para esta execução, sai
  IF EXISTS (SELECT 1 FROM estoque_movimento WHERE tarefa_execucao_id = v_reg.te_id) THEN
    RETURN;
  END IF;

  -- 5. Despacho por caminho
  IF v_reg.tipo_documento_origem = 'INVENTARIO' THEN
    PERFORM fn_pme_processar_inventario(
      v_reg.te_id, v_reg.tenant_id, v_reg.empresa_id, v_reg.id_documento_origem,
      v_reg.tipo_documento_origem, v_reg.produto_id, v_reg.hu_id, v_reg.lote,
      v_reg.validade, v_reg.fabricacao, v_reg.endereco_origem_id,
      v_reg.usuario_id, v_reg.tarefa_id, v_reg.tipo_movimento);
    RETURN;
  END IF;

  PERFORM fn_pme_processar_normal(
    v_reg.te_id, v_reg.tenant_id, v_reg.empresa_id, v_reg.id_documento_origem,
    v_reg.tipo_documento_origem, v_reg.produto_id, v_reg.quantidade_executada,
    v_reg.fabricacao, v_reg.validade, v_reg.lote,
    v_reg.endereco_origem_id, v_reg.endereco_destino_id, v_reg.hu_id,
    v_reg.usuario_id, v_reg.tipo_movimento);
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '6e8c05eec22314bbca25c36da2acccd3');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_abastecimento_cancelar(uuid)', $foto$CREATE OR REPLACE FUNCTION public.rpc_abastecimento_cancelar(p_abastecimento_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_current_tenant();
  v_status text;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  PERFORM public._fn_exigir_acao('rpc_abastecimento_cancelar',
    ARRAY['web.atividades.abastecimento.cancelar:EXECUTE'], 'cancelar o abastecimento');

  SELECT status::text INTO v_status FROM abastecimento
   WHERE id = p_abastecimento_id AND tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'ABASTECIMENTO_NAO_ENCONTRADO', 'mensagem', 'Abastecimento não encontrado.')::text;
  END IF;
  IF v_status <> 'GERADO' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'ABASTECIMENTO_STATUS_INVALIDO',
      'mensagem', 'Só abastecimentos com status Gerado podem ser cancelados.')::text;
  END IF;

  UPDATE abastecimento SET status = 'CANCELADO' WHERE id = p_abastecimento_id AND tenant_id = v_tenant;
  RETURN jsonb_build_object('sucesso', true);
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'f5f441d62fd3683d875cf04790a53e88');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_coletor_abastecimento_confirmar_coleta(uuid,uuid,uuid,uuid,numeric,uuid)', $foto$CREATE OR REPLACE FUNCTION public.rpc_coletor_abastecimento_confirmar_coleta(p_tenant_id uuid, p_empresa_id uuid, p_tarefa_id uuid, p_endereco_origem_id uuid, p_quantidade numeric, p_usuario_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_produto_id         uuid;
  v_qtd_requerida      numeric;
  v_qtd_executada      numeric;
  v_local_origem       uuid;
  v_local_destino      uuid;
  v_status_tarefa      text;
  v_estoque_id         uuid;
  v_saldo_disponivel   numeric;
  v_saldo_bloqueado    numeric;
  v_exec_id            uuid;
  v_qtd_ja_coletada    numeric;
BEGIN

  PERFORM public.assert_tenant_match(p_tenant_id);

  -- =====================================================
  -- 1. LOCK + LEITURA DA TAREFA
  -- =====================================================
  SELECT
    t.produto_id,
    t.quantidade_requerida,
    COALESCE(t.quantidade_executada, 0),
    t.id_local_origem,
    t.id_local_destino,
    t.status::text
  INTO
    v_produto_id,
    v_qtd_requerida,
    v_qtd_executada,
    v_local_origem,
    v_local_destino,
    v_status_tarefa
  FROM tarefa t
  WHERE t.id        = p_tarefa_id
    AND t.tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'TAREFA_NAO_ENCONTRADA',
      'mensagem', 'Tarefa não encontrada.'
    );
  END IF;

  IF v_status_tarefa = 'CONCLUIDA' THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'TAREFA_JA_CONCLUIDA',
      'mensagem', 'Tarefa já concluída.'
    );
  END IF;

  -- =====================================================
  -- 2. VALIDAR ENDEREÇO DE ORIGEM
  -- =====================================================
  IF p_endereco_origem_id != v_local_origem THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'ENDERECO_ORIGEM_INVALIDO',
      'mensagem', 'Endereço de origem não corresponde à tarefa.'
    );
  END IF;

  -- =====================================================
  -- 3. VALIDAR QUANTIDADE (considerar coletas pendentes)
  -- =====================================================
  SELECT COALESCE(SUM(te.quantidade_executada), 0)
    INTO v_qtd_ja_coletada
  FROM tarefa_execucao te
  WHERE te.tarefa_id = p_tarefa_id
    AND te.tenant_id = p_tenant_id
    AND te.status    = 'COLETA_PENDENTE';

  IF (v_qtd_executada + v_qtd_ja_coletada + p_quantidade) > v_qtd_requerida THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'QUANTIDADE_EXCEDIDA',
      'mensagem', format('Quantidade excede o requerido. Máximo permitido: %s',
        (v_qtd_requerida - v_qtd_executada - v_qtd_ja_coletada)),
      'dados', jsonb_build_object(
        'maximo_permitido', (v_qtd_requerida - v_qtd_executada - v_qtd_ja_coletada)
      )
    );
  END IF;

  -- =====================================================
  -- 4. BLOQUEAR ESTOQUE NO PULMÃO (atômico)
  -- =====================================================
  SELECT eg.id, eg.quantidade_disponivel, COALESCE(eg.quantidade_bloqueada, 0)
    INTO v_estoque_id, v_saldo_disponivel, v_saldo_bloqueado
  FROM estoque_geral eg
  WHERE eg.tenant_id   = p_tenant_id
    AND eg.empresa_id  = p_empresa_id
    AND eg.produto_id  = v_produto_id
    AND eg.endereco_id = p_endereco_origem_id
    AND eg.quantidade_disponivel > 0
  ORDER BY eg.atualizado_em ASC
  LIMIT 1
  FOR UPDATE;

  IF v_estoque_id IS NULL THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'SALDO_INSUFICIENTE',
      'mensagem', 'Saldo insuficiente no endereço de origem.'
    );
  END IF;

  IF v_saldo_disponivel < p_quantidade THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'SALDO_DISPONIVEL_INSUFICIENTE',
      'mensagem', format('Saldo disponível insuficiente. Disponível: %s', v_saldo_disponivel),
      'dados', jsonb_build_object(
        'disponivel', v_saldo_disponivel
      )
    );
  END IF;

  UPDATE estoque_geral
  SET quantidade_disponivel = quantidade_disponivel - p_quantidade,
      quantidade_bloqueada  = COALESCE(quantidade_bloqueada, 0) + p_quantidade,
      atualizado_em         = now()
  WHERE id = v_estoque_id
    AND tenant_id = p_tenant_id;

  -- =====================================================
  -- 5. CRIAR TAREFA_EXECUCAO (COLETA_PENDENTE)
  -- =====================================================
  INSERT INTO tarefa_execucao (
    tenant_id, tarefa_id, usuario_id, status,
    iniciado_em, quantidade_executada,
    endereco_origem_id, endereco_destino_id
  ) VALUES (
    p_tenant_id, p_tarefa_id, p_usuario_id,
    'COLETA_PENDENTE'::enum_status_execucao_tarefa,
    now(), p_quantidade,
    p_endereco_origem_id, v_local_destino
  )
  RETURNING id INTO v_exec_id;

  -- =====================================================
  -- 6. ATUALIZAR STATUS DA TAREFA
  -- =====================================================
  UPDATE tarefa
  SET status = 'EM_ANDAMENTO'::enum_status_tarefa
  WHERE id        = p_tarefa_id
    AND tenant_id = p_tenant_id
    AND status   != 'EM_ANDAMENTO';

  RETURN jsonb_build_object(
    'sucesso', true,
    'codigo', 'COLETA_CONFIRMADA',
    'mensagem', 'Coleta confirmada com sucesso.',
    'dados', jsonb_build_object(
      'execucao_id', v_exec_id
    )
  );

END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '8d68854953aab266309883adc8c1a602');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_coletor_abastecimento_confirmar_entrega(uuid,uuid,uuid,uuid,uuid,numeric,uuid)', $foto$CREATE OR REPLACE FUNCTION public.rpc_coletor_abastecimento_confirmar_entrega(p_tenant_id uuid, p_empresa_id uuid, p_tarefa_id uuid, p_tarefa_execucao_id uuid, p_endereco_destino_id uuid, p_quantidade numeric, p_usuario_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_exec_status          text;
  v_exec_qtd             numeric;
  v_exec_origem_id       uuid;
  v_exec_destino_id      uuid;
  v_produto_id           uuid;
  v_local_destino        uuid;
  v_qtd_requerida        numeric;
  v_qtd_executada        numeric;
  v_nova_qtd_executada   numeric;
  v_estoque_id           uuid;
  v_resultado_codigo     text;
BEGIN

  PERFORM public.assert_tenant_match(p_tenant_id);

  -- =====================================================
  -- 1. LOCK + VALIDAR TAREFA_EXECUCAO
  -- =====================================================
  SELECT
    te.status::text,
    te.quantidade_executada,
    te.endereco_origem_id,
    te.endereco_destino_id
  INTO
    v_exec_status,
    v_exec_qtd,
    v_exec_origem_id,
    v_exec_destino_id
  FROM tarefa_execucao te
  WHERE te.id        = p_tarefa_execucao_id
    AND te.tarefa_id = p_tarefa_id
    AND te.tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'EXECUCAO_NAO_ENCONTRADA',
      'mensagem', 'Execução de coleta não encontrada.'
    );
  END IF;

  IF v_exec_status != 'COLETA_PENDENTE' THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'COLETA_JA_ENTREGUE',
      'mensagem', format('Coleta já foi entregue ou cancelada (status: %s).', v_exec_status),
      'dados', jsonb_build_object(
        'status_atual', v_exec_status
      )
    );
  END IF;

  -- =====================================================
  -- 2. VALIDAR ENDEREÇO DE DESTINO
  -- =====================================================
  SELECT t.produto_id, t.id_local_destino, t.quantidade_requerida,
         COALESCE(t.quantidade_executada, 0)
    INTO v_produto_id, v_local_destino, v_qtd_requerida, v_qtd_executada
  FROM tarefa t
  WHERE t.id = p_tarefa_id AND t.tenant_id = p_tenant_id
  FOR UPDATE;

  IF p_endereco_destino_id != v_local_destino THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'ENDERECO_DESTINO_INVALIDO',
      'mensagem', 'Endereço de destino não corresponde ao picking da tarefa.'
    );
  END IF;

  IF p_quantidade > v_exec_qtd THEN
    RETURN jsonb_build_object(
      'sucesso', false,
      'codigo', 'QUANTIDADE_EXCEDE_COLETA',
      'mensagem', format('Quantidade maior que o coletado. Coletado: %s', v_exec_qtd),
      'dados', jsonb_build_object(
        'coletado', v_exec_qtd
      )
    );
  END IF;

  -- =====================================================
  -- 3. DESBLOQUEAR ESTOQUE NO PULMÃO
  -- =====================================================
  SELECT eg.id INTO v_estoque_id
  FROM estoque_geral eg
  WHERE eg.tenant_id   = p_tenant_id
    AND eg.empresa_id  = p_empresa_id
    AND eg.produto_id  = v_produto_id
    AND eg.endereco_id = v_exec_origem_id
  ORDER BY eg.atualizado_em ASC
  LIMIT 1
  FOR UPDATE;

  IF v_estoque_id IS NOT NULL THEN
    UPDATE estoque_geral
    SET quantidade_bloqueada  = GREATEST(COALESCE(quantidade_bloqueada, 0) - p_quantidade, 0),
        quantidade_disponivel = quantidade_disponivel + p_quantidade,
        atualizado_em         = now()
    WHERE id = v_estoque_id
      AND tenant_id = p_tenant_id;
  END IF;

  -- =====================================================
  -- 4. ATUALIZAR TAREFA_EXECUCAO → CONCLUIDA
  -- =====================================================
  UPDATE tarefa_execucao
  SET status              = 'CONCLUIDA'::enum_status_execucao_tarefa,
      concluido_em        = now(),
      quantidade_executada = p_quantidade,
      endereco_destino_id = p_endereco_destino_id
  WHERE id        = p_tarefa_execucao_id
    AND tenant_id = p_tenant_id;

  -- =====================================================
  -- 5. ATUALIZAR TAREFA
  -- =====================================================
  v_nova_qtd_executada := v_qtd_executada + p_quantidade;

  UPDATE tarefa
  SET quantidade_executada = v_nova_qtd_executada
  WHERE id        = p_tarefa_id
    AND tenant_id = p_tenant_id;

  -- =====================================================
  -- 6. CONCLUIR TAREFA SE COMPLETA
  -- =====================================================
  IF v_nova_qtd_executada >= v_qtd_requerida THEN
    UPDATE tarefa
    SET status       = 'CONCLUIDA'::enum_status_tarefa,
        concluido_em = now()
    WHERE id        = p_tarefa_id
      AND tenant_id = p_tenant_id
      AND status   != 'CONCLUIDA';

    v_resultado_codigo := 'ABASTECIMENTO_CONCLUIDO';
  ELSE
    v_resultado_codigo := 'ABASTECIMENTO_PARCIAL';
  END IF;

  -- =====================================================
  -- 7. RETORNO
  -- =====================================================
  RETURN jsonb_build_object(
    'sucesso', true,
    'codigo', v_resultado_codigo,
    'mensagem', CASE
      WHEN v_resultado_codigo = 'ABASTECIMENTO_CONCLUIDO' THEN 'Abastecimento concluído com sucesso.'
      ELSE 'Entrega parcial registrada com sucesso.'
    END,
    'dados', jsonb_build_object(
      'tarefa_concluida', (v_resultado_codigo = 'ABASTECIMENTO_CONCLUIDO'),
      'quantidade_entregue', p_quantidade,
      'quantidade_total_executada', v_nova_qtd_executada
    )
  );

END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'e9e72eb7a3105414e1ef0646d9e4c63d');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_coletor_abastecimento_listar_tarefas(uuid,uuid)', $foto$CREATE OR REPLACE FUNCTION public.rpc_coletor_abastecimento_listar_tarefas(p_tenant_id uuid, p_empresa_id uuid)
 RETURNS TABLE(tarefa_id uuid, produto_id uuid, sku text, referencia text, descricao text, quantidade_requerida numeric, quantidade_executada numeric, qtd_restante numeric, status_tarefa text, prioridade_tarefa text, criado_em timestamp with time zone, endereco_origem_id uuid, endereco_origem_desc text, origem_rua integer, origem_predio integer, origem_nivel integer, origem_apto integer, saldo_origem numeric, endereco_destino_id uuid, endereco_destino_desc text, destino_rua integer, destino_predio integer, destino_nivel integer, destino_apto integer, coleta_pendente boolean, qtd_coletada numeric, tarefa_execucao_id uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN

  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id obrigatório';
  END IF;

  RETURN QUERY
  WITH tipo_abast AS (
    SELECT tt.id
    FROM tipo_tarefa tt
    WHERE tt.tenant_id = p_tenant_id
      AND tt.codigo = 'ABAST'
    LIMIT 1
  ),

  tarefas_pendentes AS (
    SELECT
      t.id,
      t.produto_id,
      t.quantidade_requerida,
      COALESCE(t.quantidade_executada, 0) AS quantidade_executada,
      t.status::text AS status_tarefa,
      t.prioridade_tarefa::text AS prioridade,
      t.criado_em,
      t.id_local_origem,
      t.id_local_destino
    FROM tarefa t
    JOIN tipo_abast ta ON ta.id = t.tipo_tarefa_id
    WHERE t.tenant_id  = p_tenant_id
      AND t.empresa_id = p_empresa_id
      AND t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO')
      AND (t.quantidade_requerida - COALESCE(t.quantidade_executada, 0)) > 0
  ),

  -- Coletas pendentes (tarefa_execucao com COLETA_PENDENTE)
  coletas AS (
    SELECT
      te.tarefa_id,
      te.id AS exec_id,
      COALESCE(te.quantidade_executada, 0) AS qtd_col
    FROM tarefa_execucao te
    WHERE te.tenant_id = p_tenant_id
      AND te.status = 'COLETA_PENDENTE'
      AND te.tarefa_id IN (SELECT tp.id FROM tarefas_pendentes tp)
  ),

  -- Saldo disponível no endereço de origem por produto
  saldo_origem AS (
    SELECT
      eg.produto_id,
      eg.endereco_id,
      COALESCE(SUM(eg.quantidade_disponivel), 0) AS saldo
    FROM estoque_geral eg
    WHERE eg.tenant_id  = p_tenant_id
      AND eg.empresa_id = p_empresa_id
      AND eg.endereco_id IN (SELECT DISTINCT tp.id_local_origem FROM tarefas_pendentes tp)
      AND eg.quantidade_disponivel > 0
    GROUP BY eg.produto_id, eg.endereco_id
  )

  SELECT
    tp.id,
    tp.produto_id,
    p.sku,
    p.referencia,
    p.descricao,
    tp.quantidade_requerida,
    tp.quantidade_executada,
    (tp.quantidade_requerida - tp.quantidade_executada) AS qtd_rest,
    tp.status_tarefa,
    tp.prioridade,
    tp.criado_em,

    -- Origem
    tp.id_local_origem,
    eo.descricao,
    eo.rua,
    eo.predio,
    eo.nivel,
    eo.apto,
    COALESCE(so.saldo, 0),

    -- Destino
    tp.id_local_destino,
    ed.descricao,
    ed.rua,
    ed.predio,
    ed.nivel,
    ed.apto,

    -- Coleta
    (c.exec_id IS NOT NULL),
    COALESCE(c.qtd_col, 0),
    c.exec_id

  FROM tarefas_pendentes tp
  JOIN produto p ON p.id = tp.produto_id
  LEFT JOIN endereco eo ON eo.id = tp.id_local_origem
  LEFT JOIN endereco ed ON ed.id = tp.id_local_destino
  LEFT JOIN saldo_origem so ON so.produto_id = tp.produto_id
    AND so.endereco_id = tp.id_local_origem
  LEFT JOIN coletas c ON c.tarefa_id = tp.id

  ORDER BY
    eo.rua    ASC NULLS LAST,
    eo.predio  ASC NULLS LAST,
    eo.nivel   ASC NULLS LAST,
    eo.apto    ASC NULLS LAST,
    p.descricao ASC;

END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'b823a208b19f1b775b649b7399768fe2');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_coletor_armazenagem_dashboard(uuid,uuid)', $foto$CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenagem_dashboard(p_tenant_id uuid, p_empresa_id uuid)
 RETURNS TABLE(documentos_pendentes integer, produtos_pendentes integer, total_a_armazenar numeric, total_armazenado numeric, percentual_concluido numeric)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$BEGIN

RETURN QUERY
SELECT
    -- 1. Traz o COUNT DISTINCT do ID do Movimento de Entrada (cabeçalho)
    COUNT(DISTINCT mei.movimento_entrada_id)::integer,
    COUNT(DISTINCT t.produto_id)::integer,
    COALESCE(SUM(t.quantidade_requerida), 0),
    COALESCE(SUM(te.quantidade_executada), 0),
    ROUND(
        COALESCE(SUM(te.quantidade_executada), 0)
        / NULLIF(SUM(t.quantidade_requerida), 0) * 100
    , 2)
FROM tarefa t
LEFT JOIN tarefa_execucao te ON te.tarefa_id = t.id
-- 2. Adiciona o JOIN com a tabela de itens
LEFT JOIN movimento_entrada_item mei ON mei.id = t.id_documento_origem 
WHERE
    t.tipo_tarefa_id = (
        SELECT id
        FROM tipo_tarefa
        WHERE codigo = 'ENTR-ARMZ'
          AND tenant_id = p_tenant_id
        LIMIT 1
    )
    AND t.tenant_id = p_tenant_id
    AND t.empresa_id = p_empresa_id
    AND t.status IN ('CRIADA', 'EM_ANDAMENTO');

END;$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'a03320638c39631c0f084dc7a844d901');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_coletor_armazenagem_destino(uuid,uuid,uuid,uuid,uuid,numeric)', $foto$CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenagem_destino(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid, p_produto_id uuid, p_tarefa_id uuid DEFAULT NULL::uuid, p_quantidade numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_produto     record;
  v_requerida   numeric;
  v_executada   numeric;
  v_restante    numeric;
  v_qtd         numeric;
  v_pickings    jsonb;
  v_nao_mapeados jsonb;
  v_tem_picking boolean;
  v_m_id        uuid;
  v_m_desc      text;
  v_m_cabe      numeric;
  v_m_status    text;
  v_pulmao_sld  numeric;
  v_pulmao_end  integer;
  v_pulmao_disp integer;
  v_tem_pulmao  boolean;
  v_permite_outro boolean;
  v_qtd_sem_dest numeric := 0;
  v_qtd_outro   numeric := 0;
  v_destino     text;
  v_motivo      text;
  v_qtd_picking numeric := 0;
  v_qtd_pulmao  numeric := 0;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);
  IF p_tenant_id IS NULL OR p_empresa_id IS NULL OR p_armazem_id IS NULL OR p_produto_id IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PARAMETRO_OBRIGATORIO',
      'mensagem', 'Informe tenant, empresa, armazém e produto.');
  END IF;

  SELECT p.id, p.sku, p.descricao, COALESCE(p.usa_picking, false) AS usa_picking,
         COALESCE(p.varios_pickings, false) AS varios_pickings, COALESCE(p.fator_caixa, 1) AS fator_caixa
    INTO v_produto
  FROM produto p
  WHERE p.id = p_produto_id AND p.tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'PRODUTO_NAO_ENCONTRADO',
      'mensagem', 'Produto não encontrado.');
  END IF;

  v_permite_outro := v_produto.usa_picking AND v_produto.varios_pickings;

  IF p_tarefa_id IS NOT NULL THEN
    SELECT t.quantidade_requerida,
           COALESCE(t.quantidade_executada, 0),
           GREATEST(t.quantidade_requerida - COALESCE(t.quantidade_executada, 0), 0)
      INTO v_requerida, v_executada, v_restante
    FROM tarefa t
    WHERE t.id = p_tarefa_id AND t.tenant_id = p_tenant_id AND t.produto_id = p_produto_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA',
        'mensagem', 'Tarefa de armazenagem não encontrada para este produto.');
    END IF;
  END IF;

  v_qtd := COALESCE(p_quantidade, v_restante, 0);

  WITH pp AS (
    SELECT DISTINCT ON (pp0.endereco_id) pp0.endereco_id, pp0.est_minimo, pp0.est_maximo, pp0.tipo_picking
    FROM picking_produto pp0
    WHERE pp0.tenant_id  = p_tenant_id
      AND pp0.armazem_id = p_armazem_id
      AND pp0.produto_id = p_produto_id
      AND pp0.ativo      = true
      AND (pp0.empresa_id IS NULL OR pp0.empresa_id = p_empresa_id)
    ORDER BY pp0.endereco_id, (pp0.empresa_id = p_empresa_id) DESC NULLS LAST
  ),
  linhas AS (
    SELECT pp.endereco_id, e.descricao, e.situacao::text AS situacao, e.rua, e.predio, e.nivel, e.apto,
           pp.tipo_picking::text AS tipo_picking,
           s.saldo,
           COALESCE(pp.est_minimo, 0) AS est_minimo,
           NULLIF(pp.est_maximo, 0)   AS est_maximo,
           CASE WHEN COALESCE(pp.est_maximo, 0) > 0 THEN GREATEST(pp.est_maximo - s.saldo, 0) END AS cabe,
           CASE
             WHEN COALESCE(pp.est_maximo, 0) <= 0     THEN 'SEM_LIMITE'
             WHEN s.saldo > pp.est_maximo              THEN 'ACIMA_MAXIMO'
             WHEN s.saldo = pp.est_maximo              THEN 'CHEIO'
             WHEN s.saldo < COALESCE(pp.est_minimo, 0) THEN 'ABAIXO_MINIMO'
             ELSE 'NORMAL'
           END AS status
    FROM pp
    JOIN endereco e ON e.id = pp.endereco_id AND e.tenant_id = p_tenant_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(eg.quantidade_disponivel), 0) AS saldo
      FROM estoque_geral eg
      WHERE eg.tenant_id   = p_tenant_id
        AND eg.empresa_id  = p_empresa_id
        AND eg.produto_id  = p_produto_id
        AND eg.endereco_id = pp.endereco_id
    ) s
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'endereco_id', endereco_id, 'endereco', descricao, 'situacao', situacao,
           'saldo', saldo, 'est_minimo', est_minimo, 'est_maximo', est_maximo,
           'cabe', cabe, 'status', status, 'mapeado', true, 'tipo_picking', tipo_picking)
         ORDER BY rua, predio, nivel, apto), '[]'::jsonb)
    INTO v_pickings
  FROM linhas;

  v_tem_picking := jsonb_array_length(v_pickings) > 0;

  SELECT x.endereco_id, x.endereco, x.cabe, x.status
    INTO v_m_id, v_m_desc, v_m_cabe, v_m_status
  FROM jsonb_to_recordset(v_pickings)
       AS x(endereco_id uuid, endereco text, situacao text, cabe numeric, status text)
  WHERE x.situacao IN ('LIVRE', 'OCUPADO')
  ORDER BY (x.cabe IS NULL) DESC, x.cabe DESC NULLS LAST
  LIMIT 1;

  IF v_permite_outro THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'endereco_id', n.endereco_id, 'endereco', n.descricao, 'situacao', n.situacao,
             'saldo', n.saldo, 'est_minimo', NULL, 'est_maximo', NULL,
             'cabe', NULL, 'status', 'NAO_MAPEADO', 'mapeado', false, 'tipo_picking', NULL)
           ORDER BY n.rua, n.predio, n.nivel, n.apto), '[]'::jsonb)
      INTO v_nao_mapeados
    FROM (
      SELECT e.id AS endereco_id, e.descricao, e.situacao::text AS situacao, e.rua, e.predio, e.nivel, e.apto,
             SUM(eg.quantidade_disponivel) AS saldo
      FROM estoque_geral eg
      JOIN endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id
      WHERE eg.tenant_id    = p_tenant_id
        AND eg.empresa_id   = p_empresa_id
        AND eg.produto_id   = p_produto_id
        AND e.armazem_id    = p_armazem_id
        AND e.tipo_endereco = 'PICKING'
        AND e.ativo         = true
        AND NOT EXISTS (
          SELECT 1 FROM picking_produto pp
          WHERE pp.tenant_id   = p_tenant_id
            AND pp.produto_id  = p_produto_id
            AND pp.endereco_id = e.id
            AND pp.ativo       = true)
        AND NOT EXISTS (
          SELECT 1 FROM armazem_config ac
          WHERE ac.tenant_id = p_tenant_id
            AND ac.endereco_cancelamento_id = e.id)
      GROUP BY e.id, e.descricao, e.situacao, e.rua, e.predio, e.nivel, e.apto
      HAVING SUM(eg.quantidade_disponivel) > 0
      ORDER BY e.rua, e.predio, e.nivel, e.apto
      LIMIT 10
    ) n;
    v_pickings := v_pickings || v_nao_mapeados;
  END IF;

  SELECT COALESCE(SUM(eg.quantidade_disponivel), 0),
         COUNT(DISTINCT eg.endereco_id) FILTER (WHERE eg.quantidade_disponivel > 0)
    INTO v_pulmao_sld, v_pulmao_end
  FROM estoque_geral eg
  JOIN endereco e ON e.id = eg.endereco_id AND e.tenant_id = p_tenant_id
  WHERE eg.tenant_id    = p_tenant_id
    AND eg.empresa_id   = p_empresa_id
    AND eg.produto_id   = p_produto_id
    AND e.armazem_id    = p_armazem_id
    AND e.tipo_endereco = 'PULMAO';

  SELECT COUNT(*) INTO v_pulmao_disp
  FROM endereco e
  JOIN setor s ON s.id = e.setor_id AND s.tenant_id = p_tenant_id
  WHERE e.tenant_id     = p_tenant_id
    AND e.armazem_id    = p_armazem_id
    AND e.tipo_endereco = 'PULMAO'
    AND e.ativo         = true
    AND e.situacao IN ('LIVRE', 'OCUPADO')
    AND s.tipo          = 'PULMAO';
  v_tem_pulmao := v_pulmao_disp > 0;

  IF NOT v_produto.usa_picking THEN
    IF v_tem_pulmao THEN
      v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
      v_motivo  := 'Produto não usa picking.';
    ELSE
      v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
      v_motivo  := 'Produto não usa picking e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
    END IF;
  ELSIF v_m_id IS NULL THEN
    IF v_tem_picking THEN
      IF v_tem_pulmao THEN
        v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
        v_motivo  := 'Picking do produto bloqueado.';
      ELSIF v_permite_outro THEN
        v_destino := 'OUTRO_PICKING';  v_qtd_outro := v_qtd;
        v_motivo  := 'Picking do produto bloqueado. Este produto aceita vários pickings: bipe outro endereço de picking.';
      ELSE
        v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
        v_motivo  := 'Picking do produto bloqueado e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
      END IF;
    ELSE
      v_destino := 'SEM_PICKING';
      IF v_tem_pulmao THEN
        v_qtd_pulmao := v_qtd;
        v_motivo  := 'Produto sem picking cadastrado.';
      ELSE
        v_motivo  := 'Produto sem picking cadastrado. Bipe um endereço de picking para cadastrá-lo.';
      END IF;
    END IF;
  ELSIF v_m_cabe IS NULL OR v_m_cabe >= v_qtd THEN
    v_destino := 'PICKING';  v_qtd_picking := v_qtd;
    v_motivo  := CASE WHEN v_m_cabe IS NULL
                   THEN 'Picking sem máximo configurado.'
                   ELSE 'Cabe tudo no picking.' END;
  ELSIF v_m_cabe > 0 THEN
    v_qtd_picking := v_m_cabe;
    IF v_tem_pulmao THEN
      v_destino := 'DIVIDIR';
      v_qtd_pulmao := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte. O restante vai para o pulmão.';
    ELSIF v_permite_outro THEN
      v_destino := 'PICKING';
      v_qtd_outro := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte. O restante vai para outro endereço de picking deste produto.';
    ELSE
      v_destino := 'PICKING';
      v_qtd_sem_dest := v_qtd - v_m_cabe;
      v_motivo  := 'Picking tem espaço só para parte e o armazém não tem pulmão. Registre uma ocorrência para o restante.';
    END IF;
  ELSE
    IF v_tem_pulmao THEN
      v_destino := 'PULMAO';  v_qtd_pulmao := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo.' ELSE 'Picking cheio.' END;
    ELSIF v_permite_outro THEN
      v_destino := 'OUTRO_PICKING';  v_qtd_outro := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo' ELSE 'Picking cheio' END
                   || '. Este produto aceita vários pickings: bipe outro endereço de picking.';
    ELSE
      v_destino := 'SEM_DESTINO';  v_qtd_sem_dest := v_qtd;
      v_motivo  := CASE v_m_status WHEN 'ACIMA_MAXIMO' THEN 'Picking acima do máximo' ELSE 'Picking cheio' END
                   || ' e o armazém não tem endereço de pulmão. Registre uma ocorrência.';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'sucesso', true,
    'produto', jsonb_build_object(
      'produto_id', v_produto.id, 'sku', v_produto.sku, 'descricao', v_produto.descricao,
      'usa_picking', v_produto.usa_picking, 'varios_pickings', v_produto.varios_pickings,
      'permite_outro_picking', v_permite_outro,
      'fator_caixa', v_produto.fator_caixa),
    'tarefa', CASE WHEN p_tarefa_id IS NULL THEN NULL ELSE jsonb_build_object(
      'tarefa_id', p_tarefa_id, 'requerida', v_requerida,
      'executada', v_executada, 'restante', v_restante) END,
    'quantidade', v_qtd,
    'pickings', v_pickings,
    'pulmao', jsonb_build_object('saldo', v_pulmao_sld, 'enderecos', v_pulmao_end,
                                 'habilitado', v_tem_pulmao, 'enderecos_disponiveis', v_pulmao_disp),
    'recomendacao', jsonb_build_object(
      'destino', v_destino,
      'endereco_id', CASE WHEN v_destino IN ('PICKING', 'DIVIDIR') THEN v_m_id END,
      'endereco', CASE WHEN v_destino IN ('PICKING', 'DIVIDIR') THEN v_m_desc END,
      'quantidade_picking', v_qtd_picking,
      'quantidade_pulmao', v_qtd_pulmao,
      'quantidade_sem_destino', v_qtd_sem_dest,
      'quantidade_outro_picking', v_qtd_outro,
      'motivo', v_motivo)
  );
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'b877303ed9bb2057bbef5e5c47c01b4e');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_coletor_armazenagem_listar_movimentos(uuid,uuid,uuid)', $foto$CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenagem_listar_movimentos(p_tenant_id uuid, p_empresa_id uuid, p_armazem_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(movimento_entrada_id uuid, numero_movimento numeric, status_movimento text, created_at timestamp with time zone, box_descricao text, total_itens integer, itens_armazenados integer, itens_pendentes integer, qtd_total_requerida numeric, qtd_total_executada numeric, percentual_concluido numeric, parceiro_nome text, tipo_entrada_id uuid, tipo_entrada text, prioridade text, devolucao boolean, crossdocking boolean, parceiro text, parceiro_busca text, notas text, qtd_documentos integer, placa_veiculo text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tipo_armz uuid;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id obrigatório';
  END IF;

  PERFORM public.assert_tenant_access(p_tenant_id);

  SELECT tt.id
    INTO v_tipo_armz
    FROM public.tipo_tarefa tt
   WHERE tt.tenant_id = p_tenant_id
     AND tt.codigo = 'ENTR-ARMZ'
   LIMIT 1;

  IF v_tipo_armz IS NULL THEN
    RETURN;   -- tenant sem tipo de tarefa de armazenagem: lista vazia
  END IF;

  RETURN QUERY
  SELECT
    me.id,
    me.numero_movimento::numeric,
    me.status::text,
    me.created_at::timestamptz,
    b.descricao::text,
    tp.total_itens,
    tp.itens_armz,
    tp.itens_pend,
    tp.qtd_req,
    tp.qtd_exec,
    ROUND(tp.qtd_exec / NULLIF(tp.qtd_req, 0) * 100, 1),
    docs.parceiro::text,
    me.tipo_entrada_id,
    te.descricao::text,
    COALESCE(te.prioridade::text, 'NORMAL'),
    COALESCE(te.devolucao, false),
    COALESCE(me.crossdocking, false),
    docs.parceiro::text,
    docs.parceiro_busca::text,
    docs.notas::text,
    COALESCE(docs.qtd_documentos, 0),
    me.placa_veiculo::text
  FROM public.movimento_entrada me
  LEFT JOIN public.box b
         ON b.id = me.box_id
        AND b.tenant_id = me.tenant_id
  LEFT JOIN public.tipo_entrada te
         ON te.id = me.tipo_entrada_id
        AND te.tenant_id = me.tenant_id
  -- Tarefas de armazenagem: 1 linha agregada por movimento
  CROSS JOIN LATERAL (
    SELECT
      count(t.id) FILTER (WHERE t.status <> 'CANCELADA')::int                                   AS total_itens,
      count(t.id) FILTER (WHERE t.status IN ('CONCLUIDA', 'AUDITADA'))::int                     AS itens_armz,
      count(t.id) FILTER (WHERE t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA'))::int AS itens_pend,
      COALESCE(sum(t.quantidade_requerida) FILTER (WHERE t.status <> 'CANCELADA'), 0)::numeric  AS qtd_req,
      COALESCE(sum(t.quantidade_executada) FILTER (WHERE t.status <> 'CANCELADA'), 0)::numeric  AS qtd_exec
    FROM public.movimento_entrada_item mei
    JOIN public.tarefa t
      ON t.id_documento_origem = mei.id
     AND t.tipo_tarefa_id = v_tipo_armz
     AND t.tenant_id = me.tenant_id
    WHERE mei.movimento_entrada_id = me.id
  ) tp
  -- Documentos / parceiros / notas: 1 linha agregada por movimento
  LEFT JOIN LATERAL (
    SELECT
      string_agg(DISTINCT COALESCE(NULLIF(trim(p.nome_fantasia), ''), p.razaosocial), ' / ')       AS parceiro,
      lower(string_agg(DISTINCT concat_ws(' ', p.razaosocial, p.nome_fantasia), ' | '))           AS parceiro_busca,
      string_agg(DISTINCT de.numero_nota::text, ', ')                                              AS notas,
      count(DISTINCT de.id)::int                                                                   AS qtd_documentos
    FROM public.movimento_entrada_documento med
    JOIN public.documento_entrada de
      ON de.id = med.documento_entrada_id
     AND de.tenant_id = me.tenant_id
     AND de.status <> 9
     AND de.excluido_em IS NULL
    LEFT JOIN public.parceiro p
      ON p.id = de.parceiro_id
    WHERE med.movimento_entrada_id = me.id
  ) docs ON true
  WHERE me.tenant_id  = p_tenant_id
    AND me.empresa_id = p_empresa_id
    AND me.status IN ('LIB_ARMAZENAGEM', 'ARMAZENAGEM_PARCIAL', 'LIBERADO', 'EM_CONFERENCIA', 'DIVERGENCIA', 'CONFERIDO')
    AND (p_armazem_id IS NULL OR me.armazem_id = p_armazem_id)
    AND tp.itens_pend > 0
  ORDER BY
    COALESCE(te.prioridade, 'NORMAL'::enum_prioridade_onda),   -- URGENTE > ALTA > NORMAL > BAIXA
    me.created_at;                                              -- mais antigo primeiro (como hoje)
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'e87a5539d9f619d13ab56e2267677853');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_coletor_armazenar_hu(uuid,uuid,enum_tipo_picking,numeric,numeric)', $foto$CREATE OR REPLACE FUNCTION public.rpc_coletor_armazenar_hu(p_hu_id uuid, p_endereco_destino_id uuid, p_picking_tipo enum_tipo_picking DEFAULT NULL::enum_tipo_picking, p_picking_est_minimo numeric DEFAULT NULL::numeric, p_picking_est_maximo numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_hu record; v_end record; v_i record; v_r jsonb;
        v_n int := 0; v_picking boolean; v_hu_estoque uuid; v_novo text; v_itens jsonb := '[]'::jsonb;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;

  SELECT h.* INTO v_hu FROM public.hu h WHERE h.id = p_hu_id AND h.tenant_id = v_tenant AND h.id <> public.hu_padrao() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada.'); END IF;
  IF v_hu.status NOT IN ('ABERTA', 'FECHADA') THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_JA_ARMAZENADA',
      'mensagem', format('A HU %s já está %s.', v_hu.codigo_hu, lower(v_hu.status::text)));
  END IF;

  SELECT e.id, e.descricao, e.tipo_endereco, e.armazem_id INTO v_end
    FROM public.endereco e WHERE e.id = p_endereco_destino_id AND e.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço destino não encontrado.');
  END IF;
  IF v_hu.armazem_id IS NOT NULL AND v_end.armazem_id IS DISTINCT FROM v_hu.armazem_id THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_OUTRO_ARMAZEM',
      'mensagem', format('O endereço %s é de outro armazém.', v_end.descricao));
  END IF;
  v_picking := v_end.tipo_endereco = 'PICKING';
  v_hu_estoque := CASE WHEN v_picking THEN public.hu_padrao() ELSE v_hu.id END;

  IF NOT EXISTS (SELECT 1 FROM public.hu_item WHERE hu_id = v_hu.id) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_VAZIA', 'mensagem', 'A HU está vazia.');
  END IF;
  IF EXISTS (SELECT 1 FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) i
              WHERE i.tarefa_armz_id IS NULL OR i.armz_restante < i.quantidade) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'HU_ITEM_NAO_LIBERADO',
      'mensagem', 'Há item da HU ainda não liberado para armazenagem. Finalize a conferência e libere a armazenagem.');
  END IF;

  IF v_hu.status = 'ABERTA' THEN
    UPDATE public.hu SET status = 'FECHADA', fechada_em = now(), updated_by = v_usuario WHERE id = v_hu.id;
    PERFORM public._fn_hu_evento(v_tenant, v_hu.id, 'FECHADA', 'ABERTA', 'FECHADA', v_usuario, 'Fechada na armazenagem');
  END IF;

  PERFORM set_config('logitrack.hu_armazenando', v_hu.id::text, true);
  FOR v_i IN SELECT * FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) LOOP
    v_r := public.finalizar_armazenagem(v_tenant, v_i.tarefa_armz_id, v_i.movimento_entrada_id, v_usuario,
             v_i.quantidade, p_endereco_destino_id, v_i.lote, v_i.validade, v_i.fabricacao, v_hu_estoque,
             p_picking_tipo, p_picking_est_minimo, p_picking_est_maximo);
    IF NOT COALESCE((v_r->>'sucesso')::boolean, false) THEN
      PERFORM set_config('logitrack.hu_armazenando', '', true);
      RAISE EXCEPTION '%', json_build_object('codigo', COALESCE(v_r->>'codigo', 'ERRO'),
        'mensagem', format('%s: %s', v_i.sku, COALESCE(v_r->>'mensagem', 'não foi possível armazenar.')),
        'dados', v_r->'dados')::text USING ERRCODE = 'P0001';
    END IF;
    v_n := v_n + 1;
    v_itens := v_itens || jsonb_build_object('sku', v_i.sku, 'quantidade', v_i.quantidade, 'lote', v_i.lote);
  END LOOP;
  PERFORM set_config('logitrack.hu_armazenando', '', true);

  v_novo := CASE WHEN v_picking THEN 'DESMONTADA' ELSE 'ARMAZENADA' END;
  UPDATE public.hu SET status = v_novo::enum_status_hu, endereco_id = p_endereco_destino_id,
         armazem_id = COALESCE(armazem_id, v_end.armazem_id), updated_by = v_usuario,
         encerrada_em = CASE WHEN v_picking THEN now() ELSE encerrada_em END
   WHERE id = v_hu.id;
  PERFORM public._fn_hu_evento(v_tenant, v_hu.id, v_novo, 'FECHADA', v_novo, v_usuario,
    CASE WHEN v_picking THEN 'Armazenada em picking: o estoque fica sem HU' END,
    jsonb_build_object('endereco_id', p_endereco_destino_id, 'endereco', v_end.descricao, 'itens', v_itens));

  RETURN jsonb_build_object('sucesso', true, 'status', v_novo, 'endereco', v_end.descricao, 'itens', v_n,
    'resultado', v_r->>'resultado',
    'mensagem', CASE WHEN v_picking
      THEN format('HU %s armazenada no picking %s (%s item(ns)); a HU foi desmontada.', v_hu.codigo_hu, v_end.descricao, v_n)
      ELSE format('HU %s armazenada em %s (%s item(ns)).', v_hu.codigo_hu, v_end.descricao, v_n) END);
END $function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'b5ddda6dcf9b2d98b2ab46a36cc7f2b0');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_coletor_hu_armazenagem(text)', $foto$CREATE OR REPLACE FUNCTION public.rpc_coletor_hu_armazenagem(p_codigo_hu text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_hu record; v_itens jsonb; v_pend int; v_end text;
BEGIN
  v_ctx := public._fn_hu_contexto(ARRAY['coletor.armazenagem:EXECUTE','coletor.armazenagem:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  SELECT h.* INTO v_hu FROM public.hu h
   WHERE h.tenant_id = v_tenant AND h.codigo_hu = public._fn_hu_normalizar_codigo(p_codigo_hu) AND h.id <> public.hu_padrao();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'NAO_ENCONTRADO', 'mensagem', 'HU não encontrada: ' || p_codigo_hu);
  END IF;
  SELECT e.descricao INTO v_end FROM public.endereco e WHERE e.id = v_hu.endereco_id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('hu_item_id', i.hu_item_id, 'produto_id', i.produto_id, 'sku', i.sku,
           'descricao', i.descricao, 'quantidade', i.quantidade, 'lote', i.lote, 'validade', i.validade,
           'liberado', i.tarefa_armz_id IS NOT NULL AND i.armz_restante >= i.quantidade)), '[]'::jsonb),
         count(*) FILTER (WHERE i.tarefa_armz_id IS NULL OR i.armz_restante < i.quantidade)
    INTO v_itens, v_pend
  FROM public._fn_hu_itens_armazenagem(v_tenant, v_hu.id) i;

  RETURN jsonb_build_object('sucesso', true,
    'hu', jsonb_build_object('hu_id', v_hu.id, 'codigo_hu', v_hu.codigo_hu, 'tipo_hu', v_hu.tipo_hu,
                             'tamanho', v_hu.tamanho, 'status', v_hu.status, 'endereco', v_end),
    'itens', v_itens,
    'pode_armazenar', v_hu.status IN ('ABERTA','FECHADA') AND jsonb_array_length(v_itens) > 0 AND v_pend = 0,
    'motivo', CASE
      WHEN v_hu.status NOT IN ('ABERTA','FECHADA') THEN format('A HU já está %s%s.', lower(v_hu.status::text),
             CASE WHEN v_end IS NOT NULL THEN ' em ' || v_end ELSE '' END)
      WHEN jsonb_array_length(v_itens) = 0 THEN 'A HU está vazia.'
      WHEN v_pend > 0 THEN format('%s item(ns) da HU ainda não foram liberados para armazenagem.', v_pend)
    END);
END $function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '5010ac93981007abdbd51e37d366e5e9');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_separacao_solicitar_abastecimento(uuid,uuid,uuid,text,uuid)', $foto$CREATE OR REPLACE FUNCTION public.rpc_separacao_solicitar_abastecimento(p_tenant_id uuid, p_tarefa_id uuid, p_motivo_ocorrencia_id uuid, p_observacao text DEFAULT NULL::text, p_usuario_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
-- Fase 1.1: substitui o INSERT direto em tarefa_evento_execucao do SeparacaoOcorrenciasPage.
DECLARE v_usuario uuid; v_produto uuid;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id);
  v_usuario := public._fn_usuario_chamador(p_tenant_id, p_usuario_id);
  SELECT t.produto_id INTO v_produto FROM tarefa t WHERE t.id = p_tarefa_id AND t.tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'TAREFA_NAO_ENCONTRADA', 'mensagem', 'Tarefa não encontrada.');
  END IF;

  INSERT INTO tarefa_evento_execucao (tenant_id, tarefa_id, tipo_evento, timestamp_evento, carga_util, created_by)
  VALUES (p_tenant_id, p_tarefa_id, 'SOLICITAR_ABASTECIMENTO', now(),
          jsonb_build_object('motivo_ocorrencia_id', p_motivo_ocorrencia_id, 'produto_id', v_produto,
                             'usuario_id', v_usuario, 'observacao', NULLIF(btrim(p_observacao), '')),
          v_usuario);

  RETURN jsonb_build_object('sucesso', true, 'codigo', 'ABASTECIMENTO_SOLICITADO',
    'mensagem', 'Solicitação de abastecimento registrada.');
END $function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], 'c346bb6d8af4108a77a356e51cb93412');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('rpc_validar_endereco_picking(uuid,uuid,uuid,uuid,text,date,numeric)', $foto$CREATE OR REPLACE FUNCTION public.rpc_validar_endereco_picking(p_tenant_id uuid, p_armazem_id uuid, p_produto_id uuid, p_endereco_id uuid, p_lote text DEFAULT NULL::text, p_validade date DEFAULT NULL::date, p_quantidade numeric DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_regra           RECORD;
  v_endereco        RECORD;
  v_produto         RECORD;
  v_saldo           RECORD;
  v_picking_outro   RECORD;
  v_erros           jsonb := '[]'::jsonb;
  v_valido          boolean := true;
BEGIN
  PERFORM public.assert_tenant_access(p_tenant_id); -- seguranca 2026-10-12 L2
  IF p_tenant_id IS NULL OR p_armazem_id IS NULL OR p_produto_id IS NULL OR p_endereco_id IS NULL THEN
    RETURN jsonb_build_object(
      'valido', false,
      'erros', '["Parâmetros obrigatórios não informados (tenant_id, armazem_id, produto_id, endereco_id)"]'::jsonb
    );
  END IF;

  SELECT
    p.tipo_controle::text AS tipo_controle,
    p.usa_picking,
    p.sku,
    p.descricao
  INTO v_produto
  FROM public.produto p
  WHERE p.id = p_produto_id AND p.tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valido', false, 'erros', '["Produto não encontrado"]'::jsonb);
  END IF;

  SELECT
    e.tipo_endereco::text,
    e.situacao::text,
    e.ativo,
    e.descricao,
    e.capacidade_unidades
  INTO v_endereco
  FROM public.endereco e
  WHERE e.id = p_endereco_id AND e.tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valido', false, 'erros', '["Endereço não encontrado"]'::jsonb);
  END IF;

  SELECT *
  INTO v_regra
  FROM public.regra_armazenagem ra
  WHERE ra.tenant_id = p_tenant_id AND ra.armazem_id = p_armazem_id AND ra.ativo = true;

  IF NOT FOUND THEN
    v_regra.permite_mistura_sku      := false;
    v_regra.permite_mistura_lote     := false;
    v_regra.permite_mistura_validade := false;
    v_regra.tolerancia_validade_dias := 0;
  END IF;

  SELECT
    COALESCE(SUM(eg.quantidade_total), 0) AS saldo_total,
    COUNT(DISTINCT eg.produto_id) FILTER (WHERE eg.quantidade_total > 0) AS qtd_skus,
    BOOL_OR(eg.produto_id != p_produto_id AND eg.quantidade_total > 0) AS tem_outro_sku,
    COUNT(DISTINCT eg.lote) FILTER (WHERE eg.lote IS NOT NULL AND eg.lote != '' AND eg.quantidade_total > 0) AS qtd_lotes,
    MIN(eg.data_validade) FILTER (WHERE eg.data_validade IS NOT NULL AND eg.data_validade != '1900-01-01' AND eg.quantidade_total > 0) AS menor_validade
  INTO v_saldo
  FROM public.estoque_geral eg
  WHERE eg.tenant_id = p_tenant_id AND eg.endereco_id = p_endereco_id;

  -- V1: Tipo do endereço
  IF v_endereco.tipo_endereco != 'PICKING' THEN
    v_valido := false;
    v_erros := v_erros || '"Este endereço não é do tipo PICKING"'::jsonb;
  END IF;

  -- V2: Endereço ativo
  IF NOT v_endereco.ativo THEN
    v_valido := false;
    v_erros := v_erros || '"Endereço inativo"'::jsonb;
  END IF;

  -- V3: Endereço bloqueado
  IF v_endereco.situacao IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN
    v_valido := false;
    v_erros := v_erros || to_jsonb('Endereço bloqueado (situação: ' || v_endereco.situacao || ')');
  END IF;

  -- V4: Mistura de SKU (baseado em estoque real)
  IF NOT v_regra.permite_mistura_sku AND COALESCE(v_saldo.tem_outro_sku, false) THEN
    v_valido := false;
    v_erros := v_erros || '"Este endereço não permite mistura de produtos diferentes (outro SKU já presente)"'::jsonb;
  END IF;

  -- V5: Mistura de lote (incluindo SERIE)
  IF v_produto.tipo_controle IN ('LOTE', 'VALIDADE', 'SERIE')
    AND NOT v_regra.permite_mistura_lote
    AND p_lote IS NOT NULL
    AND COALESCE(v_saldo.qtd_lotes, 0) > 0
    AND COALESCE(v_saldo.saldo_total, 0) > 0
  THEN
    IF EXISTS (
      SELECT 1 FROM public.estoque_geral eg
      WHERE eg.tenant_id = p_tenant_id
        AND eg.endereco_id = p_endereco_id
        AND eg.produto_id = p_produto_id
        AND eg.lote != p_lote
        AND eg.lote IS NOT NULL AND eg.lote != ''
        AND eg.quantidade_total > 0
    ) THEN
      v_valido := false;
      v_erros := v_erros || '"Este endereço não permite mistura de lotes diferentes do mesmo produto"'::jsonb;
    END IF;
  END IF;

  -- V6: Mistura de validade
  IF v_produto.tipo_controle = 'VALIDADE'
    AND NOT v_regra.permite_mistura_validade
    AND p_validade IS NOT NULL
    AND v_saldo.menor_validade IS NOT NULL
    AND COALESCE(v_saldo.saldo_total, 0) > 0
  THEN
    IF v_regra.tolerancia_validade_dias > 0 THEN
      IF ABS(p_validade - v_saldo.menor_validade) > v_regra.tolerancia_validade_dias THEN
        v_valido := false;
        v_erros := v_erros || to_jsonb(
          'Diferença de validade (' || ABS(p_validade - v_saldo.menor_validade) ||
          ' dias) excede a tolerância configurada (' || v_regra.tolerancia_validade_dias || ' dias)'
        );
      END IF;
    ELSE
      IF p_validade != v_saldo.menor_validade THEN
        v_valido := false;
        v_erros := v_erros || '"Endereço não permite validades diferentes (tolerância = 0 dias)"'::jsonb;
      END IF;
    END IF;
  END IF;

  -- V7 (CORRIGIDO): Endereço mapeado para outro produto
  -- Agora respeita permite_mistura_sku do armazém.
  -- Se mistura é permitida → o mapeamento de outro produto NÃO bloqueia.
  -- Se mistura NÃO é permitida → bloqueia se há outro produto mapeado neste endereço.
  IF NOT v_regra.permite_mistura_sku THEN
    SELECT pp.produto_id, pr.sku, pr.descricao
    INTO v_picking_outro
    FROM public.picking_produto pp
    INNER JOIN public.produto pr ON pr.id = pp.produto_id
    WHERE pp.tenant_id   = p_tenant_id
      AND pp.armazem_id  = p_armazem_id
      AND pp.endereco_id = p_endereco_id
      AND pp.produto_id  != p_produto_id
      AND pp.ativo       = true
    LIMIT 1;

    IF FOUND THEN
      v_valido := false;
      v_erros := v_erros || to_jsonb(
        'Endereço mapeado para o produto ' || v_picking_outro.sku || ' - ' || v_picking_outro.descricao ||
        '. Mistura de SKU não permitida neste armazém.'
      );
    END IF;
  END IF;

  -- V8: Capacidade do endereço
  IF v_endereco.capacidade_unidades IS NOT NULL THEN
    IF (COALESCE(v_saldo.saldo_total, 0) + p_quantidade) > v_endereco.capacidade_unidades THEN
      v_valido := false;
      v_erros := v_erros || to_jsonb(
        'Capacidade insuficiente (disponível: ' ||
        (v_endereco.capacidade_unidades - COALESCE(v_saldo.saldo_total, 0))::text ||
        ', necessário: ' || p_quantidade::text || ')'
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'valido', v_valido,
    'erros', v_erros,
    'endereco', jsonb_build_object(
      'descricao', v_endereco.descricao,
      'tipo_endereco', v_endereco.tipo_endereco,
      'situacao', v_endereco.situacao,
      'saldo_atual', COALESCE(v_saldo.saldo_total, 0),
      'capacidade', v_endereco.capacidade_unidades
    )
  );
END;
$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '54ea83ae2d13ba9903276643e4009640');
INSERT INTO deploy_estoque_operacao.funcao (assinatura, definicao, executam, hash) VALUES ('trg_tarefa_execucao_estoque()', $foto$CREATE OR REPLACE FUNCTION public.trg_tarefa_execucao_estoque()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$BEGIN

    IF NEW.status = 'CONCLUIDA'
       AND (
            TG_OP = 'INSERT'
            OR OLD.status IS DISTINCT FROM 'CONCLUIDA'
       )
    THEN
        PERFORM public.processar_movimento_estoque(NEW.id);
    END IF;

    RETURN NEW;
END;$function$
$foto$, ARRAY['postgres', 'authenticated', 'service_role']::text[], '025643e1b599ad0a5485a0888d080aa0');
