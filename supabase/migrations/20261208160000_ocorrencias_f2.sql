-- =====================================================================================
-- Ocorrências Operacionais · Fase 2 — coletor
-- Pré-requisito: Fase 1 (20261208120000_ocorrencias_f1).
--
-- O que entra
--   1. Catálogo: 2 leituras erradas novas (produto fora do movimento na armazenagem e produto
--      errado no inventário). As telas do coletor passam a chamar fn_ocorrencia_disparar.
--   2. Pontos de registro: em quais áreas do coletor aparece o botão "Registrar ocorrência".
--      Catálogo global de pontos + configuração do cliente (todos os armazéns ou um armazém),
--      com o mesmo histórico das regras. Sem configuração, o botão aparece (como hoje).
--      Corte na separação e ocorrência na parada de entrega são fluxos obrigatórios: ficam fora.
--   3. RPCs: rpc_ocorrencia_pontos_listar / _ponto_salvar / _ponto_restaurar (tela de regras)
--      e rpc_coletor_ocorrencia_pontos (coletor; qualquer usuário do cliente).
-- Nenhuma função existente muda.
-- =====================================================================================

-- 1. Leituras erradas novas
INSERT INTO public.ocorrencia_evento_catalogo
  (codigo, etapa, descricao, fonte, obrigatorio, resultado_padrao, limite_padrao, janela_padrao_min, contar_por_padrao, tipo_padrao, funcoes_origem, ordem)
VALUES
  ('ARMZ.PRODUTO_FORA_MOVIMENTO', 'ARMAZENAGEM', 'Produto lido não tem armazenagem pendente no movimento', 'COLETOR', false, 'TRATAR', 2, 60, 'OPERADOR', 'PRODUTO_INCORRETO', '{}', 21),
  ('INV.PRODUTO_INCORRETO',       'INVENTARIO',  'Produto lido diferente do esperado no inventário', 'COLETOR', false, 'TRATAR', 2, 60, 'OPERADOR', 'PRODUTO_INCORRETO', '{}', 51)
ON CONFLICT (codigo) DO UPDATE SET
  etapa = EXCLUDED.etapa, descricao = EXCLUDED.descricao, fonte = EXCLUDED.fonte, obrigatorio = EXCLUDED.obrigatorio,
  resultado_padrao = EXCLUDED.resultado_padrao, limite_padrao = EXCLUDED.limite_padrao,
  janela_padrao_min = EXCLUDED.janela_padrao_min, contar_por_padrao = EXCLUDED.contar_por_padrao,
  tipo_padrao = EXCLUDED.tipo_padrao, funcoes_origem = EXCLUDED.funcoes_origem, ordem = EXCLUDED.ordem;

-- 2. Pontos de registro
CREATE TABLE IF NOT EXISTS public.ocorrencia_ponto_catalogo (
  codigo          text PRIMARY KEY,
  area            text NOT NULL,
  descricao       text NOT NULL,
  telas           text NOT NULL,
  visivel_padrao  boolean NOT NULL DEFAULT true,
  ordem           integer NOT NULL DEFAULT 100,
  ativo           boolean NOT NULL DEFAULT true
);
COMMENT ON TABLE public.ocorrencia_ponto_catalogo IS
  'Áreas do coletor que mostram o botão Registrar ocorrência. Mantido pelo desenvolvimento; o cliente liga/desliga em ocorrencia_ponto_config.';

INSERT INTO public.ocorrencia_ponto_catalogo (codigo, area, descricao, telas, visivel_padrao, ordem) VALUES
  ('COLETOR.INICIO',      'Início',        'Tela inicial do coletor',                   'Início', true, 10),
  ('COLETOR.RECEBIMENTO', 'Recebimento',   'Recebimento e conferência de entrada',      'Menu, lista de movimentos, volumes, conferência, resumo e concluído', true, 20),
  ('COLETOR.ARMAZENAGEM', 'Armazenagem',   'Armazenagem',                               'Painel, movimentos, itens, início, execução e concluído', true, 30),
  ('COLETOR.CONFERENCIA', 'Conferência',   'Conferência de saída',                      'Itens e produto', true, 40),
  ('COLETOR.ABASTECIMENTO','Abastecimento','Abastecimento de picking',                  'Coleta e destino', true, 50),
  ('COLETOR.INVENTARIO',  'Inventário',    'Contagem de inventário',                    'Endereço e produto', true, 60)
ON CONFLICT (codigo) DO UPDATE SET area = EXCLUDED.area, descricao = EXCLUDED.descricao, telas = EXCLUDED.telas,
  visivel_padrao = EXCLUDED.visivel_padrao, ordem = EXCLUDED.ordem;

