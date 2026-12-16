import { useState, useEffect, lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { OcorrenciaColetorProvider } from "@/contexts/OcorrenciaColetorContext";
import { ErrorBoundary } from "@/components/feedback/ErrorBoundary";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
import { TenantProvider, useTenant } from "./contexts/TenantContext";
import { PermissionsProvider, usePermissions } from "./contexts/PermissionsContext";
import { getModuleForRoute } from "./hooks/useRoutePermission";
import { filtrarMenu, localizarItem } from "./lib/menuRegistry";
import { AcessoNegado } from "./components/AcessoNegado";
import { TenantBootProvider, useTenantBoot } from "./contexts/TenantBootContext";
import { TenantBootSplash, TenantBootError, TenantPickerPage } from "./components/tenant/TenantBootScreens";
import { UpdatePrompt } from "./components/pwa/UpdatePrompt";
import { LoginPage } from "./pages/LoginPage";
import { Layout } from "./components/Layout";
import { Dashboard } from "./pages/Dashboard";
import { ArmazensPage } from "./pages/ArmazensPage";
import { SetoresPage } from "./pages/SetoresPage";
import { TiposEstoquePage } from "./pages/TiposEstoquePage";
import { EnderecosPage } from "./pages/EnderecosPage";
import { EnderecosBatchPage } from "./pages/EnderecosBatchPage";
import { ZonasAtividadePage } from "./pages/ZonasAtividadePage";
import { ProdutosPage } from "./pages/ProdutosPage";
import { GruposProdutoPage } from "./pages/GruposProdutoPage";
import { ParceirosPage } from "./pages/ParceirosPage";
import { RotasPage } from "./pages/RotasPage";
import { VeiculosPage } from "./pages/VeiculosPage";
import { HUsPage } from "./pages/HUsPage";
import { VolumesPage } from "./pages/VolumesPage";
import { AcompanhamentoPedidosPage } from "./pages/AcompanhamentoPedidosPage";
import { EmpresasPage } from "./pages/EmpresasPage";
import { UsuariosPage } from "./pages/UsuariosPage";
import { EtiquetaTemplatesPage } from "./pages/EtiquetaTemplatesPage";
import { ImpressaoConfigPage } from "./pages/ImpressaoConfigPage";


import { EntradasPage } from "./pages/EntradasPage";
import { MovimentoEntradaPage } from "./pages/MovimentoEntradaPage";
import { OcorrenciasOperacionaisPage } from "./pages/OcorrenciasOperacionaisPage";
import { OcorrenciaDetalhePage } from "./pages/OcorrenciaDetalhePage";
import { BoxPage } from "./pages/BoxPage";
import { TurnosPage } from "./pages/TurnosPage";
import { MotivosOcorrenciaPage } from "./pages/MotivosOcorrenciaPage";

import { SubgruposPage } from "./pages/SubgruposPage";
import { IntegracaoPage } from "./pages/IntegracaoPage";
import { ProdutoPadroesPage } from "./pages/integracao/ProdutoPadroesPage";
import { RetornosPage } from "./pages/integracao/retornos/RetornosPage";
import { FluxoEditorPage } from "./pages/integracao/retornos/editor/FluxoEditorPage";
import { TiposEntradaPage } from "./pages/TiposEntradaPage";
import { TiposSaidaPage } from "./pages/TiposSaidaPage";
import { SaidasPage } from "./pages/SaidasPage";
import { MovimentoSaidaPage } from "./pages/MovimentoSaidaPage";
import { OperadoresAtivosPage } from "./pages/OperadoresAtivosPage";
import { ScorecardOperadorPage } from "@/pages/ScorecardOperadorPage";
import { TarefasAtivasPage } from "./pages/TarefasAtivasPage";
import { FluxoExpedicaoPage } from "./pages/FluxoExpedicaoPage";
import { MontagemCargaPage } from "./pages/MontagemCargaPage";
import { InventarioPage } from "./pages/InventarioPage";
import { InventarioItensPage } from "./pages/InventarioItensPage";
import { InventarioAcompanhamentoPage } from "./pages/InventarioAcompanhamentoPage";
import { InventarioExecucaoPage } from "./pages/InventarioExecucaoPage";
import { NovoInventarioPage } from "./pages/NovoInventarioPage";
import { PerfisAcessoPage } from "./pages/PerfisAcessoPage";

import { AbastecimentoPage } from "./pages/AbastecimentoPage";
import { AbastecimentoGeracaoPage } from "./pages/AbastecimentoGeracaoPage";
import { AbastecimentoDetalhePage } from "./pages/AbastecimentoDetalhePage";
import { MovimentacaoPulmaoPage } from "./pages/MovimentacaoPulmaoPage";

// Reports
import { EstoqueReportPage } from "./modules/reports/estoque/EstoqueReportPage";
import { MovimentacoesReportPage } from "./modules/reports/movimentacoes/MovimentacoesReportPage";
import { TarefaDetalhePage } from "./modules/reports/movimentacoes/TarefaDetalhePage";
import { OcupacaoReportPage } from "./modules/reports/ocupacao/OcupacaoReportPage";
import { ProdutosMapeadosReportPage } from "./modules/reports/produtos-mapeados/ProdutosMapeadosReportPage";
import { EntregasReportPage } from "./modules/reports/entregas/EntregasReportPage";
import { EntregasMotivosReportPage } from "./modules/reports/entregas/EntregasMotivosReportPage";
import { ProdutividadeDashboardPage } from "./modules/reports/produtividade/ProdutividadeDashboardPage";
import { ProdutividadeOperadorPage } from "./modules/reports/produtividade/ProdutividadeOperadorPage";
import { TarefasColaboradorPage } from "./modules/reports/produtividade/TarefasColaboradorPage";
import { LmsModuloPage } from "./modules/lms/LmsModuloPage";
import { LmsGate } from "./modules/lms/LmsGate";
import { CortesReportPage } from "./modules/reports/cortes/CortesReportPage";
import { CurvaAbcReportPage } from "./modules/reports/curva-abc/CurvaAbcReportPage";
import { ValidadeLoteReportPage } from "./modules/reports/validade-lote/ValidadeLoteReportPage";
import { BaixoGiroReportPage } from "./modules/reports/baixo-giro/BaixoGiroReportPage";
import { InventarioReportPage } from "./modules/reports/inventario/InventarioReportPage";
import { RecebimentoReportPage } from "./modules/reports/recebimento/RecebimentoReportPage";
import { CicloPedidoReportPage } from "./modules/reports/ciclo-pedido/CicloPedidoReportPage";
import { CancelamentosPage } from "./modules/reports/cancelamentos/CancelamentosPage";
import { DocumentosCanceladosPage } from "./modules/reports/documentos-cancelados/DocumentosCanceladosPage";
import { PickingNaoCadastradoReportPage } from "./modules/reports/picking-nao-cadastrado/PickingNaoCadastradoReportPage";

// Coletor pages
import { ColetorLoginPage } from "./pages/coletor/ColetorLoginPage";
import { ColetorHomePage } from "./pages/coletor/ColetorHomePage";
import { RecebimentoIniciarPage } from "./pages/coletor/RecebimentoIniciarPage";
import { RecebimentoExecucaoPage } from "./pages/coletor/RecebimentoExecucaoPage";
import { RecebimentoConferenciaPage } from "./pages/coletor/RecebimentoConferenciaPage";
import { RecebimentoConcluidoPage } from "./pages/coletor/RecebimentoConcluidoPage";
import { ArmazenagemDashboardPage } from "./pages/coletor/ArmazenagemDashboardPage";
import { ArmazenagemMovimentosPage } from "./pages/coletor/ArmazenagemMovimentosPage";
import { ArmazenagemItensPage } from "./pages/coletor/ArmazenagemItensPage";
import { ArmazenagemIniciarPage } from "./pages/coletor/ArmazenagemIniciarPage";
import { ArmazenagemExecucaoPage } from "./pages/coletor/ArmazenagemExecucaoPage";
import { ArmazenagemConcluidoPage } from "./pages/coletor/ArmazenagemConcluidoPage";
import { ArmazenagemHUPage } from "./pages/coletor/ArmazenagemHUPage";
import { ArmazenagemMovimentoPage } from "./pages/coletor/ArmazenagemMovimentoPage";
import { ConsultaMenuPage } from "./pages/coletor/ConsultaMenuPage";
import { ConsultaProdutoPage } from "./pages/coletor/ConsultaProdutoPage";
import { ConsultaProdutoBuscaPage } from "./pages/coletor/ConsultaProdutoBuscaPage";
import { ConsultaEnderecoPage } from "./pages/coletor/ConsultaEnderecoPage";
import { ConsultaEnderecoDetalhePage } from "./pages/coletor/ConsultaEnderecoDetalhePage";
import { ConsultaHUPage } from "./pages/coletor/ConsultaHUPage";
import { MapearPickingPage } from "./pages/coletor/MapearPickingPage";
import { ConsultaProdutoDetalhePage } from "./pages/coletor/ConsultaProdutoDetalhePage";
import { MetasPage } from "./pages/coletor/MetasPage";
import { AtividadesIndiretasPage } from "./pages/coletor/atividades/AtividadesIndiretasPage";
import { ConfiguracoesPage } from "./pages/coletor/ConfiguracoesPage";
const OfflineStatusPage = lazy(() =>
  import("./pages/coletor/OfflineStatusPage").then((m) => ({ default: m.OfflineStatusPage })),
);
import { OfflineProvider } from "./contexts/OfflineContext";

import { MovimentosMenuPage } from "./pages/coletor/MovimentosMenuPage";
import { TransferenciaOrigemPage } from "./pages/coletor/TransferenciaOrigemPage";
import { TransferenciaProdutoPage } from "./pages/coletor/TransferenciaProdutoPage";
import { TransferenciaDetalhePage } from "./pages/coletor/TransferenciaDetalhePage";
import { TransferenciaDestinoPage } from "./pages/coletor/TransferenciaDestinoPage";
import { TransferenciaConcluidoPage } from "./pages/coletor/TransferenciaConcluidoPage";
import { MudancaPickingOrigemPage } from "./pages/coletor/MudancaPickingOrigemPage";
import { MudancaPickingListaPage } from "./pages/coletor/MudancaPickingListaPage";
import { MudancaPickingDestinoPage } from "./pages/coletor/MudancaPickingDestinoPage";
import { MudancaPickingConcluidoPage } from "./pages/coletor/MudancaPickingConcluidoPage";
import { AbastecimentoListPage } from "./pages/coletor/AbastecimentoListPage";
import { AbastecimentoTarefaPage } from "./pages/coletor/AbastecimentoTarefaPage";
import { MovimentarPulmaoPage } from "./pages/coletor/MovimentarPulmaoPage";
import { TarefasMovimentacaoPage } from "./pages/coletor/TarefasMovimentacaoPage";
import { RecebimentoVolumesPage } from "./pages/coletor/RecebimentoVolumesPage";
import { SeparacaoIniciarPage } from "./pages/coletor/SeparacaoIniciarPage";
import { SeparacaoCancelamentoEntregaPage } from "./pages/coletor/SeparacaoCancelamentoEntregaPage";

import { SeparacaoEnderecoPage } from "./pages/coletor/SeparacaoEnderecoPage";
import { SeparacaoLotePage } from "./pages/coletor/SeparacaoLotePage";
import { SeparacaoProdutoPage } from "./pages/coletor/SeparacaoProdutoPage";
import { SeparacaoOcorrenciasPage } from "./pages/coletor/SeparacaoOcorrenciasPage";
import { ConferenciaIniciarPage } from "./pages/coletor/ConferenciaIniciarPage";
import { ConferenciaProdutoPage } from "./pages/coletor/ConferenciaProdutoPage";
import { ConferenciaItensPage } from "./pages/coletor/ConferenciaItensPage";
import { EmbarqueCargasPage } from "./pages/coletor/EmbarqueCargasPage";
import { EmbarqueExecucaoPage } from "./pages/coletor/EmbarqueExecucaoPage";
import { EntregasListPage } from "./pages/coletor/EntregasListPage";
import { EntregaParadasPage } from "./pages/coletor/EntregaParadasPage";
import { EntregaParadaPage } from "./pages/coletor/EntregaParadaPage";
import { InventarioListPage } from "./pages/coletor/InventarioListPage";
import { InventarioEnderecoPage } from "./pages/coletor/InventarioEnderecoPage";
import { InventarioProdutoPage } from "./pages/coletor/InventarioProdutoPage";
import { InventarioLivreEnderecoPage } from "./pages/coletor/InventarioLivreEnderecoPage";
import { InventarioLivreProdutoPage } from "./pages/coletor/InventarioLivreProdutoPage";
import { InventarioEnderecosPage } from "./pages/coletor/InventarioEnderecosPage";
import { InventarioEnderecoContagemPage } from "./pages/coletor/InventarioEnderecoContagemPage";

// Suporte da plataforma
import { SupportRoute } from "./components/suporte/SupportRoute";
import { SupportTenantsPage } from "./pages/suporte/SupportTenantsPage";
import { SupportTenantDetailPage } from "./pages/suporte/SupportTenantDetailPage";
import { SupportChamadosPage } from "./pages/suporte/SupportChamadosPage";

// TV panels (Gestão à Vista) — rotas públicas sem tenant/auth
import { PainelTvOperacional } from "./pages/tv/PainelTvOperacional";
import { PainelTvVendas } from "./pages/tv/PainelTvVendas";
import { useForcePasswordChange } from "./hooks/useForcePasswordChange";
import { ForcePasswordChangeModal } from "./components/ForcePasswordChangeModal";
import { Toaster } from "@/components/ui/sonner";


function TvRouter() {
  const [path, setPath] = useState(() => {
    const h = window.location.hash.replace(/^#/, "");
    return h.split("?")[0];
  });
  useEffect(() => {
    const onHash = () => setPath(window.location.hash.replace(/^#/, "").split("?")[0]);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  if (path === "/tv/vendas") return <PainelTvVendas />;
  return <PainelTvOperacional />;
}


const breadcrumbs: Record<string, { label: string; path?: string }[]> = {
  "/": [{ label: "CORE LogiTrack" }, { label: "Dashboard" }],
  
  "/armazem/armazens": [{ label: "CORE LogiTrack" }, { label: "Armazém" }, { label: "Armazéns" }],
  "/armazem/setores": [{ label: "CORE LogiTrack" }, { label: "Armazém" }, { label: "Setores" }],
  "/armazem/tipos-estoque": [{ label: "CORE LogiTrack" }, { label: "Armazém" }, { label: "Tipos de Estoque" }],
  "/armazem/enderecos": [{ label: "CORE LogiTrack" }, { label: "Armazém" }, { label: "Endereços" }],
  "/armazem/enderecos/lote": [{ label: "CORE LogiTrack" }, { label: "Armazém" }, { label: "Endereços", path: "/armazem/enderecos" }, { label: "Cadastro em Lote" }],
  "/armazem/veiculos": [{ label: "CORE LogiTrack" }, { label: "Armazém" }, { label: "Veículos" }],
  "/armazem/zonas": [{ label: "CORE LogiTrack" }, { label: "Armazém" }, { label: "Zonas de Atividade" }],
  "/config/etiquetas": [{ label: "CORE LogiTrack" }, { label: "Configurações" }, { label: "Templates de Etiqueta" }],
  "/config/impressao": [{ label: "CORE LogiTrack" }, { label: "Configurações" }, { label: "Impressão" }],
  "/armazem/box": [{ label: "CORE LogiTrack" }, { label: "Armazém" }, { label: "Box" }],
  "/armazem/turnos": [{ label: "CORE LogiTrack" }, { label: "Armazém" }, { label: "Turnos" }],
  "/armazem/motivos": [{ label: "CORE LogiTrack" }, { label: "Armazém" }, { label: "Motivos de Ocorrência" }],
  "/atividades/hus": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "HUs" }],
  "/atividades/entradas": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Entradas" }],
  "/atividades/movimentos": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Movimentos de Entrada" }],
  "/atividades/saidas": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Documentos de Saída" }],
  "/atividades/mov-saida": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Ondas de Carregamento" }],
  "/atividades/montagem-carga": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Montagem de Carga" }],
  "/atividades/ocorrencias": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Ocorrências Operacionais" }],
  "/atividades/operadores-ativos": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Operadores Ativos" }],
  "/atividades/scorecard": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Scorecard Operador" }],
  "/atividades/tarefas-ativas": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Tarefas Ativas" }],
  "/armazem/roteiro-separacao": [{ label: "CORE LogiTrack" }, { label: "Configurações" }, { label: "Fluxo de Expedição" }],
  "/config/fluxo-expedicao": [{ label: "CORE LogiTrack" }, { label: "Configurações" }, { label: "Fluxo de Expedição" }],
  "/atividades/inventario": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Inventário" }],
  "/atividades/inventario/novo": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Inventário", path: "/atividades/inventario" }, { label: "Novo Inventário" }],
  "/atividades/volumes": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Volumes" }],
  "/atividades/acompanhamento-pedidos": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Acompanhamento de Pedidos" }],
  "/atividades/abastecimento": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Abastecimento" }],
  "/atividades/movimentacao": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Movimentação de pulmão" }],
  "/atividades/abastecimento/gerar": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Abastecimento", path: "/atividades/abastecimento" }, { label: "Geração" }],
  "/dados-mestres/produtos": [{ label: "CORE LogiTrack" }, { label: "Dados Mestres" }, { label: "Produtos" }],
  "/dados-mestres/grupos": [{ label: "CORE LogiTrack" }, { label: "Dados Mestres" }, { label: "Grupos" }],
  "/dados-mestres/subgrupos": [{ label: "CORE LogiTrack" }, { label: "Dados Mestres" }, { label: "Subgrupos" }],
  "/dados-mestres/parceiros": [{ label: "CORE LogiTrack" }, { label: "Dados Mestres" }, { label: "Parceiros" }],
  "/dados-mestres/rotas": [{ label: "CORE LogiTrack" }, { label: "Dados Mestres" }, { label: "Rotas" }],
  "/dados-mestres/tipos-entrada": [{ label: "CORE LogiTrack" }, { label: "Dados Mestres" }, { label: "Tipos de Entrada" }],
  "/dados-mestres/tipos-saida": [{ label: "CORE LogiTrack" }, { label: "Dados Mestres" }, { label: "Tipos de Saída" }],
  "/config/empresas": [{ label: "CORE LogiTrack" }, { label: "Configurações" }, { label: "Empresas" }],
  "/config/usuarios": [{ label: "CORE LogiTrack" }, { label: "Configurações" }, { label: "Usuários" }],
  "/config/integracao": [{ label: "CORE LogiTrack" }, { label: "Configurações" }, { label: "Integração" }],
  "/integracao/padroes-produto": [{ label: "CORE LogiTrack" }, { label: "Integração" }, { label: "Padrões de cadastro de produto" }],
  "/config/perfis": [{ label: "CORE LogiTrack" }, { label: "Configurações" }, { label: "Perfis de Acesso" }],
  "/config/tipos-tarefa": [{ label: "CORE LogiTrack" }, { label: "Produtividade (LMS)" }, { label: "Configurações" }],
  "/config/motivos-ocorrencia": [{ label: "CORE LogiTrack" }, { label: "Configurações" }, { label: "Motivos de Ocorrência" }],

  "/relatorios/estoque": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Posição de Estoque" }],
  "/relatorios/movimentacoes": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Histórico de Movimentos" }],
  "/relatorios/ocupacao": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Ocupação de Endereços" }],
  "/relatorios/produtos-mapeados": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Produtos Mapeados em Picking" }],
  "/relatorios/produtividade": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Produtividade Operacional" }],
  "/lms/acompanhamento": [{ label: "CORE LogiTrack" }, { label: "Produtividade (LMS)" }, { label: "Acompanhamento" }],
  "/lms/metas": [{ label: "CORE LogiTrack" }, { label: "Produtividade (LMS)" }, { label: "Metas" }],
  "/lms/configuracao": [{ label: "CORE LogiTrack" }, { label: "Produtividade (LMS)" }, { label: "Configurações" }],
  "/relatorios/cortes": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Cortes de Separação" }],
  "/relatorios/curva-abc": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Curva ABC" }],
  "/relatorios/validade-lote": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Validade & Lote" }],
  "/relatorios/baixo-giro": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Baixo Giro / Obsoletos" }],
  "/relatorios/inventario": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Acuracidade de Inventário" }],
  "/relatorios/recebimento": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Recebimento (Dock-to-Stock)" }],
  "/relatorios/ciclo-pedido": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Tempo de Ciclo de Pedido" }],
  "/relatorios/entregas": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Saídas e Tentativas de Entrega" }],
  "/relatorios/entregas-motivos": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Entregas por Motivo" }],
  "/relatorios/cancelamentos": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Cancelamentos de Tarefas" }],
  "/relatorios/documentos-cancelados": [{ label: "CORE LogiTrack" }, { label: "Relatórios" }, { label: "Documentos Cancelados" }],
  "/relatorios/picking-nao-cadastrado": [{ label: "CORE LogiTrack" }, { label: "Atividades" }, { label: "Movimentos de Entrada", path: "/atividades/movimentos" }, { label: "Itens sem Picking" }],
};

function getDynamicBreadcrumb(path: string): { label: string; path?: string }[] | null {
  const invSubMatch = path.match(/^\/atividades\/inventario\/[^/]+\/(itens|execucao|apuracao|acompanhamento)/);
  if (invSubMatch) {
    return [
      { label: "CORE LogiTrack" },
      { label: "Operação" },
      { label: "Inventário", path: "/atividades/inventario" },
      { label: { itens: "Itens", execucao: "Contagens do item", apuracao: "Acompanhamento", acompanhamento: "Acompanhamento" }[invSubMatch[1]] ?? "Detalhe" },
    ];
  }
  if (path.startsWith("/atividades/ocorrencias/")) {
    return [
      { label: "CORE LogiTrack" },
      { label: "Atividades" },
      { label: "Ocorrências Operacionais", path: "/atividades/ocorrencias" },
      { label: "Detalhe" },
    ];
  }
  if (path.startsWith("/atividades/abastecimento/gerar")) {
    return [
      { label: "CORE LogiTrack" },
      { label: "Atividades" },
      { label: "Abastecimento", path: "/atividades/abastecimento" },
      { label: "Geração" },
    ];
  }
  const abastDetalheMatch = path.match(/^\/atividades\/abastecimento\/([^/]+)\/tarefas/);
  if (abastDetalheMatch) {
    return [
      { label: "CORE LogiTrack" },
      { label: "Atividades" },
      { label: "Abastecimento", path: "/atividades/abastecimento" },
      { label: "Tarefas" },
    ];
  }
  if (path.startsWith("/relatorios/movimentacoes/tarefa/")) {
    return [
      { label: "CORE LogiTrack" },
      { label: "Relatórios" },
      { label: "Histórico de Movimentos", path: "/relatorios/movimentacoes" },
      { label: "Detalhe da Tarefa" },
    ];
  }
  if (path.startsWith("/relatorios/produtividade/tarefas/")) {
    return [
      { label: "CORE LogiTrack" },
      { label: "Relatórios" },
      { label: "Produtividade Operacional", path: "/relatorios/produtividade" },
      { label: "Tarefas do Operador" },
    ];
  }
  if (path.startsWith("/relatorios/produtividade/operador/")) {
    return [
      { label: "CORE LogiTrack" },
      { label: "Relatórios" },
      { label: "Produtividade Operacional", path: "/relatorios/produtividade" },
      { label: "Detalhe do Operador" },
    ];
  }
  if (path.startsWith("/atividades/scorecard/")) {
    return [
      { label: "CORE LogiTrack" },
      { label: "Atividades" },
      { label: "Operadores Ativos", path: "/atividades/operadores-ativos" },
      { label: "Scorecard Operador" },
    ];
  }
  if (path === "/config/integracao/retornos" || path.startsWith("/config/integracao/retornos/")) {
    const base = [
      { label: "CORE LogiTrack" },
      { label: "Configurações" },
      { label: "Integração", path: "/config/integracao" },
    ];
    if (path.startsWith("/config/integracao/retornos/fluxo/")) {
      return [...base, { label: "Retornos ao ERP", path: "/config/integracao/retornos" }, { label: "Editor de fluxo" }];
    }
    return [...base, { label: "Retornos ao ERP" }];
  }
  const erpMatch = path.match(/^\/config\/integracao\/([^/?]+)/);
  if (erpMatch) {
    return [
      { label: "CORE LogiTrack" },
      { label: "Configurações" },
      { label: "Integração", path: "/config/integracao" },
      { label: erpMatch[1].toUpperCase() },
    ];
  }
  return null;
}


function renderPage(fullPath: string, onNavigate: (p: string) => void) {
  const [rawPath, queryString] = fullPath.split("?");
  const path = rawPath || "/";
  switch (path) {
    case "/": return <Dashboard onNavigate={onNavigate} />;
    
    case "/armazem/armazens": return <ArmazensPage />;
    case "/armazem/setores": return <SetoresPage />;
    case "/armazem/tipos-estoque": return <TiposEstoquePage />;
    case "/armazem/enderecos": return <EnderecosPage onNavigate={onNavigate} />;
    case "/armazem/enderecos/lote": return <EnderecosBatchPage onNavigate={onNavigate} />;
    case "/armazem/veiculos": return <VeiculosPage />;
    case "/armazem/zonas": return <ZonasAtividadePage />;
    case "/armazem/etiquetas":
    case "/config/etiquetas": return <EtiquetaTemplatesPage onNavigate={onNavigate} />;
    case "/config/impressao": return <ImpressaoConfigPage onNavigate={onNavigate} />;
    case "/armazem/box": return <BoxPage />;
    case "/armazem/turnos": return <TurnosPage />;
    case "/armazem/motivos":
    case "/config/motivos-ocorrencia": return <MotivosOcorrenciaPage />;
    case "/atividades/hus": return <HUsPage onNavigate={onNavigate} />;
    case "/atividades/entradas": return <EntradasPage />;
    case "/atividades/movimentos": return <MovimentoEntradaPage />;
    case "/atividades/saidas": return <SaidasPage />;
    case "/atividades/mov-saida": return <MovimentoSaidaPage />;
    case "/atividades/embarque": // link antigo do menu
    case "/atividades/montagem-carga": return <MontagemCargaPage onNavigate={onNavigate} />;
    case "/atividades/ocorrencias": return <OcorrenciasOperacionaisPage onNavigate={onNavigate} />;
    case "/atividades/operadores-ativos": return <OperadoresAtivosPage onNavigate={onNavigate} />;
    case "/atividades/tarefas-ativas": return <TarefasAtivasPage onNavigate={onNavigate} />;
    case "/armazem/roteiro-separacao": // rota antiga: mesma tela
    case "/config/fluxo-expedicao": return <FluxoExpedicaoPage onNavigate={onNavigate} />;
    case "/atividades/inventario": return <InventarioPage onNavigate={onNavigate} />;
    case "/atividades/inventario/novo": return <NovoInventarioPage onNavigate={onNavigate} />;
    case "/atividades/volumes": return <VolumesPage onNavigate={onNavigate} />;
    case "/atividades/acompanhamento-pedidos": return <AcompanhamentoPedidosPage onNavigate={onNavigate} />;
    case "/atividades/abastecimento": return <AbastecimentoPage onNavigate={onNavigate} />;
    case "/atividades/movimentacao": return <MovimentacaoPulmaoPage onNavigate={onNavigate} />;
    case "/dados-mestres/produtos": return <ProdutosPage onNavigate={onNavigate} />;
    case "/dados-mestres/grupos": return <GruposProdutoPage />;
    case "/dados-mestres/subgrupos": return <SubgruposPage />;
    case "/dados-mestres/parceiros": return <ParceirosPage />;
    case "/dados-mestres/rotas": return <RotasPage />;
    case "/dados-mestres/tipos-entrada": return <TiposEntradaPage />;
    case "/dados-mestres/tipos-saida": return <TiposSaidaPage />;
    case "/config/empresas": return <EmpresasPage />;
    case "/config/usuarios": return <UsuariosPage />;
    case "/config/integracao": return <IntegracaoPage onNavigate={onNavigate} />;
    case "/integracao/padroes-produto": return <ProdutoPadroesPage onNavigate={onNavigate} />;
    case "/config/perfis": return <PerfisAcessoPage />;
    case "/config/tipos-tarefa": // Fase 10.10: o cadastro mudou para Produtividade (LMS) › Configurações
      return <LmsModuloPage area="configuracao" onNavigate={onNavigate} />;
    

    case "/relatorios/estoque": return <EstoqueReportPage />;
    case "/relatorios/movimentacoes": return <MovimentacoesReportPage onNavigate={onNavigate} />;
    case "/relatorios/ocupacao": return <OcupacaoReportPage />;
    case "/relatorios/produtos-mapeados": return <ProdutosMapeadosReportPage onNavigate={onNavigate} />;
    case "/relatorios/produtividade": return <ProdutividadeDashboardPage onNavigate={onNavigate} />;
    case "/lms/acompanhamento": return <LmsModuloPage area="acompanhamento" onNavigate={onNavigate} />;
    case "/lms/metas": return <LmsModuloPage area="metas" onNavigate={onNavigate} />;
    case "/lms/configuracao": return <LmsModuloPage area="configuracao" onNavigate={onNavigate} />;
    case "/relatorios/cortes": return <CortesReportPage />;
    case "/relatorios/curva-abc": return <CurvaAbcReportPage />;
    case "/relatorios/validade-lote": return <ValidadeLoteReportPage />;
    case "/relatorios/baixo-giro": return <BaixoGiroReportPage />;
    case "/relatorios/inventario": return <InventarioReportPage />;
    case "/relatorios/recebimento": return <RecebimentoReportPage />;
    case "/relatorios/ciclo-pedido": return <CicloPedidoReportPage />;
    case "/relatorios/entregas": return <EntregasReportPage onNavigate={onNavigate} />;
    case "/relatorios/entregas-motivos": return <EntregasMotivosReportPage onNavigate={onNavigate} />;
    case "/relatorios/cancelamentos": return <CancelamentosPage />;
    case "/relatorios/documentos-cancelados": return <DocumentosCanceladosPage />;
    case "/relatorios/picking-nao-cadastrado": return <PickingNaoCadastradoReportPage onNavigate={onNavigate} />;
    default: {
      // Dynamic route: /atividades/scorecard/:id
      if (path.startsWith("/atividades/scorecard/")) {
        const id = path.replace("/atividades/scorecard/", "").split("?")[0];
        return <ScorecardOperadorPage onNavigate={onNavigate} params={{ id }} />;
      }
      // Dynamic route: /atividades/ocorrencias/:id
      if (path.startsWith("/atividades/ocorrencias/")) {
        const ocorrenciaId = path.replace("/atividades/ocorrencias/", "").split("?")[0];
        return <OcorrenciaDetalhePage onNavigate={onNavigate} ocorrenciaId={ocorrenciaId} />;
      }
      // Dynamic route: /atividades/abastecimento/gerar
      if (path.startsWith("/atividades/abastecimento/gerar")) {
        return <AbastecimentoGeracaoPage onNavigate={onNavigate} />;
      }
      // Dynamic route: /atividades/abastecimento/:id/tarefas
      const abastDetalheMatch = path.match(/^\/atividades\/abastecimento\/([^/]+)\/tarefas/);
      if (abastDetalheMatch) {
        return <AbastecimentoDetalhePage onNavigate={onNavigate} abastecimentoId={abastDetalheMatch[1]} />;
      }
      // Dynamic route: /relatorios/movimentacoes/tarefa/:id
      const tarefaMatch = path.match(/^\/relatorios\/movimentacoes\/tarefa\/([^/?]+)/);
      if (tarefaMatch) {
        return <TarefaDetalhePage tarefaExecucaoId={tarefaMatch[1]} onNavigate={onNavigate} />;
      }
      // Dynamic route: /relatorios/produtividade/tarefas/:id
      const tarefasColabMatch = path.match(/^\/relatorios\/produtividade\/tarefas\/([^/?]+)/);
      if (tarefasColabMatch) {
        const params = new URLSearchParams(queryString || "");
        return <TarefasColaboradorPage usuarioId={tarefasColabMatch[1]} onNavigate={onNavigate} dataInicio={params.get("inicio") || undefined} dataFim={params.get("fim") || undefined} />;
      }
      // Dynamic route: /relatorios/produtividade/operador/:id
      const operadorMatch = path.match(/^\/relatorios\/produtividade\/operador\/([^/?]+)/);
      if (operadorMatch) {
        const params = new URLSearchParams(queryString || "");
        return <ProdutividadeOperadorPage usuarioId={operadorMatch[1]} onNavigate={onNavigate} dataInicio={params.get("inicio") || undefined} dataFim={params.get("fim") || undefined} />;
      }
      // Dynamic route: /atividades/inventario/:id/execucao
      const invExecMatch = path.match(/^\/atividades\/inventario\/([^/]+)\/execucao/);
      if (invExecMatch) {
        const invId = invExecMatch[1];
        const params = new URLSearchParams(queryString || "");
        const numero = Number(params.get("numero") || "0");
        const tarefaId = params.get("tarefa_id") || "";
        const sku = decodeURIComponent(params.get("sku") || "");
        return <InventarioExecucaoPage onNavigate={onNavigate} inventarioId={invId} numeroInventario={numero} tarefaId={tarefaId} sku={sku} />;
      }
      // Dynamic route: /atividades/inventario/:id/acompanhamento (inventário contado por endereço).
      // O endereço antigo /apuracao abre a mesma tela (favoritos e links já enviados continuam funcionando).
      const invAcompMatch = path.match(/^\/atividades\/inventario\/([^/]+)\/(?:acompanhamento|apuracao)/);
      if (invAcompMatch) {
        const params = new URLSearchParams(queryString || "");
        return <InventarioAcompanhamentoPage onNavigate={onNavigate} inventarioId={invAcompMatch[1]} numeroInventario={Number(params.get("numero") || "0")} />;
      }
      // Dynamic route: /atividades/inventario/:id/itens
      const invItensMatch = path.match(/^\/atividades\/inventario\/([^/]+)\/itens/);
      if (invItensMatch) {
        const invId = invItensMatch[1];
        const params = new URLSearchParams(queryString || "");
        const numero = Number(params.get("numero") || "0");
        return <InventarioItensPage onNavigate={onNavigate} inventarioId={invId} numeroInventario={numero} />;
      }
      // Motor de Retorno — avaliar ANTES da regex genérica de provedor ERP
      if (path === "/config/integracao/retornos") {
        const params = new URLSearchParams(queryString || "");
        return <RetornosPage onNavigate={onNavigate} params={params} />;
      }
      const fluxoMatch = path.match(/^\/config\/integracao\/retornos\/fluxo\/([^/?]+)/);
      if (fluxoMatch) {
        return <FluxoEditorPage onNavigate={onNavigate} fluxoId={fluxoMatch[1]} />;
      }
      // Dynamic route: /config/integracao/:erpProvedorId
      const erpMatch = path.match(/^\/config\/integracao\/([^/?]+)/);
      if (erpMatch) {
        return <IntegracaoPage onNavigate={onNavigate} erpProvedorId={erpMatch[1]} />;
      }
      const label = path.split("/").pop()?.replace(/-/g, " ") ?? path;
      return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center animate-fade-in">
          <div className="w-16 h-16 rounded-2xl bg-secondary flex items-center justify-center mx-auto mb-4">
            <span className="text-2xl">🚧</span>
          </div>
          <h2 className="text-lg font-semibold text-foreground capitalize mb-2">{label}</h2>
          <p className="text-sm text-muted-foreground max-w-sm">Em desenvolvimento.</p>
          <button onClick={() => onNavigate("/")} className="mt-6 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors">
            Voltar ao Dashboard
          </button>
        </div>
      );
    }
  }
}

function renderColetorPage(fullPath: string, onNavigate: (p: string) => void) {
  // Separate path from query string
  const [path, queryString] = fullPath.split("?");
  const params = new URLSearchParams(queryString || "");

  // Store movimento_id when navigating to execucao
  if (path === "/coletor/recebimento/execucao" && params.get("movimento_id")) {
    sessionStorage.setItem("coletor_movimento_id", params.get("movimento_id")!);
  }

  switch (path) {
    case "/coletor/login": return <ColetorLoginPage onNavigate={onNavigate} />;
    case "/coletor/home": return <ColetorHomePage onNavigate={onNavigate} />;
    // Sem tela de menu (09/12/2026): o recebimento abre direto a lista de movimentos
    case "/coletor/recebimento": return <RecebimentoIniciarPage onNavigate={onNavigate} />;
    case "/coletor/recebimento/iniciar": return <RecebimentoIniciarPage onNavigate={onNavigate} />;
    case "/coletor/recebimento/volumes": return <RecebimentoVolumesPage onNavigate={onNavigate} />;
    case "/coletor/recebimento/execucao": return <RecebimentoExecucaoPage onNavigate={onNavigate} />;
    case "/coletor/recebimento/conferencia": return <RecebimentoConferenciaPage onNavigate={onNavigate} />;
    case "/coletor/recebimento/concluido": return <RecebimentoConcluidoPage onNavigate={onNavigate} />;
    case "/coletor/armazenagem": return <ArmazenagemDashboardPage onNavigate={onNavigate} />;
    case "/coletor/armazenagem/movimentos": return <ArmazenagemMovimentosPage onNavigate={onNavigate} />;
    case "/coletor/armazenagem/cancelamentos/itens": return <ArmazenagemItensPage onNavigate={onNavigate} origem="CANCELAMENTO" />;
    case "/coletor/armazenagem/itens": return <ArmazenagemMovimentoPage onNavigate={onNavigate} />;
    case "/coletor/armazenagem/iniciar": return <ArmazenagemIniciarPage onNavigate={onNavigate} />;
    case "/coletor/armazenagem/execucao": return <ArmazenagemExecucaoPage onNavigate={onNavigate} />;
    case "/coletor/armazenagem/concluido": return <ArmazenagemConcluidoPage onNavigate={onNavigate} />;
    case "/coletor/armazenagem/hu": return <ArmazenagemHUPage onNavigate={onNavigate} />;
    case "/coletor/consulta": return <ConsultaMenuPage onNavigate={onNavigate} />;
    case "/coletor/consulta/produto": return <ConsultaProdutoPage onNavigate={onNavigate} />;
    case "/coletor/consulta/produto/busca": return <ConsultaProdutoBuscaPage onNavigate={onNavigate} />;
    case "/coletor/consulta/endereco": return <ConsultaEnderecoPage onNavigate={onNavigate} />;
    case "/coletor/consulta/endereco/detalhe": return <ConsultaEnderecoDetalhePage onNavigate={onNavigate} />;
    case "/coletor/consulta/hu": return <ConsultaHUPage onNavigate={onNavigate} />;
    case "/coletor/consulta/mapear-picking": return <MapearPickingPage onNavigate={onNavigate} />;
    
    case "/coletor/consulta/produto/detalhe": return <ConsultaProdutoDetalhePage onNavigate={onNavigate} />;
    case "/coletor/metas": return <LmsGate area="coletor" onNavigate={onNavigate} voltarPara="/coletor/home"><MetasPage onNavigate={onNavigate} /></LmsGate>;
    case "/coletor/atividades": return <LmsGate area="atividades" onNavigate={onNavigate} voltarPara="/coletor/home"><AtividadesIndiretasPage onNavigate={onNavigate} /></LmsGate>;
    case "/coletor/configuracoes": return <ConfiguracoesPage onNavigate={onNavigate} />;
    case "/coletor/offline-status": return (
      <Suspense fallback={null}>
        <OfflineStatusPage onNavigate={onNavigate} />
      </Suspense>
    );

    case "/coletor/movimentos": return <MovimentosMenuPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/transferencia/origem": return <TransferenciaOrigemPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/transferencia/produto": return <TransferenciaProdutoPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/transferencia/detalhe": return <TransferenciaDetalhePage onNavigate={onNavigate} />;
    case "/coletor/movimentos/transferencia/destino": return <TransferenciaDestinoPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/transferencia/concluido": return <TransferenciaConcluidoPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/mudanca-picking/origem": return <MudancaPickingOrigemPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/mudanca-picking/lista": return <MudancaPickingListaPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/mudanca-picking/destino": return <MudancaPickingDestinoPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/mudanca-picking/concluido": return <MudancaPickingConcluidoPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/pulmao": return <MovimentarPulmaoPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/tarefas": return <TarefasMovimentacaoPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/abastecimento": return <AbastecimentoListPage onNavigate={onNavigate} />;
    case "/coletor/movimentos/abastecimento/tarefa": return <AbastecimentoTarefaPage onNavigate={onNavigate} />;
    // Endereços antigos (coleta e entrega da versão sem HU) voltam para a lista.
    case "/coletor/movimentos/abastecimento/coleta":
    case "/coletor/movimentos/abastecimento/destino": return <AbastecimentoListPage onNavigate={onNavigate} />;
    case "/coletor/separacao/iniciar": return <SeparacaoIniciarPage onNavigate={onNavigate} />;
    case "/coletor/separacao/cancelamento-entrega": return <SeparacaoCancelamentoEntregaPage onNavigate={onNavigate} />;

    case "/coletor/separacao/endereco": return <SeparacaoEnderecoPage onNavigate={onNavigate} />;
    case "/coletor/separacao/lote": return <SeparacaoLotePage onNavigate={onNavigate} />;
    case "/coletor/separacao/produto": return <SeparacaoProdutoPage onNavigate={onNavigate} />;
    case "/coletor/separacao/ocorrencias": return <SeparacaoOcorrenciasPage onNavigate={onNavigate} />;
    case "/coletor/conferencia/iniciar": return <ConferenciaIniciarPage onNavigate={onNavigate} />;
    case "/coletor/conferencia/produto": return <ConferenciaProdutoPage onNavigate={onNavigate} />;
    case "/coletor/conferencia/itens": return <ConferenciaItensPage onNavigate={onNavigate} />;
    case "/coletor/embarque": return <EmbarqueCargasPage onNavigate={onNavigate} />;
    case "/coletor/embarque/carga": return <EmbarqueExecucaoPage onNavigate={onNavigate} />;
    case "/coletor/entregas": return <EntregasListPage onNavigate={onNavigate} />;
    case "/coletor/entregas/paradas": return <EntregaParadasPage onNavigate={onNavigate} />;
    case "/coletor/entregas/parada": return <EntregaParadaPage onNavigate={onNavigate} />;
    case "/coletor/inventario": return <InventarioListPage onNavigate={onNavigate} />;
    case "/coletor/inventario/endereco": return <InventarioEnderecoPage onNavigate={onNavigate} />;
    case "/coletor/inventario/produto": return <InventarioProdutoPage onNavigate={onNavigate} />;
    case "/coletor/inventario/livre/endereco": return <InventarioLivreEnderecoPage onNavigate={onNavigate} />;
    case "/coletor/inventario/livre/produto": return <InventarioLivreProdutoPage onNavigate={onNavigate} />;
    case "/coletor/inventario/enderecos": return <InventarioEnderecosPage onNavigate={onNavigate} />;
    case "/coletor/inventario/enderecos/contagem": return <InventarioEnderecoContagemPage onNavigate={onNavigate} />;
    default: return <ColetorLoginPage onNavigate={onNavigate} />;
  }
}

function getInitialPath() {
  return window.location.hash.replace("#", "") || "/";
}


function AppContent() {
  const { tenantId, empresaId, loading, authenticated, login } = useTenant();
  const boot = useTenantBoot();
  const { can, loading: permissoesCarregando } = usePermissions();
  const [currentPath, setCurrentPath] = useState(getInitialPath);
  const pathOnly = currentPath.split("?")[0] || "/";

  // Gate global de troca de senha obrigatória (painel administrativo).
  // Precisa viver aqui porque a LoginPage é desmontada assim que a sessão existe.
  const pathForGate = pathOnly;
  const gateEnabled =
    authenticated &&
    !loading &&
    !pathForGate.startsWith("/coletor") &&
    !pathForGate.startsWith("/suporte") &&
    !(typeof window !== "undefined" && !!localStorage.getItem("core_is_platform_support"));
  const forcePwd = useForcePasswordChange(gateEnabled);



  // Sync hash with state
  const navigate = (path: string) => {
    window.location.hash = path;
    setCurrentPath(path);
  };

  // Listen for browser back/forward
  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash.replace("#", "") || "/";
      setCurrentPath(hash);
    };

    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // Detect if we're in coletor mode
  const isColetor = pathOnly.startsWith("/coletor");

  // Distinção entre rota PÚBLICA de login do suporte e ÁREA PROTEGIDA do suporte.
  // Importante: "/suporte-login" começa com "/suporte" mas NÃO faz parte da área protegida.
  const isSupportLogin = pathOnly === "/suporte-login";
  const isSupportArea = pathOnly === "/suporte" || pathOnly.startsWith("/suporte/");

  // Flag persistente que indica que o usuário autenticado é do suporte da plataforma.
  // Usada para evitar que páginas de tenant (Dashboard, TenantPicker) sejam renderizadas
  // em qualquer "janela de transição" entre login e SupportRoute.
  const isPlatformSupport = typeof window !== "undefined" && !!localStorage.getItem("core_is_platform_support");

  // ===== Gate 1: identificação do tenant via subdomínio =====
  if (boot.status === "loading") return <TenantBootSplash />;
  if (boot.status === "not-found" || boot.status === "inactive" || boot.status === "error") {
    return <TenantBootError />;
  }

  // ===== Gate 2: sessão Supabase ainda restaurando =====
  // Bloqueia QUALQUER render de página final enquanto useTenant.loading=true.
  // Sem este gate, há janela de 1-3 frames onde authenticated muda mas o resto do estado
  // ainda não está pronto, causando flashes de Dashboard/TenantPicker.
  if (loading) return <TenantBootSplash />;

  // ===== Gate 3: anti-flash do SUPORTE DA PLATAFORMA =====
  // Se o usuário é do suporte e está autenticado mas o hash atual não é uma rota de
  // suporte (caso típico: pós-login com hash ainda em "/" antes do hashchange propagar,
  // ou recarga com hash em "/"), redireciona para /suporte/tenants e mostra splash.
  // NÃO bloqueia /suporte-login (ele precisa renderizar para o usuário entrar).
  if (isPlatformSupport && authenticated && !isSupportArea && !isSupportLogin) {
    if (pathOnly !== "/suporte/tenants") {
      // Schedule navigation no próximo tick para evitar setState durante render
      Promise.resolve().then(() => navigate("/suporte/tenants"));
    }
    return <TenantBootSplash />;
  }

  // boot.status === "no-subdomain" → portal neutro, exceto:
  //  - rotas de suporte da plataforma (acessíveis em app.*)
  //  - rota dedicada ao login do suporte
  //  - rotas do coletor (modo dev/legado)
  // Caso o usuário já esteja autenticado (legado em preview/lovable.app), permite seguir.
  if (boot.status === "no-subdomain"
      && !isSupportArea
      && !isSupportLogin
      && !isColetor
      && !authenticated) {
    return <TenantPickerPage onNavigateSupport={() => navigate("/suporte-login")} />;
  }

  // Login PÚBLICO do suporte da plataforma — precisa vir ANTES do guard de área protegida
  // para evitar que SupportRoute redirecione o usuário não autenticado de volta para "/".
  if (!authenticated && isSupportLogin) {
    return (
      <LoginPage
        mode="support"
        onLogin={() => login()}
        onNavigateColetor={() => navigate("/coletor/login")}
        onBackToPicker={() => navigate("/")}
      />
    );
  }

  // Rotas de SUPORTE DA PLATAFORMA (independentes do tenant) — área protegida apenas
  if (isSupportArea) {
    const renderSupport = () => {
      const detalheMatch = pathOnly.match(/^\/suporte\/tenants\/([^/?]+)/);
      if (detalheMatch) {
        return <SupportTenantDetailPage tenantId={detalheMatch[1]} onNavigate={navigate} />;
      }
      if (pathOnly.startsWith("/suporte/chamados")) {
        const params = new URLSearchParams(currentPath.split("?")[1] || "");
        return <SupportChamadosPage onNavigate={navigate} tenantId={params.get("tenant_id") || undefined} />;
      }
      return <SupportTenantsPage onNavigate={navigate} />;
    };
    return (
      <SupportRoute onUnauthorized={() => navigate("/suporte-login")}>
        {renderSupport()}
      </SupportRoute>
    );
  }

  // Coletor routes handle their own auth
  if (isColetor) {
    return <OfflineProvider>{renderColetorPage(currentPath, navigate)}</OfflineProvider>;
  }


  if (!authenticated) {
    return (
      <LoginPage
        mode="tenant"
        onLogin={() => login()}
        onNavigateColetor={() => navigate("/coletor/login")}
        onBackToPicker={() => navigate("/")}
      />
    );
  }

  // Bloqueia o app até a troca de senha obrigatória ser concluída
  if (forcePwd.loading) return <TenantBootSplash />;
  if (forcePwd.mustChange && forcePwd.usuarioId) {
    return (
      <ForcePasswordChangeModal
        open
        usuarioId={forcePwd.usuarioId}
        variant="admin"
        onSuccess={() => forcePwd.clear()}
      />
    );
  }

  // Mobile: o painel admin navega por todas as telas liberadas (menu em drawer no TopNav).

  // Breadcrumb das telas do menu vem do menuRegistry (mesmos nomes do TopNav).
  const itemMenu = localizarItem(pathOnly);
  const bc = (itemMenu && [{ label: "CORE LogiTrack" }, { label: itemMenu.grupo.label }, { label: itemMenu.label }])
    ?? breadcrumbs[pathOnly] ?? getDynamicBreadcrumb(pathOnly) ?? [
    { label: "CORE LogiTrack" },
    { label: pathOnly.split("/").pop()?.replace(/-/g, " ") ?? "Página" },
  ];

  // Guard de rota: link direto/favorito para tela sem Visualizar (ou com o menu oculto no perfil).
  const moduloDaRota = getModuleForRoute(pathOnly);
  const semAcesso = !!moduloDaRota && !permissoesCarregando && !can(moduloDaRota, "READ");
  // Sem Dashboard no perfil: a página inicial passa a ser a primeira tela liberada do menu.
  const primeiraTelaLiberada = semAcesso ? filtrarMenu(can).flatMap((g) => g.itens)[0]?.path : undefined;
  if (semAcesso && pathOnly === "/" && primeiraTelaLiberada && primeiraTelaLiberada !== "/") {
    Promise.resolve().then(() => navigate(primeiraTelaLiberada));
    return <TenantBootSplash />;
  }

  return (
    <Layout currentPath={pathOnly} breadcrumb={bc} onNavigate={navigate}>
      {semAcesso ? <AcessoNegado onNavigate={navigate} destino={primeiraTelaLiberada} /> : renderPage(currentPath, navigate)}
    </Layout>
  );
}

export default function App() {
  const initialHash = typeof window !== "undefined" ? window.location.hash.replace(/^#/, "") : "";
  const isTvRoute = initialHash.startsWith("/tv/");

  if (isTvRoute) {
    return (
      <ErrorBoundary showDetails>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider delayDuration={200}>
          <TvRouter />
          <Toaster />
          </TooltipProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary showDetails>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={200}>
        <TenantBootProvider>
          <TenantProvider>
            <PermissionsProvider>
              <OcorrenciaColetorProvider>
                <UpdatePrompt />
                <AppContent />
                <Toaster />
              </OcorrenciaColetorProvider>
            </PermissionsProvider>
          </TenantProvider>
        </TenantBootProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

