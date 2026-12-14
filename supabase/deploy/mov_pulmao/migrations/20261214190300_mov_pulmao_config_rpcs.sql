-- Movimentos verticais · parte 3: configurações do armazém por etapa (F0b).
-- Faixas e tempos do LMS ficam em Produtividade (LMS) › Configurações (fora deste catálogo).
-- A tela só desenha o que vem de rpc_armazem_config_obter (etapas → cartões → campos, com "Vale em") e grava por
-- rpc_armazem_config_salvar (atômico, com histórico). Nada é gravado direto nas tabelas pelo navegador.

-- ───────────── Contexto (usuário do JWT + permissão) ─────────────
CREATE OR REPLACE FUNCTION public._fn_mov_contexto(p_permissoes text[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid := public.get_current_tenant(); v_usuario uuid; v_par text;
BEGIN
  IF v_tenant IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_SESSAO', 'mensagem', 'Sessão sem empresa válida. Entre novamente.');
  END IF;
  SELECT u.id INTO v_usuario FROM public.usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = v_tenant AND u.ativo LIMIT 1;
  IF v_usuario IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_SESSAO', 'mensagem', 'Usuário não encontrado nesta empresa. Entre novamente.');
  END IF;
  IF p_permissoes IS NOT NULL THEN
    FOREACH v_par IN ARRAY p_permissoes LOOP
      IF public.fn_usuario_tem_permissao(v_usuario, split_part(v_par, ':', 1), split_part(v_par, ':', 2)) THEN
        RETURN jsonb_build_object('sucesso', true, 'tenant_id', v_tenant, 'usuario_id', v_usuario);
      END IF;
    END LOOP;
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'SEM_PERMISSAO',
      'mensagem', 'Seu perfil não tem permissão para esta ação. Peça ao administrador em Perfis de Acesso.');
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'tenant_id', v_tenant, 'usuario_id', v_usuario);
END $function$;
REVOKE ALL ON FUNCTION public._fn_mov_contexto(text[]) FROM PUBLIC, anon, authenticated;