CREATE TABLE IF NOT EXISTS public.ocorrencia_ponto_config (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES public.tenant(id),
  armazem_id   uuid REFERENCES public.armazem(id),
  ponto_codigo text NOT NULL REFERENCES public.ocorrencia_ponto_catalogo(codigo),
  visivel      boolean NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ocorrencia_ponto_config_escopo
  ON public.ocorrencia_ponto_config (tenant_id, ponto_codigo, coalesce(armazem_id, '00000000-0000-0000-0000-000000000000'::uuid));
COMMENT ON TABLE public.ocorrencia_ponto_config IS
  'Botão Registrar ocorrência por área do coletor. armazem_id nulo = todos os armazéns; o do armazém vence. Sem linha vale o padrão do catálogo. '
  'Gravação só por rpc_ocorrencia_ponto_salvar / _restaurar (histórico em ocorrencia_regra_historico com evento_codigo PONTO:<codigo>).';

-- Visibilidade efetiva: armazém > todos os armazéns > padrão
CREATE OR REPLACE FUNCTION public._fn_ocorrencia_pontos_efetivos(p_tenant_id uuid, p_armazem_id uuid)
RETURNS TABLE (codigo text, visivel boolean, origem text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT c.codigo,
         coalesce(ca.visivel, ct.visivel, c.visivel_padrao),
         CASE WHEN ca.id IS NOT NULL THEN 'ARMAZEM' WHEN ct.id IS NOT NULL THEN 'TODOS' ELSE 'PADRAO' END
    FROM ocorrencia_ponto_catalogo c
    LEFT JOIN ocorrencia_ponto_config ct ON ct.tenant_id = p_tenant_id AND ct.ponto_codigo = c.codigo AND ct.armazem_id IS NULL
    LEFT JOIN ocorrencia_ponto_config ca ON ca.tenant_id = p_tenant_id AND ca.ponto_codigo = c.codigo
                                        AND p_armazem_id IS NOT NULL AND ca.armazem_id = p_armazem_id
   WHERE c.ativo
   ORDER BY c.ordem;
$function$;
REVOKE ALL ON FUNCTION public._fn_ocorrencia_pontos_efetivos(uuid, uuid) FROM public, anon, authenticated;

-- 3. Coletor: mapa {codigo: visivel}. Qualquer usuário do cliente (o operador precisa saber se mostra o botão).
CREATE OR REPLACE FUNCTION public.rpc_coletor_ocorrencia_pontos(p_armazem_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_current_tenant();
  v_armazem uuid := p_armazem_id;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SESSAO_SEM_TENANT', 'mensagem', 'Sessão sem empresa válida. Entre novamente.')::text;
  END IF;
  IF v_armazem IS NOT NULL AND NOT EXISTS (SELECT 1 FROM armazem WHERE id = v_armazem AND tenant_id = v_tenant) THEN
    v_armazem := NULL;
  END IF;
  RETURN coalesce((SELECT jsonb_object_agg(e.codigo, e.visivel) FROM public._fn_ocorrencia_pontos_efetivos(v_tenant, v_armazem) e), '{}'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.rpc_coletor_ocorrencia_pontos(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_coletor_ocorrencia_pontos(uuid) TO authenticated, service_role;

-- Tela de regras: lista com padrão, regra geral e do armazém
CREATE OR REPLACE FUNCTION public.rpc_ocorrencia_pontos_listar(p_armazem_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_current_tenant();
BEGIN
  IF v_tenant IS NULL OR NOT public.fn_ocorrencia_acesso(v_tenant, ARRAY['web.ocorrencias.regras'], 'READ') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SEM_PERMISSAO_MODULO',
      'mensagem', 'Seu perfil não tem acesso às regras de ocorrência. Fale com o administrador.')::text;
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'codigo', c.codigo, 'area', c.area, 'descricao', c.descricao, 'telas', c.telas, 'visivel_padrao', c.visivel_padrao,
      'todos', (SELECT ct.visivel FROM ocorrencia_ponto_config ct WHERE ct.tenant_id = v_tenant AND ct.ponto_codigo = c.codigo AND ct.armazem_id IS NULL),
      'armazem', CASE WHEN p_armazem_id IS NULL THEN NULL ELSE
                   (SELECT ca.visivel FROM ocorrencia_ponto_config ca WHERE ca.tenant_id = v_tenant AND ca.ponto_codigo = c.codigo AND ca.armazem_id = p_armazem_id) END
    ) ORDER BY c.ordem)
      FROM ocorrencia_ponto_catalogo c WHERE c.ativo), '[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.rpc_ocorrencia_pontos_listar(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ocorrencia_pontos_listar(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_ocorrencia_ponto_salvar(p_ponto_codigo text, p_armazem_id uuid, p_visivel boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_current_tenant();
  v_usuario uuid := public.fn_audit_usuario_atual();
  v_antes   jsonb;
  v_depois  public.ocorrencia_ponto_config%ROWTYPE;
BEGIN
  IF v_tenant IS NULL OR NOT public.fn_ocorrencia_acesso(v_tenant, ARRAY['web.ocorrencias.regras'], 'UPDATE') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SEM_PERMISSAO_MODULO',
      'mensagem', 'Seu perfil não pode alterar regras de ocorrência. Fale com o administrador.')::text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ocorrencia_ponto_catalogo WHERE codigo = p_ponto_codigo AND ativo) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA', 'mensagem', 'Área do coletor desconhecida.')::text;
  END IF;
  IF p_visivel IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA', 'mensagem', 'Informe se o botão aparece.')::text;
  END IF;
  IF p_armazem_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM armazem WHERE id = p_armazem_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'OCORRENCIA_REGRA_INVALIDA', 'mensagem', 'Armazém inválido.')::text;
  END IF;

  SELECT to_jsonb(c) INTO v_antes FROM ocorrencia_ponto_config c
   WHERE c.tenant_id = v_tenant AND c.ponto_codigo = p_ponto_codigo AND c.armazem_id IS NOT DISTINCT FROM p_armazem_id;

  INSERT INTO ocorrencia_ponto_config (tenant_id, armazem_id, ponto_codigo, visivel, created_by, updated_by)
  VALUES (v_tenant, p_armazem_id, p_ponto_codigo, p_visivel, v_usuario, v_usuario)
  ON CONFLICT (tenant_id, ponto_codigo, coalesce(armazem_id, '00000000-0000-0000-0000-000000000000'::uuid)) DO UPDATE SET
    visivel = EXCLUDED.visivel, updated_at = now(), updated_by = v_usuario
  RETURNING * INTO v_depois;

  INSERT INTO ocorrencia_regra_historico (tenant_id, evento_codigo, armazem_id, antes, depois, usuario_id)
  VALUES (v_tenant, 'PONTO:' || p_ponto_codigo, p_armazem_id, v_antes, to_jsonb(v_depois), v_usuario);

  RETURN jsonb_build_object('sucesso', true, 'visivel', v_depois.visivel);
