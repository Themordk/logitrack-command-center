-- =====================================================================
-- VERIFICAÇÃO PÓS-DEPLOY · release Retorno ao ERP + Permissões · PRODUÇÃO
-- Somente leitura. Rodar depois da Fase 1 (banco). Comparar cada campo com o esperado.
-- Os números de módulos/permissões/concessões valem para a foto de 29/11/2026; se a foto
-- do dia mostrou outros valores, some +156 / +156 / +419 aos números da foto.
-- =====================================================================
select json_build_object(
  -- 7 migrations registradas (versão = horário da aplicação; confere pelo nome)     → 7
  'migrations', (select count(*) from supabase_migrations.schema_migrations where name in (
      'retorno_novos_eventos_00_base', 'retorno_novos_eventos_01_movimentacao_interna',
      'retorno_novos_eventos_02_importacao', 'retorno_novos_eventos_03_funcoes_compartilhadas',
      'retorno_gravar_contrato_doc', 'retorno_importacao_botao_habilitado', 'permissoes_acoes_operacao')),

  -- Bloco A · tabelas novas                                                          → 4
  'tabelas_novas', (select count(*) from unnest(array['public.movimentacao_interna','public.movimentacao_interna_item',
      'integracao.retorno_importacao','integracao.retorno_importacao_recurso']) t where to_regclass(t) is not null),
  -- catálogo de eventos (29 + estoque.estrutura_alterada + 9 importar.*)             → 39
  'eventos_catalogo', (select count(*) from integracao.retorno_evento_catalogo),
  'eventos_importar', (select count(*) from integracao.retorno_evento_catalogo where codigo like 'importar.%'),   -- → 9
  -- catálogo de nós (11 + acao.gravar_logitrack + logica.confirmar_usuario)          → 13
  'nos_catalogo', (select count(*) from integracao.retorno_no_catalogo),
  -- agendamento de expiração da prévia                                                → 1
  'cron_expirar', (select count(*) from cron.job where jobname = 'retorno-interativo-expirar'),

  -- Bloco B · contrato do Gravar vindo da documentação                                → true / 9
  'doc_tipo_controle_obrigatorio', (select bool_or(coalesce((c->>'obrigatorio_importacao')::boolean, false))
      from integracao.api_doc d, jsonb_array_elements(d.campos) c
      where d.metodo = 'POST' and d.endpoint = '/master-data/produtos' and c->>'nome' = 'tipo_controle'),
  'doc_embalagens_subcampos', (select count(*) from integracao.api_doc d, jsonb_array_elements(d.campos) c
      where d.metodo = 'POST' and d.endpoint = '/master-data/produtos' and c->>'nome' like 'embalagens[].%'),

  -- Bloco C · botão Importar: 9 telas, Omie como importação padrão em 5                → 9 / 5
  'recursos_importar', (select count(*) from integracao.retorno_importacao_recurso),
  'recursos_padrao_omie', (select count(*) from integracao.retorno_importacao_recurso where 'omie' = any(importacao_padrao)),

  -- Bloco E · permissões por ação                                                     → 608 / 1650 / 2984
  'modulos', (select count(*) from public.modulo),
  'permissoes', (select count(*) from public.permissao),
  'perfil_permissao', (select count(*) from public.perfil_permissao),
  -- 26 ações em cada um dos 6 clientes                                                → 156
  'modulos_acao', (select count(*) from public.modulo where codigo ~ '^web\.atividades\.(entradas|saidas|movimentos|mov-saida|abastecimento|inventario|ocorrencias)\.'
      and codigo !~ '\.(cortar|remover-documento)$'),
  -- funções de ação com a checagem (linha marcada "-- acao-operacao")                 → 15
  'funcoes_com_checagem', (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'
      and pg_get_functiondef(oid) like '%-- acao-operacao%'),
  -- provisionamento chama os dois seeds                                               → true
  'provisiona_acoes', position('fn_seed_permissoes_acoes_operacao' in pg_get_functiondef('public.fn_provisionar_tenant_completo(uuid)'::regprocedure)) > 0,
  -- convocação segue a ação Responsáveis                                              → true / true
  'convocar_onda', position('web.atividades.mov-saida.responsaveis' in pg_get_functiondef('public._fn_usuario_pode_convocar(uuid)'::regprocedure)) > 0,
  'convocar_entrada', position('web.atividades.movimentos.responsaveis' in pg_get_functiondef('public._fn_usuario_pode_convocar_entrada(uuid)'::regprocedure)) > 0,

  -- funções novas presentes                                                           → 12
  'funcoes_novas', (select count(*) from pg_proc where pronamespace in ('public'::regnamespace, 'integracao'::regnamespace) and proname in (
      '_fn_exigir_acao', 'fn_seed_permissoes_acoes_operacao', 'rpc_movimento_entrada_retirar_conferencia',
      'rpc_onda_definir_prioridade', 'rpc_abastecimento_cancelar', 'rpc_inventario_liberar_ou_pausar',
      'rpc_ocorrencia_operacional_alterar_status', 'integracao_retorno_importacao_contrato', 'fn_retorno_importacao_contrato',
      'fn_retorno_validar_extensoes', 'integracao_retorno_importacao_disponivel', 'fn_retorno_movimentacao_emitir')),

  -- não pode mudar pela migration (comparar com a foto)                               → 29 / ≥ foto
  'fluxos_retorno', (select count(*) from integracao.retorno_fluxo),
  'execucoes_retorno', (select count(*) from integracao.retorno_execucao),
  'tenants', (select count(*) from public.tenant)
) as verificacao;

-- Concessões por perfil (conferir que nenhum perfil com Visualizar ficou sem as ações da tela):
select t.slug, pf.nome, pf.acesso_total,
       count(*) filter (where m.codigo ~ '\.(gerar-movimento|gerar-onda|liberar|retirar|cancelar|limpar-[a-z-]+|prioridade|abastecer|gerar|pausar|finalizar|investigar|tratar|resolver|liberar-[a-z-]+|retirar-conferencia|responsaveis)$'
                          and m.codigo ~ '^web\.atividades\.') as acoes
from public.perfil pf
join public.tenant t on t.id = pf.tenant_id
left join public.perfil_permissao pp on pp.perfil_id = pf.id
left join public.permissao p on p.id = pp.permissao_id and p.acao = 'EXECUTE'
left join public.modulo m on m.id = p.modulo_id
group by 1, 2, 3
order by 1, 2;