-- ───────────── Catálogo: etapas → cartões → campos ─────────────
-- chave: cfg.<coluna de armazem_config> ou regra.<PICKING|PULMAO|HU>.<coluna de regra_armazenagem>
CREATE OR REPLACE FUNCTION public._fn_armazem_config_catalogo()
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $function$
SELECT $json$[
 {"codigo":"AREAS_STAGING","titulo":"Áreas de staging","descricao":"Endereços de passagem: o produto fica neles até seguir para o destino final. Cada finalidade usa um endereço próprio, que não recebe movimentação de pulmão.","cartoes":[{"codigo":"STAGING_ABAST","titulo":"Abastecimento","descricao":"Onde a HU espera entre a descida do pulmão e o picking. Usado nos modos Via staging e Misto.","vale_em":["Tarefas de abastecimento","Destino recusado no pulmão e no picking"],"campos":[{"chave":"cfg.endereco_staging_id","rotulo":"Endereço de staging do abastecimento","tipo":"endereco","padrao":null},{"chave":"cfg.abast_prazo_staging_min","rotulo":"Prazo no staging","tipo":"inteiro","min":1,"max":1440,"unidade":"min","padrao":60}]},{"codigo":"STAGING_CANCELAMENTO","titulo":"Cancelamento","descricao":"Recebe o que volta da separação cancelada até ser armazenado de novo.","vale_em":["Armazenar cancelamentos","Transferência (bloqueio da origem)","Destino recusado no pulmão e no picking"],"campos":[{"chave":"cfg.endereco_cancelamento_id","rotulo":"Endereço de cancelamento","tipo":"endereco","padrao":null},{"chave":"cfg.gerar_tarefa_retirada","rotulo":"Gerar tarefas de armazenagem do cancelamento","tipo":"booleano","padrao":false},{"chave":"cfg.prazo_endereco_cancelamento_horas","rotulo":"Prazo ideal no cancelamento","tipo":"inteiro","min":1,"max":168,"unidade":"h","padrao":2}]},{"codigo":"STAGING_AVARIA","titulo":"Avaria","descricao":"Recebe o produto avariado registrado nas ocorrências.","vale_em":["Ocorrências operacionais","Destino recusado no pulmão e no picking"],"campos":[{"chave":"cfg.endereco_avaria_id","rotulo":"Endereço de avaria","tipo":"endereco","padrao":null}]},{"codigo":"STAGING_QUARENTENA","titulo":"Quarentena","descricao":"Recebe o produto retido para análise.","vale_em":["Ocorrências operacionais","Destino recusado no pulmão e no picking"],"campos":[{"chave":"cfg.endereco_quarentena_id","rotulo":"Endereço de quarentena","tipo":"endereco","padrao":null}]}]},
 {"codigo":"RECEBIMENTO","titulo":"Recebimento e armazenagem","descricao":"Para onde vai a entrada com armazenagem automática.","cartoes":[{"codigo":"ARMZ_AUTOMATICA","titulo":"Armazenagem automática","vale_em":["Armazenagem de entrada"],"campos":[{"chave":"cfg.endereco_armazenagem_automatica_id","rotulo":"Endereço de armazenagem automática","tipo":"endereco","padrao":null}]}]},
 {"codigo":"PULMAO","titulo":"Pulmão","descricao":"Endereços de pulmão e as HUs guardadas neles.","cartoes":[{"codigo":"CONTROLE_HU","titulo":"Controle de HU","vale_em":["Armazenagem de entrada para pulmão","Tirar parte","Subir para o pulmão"],"campos":[{"chave":"cfg.pulmao_controle_hu","rotulo":"Pulmão exige HU","tipo":"opcao","padrao":"OPCIONAL","opcoes":[{"valor":"OPCIONAL","rotulo":"Opcional"},{"valor":"OBRIGATORIO","rotulo":"Obrigatório"}],"ajuda":"Opcional: a armazenagem de entrada pode deixar saldo sem HU no pulmão. Tirar parte e Subir sempre pedem HU."},{"chave":"cfg.pulmao_solto_ocupa_posicao","rotulo":"Saldo solto ocupa uma posição","tipo":"booleano","padrao":true}]},{"codigo":"MISTURA_ENDERECO","titulo":"Mistura no endereço","descricao":"Vale para endereços com mais de uma posição.","vale_em":["Armazenar HU","Mover HU","Tirar parte","Subir para o pulmão","Devolver HU do abastecimento","Consolidação planejada"],"campos":[{"chave":"regra.PULMAO.permite_mistura_sku","rotulo":"Permitir produtos diferentes","tipo":"booleano","padrao":true},{"chave":"regra.PULMAO.permite_mistura_lote","rotulo":"Permitir lotes diferentes do mesmo produto","tipo":"booleano","padrao":true},{"chave":"regra.PULMAO.permite_mistura_validade","rotulo":"Permitir validades diferentes do mesmo produto","tipo":"booleano","padrao":true},{"chave":"regra.PULMAO.tolerancia_validade_dias","rotulo":"Tolerância de validade","tipo":"inteiro","min":0,"max":365,"unidade":"dias","padrao":0}]},{"codigo":"MISTURA_HU","titulo":"Mistura dentro da HU","vale_em":["Juntar HUs","Tirar parte para HU existente","Paletizar","Devolver HU do abastecimento","Consolidação planejada"],"campos":[{"chave":"regra.HU.permite_mistura_sku","rotulo":"Permitir produtos diferentes","tipo":"booleano","padrao":false},{"chave":"regra.HU.permite_mistura_lote","rotulo":"Permitir lotes diferentes do mesmo produto","tipo":"booleano","padrao":false},{"chave":"regra.HU.permite_mistura_validade","rotulo":"Permitir validades diferentes do mesmo produto","tipo":"booleano","padrao":false},{"chave":"regra.HU.tolerancia_validade_dias","rotulo":"Tolerância de validade","tipo":"inteiro","min":0,"max":365,"unidade":"dias","padrao":0}]},{"codigo":"CAPACIDADE","titulo":"Capacidade","vale_em":["Juntar HUs","Tirar parte para HU existente","Devolver HU do abastecimento","Painel de consolidação"],"campos":[{"chave":"cfg.pulmao_excesso_pallet","rotulo":"Ao passar do padrão do pallet","tipo":"opcao","padrao":"AVISAR","opcoes":[{"valor":"AVISAR","rotulo":"Avisar"},{"valor":"BLOQUEAR","rotulo":"Bloquear"}]},{"chave":"cfg.pulmao_exigir_medidas","rotulo":"Exigir medidas da HU onde o endereço tem limite","tipo":"booleano","padrao":false},{"chave":"cfg.consolidacao_ocupacao_max_pct","rotulo":"Pallet pela metade abaixo de","tipo":"inteiro","min":0,"max":100,"unidade":"%","padrao":50}]},{"codigo":"SUGESTAO_PULMAO","titulo":"Sugestão de destino","vale_em":["Armazenar HU","Movimentar pulmão","Devolver HU do abastecimento"],"campos":[{"chave":"regra.PULMAO.priorizar_consolidacao","rotulo":"Priorizar pulmão que já tem o produto","tipo":"booleano","padrao":true},{"chave":"regra.PULMAO.usar_cruzamento_curvas","rotulo":"Usar curva de acesso do endereço","tipo":"booleano","padrao":true},{"chave":"cfg.pulmao_priorizar_perto_picking","rotulo":"Priorizar perto do picking do produto","tipo":"booleano","padrao":true},{"chave":"cfg.pulmao_reserva_destino_min","rotulo":"Reservar o pulmão sugerido por","tipo":"inteiro","min":1,"max":60,"unidade":"min","padrao":10}]},{"codigo":"MOVIMENTACAO","titulo":"Movimentação e consolidação","vale_em":["Movimentar pulmão","Tarefas de movimentação","Descida avulsa","Painel de consolidação"],"campos":[{"chave":"cfg.mov_destino_diferente","rotulo":"Destino diferente do sugerido","tipo":"opcao","padrao":"PERMITIR","opcoes":[{"valor":"PERMITIR","rotulo":"Permitir"},{"valor":"PERMITIR_COM_MOTIVO","rotulo":"Permitir com motivo"},{"valor":"BLOQUEAR","rotulo":"Bloquear"}]},{"chave":"cfg.mov_avulso","rotulo":"Movimento avulso no coletor","tipo":"opcao","padrao":"PERMITIDO","opcoes":[{"valor":"PERMITIDO","rotulo":"Permitido"},{"valor":"SO_ORDEM","rotulo":"Só por ordem do gestor"}]},{"chave":"cfg.mov_exige_motivo","rotulo":"Pedir motivo em todo movimento","tipo":"booleano","padrao":false},{"chave":"cfg.mov_fefo_descida_avulsa","rotulo":"FEFO na descida avulsa","tipo":"opcao","padrao":"AVISAR","opcoes":[{"valor":"AVISAR","rotulo":"Avisar"},{"valor":"BLOQUEAR","rotulo":"Bloquear"},{"valor":"NAO_VERIFICAR","rotulo":"Não verificar"}]},{"chave":"cfg.mov_prazo_hu_em_movimento_min","rotulo":"Alertar HU em movimento após","tipo":"inteiro","min":5,"max":240,"unidade":"min","padrao":30},{"chave":"cfg.consolidacao_hu_fica","rotulo":"HU que fica ao juntar","tipo":"opcao","padrao":"MAIS_CHEIA","opcoes":[{"valor":"MAIS_CHEIA","rotulo":"A mais cheia"},{"valor":"NIVEL_MAIS_BAIXO","rotulo":"A de nível mais baixo"},{"valor":"PERTO_PICKING","rotulo":"A mais perto do picking"}]}]}]},
 {"codigo":"PICKING","titulo":"Picking","descricao":"O que pode dividir um endereço de picking e como o sistema sugere picking.","cartoes":[{"codigo":"MISTURA_PICKING","titulo":"Mistura no endereço de picking","vale_em":["Mapear picking","Armazenagem no picking","Transferência e mudança de picking","Abastecimento","Descida avulsa"],"campos":[{"chave":"regra.PICKING.permite_mistura_sku","rotulo":"Permitir produtos diferentes","tipo":"booleano","padrao":false},{"chave":"regra.PICKING.permite_mistura_lote","rotulo":"Permitir lotes diferentes do mesmo produto","tipo":"booleano","padrao":false},{"chave":"regra.PICKING.permite_mistura_validade","rotulo":"Permitir validades diferentes do mesmo produto","tipo":"booleano","padrao":false},{"chave":"regra.PICKING.tolerancia_validade_dias","rotulo":"Tolerância de validade","tipo":"inteiro","min":0,"max":365,"unidade":"dias","padrao":0}]},{"codigo":"SUGESTAO_PICKING","titulo":"Sugestão de picking","vale_em":["Sugestão de endereço de picking","Armazenagem de entrada"],"campos":[{"chave":"regra.PICKING.usar_cruzamento_curvas","rotulo":"Usar cruzamento de curvas","tipo":"booleano","padrao":false},{"chave":"regra.PICKING.priorizar_consolidacao","rotulo":"Priorizar endereço onde o produto já está","tipo":"booleano","padrao":true},{"chave":"regra.PICKING.ativo","rotulo":"Motor de sugestão ativo","tipo":"booleano","padrao":true}]}]},
 {"codigo":"ABASTECIMENTO","titulo":"Abastecimento","descricao":"Como a HU sai do pulmão até o picking e quando precisa de empilhadeira.","cartoes":[{"codigo":"MODO","titulo":"Modo","vale_em":["Geração e tarefas de abastecimento"],"campos":[{"chave":"cfg.abast_modo","rotulo":"Modo do abastecimento","tipo":"opcao","padrao":"DIRETO","opcoes":[{"valor":"DIRETO","rotulo":"Direto ao picking"},{"valor":"STAGING","rotulo":"Via staging"},{"valor":"MISTO","rotulo":"Misto"}]}],"descricao":"O endereço de staging e o prazo ficam em Áreas de staging."},{"codigo":"EMPILHADEIRA","titulo":"Empilhadeira","vale_em":["Tarefas de abastecimento"],"campos":[{"chave":"cfg.abast_nivel_sem_empilhadeira","rotulo":"Nível sem empilhadeira","tipo":"inteiro","min":0,"max":20,"padrao":1}]},{"codigo":"HU_INTEIRA","titulo":"HU inteira","vale_em":["Geração de abastecimento"],"campos":[{"chave":"cfg.abast_tolerancia_hu_pct","rotulo":"Tolerância para HU inteira","tipo":"inteiro","min":0,"max":100,"unidade":"%","padrao":10}]}]},
 {"codigo":"SEPARACAO","titulo":"Separação","descricao":"Regras do corte na separação.","cartoes":[{"codigo":"CORTE","titulo":"Corte","vale_em":["Corte no coletor"],"campos":[{"chave":"cfg.corte_exige_autorizacao","rotulo":"Exigir autorização do supervisor para corte","tipo":"booleano","padrao":false},{"chave":"cfg.corte_token_validade_seg","rotulo":"Validade da autorização","tipo":"inteiro","min":30,"max":900,"unidade":"s","padrao":180}]}]},
 {"codigo":"INVENTARIO","titulo":"Inventário","descricao":"Alertas das contagens.","cartoes":[{"codigo":"PRAZO_INVENTARIO","titulo":"Prazo de alerta","vale_em":["Painel e listas de inventário"],"campos":[{"chave":"cfg.inventario_prazo_alerta_dias","rotulo":"Alertar inventário aberto há mais de","tipo":"inteiro","min":1,"max":365,"unidade":"dias","padrao":7}]}]}
]$json$::jsonb;
$function$;
REVOKE ALL ON FUNCTION public._fn_armazem_config_catalogo() FROM PUBLIC, anon, authenticated;