END;
$function$;
REVOKE ALL ON FUNCTION public.rpc_ocorrencia_ponto_salvar(text, uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ocorrencia_ponto_salvar(text, uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_ocorrencia_ponto_restaurar(p_ponto_codigo text, p_armazem_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant  uuid := public.get_current_tenant();
  v_usuario uuid := public.fn_audit_usuario_atual();
  v_antes   jsonb;
BEGIN
  IF v_tenant IS NULL OR NOT public.fn_ocorrencia_acesso(v_tenant, ARRAY['web.ocorrencias.regras'], 'UPDATE') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object('codigo', 'SEM_PERMISSAO_MODULO',
      'mensagem', 'Seu perfil não pode alterar regras de ocorrência. Fale com o administrador.')::text;
  END IF;
  DELETE FROM ocorrencia_ponto_config c
   WHERE c.tenant_id = v_tenant AND c.ponto_codigo = p_ponto_codigo AND c.armazem_id IS NOT DISTINCT FROM p_armazem_id
  RETURNING to_jsonb(c) INTO v_antes;
  IF v_antes IS NOT NULL THEN
    INSERT INTO ocorrencia_regra_historico (tenant_id, evento_codigo, armazem_id, antes, depois, usuario_id)
    VALUES (v_tenant, 'PONTO:' || p_ponto_codigo, p_armazem_id, v_antes, NULL, v_usuario);
  END IF;
  RETURN jsonb_build_object('sucesso', true, 'restaurada', v_antes IS NOT NULL);
END;
$function$;
REVOKE ALL ON FUNCTION public.rpc_ocorrencia_ponto_restaurar(text, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.rpc_ocorrencia_ponto_restaurar(text, uuid) TO authenticated, service_role;

-- 4. Segurança
ALTER TABLE public.ocorrencia_ponto_catalogo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocorrencia_ponto_config   ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ocorrencia_ponto_catalogo_leitura ON public.ocorrencia_ponto_catalogo;
CREATE POLICY ocorrencia_ponto_catalogo_leitura ON public.ocorrencia_ponto_catalogo FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS ocorrencia_ponto_config_leitura ON public.ocorrencia_ponto_config;
CREATE POLICY ocorrencia_ponto_config_leitura ON public.ocorrencia_ponto_config
  FOR SELECT TO authenticated USING (tenant_id = (SELECT public.get_current_tenant()));
REVOKE ALL ON public.ocorrencia_ponto_catalogo, public.ocorrencia_ponto_config FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
    ON public.ocorrencia_ponto_catalogo, public.ocorrencia_ponto_config FROM authenticated;
GRANT SELECT ON public.ocorrencia_ponto_catalogo, public.ocorrencia_ponto_config TO authenticated;
