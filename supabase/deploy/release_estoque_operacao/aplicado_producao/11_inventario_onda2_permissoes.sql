ALTER FUNCTION public.trg_tarefa_execucao_estoque() SECURITY DEFINER;

REVOKE EXECUTE ON FUNCTION public.processar_movimento_estoque(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.processar_movimento_estoque(uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_inventario_finalizar_conferencia_endereco(uuid, uuid, uuid, numeric, text, date, date, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_inventario_finalizar_conferencia_endereco(uuid, uuid, uuid, numeric, text, date, date, uuid, uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_criar_inventario(uuid, uuid, uuid, uuid, text, enum_tipo_inventario, enum_execucao_inventario, uuid, uuid, uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_criar_inventario(uuid, uuid, uuid, uuid, text, enum_tipo_inventario, enum_execucao_inventario, uuid, uuid, uuid, uuid, integer, uuid) TO service_role;
