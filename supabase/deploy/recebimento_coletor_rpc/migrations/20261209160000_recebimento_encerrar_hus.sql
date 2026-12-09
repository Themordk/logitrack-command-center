-- Recebimento: HUs abertas não ficam para trás quando a conferência termina (pedido do dono, 09/12/2026).
-- Ao finalizar a conferência de um movimento (conferencia_finalizada_em gravado, por qualquer caminho:
-- coletor, fila offline ou web), as HUs Abertas do recebimento são encerradas no mesmo instante:
--   · com itens  -> Fechada (evento FECHADA, origem FINALIZAR_CONFERENCIA)
--   · vazias, criadas para este movimento -> Descartada (evento DESCARTADA, mesmo motivo de texto)
-- Roda antes da armazenagem automática de finalizar_conferencia_entrada_movimento (o UPDATE do passo 5
-- dispara o gatilho), então a armazenagem já encontra as HUs fechadas.

-- HUs Abertas ligadas ao movimento: criadas para ele ou com item conferido nele
CREATE OR REPLACE FUNCTION public._fn_recebimento_hus_abertas(p_tenant uuid, p_movimento uuid)
RETURNS TABLE (hu_id uuid, codigo_hu text, qtd_itens int, criada_no_movimento boolean)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT h.id, h.codigo_hu,
         (SELECT count(*)::int FROM public.hu_item i WHERE i.hu_id = h.id),
         h.movimento_entrada_id IS NOT DISTINCT FROM p_movimento
    FROM public.hu h
   WHERE h.tenant_id = p_tenant
     AND h.status = 'ABERTA'
     AND h.id <> public.hu_padrao()
     AND (h.movimento_entrada_id = p_movimento
          OR EXISTS (SELECT 1
                       FROM public.hu_item i
                       JOIN public.tarefa_execucao te ON te.id = i.tarefa_execucao_id
                       JOIN public.tarefa t ON t.id = te.tarefa_id
                       JOIN public.movimento_entrada_item mei ON mei.id = t.id_documento_origem
                      WHERE i.hu_id = h.id AND mei.movimento_entrada_id = p_movimento));
$function$;

-- Fecha as HUs com itens e descarta as vazias criadas para o movimento. Devolve as contagens.
CREATE OR REPLACE FUNCTION public._fn_recebimento_encerrar_hus(p_tenant uuid, p_movimento uuid, p_usuario uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE r record; v_num numeric; v_fechadas int := 0; v_descartadas int := 0;
BEGIN
  SELECT numero_movimento INTO v_num FROM public.movimento_entrada WHERE id = p_movimento;
  FOR r IN
    SELECT a.*, h.status
      FROM public._fn_recebimento_hus_abertas(p_tenant, p_movimento) a
      JOIN public.hu h ON h.id = a.hu_id
     ORDER BY a.codigo_hu
       FOR UPDATE OF h
  LOOP
    IF r.qtd_itens > 0 THEN
      UPDATE public.hu SET status = 'FECHADA', fechada_em = now(), updated_by = p_usuario WHERE id = r.hu_id;
      PERFORM public._fn_hu_evento(p_tenant, r.hu_id, 'FECHADA', 'ABERTA', 'FECHADA', p_usuario,
        format('Fechada ao finalizar a conferência do movimento %s.', v_num),
        jsonb_build_object('qtd_itens', r.qtd_itens, 'origem', 'FINALIZAR_CONFERENCIA', 'movimento_entrada_id', p_movimento));
      v_fechadas := v_fechadas + 1;
    ELSIF r.criada_no_movimento
          AND NOT EXISTS (SELECT 1 FROM public.estoque_geral eg WHERE eg.hu_id = r.hu_id AND eg.quantidade_total <> 0) THEN
      UPDATE public.hu SET status = 'DESCARTADA', disponibilidade = 'DESCARTADA', ativo = false,
             encerrada_em = now(), updated_by = p_usuario WHERE id = r.hu_id;
      PERFORM public._fn_hu_evento(p_tenant, r.hu_id, 'DESCARTADA', 'ABERTA', 'DESCARTADA', p_usuario,
        format('Gerada e não usada na conferência do movimento %s.', v_num),
        jsonb_build_object('origem', 'FINALIZAR_CONFERENCIA', 'movimento_entrada_id', p_movimento));
      v_descartadas := v_descartadas + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('hus_fechadas', v_fechadas, 'hus_descartadas', v_descartadas);
END $function$;

CREATE OR REPLACE FUNCTION public.trg_fn_mov_entrada_encerrar_hus()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._fn_recebimento_encerrar_hus(NEW.tenant_id, NEW.id, NEW.conferencia_finalizada_por);
  RETURN NULL;
END $function$;

DROP TRIGGER IF EXISTS trg_mov_entrada_encerrar_hus ON public.movimento_entrada;
CREATE TRIGGER trg_mov_entrada_encerrar_hus
  AFTER UPDATE OF conferencia_finalizada_em ON public.movimento_entrada
  FOR EACH ROW
  WHEN (NEW.conferencia_finalizada_em IS NOT NULL
        AND NEW.conferencia_finalizada_em IS DISTINCT FROM OLD.conferencia_finalizada_em)
  EXECUTE FUNCTION public.trg_fn_mov_entrada_encerrar_hus();

REVOKE ALL ON FUNCTION public._fn_recebimento_hus_abertas(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._fn_recebimento_encerrar_hus(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_fn_mov_entrada_encerrar_hus() FROM PUBLIC, anon, authenticated;
