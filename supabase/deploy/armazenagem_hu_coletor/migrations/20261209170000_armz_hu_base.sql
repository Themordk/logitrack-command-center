-- Armazenagem de entrada com HU (Plano · Armazenagem de entrada com HU, aprovado em 09/12/2026).
-- Parte 1: cadastro (tamanho máximo de HU no endereço), reserva da sugestão e as regras de pulmão.
-- Decisões do dono: pulmão aceita HUs até o nº de paletes do endereço (total_pallet; vazio = 1);
-- caixa/volume também em porta-pallet; tamanho máximo de HU é campo novo do endereço.

ALTER TABLE public.endereco ADD COLUMN IF NOT EXISTS tamanho_max_hu public.enum_tamanho_hu;
COMMENT ON COLUMN public.endereco.tamanho_max_hu IS 'Maior tamanho de HU que o endereço comporta (P a EG). Vazio = sem limite de tamanho.';

-- Reserva do pulmão sugerido para uma HU (10 min): dois armazenistas não recebem o mesmo endereço
CREATE TABLE IF NOT EXISTS public.armz_reserva_endereco (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenant(id),
  endereco_id uuid NOT NULL REFERENCES public.endereco(id) ON DELETE CASCADE,
  hu_id uuid NOT NULL REFERENCES public.hu(id) ON DELETE CASCADE,
  usuario_id uuid REFERENCES public.usuario(id),
  expira_em timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_armz_reserva_hu UNIQUE (hu_id)
);
CREATE INDEX IF NOT EXISTS idx_armz_reserva_endereco ON public.armz_reserva_endereco (endereco_id, expira_em);
ALTER TABLE public.armz_reserva_endereco ENABLE ROW LEVEL SECURITY;  -- só pelas funções do banco
COMMENT ON TABLE public.armz_reserva_endereco IS 'Pulmão sugerido e guardado para uma HU por 10 minutos (rpc_coletor_hu_armazenagem). Sem acesso direto.';

-- Quantidade de um item do movimento que está em HU Aberta ou Fechada (não pode ir avulsa)
CREATE OR REPLACE FUNCTION public._fn_armz_qtd_em_hu(p_tenant uuid, p_mei uuid)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT COALESCE(sum(hi.quantidade), 0)
    FROM public.hu_item hi
    JOIN public.hu h ON h.id = hi.hu_id AND h.status IN ('ABERTA', 'FECHADA')
    JOIN public.tarefa_execucao te ON te.id = hi.tarefa_execucao_id
    JOIN public.tarefa tc ON tc.id = te.tarefa_id
   WHERE hi.tenant_id = p_tenant AND tc.id_documento_origem = p_mei;
$function$;

