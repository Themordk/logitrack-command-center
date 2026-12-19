-- Cadastro de usuário: armazém, turno e zona de atividade precisam ser da empresa do usuário (dono, 19/12/2026).
-- Armazém é da empresa (armazem.empresa_id); turno e zona são do armazém (turnos.armazem_id, zona_atividade.armazem_id).
-- O gatilho só roda quando o comando grava empresa_id, armazem_id, turno_id ou zona_atividade_separacao
-- (cadastro, edição e a função create-usuario); login, sessão e demais rotinas não passam por ele.
-- Usuário que já está incoerente continua operando e passa a ser corrigido na próxima edição.

CREATE OR REPLACE FUNCTION public._fn_usuario_validar_vinculos()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE a record; t record; z record; v_emp text; v_arm text;
BEGIN
  SELECT e.razaosocial INTO v_emp FROM public.empresa e WHERE e.id = NEW.empresa_id;

  IF NEW.armazem_id IS NOT NULL THEN
    SELECT ar.id, ar.descricao, ar.empresa_id, ar.tenant_id INTO a FROM public.armazem ar WHERE ar.id = NEW.armazem_id;
    IF a.id IS NULL OR a.tenant_id IS DISTINCT FROM NEW.tenant_id OR a.empresa_id IS DISTINCT FROM NEW.empresa_id THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
        'codigo', 'USUARIO_ARMAZEM_OUTRA_EMPRESA',
        'mensagem', format('O armazém %s não é da empresa %s. Escolha um armazém da empresa do usuário.',
                           COALESCE(a.descricao, 'escolhido'), COALESCE(v_emp, 'escolhida')))::text;
    END IF;
    v_arm := a.descricao;
  END IF;

  IF NEW.turno_id IS NOT NULL THEN
    SELECT tu.id, tu.descricao, tu.armazem_id, ar.empresa_id, ar.descricao AS armazem INTO t
      FROM public.turnos tu LEFT JOIN public.armazem ar ON ar.id = tu.armazem_id
     WHERE tu.id = NEW.turno_id AND tu.tenant_id = NEW.tenant_id;
    IF t.id IS NULL OR t.empresa_id IS DISTINCT FROM NEW.empresa_id THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
        'codigo', 'USUARIO_TURNO_OUTRA_EMPRESA',
        'mensagem', format('O turno %s não é de um armazém da empresa %s. Escolha um turno da empresa do usuário.',
                           COALESCE(t.descricao, 'escolhido'), COALESCE(v_emp, 'escolhida')))::text;
    END IF;
    IF NEW.armazem_id IS NOT NULL AND t.armazem_id IS DISTINCT FROM NEW.armazem_id THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
        'codigo', 'USUARIO_TURNO_FORA_DO_ARMAZEM',
        'mensagem', format('O turno %s é do armazém %s, não do armazém do usuário. Escolha um turno do armazém %s.',
                           t.descricao, COALESCE(t.armazem, '—'), COALESCE(v_arm, 'escolhido')))::text;
    END IF;
  END IF;

  IF NEW.zona_atividade_separacao IS NOT NULL THEN
    SELECT zo.id, zo.descricao, zo.armazem_id INTO z FROM public.zona_atividade zo
     WHERE zo.id = NEW.zona_atividade_separacao AND zo.tenant_id = NEW.tenant_id;
    IF z.id IS NULL OR NEW.armazem_id IS NULL OR z.armazem_id IS DISTINCT FROM NEW.armazem_id THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = jsonb_build_object(
        'codigo', 'USUARIO_ZONA_FORA_DO_ARMAZEM',
        'mensagem', CASE WHEN NEW.armazem_id IS NULL
                      THEN 'Para restringir a separação a uma zona, escolha antes o armazém do usuário.'
                      ELSE format('A zona %s não é do armazém do usuário. Escolha uma zona do armazém %s.',
                                  COALESCE(z.descricao, 'escolhida'), COALESCE(v_arm, 'escolhido')) END)::text;
    END IF;
  END IF;

  RETURN NEW;
END $function$;

REVOKE ALL ON FUNCTION public._fn_usuario_validar_vinculos() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_usuario_vinculos_empresa ON public.usuario;
CREATE TRIGGER trg_usuario_vinculos_empresa
  BEFORE INSERT OR UPDATE OF empresa_id, armazem_id, turno_id, zona_atividade_separacao ON public.usuario
  FOR EACH ROW EXECUTE FUNCTION public._fn_usuario_validar_vinculos();
