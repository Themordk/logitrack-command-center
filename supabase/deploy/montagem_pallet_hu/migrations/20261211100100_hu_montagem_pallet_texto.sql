-- Texto do evento ACIMA_DO_PALLET em pt-BR ("36 un.", não "36.00 un.").
CREATE OR REPLACE FUNCTION public._fn_hu_item_acima_pallet()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_status text; v_pp record; v_ocup numeric; v_exc numeric; v_add numeric; v_usuario uuid; v_sku text;
BEGIN
  v_add := NEW.quantidade - CASE WHEN TG_OP = 'UPDATE' THEN COALESCE(OLD.quantidade, 0) ELSE 0 END;
  IF v_add <= 0 OR NEW.hu_id = public.hu_padrao() THEN RETURN NEW; END IF;
  SELECT h.status::text INTO v_status FROM public.hu h WHERE h.id = NEW.hu_id;
  IF v_status IS DISTINCT FROM 'ABERTA' THEN RETURN NEW; END IF;
  SELECT * INTO v_pp FROM public._fn_hu_padrao_pallet(NEW.produto_id);
  IF NOT COALESCE(v_pp.tem_padrao, false) THEN RETURN NEW; END IF;
  SELECT COALESCE(sum(o.fracao), 0) INTO v_ocup FROM public._fn_hu_ocupacao(NEW.tenant_id, NEW.hu_id) o;
  IF v_ocup <= 1 THEN RETURN NEW; END IF;
  -- Excesso em unidades deste produto (num pallet de um produto só = o que passou do pallet)
  v_exc := least((v_ocup - 1) * v_pp.un_por_pallet, v_add);
  SELECT u.id INTO v_usuario FROM public.usuario u WHERE u.auth_user_id = auth.uid() AND u.tenant_id = NEW.tenant_id LIMIT 1;
  SELECT p.sku INTO v_sku FROM public.produto p WHERE p.id = NEW.produto_id;
  PERFORM public._fn_hu_evento(NEW.tenant_id, NEW.hu_id, 'ACIMA_DO_PALLET', v_status, v_status,
    COALESCE(v_usuario, NEW.created_by),
    format('%s: %s un. acima do pallet do produto (%s cx de %s un.).', v_sku,
           replace(trim_scale(round(v_exc, 2))::text, '.', ','), v_pp.cx_por_pallet, trim_scale(v_pp.un_por_caixa)),
    jsonb_build_object('produto_id', NEW.produto_id, 'sku', v_sku, 'adicionado_un', v_add,
      'excesso_un', trim_scale(round(v_exc, 2)), 'excesso_cx', trim_scale(round(v_exc / v_pp.un_por_caixa, 2)),
      'ocupacao', round(v_ocup, 4), 'un_por_pallet', v_pp.un_por_pallet, 'cx_por_pallet', v_pp.cx_por_pallet));
  RETURN NEW;
END $function$;