-- Perfil da HU para escolher o pulmão: tipo, tamanho, medidas, peso (estimado pelos produtos quando falta) e produto único
CREATE OR REPLACE FUNCTION public._fn_armz_hu_perfil(p_tenant uuid, p_hu uuid)
RETURNS TABLE(tipo text, tamanho text, tamanho_ord int, altura numeric, m3 numeric, peso numeric, peso_estimado boolean,
              produtos int, unidades numeric, produto_unico uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT h.tipo_hu::text, h.tamanho::text, array_position(enum_range(NULL::public.enum_tamanho_hu), h.tamanho),
         nullif(h.altura, 0), nullif(h.m3, 0),
         COALESCE(nullif(h.peso_bruto, 0), nullif(x.peso, 0)),
         nullif(h.peso_bruto, 0) IS NULL AND nullif(x.peso, 0) IS NOT NULL,
         COALESCE(x.produtos, 0), COALESCE(x.unidades, 0), x.produto_unico
    FROM public.hu h
    LEFT JOIN LATERAL (
      SELECT count(DISTINCT hi.produto_id)::int AS produtos, sum(hi.quantidade) AS unidades,
             sum(hi.quantidade * p.peso_bruto) AS peso,
             CASE WHEN count(DISTINCT hi.produto_id) = 1 THEN min(hi.produto_id::text)::uuid END AS produto_unico
        FROM public.hu_item hi JOIN public.produto p ON p.id = hi.produto_id
       WHERE hi.hu_id = h.id) x ON true
   WHERE h.id = p_hu AND h.tenant_id = p_tenant;
$function$;

-- Pulmões do armazém (ou um endereço só) com tudo o que decide se recebem a HU / o item solto.
-- Uma regra só para sugerir (_fn_armz_sugerir_pulmao) e para conferir o endereço lido (_fn_armz_pulmao_avaliar).
CREATE OR REPLACE FUNCTION public._fn_armz_pulmao_candidatos(p_tenant uuid, p_armazem uuid, p_hu uuid, p_produto uuid,
                                                             p_endereco uuid DEFAULT NULL)
RETURNS TABLE(endereco_id uuid, descricao text, codigo_endereco numeric, rua int, predio int, nivel int, apto int,
              tipo_endereco text, codigo_basico text, posicoes int, livres int, ok_posicao boolean,
              ok_estrutura boolean, ok_tamanho boolean, ok_altura boolean, ok_peso boolean, ok_m3 boolean,
              falta_medida boolean, mesmo_produto boolean, curva_igual boolean, distancia int, sobra int,
              estrutura text, tamanho_max text, e_altura numeric, e_peso numeric, e_m3 numeric,
              hu_tipo text, hu_tamanho text, hu_altura numeric, hu_peso numeric, hu_m3 numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH hp AS (SELECT * FROM public._fn_armz_hu_perfil(p_tenant, p_hu)),
  prod AS (SELECT COALESCE((SELECT hp.produto_unico FROM hp), p_produto) AS produto_id),
  pk AS (SELECT e.rua, e.predio FROM public.picking_produto pp JOIN public.endereco e ON e.id = pp.endereco_id
          WHERE pp.tenant_id = p_tenant AND pp.armazem_id = p_armazem AND pp.ativo
            AND pp.produto_id = (SELECT prod.produto_id FROM prod)
          ORDER BY e.rua, e.predio LIMIT 1),
  cv AS (SELECT p.curva_acesso FROM public.produto p WHERE p.id = (SELECT prod.produto_id FROM prod))
  SELECT e.id, e.descricao, e.codigo_endereco, e.rua, e.predio, e.nivel, e.apto, e.tipo_endereco::text,
         CASE WHEN e.armazem_id IS DISTINCT FROM p_armazem THEN 'ENDERECO_OUTRO_ARMAZEM'
              WHEN NOT COALESCE(e.ativo, false) THEN 'ENDERECO_INATIVO'
              WHEN e.situacao::text IN ('BLOQUEADO', 'BLOQUEADO_INVENTARIO') THEN 'ENDERECO_BLOQUEADO'
              WHEN e.tipo_endereco::text <> 'PULMAO' THEN 'ENDERECO_NAO_PULMAO'
              WHEN s.tipo::text IS DISTINCT FROM 'PULMAO' THEN 'SETOR_NAO_PULMAO' END,
         pos.posicoes, pos.posicoes - pos.usadas,
         (pos.posicoes - pos.usadas > 0) OR (p_hu IS NULL AND pos.produto_solto),
         CASE WHEN e.tipo_estrutura IS NULL OR hp.tipo IS NULL THEN true
              WHEN hp.tipo = 'PALLET' THEN e.tipo_estrutura::text IN ('PORTA PALLET', 'BLOCADO', 'DRIVE IN')
              ELSE e.tipo_estrutura::text IN ('PRATELEIRA', 'FLOW RACK', 'MEZANINO', 'PORTA PALLET') END,
         e.tamanho_max_hu IS NULL OR hp.tamanho_ord IS NULL
           OR hp.tamanho_ord <= array_position(enum_range(NULL::public.enum_tamanho_hu), e.tamanho_max_hu),
         nullif(e.altura, 0) IS NULL OR hp.altura IS NULL OR hp.altura <= e.altura,
         nullif(e.peso_total, 0) IS NULL OR hp.peso IS NULL OR hp.peso <= e.peso_total,
         nullif(e.m3, 0) IS NULL OR hp.m3 IS NULL OR hp.m3 <= e.m3,
         p_hu IS NOT NULL AND NOT ((e.tamanho_max_hu IS NOT NULL AND hp.tamanho_ord IS NOT NULL)
                                   OR (nullif(e.altura, 0) IS NOT NULL AND hp.altura IS NOT NULL)
                                   OR (nullif(e.m3, 0) IS NOT NULL AND hp.m3 IS NOT NULL)),
         pos.mesmo_produto,
         e.curva_acesso IS NOT NULL AND e.curva_acesso = (SELECT cv.curva_acesso FROM cv),
         CASE WHEN pk.rua IS NULL OR e.rua IS NULL THEN NULL
              ELSE abs(e.rua - pk.rua) * 1000 + abs(COALESCE(e.predio, 0) - COALESCE(pk.predio, 0)) END,
         CASE WHEN e.tamanho_max_hu IS NOT NULL AND hp.tamanho_ord IS NOT NULL
              THEN array_position(enum_range(NULL::public.enum_tamanho_hu), e.tamanho_max_hu) - hp.tamanho_ord END,
         e.tipo_estrutura::text, e.tamanho_max_hu::text, nullif(e.altura, 0), nullif(e.peso_total, 0), nullif(e.m3, 0),
         hp.tipo, hp.tamanho, hp.altura, hp.peso, hp.m3
    FROM public.endereco e
    LEFT JOIN public.setor s ON s.id = e.setor_id
    LEFT JOIN hp ON true
    LEFT JOIN pk ON true
    CROSS JOIN LATERAL (
      SELECT GREATEST(COALESCE(e.total_pallet, 0), 1) AS posicoes,
             (SELECT count(*) FROM public.hu h2
               WHERE h2.tenant_id = p_tenant AND h2.endereco_id = e.id AND h2.status = 'ARMAZENADA'
                 AND h2.id IS DISTINCT FROM p_hu)::int
             + CASE WHEN EXISTS (SELECT 1 FROM public.estoque_geral eg
                                  WHERE eg.tenant_id = p_tenant AND eg.endereco_id = e.id AND eg.quantidade_total > 0
                                    AND (eg.hu_id IS NULL OR eg.hu_id = public.hu_padrao())) THEN 1 ELSE 0 END
             + (SELECT count(*) FROM public.armz_reserva_endereco r
                 WHERE r.endereco_id = e.id AND r.expira_em > now() AND r.hu_id IS DISTINCT FROM p_hu)::int AS usadas,
             EXISTS (SELECT 1 FROM public.estoque_geral eg
                      WHERE eg.tenant_id = p_tenant AND eg.endereco_id = e.id AND eg.quantidade_total > 0
                        AND eg.produto_id = (SELECT prod.produto_id FROM prod)) AS mesmo_produto,
             EXISTS (SELECT 1 FROM public.estoque_geral eg
                      WHERE eg.tenant_id = p_tenant AND eg.endereco_id = e.id AND eg.quantidade_total > 0
                        AND (eg.hu_id IS NULL OR eg.hu_id = public.hu_padrao())
                        AND eg.produto_id = (SELECT prod.produto_id FROM prod)) AS produto_solto
    ) pos
   WHERE e.tenant_id = p_tenant
     AND ((p_endereco IS NOT NULL AND e.id = p_endereco)
          OR (p_endereco IS NULL AND e.armazem_id = p_armazem AND e.tipo_endereco = 'PULMAO' AND e.ativo));
$function$;

-- Até p_limite pulmões que recebem a HU (ou o item solto), na ordem das regras do plano
CREATE OR REPLACE FUNCTION public._fn_armz_sugerir_pulmao(p_tenant uuid, p_armazem uuid, p_hu uuid, p_produto uuid,
                                                          p_limite int DEFAULT 3)
RETURNS TABLE(endereco_id uuid, endereco text, codigo_endereco numeric, motivo text, falta_medida boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT c.endereco_id, c.descricao, c.codigo_endereco,
         concat_ws(' · ',
           CASE WHEN c.livres <= 0 THEN 'Já tem o produto solto'
                WHEN c.livres >= c.posicoes THEN 'Livre'
                ELSE format('%s de %s posições livres', c.livres, c.posicoes) END,
           lower(c.estrutura),
           CASE WHEN c.tamanho_max IS NOT NULL THEN 'comporta HU até ' || c.tamanho_max END,
           CASE WHEN c.mesmo_produto AND c.livres > 0 THEN 'já tem o produto' END,
           CASE WHEN c.distancia IS NOT NULL AND c.distancia < 1000 THEN 'mesma rua do picking do produto' END,
           CASE WHEN c.curva_igual THEN 'curva de acesso do produto' END),
         c.falta_medida
    FROM public._fn_armz_pulmao_candidatos(p_tenant, p_armazem, p_hu, p_produto) c
   WHERE c.codigo_basico IS NULL AND c.ok_posicao AND c.ok_estrutura AND c.ok_tamanho
     AND c.ok_altura AND c.ok_peso AND c.ok_m3
   ORDER BY c.falta_medida, c.mesmo_produto DESC, c.curva_igual DESC, c.distancia NULLS LAST, c.sobra NULLS LAST,
            c.rua, c.predio, c.nivel, c.apto
   LIMIT GREATEST(p_limite, 1);
$function$;

-- Confere um pulmão lido para a HU: aceito ou o motivo da recusa
CREATE OR REPLACE FUNCTION public._fn_armz_pulmao_avaliar(p_tenant uuid, p_armazem uuid, p_hu uuid, p_endereco uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c record; v_cod text; v_msg text;
  fmt_num CONSTANT text := 'FM999G990D99';
BEGIN
  SELECT * INTO c FROM public._fn_armz_pulmao_candidatos(p_tenant, p_armazem, p_hu, NULL, p_endereco) LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', 'ENDERECO_NAO_ENCONTRADO', 'mensagem', 'Endereço não encontrado.');
  END IF;
  IF c.codigo_basico IS NOT NULL THEN
    v_cod := c.codigo_basico;
    v_msg := CASE v_cod
      WHEN 'ENDERECO_OUTRO_ARMAZEM' THEN format('O endereço %s é de outro armazém.', c.descricao)
      WHEN 'ENDERECO_INATIVO' THEN format('O endereço %s está inativo.', c.descricao)
      WHEN 'ENDERECO_BLOQUEADO' THEN format('O endereço %s está bloqueado.', c.descricao)
      WHEN 'ENDERECO_NAO_PULMAO' THEN format('O endereço %s não é de pulmão.', c.descricao)
      ELSE format('O endereço %s não fica num setor de pulmão.', c.descricao) END;
  ELSIF NOT c.ok_posicao THEN
    v_cod := 'ENDERECO_OCUPADO';
    v_msg := format('O endereço %s não tem posição livre (%s de %s ocupadas).', c.descricao,
                    LEAST(c.posicoes - c.livres, c.posicoes), c.posicoes);
  ELSIF NOT c.ok_estrutura THEN
    v_cod := 'ESTRUTURA_INCOMPATIVEL';
    v_msg := format('HU do tipo %s não vai em %s (%s).', lower(c.hu_tipo), lower(c.estrutura), c.descricao);
  ELSIF NOT c.ok_tamanho THEN
    v_cod := 'HU_NAO_CABE';
    v_msg := format('A HU é tamanho %s e o endereço %s comporta até %s.', c.hu_tamanho, c.descricao, c.tamanho_max);
  ELSIF NOT c.ok_altura THEN
    v_cod := 'HU_NAO_CABE';
    v_msg := format('A HU tem %s m de altura e o endereço %s, %s m.', trim(to_char(c.hu_altura, fmt_num)), c.descricao, trim(to_char(c.e_altura, fmt_num)));
  ELSIF NOT c.ok_peso THEN
    v_cod := 'HU_NAO_CABE';
    v_msg := format('A HU pesa %s kg e o endereço %s aguenta %s kg.', trim(to_char(c.hu_peso, fmt_num)), c.descricao, trim(to_char(c.e_peso, fmt_num)));
  ELSIF NOT c.ok_m3 THEN
    v_cod := 'HU_NAO_CABE';
    v_msg := format('A HU ocupa %s m³ e o endereço %s comporta %s m³.', trim(to_char(c.hu_m3, fmt_num)), c.descricao, trim(to_char(c.e_m3, fmt_num)));
  END IF;
  IF v_cod IS NOT NULL THEN
    RETURN jsonb_build_object('aceito', false, 'codigo', v_cod, 'mensagem', v_msg, 'endereco', c.descricao);
  END IF;
  RETURN jsonb_build_object('aceito', true, 'codigo', 'ENDERECO_ACEITO', 'endereco', c.descricao,
    'mensagem', format('Pulmão %s aceito.', c.descricao), 'falta_medida', c.falta_medida,
    'livres', c.livres, 'posicoes', c.posicoes);
END $function$;

-- Guarda o pulmão sugerido para a HU por 10 minutos (troca a reserva anterior da mesma HU)
CREATE OR REPLACE FUNCTION public._fn_armz_reservar(p_tenant uuid, p_endereco uuid, p_hu uuid, p_usuario uuid)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_ate timestamptz;
BEGIN
  DELETE FROM public.armz_reserva_endereco WHERE expira_em < now() - interval '1 day';
  INSERT INTO public.armz_reserva_endereco (tenant_id, endereco_id, hu_id, usuario_id, expira_em)
  VALUES (p_tenant, p_endereco, p_hu, p_usuario, now() + interval '10 minutes')
  ON CONFLICT (hu_id) DO UPDATE SET endereco_id = EXCLUDED.endereco_id, usuario_id = EXCLUDED.usuario_id,
                                    expira_em = EXCLUDED.expira_em, created_at = now()
  RETURNING expira_em INTO v_ate;
  RETURN v_ate;
END $function$;

-- HU para um picking: quanto de cada item vai (só produto cujo picking é este endereço, até o máximo)
CREATE OR REPLACE FUNCTION public._fn_armz_hu_picking(p_tenant uuid, p_hu uuid, p_endereco uuid)
RETURNS TABLE(hu_item_id uuid, produto_id uuid, sku text, descricao text, quantidade numeric, lote text, validade date,
              fabricacao date, movimento_entrada_id uuid, tarefa_armz_id uuid, armz_restante numeric, para_picking numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH it AS (
    SELECT i.*, pp.est_maximo,
           (SELECT COALESCE(sum(eg.quantidade_disponivel), 0) FROM public.estoque_geral eg
             WHERE eg.tenant_id = p_tenant AND eg.produto_id = i.produto_id AND eg.endereco_id = p_endereco) AS saldo,
           pp.produto_id IS NOT NULL AS e_do_produto,
           COALESCE(sum(i.quantidade) OVER (PARTITION BY i.produto_id ORDER BY i.hu_item_id
                                            ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS antes
      FROM public._fn_hu_itens_armazenagem(p_tenant, p_hu) i
      LEFT JOIN LATERAL (SELECT pp0.produto_id, pp0.est_maximo FROM public.picking_produto pp0
                          WHERE pp0.tenant_id = p_tenant AND pp0.produto_id = i.produto_id
                            AND pp0.endereco_id = p_endereco AND pp0.ativo LIMIT 1) pp ON true
  )
  SELECT it.hu_item_id, it.produto_id, it.sku, it.descricao, it.quantidade, it.lote, it.validade, it.fabricacao,
         it.movimento_entrada_id, it.tarefa_armz_id, it.armz_restante,
         CASE WHEN NOT it.e_do_produto THEN 0
              WHEN COALESCE(it.est_maximo, 0) <= 0 THEN it.quantidade
              ELSE GREATEST(LEAST(it.quantidade, it.est_maximo - it.saldo - it.antes), 0) END
    FROM it;
$function$;

REVOKE ALL ON FUNCTION public._fn_armz_qtd_em_hu(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_armz_hu_perfil(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_armz_pulmao_candidatos(uuid, uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_armz_sugerir_pulmao(uuid, uuid, uuid, uuid, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_armz_pulmao_avaliar(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_armz_reservar(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_armz_hu_picking(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
