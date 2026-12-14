/**
 * Maps a route path to a module code for RBAC.
 */
const routeToModuleMap: Record<string, string> = {
  "/": "web.dashboard",
  
  "/armazem/armazens": "web.armazem.armazens",
  "/armazem/setores": "web.armazem.setores",
  "/armazem/tipos-estoque": "web.armazem.tipos-estoque",
  "/armazem/enderecos": "web.armazem.enderecos",
  "/armazem/box": "web.armazem.box",
  "/armazem/turnos": "web.armazem.turnos",
  "/armazem/motivos": "web.armazem.motivos",
  "/armazem/veiculos": "web.armazem.veiculos",
  "/armazem/zonas": "web.armazem.zonas",
  "/armazem/roteiro-separacao": "web.config.fluxo-expedicao",
  "/config/fluxo-expedicao": "web.config.fluxo-expedicao",
  "/config/etiquetas": "web.config.etiquetas",
  "/armazem/etiquetas": "web.config.etiquetas",
  "/dados-mestres/produtos": "web.dados-mestres.produtos",
  "/dados-mestres/grupos": "web.dados-mestres.grupos",
  "/dados-mestres/subgrupos": "web.dados-mestres.subgrupos",
  "/dados-mestres/parceiros": "web.dados-mestres.parceiros",
  "/dados-mestres/rotas": "web.dados-mestres.rotas",
  "/dados-mestres/tipos-entrada": "web.dados-mestres.tipos-entrada",
  "/dados-mestres/tipos-saida": "web.dados-mestres.tipos-saida",
  "/atividades/hus": "web.atividades.hus",
  "/atividades/entradas": "web.atividades.entradas",
  "/atividades/movimentos": "web.atividades.movimentos",
  "/atividades/saidas": "web.atividades.saidas",
  "/atividades/mov-saida": "web.atividades.mov-saida",
  "/atividades/montagem-carga": "web.atividades.montagem-carga",
  "/atividades/embarque": "web.atividades.montagem-carga",
  "/atividades/volumes": "web.atividades.volumes",
  "/atividades/acompanhamento-pedidos": "web.atividades.saidas",
  "/atividades/abastecimento": "web.atividades.abastecimento",
  "/atividades/movimentacao": "web.atividades.movimentacao",
  "/atividades/abastecimento/gerar": "web.atividades.abastecimento",
  "/atividades/abastecimento/:id/tarefas": "web.atividades.abastecimento",
  "/atividades/inventario": "web.atividades.inventario",
  "/atividades/inventario/novo": "web.atividades.inventario",
  "/relatorios/estoque": "web.relatorios.estoque",
  "/relatorios/movimentacoes": "web.relatorios.movimentacoes",
  "/relatorios/ocupacao": "web.relatorios.ocupacao",
  "/relatorios/produtividade": "web.relatorios.produtividade",
  "/relatorios/cortes": "web.relatorios.cortes",
  "/relatorios/curva-abc": "web.relatorios.curva-abc",
  "/relatorios/validade-lote": "web.relatorios.validade-lote",
  "/relatorios/baixo-giro": "web.relatorios.baixo-giro",
  "/relatorios/inventario": "web.relatorios.inventario",
  "/relatorios/recebimento": "web.relatorios.recebimento",
  "/relatorios/ciclo-pedido": "web.relatorios.ciclo-pedido",
  "/relatorios/entregas": "web.relatorios.entregas",
  "/relatorios/entregas-motivos": "web.relatorios.entregas-motivos",
  "/relatorios/cancelamentos": "web.relatorios.cancelamentos",
  "/lms/acompanhamento": "web.lms.acompanhamento",
  "/lms/metas": "web.lms.metas",
  "/lms/configuracao": "web.lms.configuracao",
  "/config/empresas": "web.config.empresas",
  "/config/usuarios": "web.config.usuarios",
  "/config/integracao": "web.config.integracao",
  "/integracao/padroes-produto": "web.config.integracao",
  "/config/integracao/retornos": "web.config.integracao.retornos",
  "/config/perfis": "web.config.perfis",
};

const coletorModuleMap: Record<string, string> = {
  "/coletor/recebimento": "coletor.recebimento",
  "/coletor/armazenagem": "coletor.armazenagem",
  "/coletor/armazenagem/itens": "coletor.armazenagem",
  "/coletor/armazenagem/cancelamentos/itens": "coletor.armazenagem",
  "/coletor/movimentos": "coletor.movimentos",
  "/coletor/movimentos/abastecimento": "coletor.abastecimento",
  "/coletor/movimentos/pulmao": "coletor.movimentos.pulmao",
  "/coletor/movimentos/tarefas": "coletor.movimentos.pulmao",
  "/coletor/movimentos/abastecimento/tarefa": "coletor.abastecimento",
  "/coletor/separacao/iniciar": "coletor.separacao",
  "/coletor/conferencia/iniciar": "coletor.conferencia",
  "/coletor/embarque": "coletor.embarque",
  "/coletor/embarque/carga": "coletor.embarque",
  "/coletor/entregas": "coletor.entregas",
  "/coletor/entregas/paradas": "coletor.entregas",
  "/coletor/entregas/parada": "coletor.entregas",
  "/coletor/inventario": "coletor.inventario",
  "/coletor/consulta": "coletor.consulta",
  "/coletor/metas": "coletor.lms.metas",
  "/coletor/atividades": "coletor.lms.atividades",
};

export function getModuleForRoute(path: string): string | null {
  if (path.startsWith("/config/integracao/retornos/")) return "web.config.integracao.retornos";
  return routeToModuleMap[path] || null;
}

export function getModuleForColetorPath(path: string): string | null {
  return coletorModuleMap[path] || null;
}

export function getModuleForChildRoute(childPath: string): string | null {
  if (childPath.startsWith("/config/integracao/retornos/")) return "web.config.integracao.retornos";
  // Try exact match first
  if (routeToModuleMap[childPath]) return routeToModuleMap[childPath];
  // Convert path like /armazem/enderecos → web.armazem.enderecos
  const code = "web" + childPath.replace(/\//g, ".");
  return code;
}