-- Campos do catálogo em linhas (etapa, cartão, campo)
CREATE OR REPLACE FUNCTION public._fn_armazem_config_campos()
RETURNS TABLE(etapa text, etapa_titulo text, cartao text, campo jsonb, chave text)
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT e->>'codigo', e->>'titulo', c->>'codigo', f, f->>'chave'
    FROM jsonb_array_elements(public._fn_armazem_config_catalogo()) e,
         jsonb_array_elements(e->'cartoes') c,
         jsonb_array_elements(c->'campos') f;
$function$;
REVOKE ALL ON FUNCTION public._fn_armazem_config_campos() FROM PUBLIC, anon, authenticated;

-- Valores atuais de todas as chaves (com os padrões quando não há linha)
CREATE OR REPLACE FUNCTION public._fn_armazem_config_valores(p_tenant uuid, p_armazem uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_cfg jsonb; v_rp jsonb; v_rpu jsonb; v_rh jsonb; v_out jsonb := '{}'::jsonb; f record; v_col text; v_val jsonb;
BEGIN
  SELECT to_jsonb(a) INTO v_cfg FROM public.armazem_config a WHERE a.tenant_id = p_tenant AND a.armazem_id = p_armazem;
  SELECT to_jsonb(r) INTO v_rp FROM public.regra_armazenagem r WHERE r.tenant_id = p_tenant AND r.armazem_id = p_armazem AND r.escopo = 'PICKING';
  SELECT to_jsonb(r) INTO v_rpu FROM public.regra_armazenagem r WHERE r.tenant_id = p_tenant AND r.armazem_id = p_armazem AND r.escopo = 'PULMAO';
  SELECT to_jsonb(r) INTO v_rh FROM public.regra_armazenagem r WHERE r.tenant_id = p_tenant AND r.armazem_id = p_armazem AND r.escopo = 'HU';
  v_rp := COALESCE(v_rp, '{"permite_mistura_sku":false,"permite_mistura_lote":false,"permite_mistura_validade":false,"tolerancia_validade_dias":0,"usar_cruzamento_curvas":false,"priorizar_consolidacao":true,"ativo":true}'::jsonb);
  v_rpu := COALESCE(v_rpu, '{"permite_mistura_sku":true,"permite_mistura_lote":true,"permite_mistura_validade":true,"tolerancia_validade_dias":0,"usar_cruzamento_curvas":true,"priorizar_consolidacao":true,"ativo":true}'::jsonb);
  v_rh := COALESCE(v_rh, v_rp);
  FOR f IN SELECT * FROM public._fn_armazem_config_campos() LOOP
    IF f.chave LIKE 'cfg.%' THEN
      v_col := substr(f.chave, 5);
      v_val := CASE WHEN v_cfg IS NULL THEN f.campo->'padrao' ELSE v_cfg->v_col END;
    ELSE
      v_col := split_part(f.chave, '.', 3);
      v_val := CASE split_part(f.chave, '.', 2) WHEN 'PICKING' THEN v_rp->v_col WHEN 'PULMAO' THEN v_rpu->v_col ELSE v_rh->v_col END;
    END IF;
    IF f.campo->>'tipo' = 'inteiro' AND v_val IS NOT NULL AND jsonb_typeof(v_val) = 'number' THEN
      v_val := to_jsonb(round((v_val #>> '{}')::numeric)::int);
    END IF;
    v_out := v_out || jsonb_build_object(f.chave, COALESCE(v_val, 'null'::jsonb));
  END LOOP;
  RETURN v_out;
END $function$;
REVOKE ALL ON FUNCTION public._fn_armazem_config_valores(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ───────────── Ler: catálogo com os valores ─────────────
CREATE OR REPLACE FUNCTION public.rpc_armazem_config_obter(p_armazem_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_arm record; v_val jsonb; v_end jsonb; v_etapas jsonb; v_ult record;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.armazem.armazens:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  SELECT a.id, a.descricao, a.empresa_id INTO v_arm FROM public.armazem a WHERE a.id = p_armazem_id AND a.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  v_val := public._fn_armazem_config_valores(v_tenant, p_armazem_id);
  SELECT COALESCE(jsonb_object_agg(f.chave, jsonb_build_object('descricao', e.descricao, 'codigo_endereco', e.codigo_endereco)), '{}'::jsonb)
    INTO v_end
    FROM public._fn_armazem_config_campos() f
    JOIN public.endereco e ON e.id = (v_val->>f.chave)::uuid AND e.tenant_id = v_tenant
   WHERE f.campo->>'tipo' = 'endereco' AND v_val->>f.chave IS NOT NULL;

  SELECT jsonb_agg(et.e - 'cartoes' || jsonb_build_object(
           'diferentes_do_padrao', (SELECT count(*) FROM public._fn_armazem_config_campos() f
                                     WHERE f.etapa = et.e->>'codigo' AND v_val->f.chave IS DISTINCT FROM f.campo->'padrao'),
           'cartoes', (SELECT jsonb_agg(ca.c - 'campos' || jsonb_build_object('campos',
                              (SELECT jsonb_agg(fi.f || jsonb_build_object('valor', v_val->(fi.f->>'chave'),
                                        'alterado', v_val->(fi.f->>'chave') IS DISTINCT FROM fi.f->'padrao')
                                        || CASE WHEN fi.f->>'tipo' = 'endereco' THEN jsonb_build_object('endereco', v_end->(fi.f->>'chave')) ELSE '{}'::jsonb END
                                        ORDER BY fi.n)
                                 FROM jsonb_array_elements(ca.c->'campos') WITH ORDINALITY fi(f, n)))
                              ORDER BY ca.n)
                         FROM jsonb_array_elements(et.e->'cartoes') WITH ORDINALITY ca(c, n)))
         ORDER BY et.n)
    INTO v_etapas
    FROM jsonb_array_elements(public._fn_armazem_config_catalogo()) WITH ORDINALITY et(e, n);

  SELECT ev.alterado_em, u.nome INTO v_ult FROM public.armazem_config_evento ev LEFT JOIN public.usuario u ON u.id = ev.usuario_id
   WHERE ev.tenant_id = v_tenant AND ev.armazem_id = p_armazem_id ORDER BY ev.alterado_em DESC LIMIT 1;

  RETURN jsonb_build_object('sucesso', true, 'dados', jsonb_build_object(
    'armazem', jsonb_build_object('id', v_arm.id, 'descricao', v_arm.descricao),
    'ultima_alteracao', CASE WHEN v_ult.alterado_em IS NOT NULL THEN jsonb_build_object('em', v_ult.alterado_em, 'por', v_ult.nome) END,
    'pode_editar', public.fn_usuario_tem_permissao((v_ctx->>'usuario_id')::uuid, 'web.armazem.armazens', 'UPDATE'),
    'etapas', v_etapas));
END $function$;

-- ───────────── Validação das alterações ─────────────
-- p_alteracoes: {chave: valor}. Devolve null se ok, ou a recusa {sucesso:false, codigo, mensagem, chave}.
CREATE OR REPLACE FUNCTION public._fn_armazem_config_validar(p_tenant uuid, p_armazem uuid, p_alteracoes jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE k text; v jsonb; f record; v_num numeric; v_final jsonb; v_rep record;
BEGIN
  IF p_alteracoes IS NULL OR jsonb_typeof(p_alteracoes) <> 'object' THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ALTERACOES_INVALIDAS', 'mensagem', 'Envie as alterações no formato {chave: valor}.');
  END IF;
  FOR k, v IN SELECT * FROM jsonb_each(p_alteracoes) LOOP
    SELECT * INTO f FROM public._fn_armazem_config_campos() c WHERE c.chave = k;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONFIG_CHAVE_INVALIDA', 'chave', k, 'mensagem', format('Configuração desconhecida: %s.', k));
    END IF;
    CASE f.campo->>'tipo'
      WHEN 'booleano' THEN
        IF jsonb_typeof(v) <> 'boolean' THEN
          RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONFIG_VALOR_INVALIDO', 'chave', k, 'mensagem', format('%s: escolha sim ou não.', f.campo->>'rotulo'));
        END IF;
      WHEN 'inteiro' THEN
        IF jsonb_typeof(v) <> 'number' THEN
          RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONFIG_VALOR_INVALIDO', 'chave', k, 'mensagem', format('%s: informe um número.', f.campo->>'rotulo'));
        END IF;
        v_num := (v #>> '{}')::numeric;
        IF v_num <> trunc(v_num) OR v_num < (f.campo->>'min')::numeric OR v_num > (f.campo->>'max')::numeric THEN
          RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONFIG_FORA_DA_FAIXA', 'chave', k,
            'mensagem', format('%s: use um número inteiro de %s a %s%s.', f.campo->>'rotulo', f.campo->>'min', f.campo->>'max',
                               COALESCE(' ' || (f.campo->>'unidade'), '')));
        END IF;
      WHEN 'opcao' THEN
        IF jsonb_typeof(v) <> 'string' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(f.campo->'opcoes') o WHERE o->>'valor' = v #>> '{}') THEN
          RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONFIG_VALOR_INVALIDO', 'chave', k, 'mensagem', format('%s: opção inválida.', f.campo->>'rotulo'));
        END IF;
      WHEN 'endereco' THEN
        IF jsonb_typeof(v) <> 'null' AND NOT EXISTS (
             SELECT 1 FROM public.endereco e WHERE e.id = (v #>> '{}')::uuid AND e.tenant_id = p_tenant AND e.armazem_id = p_armazem AND e.ativo) THEN
          RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONFIG_ENDERECO_INVALIDO', 'chave', k,
            'mensagem', format('%s: escolha um endereço ativo deste armazém.', f.campo->>'rotulo'));
        END IF;
      ELSE NULL;
    END CASE;
  END LOOP;

  -- Coerência entre campos (valores finais = atuais + alterações)
  v_final := public._fn_armazem_config_valores(p_tenant, p_armazem) || p_alteracoes;
  -- Áreas de staging: cada finalidade usa um endereço próprio (só confere quando uma delas está sendo alterada)
  IF p_alteracoes ?| ARRAY['cfg.endereco_staging_id', 'cfg.endereco_cancelamento_id', 'cfg.endereco_avaria_id', 'cfg.endereco_quarentena_id'] THEN
    SELECT a.chave AS f1, a.nome AS n1, b.chave AS f2, b.nome AS n2, e.descricao INTO v_rep FROM (VALUES ('cfg.endereco_staging_id', 'abastecimento'), ('cfg.endereco_cancelamento_id', 'cancelamento'),
             ('cfg.endereco_avaria_id', 'avaria'), ('cfg.endereco_quarentena_id', 'quarentena')) a(chave, nome)
      JOIN (VALUES ('cfg.endereco_staging_id', 'abastecimento'), ('cfg.endereco_cancelamento_id', 'cancelamento'),
             ('cfg.endereco_avaria_id', 'avaria'), ('cfg.endereco_quarentena_id', 'quarentena')) b(chave, nome) ON a.chave < b.chave
      JOIN public.endereco e ON e.id = (v_final->>a.chave)::uuid
     WHERE v_final->>a.chave IS NOT NULL AND v_final->>a.chave = v_final->>b.chave
       AND (p_alteracoes ? a.chave OR p_alteracoes ? b.chave)
     LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONFIG_AREA_REPETIDA',
        'chave', CASE WHEN p_alteracoes ? v_rep.f2 THEN v_rep.f2 ELSE v_rep.f1 END,
        'mensagem', format('O endereço %s está em duas áreas de staging (%s e %s). Cada área usa um endereço próprio.',
          v_rep.descricao, v_rep.n1, v_rep.n2));
    END IF;
  END IF;
  IF (v_final->>'cfg.gerar_tarefa_retirada')::boolean AND v_final->>'cfg.endereco_cancelamento_id' IS NULL THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'CONFIG_CANCELAMENTO_SEM_ENDERECO', 'chave', 'cfg.gerar_tarefa_retirada',
      'mensagem', 'Para gerar tarefas de armazenagem do cancelamento, escolha antes o endereço de cancelamento.');
  END IF;
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public._fn_armazem_config_validar(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- ───────────── Impacto (somente leitura) ─────────────
CREATE OR REPLACE FUNCTION public._fn_armazem_config_impacto(p_tenant uuid, p_armazem uuid, p_alteracoes jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_atual jsonb := public._fn_armazem_config_valores(p_tenant, p_armazem); v_final jsonb; v_av jsonb := '[]'::jsonb;
  v_n integer; v_esc text; v_tipo text;
BEGIN
  v_final := v_atual || COALESCE(p_alteracoes, '{}'::jsonb);

  IF v_final->>'cfg.pulmao_controle_hu' = 'OBRIGATORIO' AND v_atual->>'cfg.pulmao_controle_hu' <> 'OBRIGATORIO' THEN
    SELECT count(DISTINCT eg.endereco_id) INTO v_n FROM public.estoque_geral eg JOIN public.endereco e ON e.id = eg.endereco_id
     WHERE eg.tenant_id = p_tenant AND e.armazem_id = p_armazem AND e.tipo_endereco = 'PULMAO' AND eg.quantidade_total > 0
       AND eg.hu_id = public.hu_padrao();
    v_av := v_av || jsonb_build_object('chave', 'cfg.pulmao_controle_hu', 'quantidade', v_n, 'nivel', CASE WHEN v_n > 0 THEN 'atencao' ELSE 'info' END,
      'mensagem', CASE WHEN v_n > 0 THEN format('%s pulmões têm saldo sem HU. Eles continuam como estão e aparecem no painel para paletizar; a armazenagem de entrada passa a exigir HU.', v_n)
                       ELSE 'Nenhum pulmão tem saldo sem HU hoje.' END);
  END IF;

  -- Mistura: endereços (PICKING/PULMAO) ou HUs que já estão fora da regra nova
  FOREACH v_esc IN ARRAY ARRAY['PICKING', 'PULMAO', 'HU'] LOOP
    FOREACH v_tipo IN ARRAY ARRAY['sku', 'lote', 'validade'] LOOP
      IF (v_final->>format('regra.%s.permite_mistura_%s', v_esc, v_tipo))::boolean = false
         AND ((v_atual->>format('regra.%s.permite_mistura_%s', v_esc, v_tipo))::boolean = true
              OR (v_tipo = 'validade' AND (v_final->>format('regra.%s.tolerancia_validade_dias', v_esc))::int
                                          < (v_atual->>format('regra.%s.tolerancia_validade_dias', v_esc))::int)) THEN
        IF v_esc = 'HU' THEN
          SELECT count(*) INTO v_n FROM (
            SELECT hi.hu_id FROM public.hu_item hi JOIN public.hu h ON h.id = hi.hu_id
             WHERE h.tenant_id = p_tenant AND h.armazem_id = p_armazem AND h.status = 'ARMAZENADA'
             GROUP BY hi.hu_id
            HAVING CASE v_tipo WHEN 'sku' THEN count(DISTINCT hi.produto_id) > 1
                               WHEN 'lote' THEN count(DISTINCT (hi.produto_id, hi.lote)) > count(DISTINCT hi.produto_id)
                               ELSE bool_or(false) END) x;
          IF v_tipo = 'validade' THEN
            SELECT count(DISTINCT hi.hu_id) INTO v_n FROM public.hu_item hi JOIN public.hu h ON h.id = hi.hu_id
             JOIN public.hu_item h2 ON h2.hu_id = hi.hu_id AND h2.produto_id = hi.produto_id
             WHERE h.tenant_id = p_tenant AND h.armazem_id = p_armazem AND h.status = 'ARMAZENADA'
               AND hi.data_validade <> DATE '1900-01-01' AND h2.data_validade <> DATE '1900-01-01'
               AND abs(hi.data_validade - h2.data_validade) > (v_final->>'regra.HU.tolerancia_validade_dias')::int;
          END IF;
        ELSE
          SELECT count(*) INTO v_n FROM (
            SELECT eg.endereco_id FROM public.estoque_geral eg JOIN public.endereco e ON e.id = eg.endereco_id
             WHERE eg.tenant_id = p_tenant AND e.armazem_id = p_armazem AND e.tipo_endereco::text = v_esc AND eg.quantidade_total > 0
             GROUP BY eg.endereco_id
            HAVING CASE v_tipo WHEN 'sku' THEN count(DISTINCT eg.produto_id) > 1
                               WHEN 'lote' THEN count(DISTINCT (eg.produto_id, eg.lote)) > count(DISTINCT eg.produto_id)
                               ELSE false END) x;
          IF v_tipo = 'validade' THEN
            SELECT count(DISTINCT a.endereco_id) INTO v_n FROM public.estoque_geral a JOIN public.endereco e ON e.id = a.endereco_id
             JOIN public.estoque_geral b ON b.endereco_id = a.endereco_id AND b.produto_id = a.produto_id AND b.quantidade_total > 0
             WHERE a.tenant_id = p_tenant AND e.armazem_id = p_armazem AND e.tipo_endereco::text = v_esc AND a.quantidade_total > 0
               AND a.data_validade <> DATE '1900-01-01' AND b.data_validade <> DATE '1900-01-01'
               AND abs(a.data_validade - b.data_validade) > (v_final->>format('regra.%s.tolerancia_validade_dias', v_esc))::int;
          END IF;
        END IF;
        v_av := v_av || jsonb_build_object('chave', format('regra.%s.permite_mistura_%s', v_esc, v_tipo), 'quantidade', v_n,
          'nivel', CASE WHEN v_n > 0 THEN 'atencao' ELSE 'info' END,
          'mensagem', CASE WHEN v_n = 0 THEN format('Nenhum%s %s fora da regra nova hoje.',
                                                     CASE v_esc WHEN 'HU' THEN 'a' ELSE '' END,
                                                     CASE v_esc WHEN 'HU' THEN 'HU' WHEN 'PULMAO' THEN 'pulmão' ELSE 'picking' END)
                           ELSE format('%s %s já estão fora da regra nova (%s diferentes). Continuam como estão; só os próximos movimentos obedecem.',
                                       v_n, CASE v_esc WHEN 'HU' THEN 'HUs' WHEN 'PULMAO' THEN 'pulmões' ELSE 'pickings' END,
                                       CASE v_tipo WHEN 'sku' THEN 'produtos' WHEN 'lote' THEN 'lotes' ELSE 'validades' END) END);
      END IF;
    END LOOP;
  END LOOP;

  IF v_final->>'cfg.pulmao_excesso_pallet' = 'BLOQUEAR' AND v_atual->>'cfg.pulmao_excesso_pallet' <> 'BLOQUEAR' THEN
    SELECT count(*) INTO v_n FROM public.hu h
     WHERE h.tenant_id = p_tenant AND h.armazem_id = p_armazem AND h.status = 'ARMAZENADA'
       AND (SELECT COALESCE(sum(o.fracao), 0) FROM public._fn_hu_ocupacao(p_tenant, h.id) o) > 1.0001;
    v_av := v_av || jsonb_build_object('chave', 'cfg.pulmao_excesso_pallet', 'quantidade', v_n, 'nivel', CASE WHEN v_n > 0 THEN 'atencao' ELSE 'info' END,
      'mensagem', CASE WHEN v_n > 0 THEN format('%s HUs já passam do padrão do pallet. Elas não recebem mais nada até baixar.', v_n)
                       ELSE 'Nenhuma HU passa do padrão do pallet hoje.' END);
  END IF;

  IF (v_final->>'cfg.pulmao_exigir_medidas')::boolean AND NOT (v_atual->>'cfg.pulmao_exigir_medidas')::boolean THEN
    SELECT count(*) INTO v_n FROM public.hu h
     WHERE h.tenant_id = p_tenant AND h.armazem_id = p_armazem AND h.status = 'ARMAZENADA'
       AND (nullif(h.altura, 0) IS NULL OR nullif(h.peso_bruto, 0) IS NULL);
    v_av := v_av || jsonb_build_object('chave', 'cfg.pulmao_exigir_medidas', 'quantidade', v_n, 'nivel', CASE WHEN v_n > 0 THEN 'atencao' ELSE 'info' END,
      'mensagem', format('%s HUs armazenadas não têm altura ou peso. Elas só entram em endereço sem limite cadastrado até serem editadas.', v_n));
  END IF;

  IF v_final->>'cfg.mov_avulso' = 'SO_ORDEM' AND v_atual->>'cfg.mov_avulso' <> 'SO_ORDEM' THEN
    v_av := v_av || jsonb_build_object('chave', 'cfg.mov_avulso', 'quantidade', 0, 'nivel', 'info',
      'mensagem', 'No coletor, Movimentar pulmão passa a mostrar só Paletizar, Descer e as tarefas geradas pelo gestor.');
  END IF;

  IF NOT (v_final->>'cfg.gerar_tarefa_retirada')::boolean AND (v_atual->>'cfg.gerar_tarefa_retirada')::boolean THEN
    SELECT count(*) INTO v_n FROM public.tarefa t JOIN public.tipo_tarefa tt ON tt.id = t.tipo_tarefa_id
     WHERE t.tenant_id = p_tenant AND t.armazem_id = p_armazem AND tt.codigo = 'CANC-ARMZ' AND t.status IN ('CRIADA', 'ATRIBUIDA', 'EM_ANDAMENTO', 'PAUSADA');
    v_av := v_av || jsonb_build_object('chave', 'cfg.gerar_tarefa_retirada', 'quantidade', v_n, 'nivel', CASE WHEN v_n > 0 THEN 'atencao' ELSE 'info' END,
      'mensagem', format('%s tarefas abertas de armazenagem de cancelamento serão encerradas. O saldo não muda.', v_n));
  END IF;
  RETURN v_av;
END $function$;
REVOKE ALL ON FUNCTION public._fn_armazem_config_impacto(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_armazem_config_impacto(p_armazem_id uuid, p_alteracoes jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_err jsonb;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.armazem.armazens:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.armazem a WHERE a.id = p_armazem_id AND a.tenant_id = v_tenant) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  v_err := public._fn_armazem_config_validar(v_tenant, p_armazem_id, p_alteracoes);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;
  RETURN jsonb_build_object('sucesso', true, 'dados', jsonb_build_object('avisos', public._fn_armazem_config_impacto(v_tenant, p_armazem_id, p_alteracoes)));
END $function$;

-- ───────────── Salvar (atômico, com histórico) ─────────────
CREATE OR REPLACE FUNCTION public.rpc_armazem_config_salvar(p_armazem_id uuid, p_alteracoes jsonb, p_id_operacao uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid; v_usuario uuid; v_arm record; v_err jsonb; v_atual jsonb; v_avisos jsonb;
  v_cfg_mud jsonb := '{}'::jsonb; v_reg_mud jsonb := '{}'::jsonb; k text; v jsonb; v_set text; v_cfg_id uuid; v_esc text;
  v_cols jsonb; v_reg_id uuid; v_base jsonb; v_n integer := 0; v_r jsonb;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.armazem.armazens:UPDATE']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid; v_usuario := (v_ctx->>'usuario_id')::uuid;
  SELECT o.resposta || jsonb_build_object('repetida', true) INTO v_r FROM public.mov_operacao o
   WHERE p_id_operacao IS NOT NULL AND o.tenant_id = v_tenant AND o.id_operacao = p_id_operacao AND o.sucesso;
  IF v_r IS NOT NULL THEN RETURN v_r; END IF;

  SELECT a.id, a.empresa_id INTO v_arm FROM public.armazem a WHERE a.id = p_armazem_id AND a.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  v_err := public._fn_armazem_config_validar(v_tenant, p_armazem_id, p_alteracoes);
  IF v_err IS NOT NULL THEN RETURN v_err; END IF;

  BEGIN -- gravação única: erro de gatilho (ex.: staging do abastecimento) volta no envelope e desfaz o histórico
  v_atual := public._fn_armazem_config_valores(v_tenant, p_armazem_id);
  -- Só o que mudou de verdade
  FOR k, v IN SELECT * FROM jsonb_each(p_alteracoes) LOOP
    IF v_atual->k IS DISTINCT FROM v THEN
      IF k LIKE 'cfg.%' THEN v_cfg_mud := v_cfg_mud || jsonb_build_object(substr(k, 5), v);
      ELSE v_reg_mud := jsonb_set(v_reg_mud, ARRAY[split_part(k, '.', 2)],
                                  COALESCE(v_reg_mud->split_part(k, '.', 2), '{}'::jsonb) || jsonb_build_object(split_part(k, '.', 3), v));
      END IF;
      INSERT INTO public.armazem_config_evento (tenant_id, armazem_id, usuario_id, etapa, chave, valor_anterior, valor_novo)
      SELECT v_tenant, p_armazem_id, v_usuario, f.etapa, k, v_atual->k, v FROM public._fn_armazem_config_campos() f WHERE f.chave = k;
      v_n := v_n + 1;
    END IF;
  END LOOP;
  IF v_n = 0 THEN
    RETURN jsonb_build_object('sucesso', true, 'codigo', 'CONFIG_SEM_ALTERACAO', 'mensagem', 'Nada mudou.',
                              'dados', jsonb_build_object('alteradas', 0, 'avisos', '[]'::jsonb));
  END IF;
  v_avisos := public._fn_armazem_config_impacto(v_tenant, p_armazem_id, p_alteracoes);

  IF v_cfg_mud <> '{}'::jsonb THEN
    INSERT INTO public.armazem_config (tenant_id, empresa_id, armazem_id, created_by, updated_by)
    VALUES (v_tenant, v_arm.empresa_id, p_armazem_id, v_usuario, v_usuario)
    ON CONFLICT (tenant_id, armazem_id) DO NOTHING;
    SELECT id INTO v_cfg_id FROM public.armazem_config WHERE tenant_id = v_tenant AND armazem_id = p_armazem_id;
    SELECT string_agg(format('%1$I = (jsonb_populate_record(NULL::public.armazem_config, $1)).%1$I', c), ', ')
      INTO v_set FROM jsonb_object_keys(v_cfg_mud) c;
    EXECUTE 'UPDATE public.armazem_config SET ' || v_set || ', updated_by = $2, updated_at = now() WHERE id = $3'
      USING v_cfg_mud, v_usuario, v_cfg_id;
  END IF;

  FOR v_esc, v_cols IN SELECT * FROM jsonb_each(v_reg_mud) LOOP
    SELECT id INTO v_reg_id FROM public.regra_armazenagem WHERE tenant_id = v_tenant AND armazem_id = p_armazem_id AND escopo = v_esc;
    IF v_reg_id IS NULL THEN
      -- Nasce com os valores efetivos de hoje (pulmão: tudo permitido; HU: cópia do picking)
      SELECT jsonb_object_agg(split_part(f.chave, '.', 3), v_atual->f.chave) INTO v_base
        FROM public._fn_armazem_config_campos() f WHERE f.chave LIKE 'regra.' || v_esc || '.%';
      v_base := jsonb_build_object('permite_mistura_sku', false, 'permite_mistura_lote', false, 'permite_mistura_validade', false,
                                   'tolerancia_validade_dias', 0, 'usar_cruzamento_curvas', CASE v_esc WHEN 'PULMAO' THEN true ELSE false END,
                                   'priorizar_consolidacao', true, 'ativo', true) || v_base;
      INSERT INTO public.regra_armazenagem (tenant_id, empresa_id, armazem_id, escopo, permite_mistura_sku, permite_mistura_lote,
        permite_mistura_validade, tolerancia_validade_dias, usar_cruzamento_curvas, priorizar_consolidacao, ativo, created_by, updated_by)
      VALUES (v_tenant, v_arm.empresa_id, p_armazem_id, v_esc, (v_base->>'permite_mistura_sku')::boolean, (v_base->>'permite_mistura_lote')::boolean,
        (v_base->>'permite_mistura_validade')::boolean, (v_base->>'tolerancia_validade_dias')::int, (v_base->>'usar_cruzamento_curvas')::boolean,
        (v_base->>'priorizar_consolidacao')::boolean, COALESCE((v_base->>'ativo')::boolean, true), v_usuario, v_usuario)
      RETURNING id INTO v_reg_id;
    END IF;
    SELECT string_agg(format('%1$I = (jsonb_populate_record(NULL::public.regra_armazenagem, $1)).%1$I', c), ', ')
      INTO v_set FROM jsonb_object_keys(v_cols) c;
    EXECUTE 'UPDATE public.regra_armazenagem SET ' || v_set || ', updated_by = $2, updated_at = now() WHERE id = $3'
      USING v_cols, v_usuario, v_reg_id;
  END LOOP;
  EXCEPTION WHEN others THEN
    v_r := public._fn_mov_erro_json(SQLSTATE, SQLERRM);
    IF v_r IS NULL THEN RAISE; END IF;
    RETURN v_r;
  END;

  v_r := jsonb_build_object('sucesso', true, 'codigo', 'CONFIG_SALVA',
                            'mensagem', format('%s %s.', v_n, CASE WHEN v_n = 1 THEN 'configuração salva' ELSE 'configurações salvas' END),
                            'dados', jsonb_build_object('alteradas', v_n, 'avisos', v_avisos));
  IF p_id_operacao IS NOT NULL THEN
    INSERT INTO public.mov_operacao (tenant_id, id_operacao, rpc, usuario_id, armazem_id, sucesso, resposta)
    VALUES (v_tenant, p_id_operacao, 'rpc_armazem_config_salvar', v_usuario, p_armazem_id, true, v_r)
    ON CONFLICT (tenant_id, id_operacao) DO UPDATE SET sucesso = true, resposta = EXCLUDED.resposta, updated_at = now();
  END IF;
  RETURN v_r;
END $function$;

-- ───────────── Histórico ─────────────
CREATE OR REPLACE FUNCTION public.rpc_armazem_config_historico(p_armazem_id uuid, p_limite integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_ctx jsonb; v_tenant uuid;
BEGIN
  v_ctx := public._fn_mov_contexto(ARRAY['web.armazem.armazens:READ']);
  IF NOT (v_ctx->>'sucesso')::boolean THEN RETURN v_ctx; END IF;
  v_tenant := (v_ctx->>'tenant_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.armazem a WHERE a.id = p_armazem_id AND a.tenant_id = v_tenant) THEN
    RETURN jsonb_build_object('sucesso', false, 'codigo', 'ARMAZEM_NAO_ENCONTRADO', 'mensagem', 'Armazém não encontrado.');
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'dados', jsonb_build_object('itens', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('alterado_em', ev.alterado_em, 'usuario', u.nome, 'etapa', ev.etapa, 'chave', ev.chave,
             'rotulo', f.campo->>'rotulo', 'valor_anterior', ev.valor_anterior, 'valor_novo', ev.valor_novo) ORDER BY ev.alterado_em DESC)
      FROM (SELECT * FROM public.armazem_config_evento e WHERE e.tenant_id = v_tenant AND e.armazem_id = p_armazem_id
             ORDER BY e.alterado_em DESC LIMIT LEAST(GREATEST(COALESCE(p_limite, 50), 1), 500)) ev
      LEFT JOIN public.usuario u ON u.id = ev.usuario_id
      LEFT JOIN public._fn_armazem_config_campos() f ON f.chave = ev.chave), '[]'::jsonb)));
END $function$;

REVOKE ALL ON FUNCTION public.rpc_armazem_config_obter(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_armazem_config_impacto(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_armazem_config_salvar(uuid, jsonb, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_armazem_config_historico(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_armazem_config_obter(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_armazem_config_impacto(uuid, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_armazem_config_salvar(uuid, jsonb, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_armazem_config_historico(uuid, integer) TO authenticated, service_role;
