export interface ParsedError {
  type: "validation" | "business" | "system";
  title: string;
  details?: string;
  errorCode?: string;
  technicalMessage?: string;
  instruction?: string;
}

const BUSINESS_ERROR_MAP: Record<string, { title: string; instruction: string }> = {
  // === Importar do ERP via fluxo (Retorno ao ERP, §6.4) — no topo: contêm SEM_PERMISSAO e outros códigos curtos ===
  RETORNO_IMPORTACAO_SEM_PERMISSAO: { title: "Você não tem permissão para importar nesta tela.", instruction: "Peça ao administrador permissão de inclusão neste cadastro." },
  RETORNO_IMPORTACAO_SEM_FLUXO: { title: "Nenhum fluxo de importação ativo para esta tela.", instruction: "Ative um fluxo em Integração › Retorno ao ERP ou use a importação padrão." },
  RETORNO_IMPORTACAO_AMBIGUA: { title: "Há mais de um fluxo de importação ativo para esta tela.", instruction: "Deixe só um ativo em Integração › Retorno ao ERP." },
  RETORNO_IMPORTACAO_VALOR: { title: "Informe o código a buscar no ERP.", instruction: "Use até 200 caracteres." },
  RETORNO_IMPORTACAO_EVENTO_INVALIDO: { title: "Este fluxo não é de um botão Importar do ERP.", instruction: "Escolha um gatilho Importar do ERP." },
  // Permissão por ação (Operação). Depois de RETORNO_IMPORTACAO_SEM_PERMISSAO, que contém este código.
  ACAO_SEM_PERMISSAO: { title: "Seu perfil não tem permissão para esta ação.", instruction: "Peça ao administrador para marcar a ação em Configurações › Perfis de Acesso." },
  // === Movimento de entrada › Cancelar movimento e excluir documento (rpc_movimento_entrada_cancelar_excluir) ===
  CANC_EXCL_MOVIMENTO_NAO_ENCONTRADO: { title: "Movimento não encontrado.", instruction: "Atualize a lista de movimentos." },
  CANC_EXCL_MOVIMENTO_CANCELADO: { title: "O movimento já está cancelado.", instruction: "Atualize a lista de movimentos." },
  CANC_EXCL_PRODUTO_ARMAZENADO: { title: "Este movimento já tem produto armazenado.", instruction: "A ação só vale para movimentos sem armazenagem." },
  CANC_EXCL_EXECUCAO_EM_ANDAMENTO: { title: "Há tarefa em execução neste movimento.", instruction: "Peça ao operador para sair da etapa e tente de novo." },
  CANC_EXCL_SEM_DOCUMENTO: { title: "Não há documento para excluir.", instruction: "Use a ação de cancelar sem exclusão." },
  CANC_EXCL_DOCUMENTO_EM_CANCELAMENTO: { title: "O documento está em cancelamento pelo ERP.", instruction: "Aguarde o fim do cancelamento." },
  CANC_EXCL_DOCUMENTO_EM_OUTRO_MOVIMENTO: { title: "O documento também está em outro movimento ou onda ativa.", instruction: "Remova o documento de um deles antes." },
  // === Ondas de Carregamento › Cancelar onda e excluir pedidos (rpc_onda_cancelar_excluir) ===
  CANC_EXCL_ONDA_NAO_ENCONTRADA: { title: "Onda não encontrada.", instruction: "Atualize a lista de ondas." },
  CANC_EXCL_ONDA_CANCELADA: { title: "A onda já está cancelada.", instruction: "Atualize a lista de ondas." },
  CANC_EXCL_ONDA_STATUS: { title: "A separação desta onda já começou.", instruction: "A ação só vale para onda Criada ou Liberada." },
  CANC_EXCL_ONDA_ITEM_SEPARADO: { title: "Esta onda já tem item separado.", instruction: "A ação só vale para onda sem separação." },
  CANC_EXCL_ONDA_EM_CARGA: { title: "A onda está numa carga.", instruction: "Remova a onda da carga antes." },
  CANC_EXCL_VOLUME_EXPEDIDO: { title: "A onda tem volume já expedido.", instruction: "A ação não pode ser feita depois da expedição." },
  CANC_EXCL_MOTIVO_OBRIGATORIO: { title: "Selecione o motivo da exclusão.", instruction: "Escolha um motivo na lista." },
  CANC_EXCL_MOTIVO_INVALIDO: { title: "O motivo selecionado não está mais ativo.", instruction: "Escolha outro motivo." },
  CANC_EXCL_OBSERVACAO_OBRIGATORIA: { title: "Este motivo exige observação.", instruction: "Descreva o que aconteceu." },
  RETORNO_IMPORTACAO_SEM_PREVIA: { title: "Esta importação não está mais aguardando confirmação.", instruction: "Busque o registro de novo." },
  RETORNO_IMPORTACAO_PREVIA_EXPIRADA: { title: "A prévia expirou.", instruction: "Busque o registro de novo no ERP." },
  RETORNO_IMPORTACAO_REPROCESSAR: { title: "Importações não podem ser reprocessadas.", instruction: "Busque o registro de novo pela tela do cadastro." },
  RETORNO_IMPORTACAO_EXECUTAR: { title: "Importações começam pelo botão Importar do ERP.", instruction: "Use o botão na tela do cadastro ou o Testar do editor." },
  // === Conferência de saída (fn_conferencia_validar_onda) ===
  // Ficam no topo: findBusinessError usa includes() na ordem do mapa e
  // CONF_ONDA_NAO_ENCONTRADA contém ONDA_NAO_ENCONTRADA.
  CONF_AGUARDANDO_NF: { title: "Onda aguardando faturamento.", instruction: "A conferência deste tipo de saída só começa depois que o ERP enviar a NF autorizada de todos os pedidos." },
  CONF_NF_NAO_AUTORIZADA: { title: "A NF deste pedido não está mais autorizada.", instruction: "Pare a conferência e avise o supervisor: o pedido será cancelado e refeito." },
  CONF_ONDA_RESERVADA: { title: "Onda em conferência com outro operador.", instruction: "Escolha outra onda ou peça ao supervisor para liberar." },
  CONF_STATUS_ONDA: { title: "Esta onda não está disponível para conferência.", instruction: "Atualize a lista de ondas." },
  CONF_SEM_TAREFAS: { title: "Não há tarefas de conferência disponíveis para você nesta onda.", instruction: "Atualize a lista de ondas." },
  CONF_FORA_DA_ZONA: { title: "Esta onda não tem itens na sua zona de atividade.", instruction: "Escolha outra onda ou fale com o supervisor." },
  CONF_SEM_CONFERENCIA: { title: "O tipo de saída desta onda não realiza conferência.", instruction: "Atualize a lista de ondas." },
  CONF_ONDA_NAO_ENCONTRADA: { title: "Onda não encontrada nesta empresa.", instruction: "Confira a empresa selecionada e atualize a lista." },
  CONF_PARAMETROS: { title: "Sessão incompleta no coletor.", instruction: "Saia e entre novamente no coletor." },
  RESERVA_ACAO_INVALIDA: { title: "Esta ação não é permitida para este tipo de tarefa.", instruction: "Escolha uma das opções da lista." },
  CONF_ONDA_DESIGNADA: { title: "Esta conferência foi designada pelo gestor para outro operador.", instruction: "Escolha outra onda ou fale com o gestor." },
  CONF_FORA_DA_EQUIPE: { title: "Você não está na equipe de conferência desta onda.", instruction: "Escolha outra onda ou fale com o gestor." },
  CONF_MESMO_OPERADOR_SEPARACAO: { title: "Quem separou esta onda não pode conferi-la.", instruction: "Escolha outra onda." },
  // === Convocação híbrida (expedição por etapas) — depois dos CONF_*, pois findBusinessError usa includes() ===
  ONDA_DESIGNADA: { title: "Esta onda foi designada pelo gestor para outro operador.", instruction: "Escolha outra onda ou fale com o gestor." },
  FORA_DA_EQUIPE: { title: "Você não está na equipe desta etapa da onda.", instruction: "Escolha outra onda ou fale com o gestor." },
  ETAPA_JA_ASSUMIDA: { title: "Outro operador assumiu esta etapa antes de você.", instruction: "Atualize a lista e escolha outra onda." },
  MESMO_OPERADOR_SEPARACAO: { title: "Quem separou esta onda não pode conferi-la.", instruction: "Escolha outro operador." },
  SEM_ZONA_CADASTRADA: { title: "Esta onda separa por zona e seu usuário não tem zona cadastrada.", instruction: "Peça ao gestor para cadastrar sua zona de atividade." },
  SEM_TAREFAS_DISPONIVEIS: { title: "Não há tarefas disponíveis para você nesta etapa.", instruction: "Atualize a lista de ondas." },
  TAREFA_REATRIBUIDA: { title: "Esta tarefa foi passada para outro operador.", instruction: "Volte e atualize a lista de ondas." },
  ATRIBUICAO_DO_GESTOR: { title: "Esta etapa foi designada pelo gestor.", instruction: "Peça ao gestor para liberar." },
  NADA_A_DEVOLVER: { title: "Você não tem tarefas abertas nesta etapa.", instruction: "Atualize a lista de ondas." },
  CONFIRMAR_PROGRESSO: { title: "Há tarefas já começadas que vão mudar de dono.", instruction: "Marque a confirmação para aplicar." },
  UM_RESPONSAVEL: { title: "Etapa com reserva total aceita um único responsável.", instruction: "Escolha apenas um operador." },
  ETAPA_CONCLUIDA: { title: "Esta etapa já foi concluída.", instruction: "Atualize a tela." },
  ONDA_FINALIZADA: { title: "Esta onda já foi finalizada.", instruction: "Atualize a lista de ondas." },
  ROTEIRO_SEM_PERMISSAO: { title: "Sem permissão para alterar o Fluxo de Expedição.", instruction: "Peça a um administrador a permissão de alteração em Configurações › Fluxo de Expedição." },
  ROTEIRO_CRITERIO_HERDADO: { title: "Critério só vale no nível Movimento.", instruction: "Documento, Parceiro e Rota abaixo do movimento são herdados automaticamente do N2." },
  ROTEIRO_CRITERIO_NIVEL_INVALIDO: { title: "Critério não aceito neste nível.", instruction: "Use apenas os critérios exibidos em cada nível." },
  ROTEIRO_CRITERIO_DUPLICADO: { title: "Critério repetido no mesmo nível.", instruction: "Desmarque a repetição e salve de novo." },
  ROTEIRO_LIMITE_INVALIDO: { title: "Máximo de SKUs inválido.", instruction: "Informe um número inteiro maior que zero ou deixe em branco." },
  ROTEIRO_EMPRESA_INVALIDA: { title: "Empresa não encontrada.", instruction: "Selecione uma empresa válida no topo da tela." },
  ROTEIRO_ZONA_EXIGE_SEM_RESERVA: { title: "O roteiro de separação usa zona de atividade.", instruction: "Desmarque \"Reserva todo o movimento na separação\" neste tipo de saída." },
  ROTEIRO_ZONA_CONFLITO_RESERVA: { title: "Há tipos de saída com reserva total na separação.", instruction: "Desmarque a reserva neles antes de usar zona de atividade no roteiro." },
  USUARIO_SESSAO_INVALIDO: { title: "O usuário do coletor não corresponde à sessão.", instruction: "Saia e entre novamente no coletor." },
  CORTE_REQUER_AUTORIZACAO: { title: "Este corte precisa de autorização do supervisor.", instruction: "Chame o supervisor para informar login e senha." },
  CREDENCIAL_INVALIDA: { title: "Usuário ou senha do supervisor inválidos.", instruction: "Confira os dados e tente novamente." },
  AUTORIZADOR_SEM_PERMISSAO: { title: "Este usuário não pode autorizar cortes.", instruction: "Chame um supervisor ou administrador." },
  AUTORIZADOR_IGUAL_SOLICITANTE: { title: "O supervisor precisa ser outra pessoa.", instruction: "Peça a outro supervisor para autorizar." },
  AUTORIZACAO_BLOQUEADA: { title: "Muitas tentativas de autorização.", instruction: "Aguarde alguns minutos e tente novamente." },
  AUTORIZACAO_EXPIRADA: { title: "A autorização expirou.", instruction: "Peça ao supervisor para autorizar de novo." },
  AUTORIZACAO_INVALIDA: { title: "O item mudou desde a autorização.", instruction: "Volte, toque em Atualizar tarefa e tente de novo." },
  // Fluxo de Expedição · F6 Embarque
  CARGA_SEM_PERMISSAO: { title: "Seu perfil não pode alterar cargas.", instruction: "Peça ao administrador a permissão de Montagem de Carga ou Embarque." },
  CARGA_VEICULO_DIVERGENTE: { title: "As ondas são de veículos diferentes.", instruction: "Monte uma carga por veículo ou corrija o veículo das ondas." },
  CARGA_BOX_DIVERGENTE: { title: "As ondas são de boxes diferentes.", instruction: "Monte uma carga por box ou corrija o box das ondas." },
  CARGA_ONDA_EM_OUTRA_CARGA: { title: "Esta onda já está em outra carga.", instruction: "Atualize a tela; retire a onda da outra carga se precisar trocá-la." },
  CARGA_ONDA_INELEGIVEL: { title: "A onda ainda não aguarda embarque.", instruction: "Só entram ondas conferidas (ou separadas, quando o tipo não confere) de tipos que realizam embarque." },
  CARGA_SEM_VEICULO: { title: "Informe o veículo da carga.", instruction: "Escolha o veículo e salve antes de liberar." },
  EMBARQUE_VEICULO_NAO_CONFIRMADO: { title: "Confirme o veículo antes de embarcar.", instruction: "Bipe o QR da etiqueta do veículo da carga." },
  EMBARQUE_VEICULO_DIVERGENTE: { title: "Este não é o veículo da carga.", instruction: "Confira o veículo no box e bipe a etiqueta do veículo certo. A tentativa foi registrada." },
  EMBARQUE_VEICULO_CODIGO_INVALIDO: { title: "Etiqueta de veículo não reconhecida.", instruction: "A etiqueta pode ter sido substituída. Peça ao supervisor para reimprimir no cadastro de veículos." },
  EMBARQUE_LEITURA_OBRIGATORIA: { title: "Bipe a etiqueta do volume.", instruction: "O volume só entra no veículo pela leitura (ou digitação) da etiqueta." },
  EMBARQUE_PEDIDO_SEM_VOLUMES: { title: "Há pedido sem volume.", instruction: "Use Gerar volumes no pedido, cole as etiquetas e bipe cada uma." },
  EMBARQUE_VOLUMES_JA_GERADOS: { title: "Este pedido já tem volumes.", instruction: "Bipe as etiquetas já impressas do pedido." },
  EMBARQUE_QUANTIDADE_INVALIDA: { title: "Quantidade de volumes inválida.", instruction: "Informe de 1 a 999 volumes." },
  VEICULO_SEM_PERMISSAO: { title: "Sem permissão para alterar veículos.", instruction: "Peça a um usuário com acesso ao cadastro de veículos." },
  EMBARQUE_NAO_CONVOCADO: { title: "Esta carga está com outro operador.", instruction: "Ela foi convocada ou reservada para outro operador. Peça ao supervisor para incluir você nos responsáveis do carregamento." },
  EMBARQUE_MESMO_CONFERENTE: { title: "Você conferiu esta carga.", instruction: "O tipo de saída não permite o mesmo operador conferir e embarcar. Outro operador deve fazer o embarque." },
  CARGA_PRIORIDADE_INVALIDA: { title: "Prioridade inválida.", instruction: "Escolha Urgente, Alta, Normal ou Baixa." },
  CARGA_MOTIVO_OBRIGATORIO: { title: "Informe o motivo.", instruction: "O motivo fica registrado na rastreabilidade da carga." },
  CARGA_RESPONSAVEL_INELEGIVEL: { title: "Operador não pode carregar esta carga.", instruction: "Escolha um operador com permissão de embarque no coletor e da mesma empresa." },
  CARGA_LIMPEZA_INDISPONIVEL: { title: "Não é possível limpar a conferência.", instruction: "Só cargas liberadas ou em carregamento podem ter a conferência limpa." },
  CARGA_SEM_TRANSPORTADORA: { title: "Informe a transportadora da carga.", instruction: "Escolha a transportadora e salve antes de liberar." },
  CARGA_TRANSPORTADORA_DIVERGENTE: { title: "Os pedidos são de transportadoras diferentes.", instruction: "Monte uma carga por transportadora." },
  CARGA_TRANSPORTADORA_INVALIDA: { title: "Este parceiro não é uma transportadora ativa.", instruction: "Marque o parceiro como transportador no cadastro ou escolha outro." },
  CARGA_MODALIDADE_INVALIDA: { title: "Tipo de transporte inválido.", instruction: "Escolha Veículo próprio ou Transportadora." },
  CARGA_TERCEIRO_SEM_DADOS: { title: "Faltam os dados do veículo da transportadora.", instruction: "Na Montagem de Carga, informe placa, motorista e documento do motorista e salve antes de concluir o carregamento." },
  CARGA_ORDEM_INCOMPLETA: { title: "A ordem de embarque mudou enquanto você editava.", instruction: "Atualize a carga e refaça a ordem." },
  CARGA_ONDA_JA_EMBARCADA: { title: "Esta onda já começou a ser embarcada.", instruction: "Descarregue as unidades antes de retirar a onda da carga." },
  CARGA_COM_EMBARQUE: { title: "A carga já tem unidades embarcadas.", instruction: "Feche a carga ou descarregue e retire as ondas antes de cancelar." },
  CARGA_NAO_EDITAVEL: { title: "A carga não aceita mais alterações.", instruction: "Atualize a tela para ver a situação atual." },
  EMBARQUE_UNIDADE_OUTRA_CARGA: { title: "Esta unidade é de outra carga!", instruction: "Não coloque no veículo. Separe a unidade e avise o supervisor." },
  EMBARQUE_CODIGO_NAO_ENCONTRADO: { title: "Código não pertence a esta carga.", instruction: "Confira a etiqueta e bipe de novo." },
  EMBARQUE_JA_EMBARCADA: { title: "Esta unidade já foi embarcada.", instruction: "Siga para a próxima unidade." },
  // Módulo de Entregas
  VEICULO_ENTREGADOR_INVALIDO: { title: "Usuário não pode ser entregador.", instruction: "Escolha um usuário ativo com a permissão Entregas no coletor (Perfis de Acesso)." },
  ENTREGA_NAO_ACEITA: { title: "Carga ainda não aceita.", instruction: "Aceite a carga na lista de entregas para liberar as confirmações." },
  ENTREGA_DE_OUTRO_USUARIO: { title: "Entrega de outro entregador.", instruction: "Atualize a lista: esta carga foi atribuída a outra pessoa." },
  ENTREGA_PARADA_FINALIZADA: { title: "Parada já registrada.", instruction: "Atualize a lista de paradas." },
  ENTREGA_FOTO_NAO_ENVIADA: { title: "A foto não chegou ao servidor.", instruction: "Verifique a conexão e toque em gravar de novo; a foto continua na tela." },
  ENTREGA_OBSERVACAO_OBRIGATORIA: { title: "Observação obrigatória.", instruction: "Descreva o que aconteceu para este motivo." },
  ENTREGA_VOLUME_OUTRA_PARADA: { title: "Este volume é de outra parada!", instruction: "Não entregue aqui. Guarde o volume no veículo e siga a rota." },
  ENTREGA_VOLUME_NAO_ENCONTRADO: { title: "Volume não pertence a este pedido.", instruction: "Confira a etiqueta e leia de novo." },
  ENTREGA_VOLUME_JA_CONFERIDO: { title: "Volume já conferido.", instruction: "Leia o próximo volume." },
  ENTREGA_VOLUMES_PENDENTES: { title: "Ainda há volumes sem leitura.", instruction: "Leia todos os volumes ou registre uma ocorrência (ex.: falta de volume) para confirmar com ressalva." },
  ENTREGA_NAO_DISPONIVEL: { title: "A entrega ainda não pode ser gerada.", instruction: "Veja o motivo abaixo e ajuste a carga ou o tipo de saída." },
  EMBARQUE_PENDENTE: { title: "Ainda há unidades para embarcar.", instruction: "Bipe as unidades pendentes antes de concluir o carregamento." },
  EMBARQUE_CARGA_INDISPONIVEL: { title: "Esta carga não está liberada para embarque.", instruction: "Volte para a lista de cargas e atualize." },
  MOTIVO_INVALIDO: { title: "Motivo de corte inválido.", instruction: "Escolha outro motivo." },
  MOTIVO_EXIGE_OBSERVACAO: { title: "Este motivo exige uma observação.", instruction: "Descreva o que aconteceu no campo Observação." },
  TAREFA_JA_FINALIZADA: { title: "Esta tarefa já foi finalizada.", instruction: "Atualize a lista de tarefas." },
  PERMISSAO_NEGADA: { title: "Você não tem permissão para cortar itens.", instruction: "Peça a um supervisor para realizar o corte." },
  CORTE_SOMENTE_VIA_RPC: { title: "Corte não permitido por este caminho.", instruction: "Atualize a página e tente novamente." },
  ITEM_NAO_ENCONTRADO: { title: "Item da onda não encontrado.", instruction: "Atualize a onda e tente novamente." },
  USUARIO_NAO_IDENTIFICADO: { title: "Sessão do usuário não identificada.", instruction: "Saia e entre novamente no sistema." },
  AGUARDANDO_ABASTECIMENTO: { title: "Endereço sem saldo deste produto.", instruction: "Aguarde o abastecimento, pule o item ou registre o corte." },
  PICKING_NAO_MAPEADO: { title: "Produto sem picking mapeado.", instruction: "Toque em Atualizar tarefa ou pule o item. O mapeamento é feito pela supervisão." },
  LIBERADA_COM_AVISOS: { title: "Onda liberada com pendências de picking/saldo.", instruction: "Confira os itens marcados em vermelho." },
  VALIDACAO_BLOQUEOU: { title: "Validações impediram a liberação da onda.", instruction: "Veja as ocorrências listadas." },
  INTEGRACAO_SEM_PERMISSAO: { title: "Você não tem permissão para alterar a integração.", instruction: "Peça acesso de edição em Integração ao administrador." },
  INTEGRACAO_CONEXAO_NAO_ENCONTRADA: { title: "Integração ainda não configurada.", instruction: "Salve as credenciais do provedor antes de alterar esta regra." },
  INTEGRACAO_PARAMETROS: { title: "Empresa não selecionada.", instruction: "Selecione uma empresa." },
  // === Motor de Retorno ao ERP (códigos mais longos antes dos prefixos) ===
  DOC_EVENTOS_SEM_PERMISSAO: { title: "Você não tem permissão para ver os eventos de integração deste documento.", instruction: "Peça acesso à tela de documentos ao administrador." },
  DOC_EVENTOS_ACESSO_NEGADO: { title: "Acesso negado a esta empresa.", instruction: "Confira a empresa selecionada." },
  // === Perfis de Acesso (rpc_perfil_salvar / rpc_perfil_excluir) ===
  PERFIL_ACESSO_NEGADO: { title: "Você não tem permissão para alterar perfis de acesso.", instruction: "Peça a um administrador." },
  PERFIL_NAO_ENCONTRADO: { title: "Perfil não encontrado.", instruction: "Atualize a lista de perfis." },
  PERFIL_NOME_OBRIGATORIO: { title: "Informe o nome do perfil.", instruction: "Preencha o nome e salve de novo." },
  PERFIL_SISTEMA_SOMENTE_LEITURA: { title: "Perfis do sistema não podem ser alterados.", instruction: "Duplique o perfil para personalizar." },
  PERFIL_ACESSO_TOTAL_MENU: { title: "Perfis de acesso total sempre veem todos os menus.", instruction: "Use outro perfil para restringir menus." },
  PERFIL_PERMISSAO_INVALIDA: { title: "Algumas permissões não pertencem a esta empresa.", instruction: "Recarregue a tela e tente de novo." },
  PERFIL_MENU_INVALIDO: { title: "Menu inválido.", instruction: "Recarregue a tela e tente de novo." },
  PERFIL_AUTOBLOQUEIO: { title: "Essa alteração tiraria o seu próprio acesso a Perfis de Acesso.", instruction: "Mantenha Configurações visível e Perfis de Acesso com Editar." },
  PERFIL_COM_USUARIOS: { title: "Este perfil ainda tem usuários.", instruction: "Troque o perfil desses usuários em Usuários antes de excluir." },
  DOC_EVENTOS_NAO_AUTENTICADO: { title: "Sua sessão expirou.", instruction: "Entre novamente." },
  DOC_EVENTOS_EMPRESA_INVALIDA: { title: "Empresa inválida para este tenant.", instruction: "Selecione outra empresa." },
  DOC_EVENTOS_PARAMETROS: { title: "Parâmetros inválidos na consulta de eventos.", instruction: "Recarregue a página." },
  DOC_EVENTOS_ENTIDADE_INVALIDA: { title: "Tipo de documento inválido.", instruction: "Recarregue a página." },
  DOC_EVENTOS_DOCUMENTO_NAO_ENCONTRADO: { title: "Documento não encontrado.", instruction: "Ele pode ter sido removido. Volte à lista." },
  DOC_EVENTOS_EVENTO_NAO_ENCONTRADO: { title: "Evento não encontrado para este documento.", instruction: "Atualize a lista de eventos." },
  DOC_EVENTOS_FONTE_INVALIDA: { title: "Tipo de evento inválido.", instruction: "Atualize a lista de eventos." },
  RETORNO_SEM_PERMISSAO: { title: "Você não tem permissão para alterar os retornos ao ERP.", instruction: "Peça acesso de edição em Integração ao administrador." },
  RETORNO_ACESSO_NEGADO: { title: "Acesso negado a esta empresa.", instruction: "Confira a empresa selecionada." },
  RETORNO_NAO_AUTENTICADO: { title: "Sua sessão expirou.", instruction: "Entre novamente." },
  RETORNO_EMPRESA_INVALIDA: { title: "Empresa inválida para este tenant.", instruction: "Selecione outra empresa." },
  RETORNO_PARAMETROS: { title: "Empresa não selecionada.", instruction: "Selecione uma empresa." },
  RETORNO_DESTINO_NAO_ENCONTRADO: { title: "Destino não encontrado.", instruction: "Atualize a lista." },
  RETORNO_DESTINO_WEBHOOK_HMAC: { title: "O webhook LogiTrack precisa da autenticação HMAC.", instruction: "Escolha HMAC e informe o segredo." },
  RETORNO_DESTINO_URL: { title: "URL inválida.", instruction: "Use https:// e um endereço público." },
  RETORNO_DESTINO_HEADER_SECRETO: { title: "Credencial em header não é permitida.", instruction: "Use o campo Autenticação." },
  RETORNO_DESTINO_SEM_SEGREDO: { title: "Falta o segredo da autenticação.", instruction: "Informe o token, chave ou senha." },
  RETORNO_DESTINO_NOME: { title: "Informe o nome do destino.", instruction: "" },
  RETORNO_DESTINO_JSON: { title: "Headers inválidos.", instruction: "Revise os headers." },
  RETORNO_FLUXO_CONFLITO: { title: "Este fluxo foi alterado em outra aba ou por outra pessoa.", instruction: "Recarregue ou mantenha a sua versão." },
  RETORNO_FLUXO_NAO_ENCONTRADO: { title: "Fluxo não encontrado.", instruction: "Atualize a lista." },
  RETORNO_FLUXO_NAO_PUBLICADO: { title: "Este fluxo ainda não foi publicado.", instruction: "Publique antes de ativar ou executar." },
  RETORNO_FLUXO_ARQUIVADO: { title: "Fluxo arquivado.", instruction: "Desarquive para editar." },
  RETORNO_FLUXO_INVALIDO: { title: "O fluxo tem erros.", instruction: "Corrija os itens marcados no canvas." },
  RETORNO_FLUXO_NOME: { title: "Informe o nome do fluxo.", instruction: "" },
  RETORNO_FLUXO_GRANDE: { title: "Fluxo grande demais.", instruction: "Reduza nós ou o payload." },
  RETORNO_FLUXO_DEFINICAO: { title: "Definição do fluxo inválida.", instruction: "Recarregue o editor." },
  RETORNO_MANUAL_RASCUNHO: { title: "Execução manual usa a versão publicada.", instruction: "Use Testar ou Simular para o rascunho." },
  RETORNO_DOCUMENTO_NAO_ENCONTRADO: { title: "Documento não encontrado nesta empresa.", instruction: "Escolha outro documento." },
  RETORNO_EXECUCAO_NAO_ENCONTRADA: { title: "Execução não encontrada.", instruction: "Atualize a lista." },
  RETORNO_EXECUCAO_EM_ANDAMENTO: { title: "A execução ainda está em andamento.", instruction: "Aguarde terminar." },
  RETORNO_DOCUMENTO_BLOQUEADO: { title: "Existe retorno anterior pendente ou com erro para este documento.", instruction: "Confirme o descarte para enviar com a versão publicada." },
  RETORNO_ENVIO_EM_ANDAMENTO: { title: "Há um retorno deste documento sendo enviado agora.", instruction: "Aguarde terminar e tente de novo." },
  RETORNO_DESCARTE_INVALIDO: { title: "Esta execução não pode ser descartada.", instruction: "Só pendentes ou com erro." },
  RETORNO_REPROCESSAR_NO: { title: "Escolha o nó de onde recomeçar.", instruction: "" },
  RETORNO_NO_INEXISTENTE: { title: "Nó não existe nesta versão do fluxo.", instruction: "Escolha outro nó." },
  RETORNO_VERSAO_NAO_ENCONTRADA: { title: "Versão não encontrada.", instruction: "Atualize o histórico." },
  RETORNO_MAPA_INVALIDO: { title: "De-para inválido.", instruction: "Revise o domínio e os valores." },
  RETORNO_MOTOR_INVALIDO: { title: "Motor inválido.", instruction: "" },
  RETORNO_MODO_INVALIDO: { title: "Modo de execução inválido.", instruction: "" },
  RETORNO_EVENTO_INVALIDO: { title: "Evento inválido.", instruction: "Escolha um evento do catálogo." },
  RETORNO_ENTIDADE_INVALIDA: { title: "Tipo de documento inválido.", instruction: "Use documento de entrada ou de saída." },
  // === Inventário ===
  SEM_ITENS_ELEGIVEIS: {
    title: "Nenhum item elegível para este inventário.",
    instruction: "Ajuste o critério ou o período de análise e tente novamente.",
  },
  CRITERIO_DESCONTINUADO: {
    title: "Este critério não está mais disponível.",
    instruction: "Escolha Saídas, Cortes, Cancelamentos ou Devoluções do período.",
  },
  PERIODO_INVALIDO: {
    title: "Período de análise inválido.",
    instruction: "A data inicial deve ser anterior ou igual à data final.",
  },
  PERIODO_OBRIGATORIO: {
    title: "Selecione o período de análise.",
    instruction: "",
  },
  INVENTARIO_NAO_ENCONTRADO: {
    title: "Inventário não encontrado.",
    instruction: "Volte e selecione outro inventário.",
  },
  INVENTARIO_NAO_GERAL: {
    title: "Este inventário não é do tipo Geral.",
    instruction: "Selecione um inventário do tipo correto.",
  },
  INVENTARIO_STATUS_INVALIDO: {
    title: "Este inventário não está em contagem.",
    instruction: "Volte à lista de inventários.",
  },
  JA_CONTADO: {
    title: "Este produto já foi contado neste endereço.",
    instruction: "Escaneie outro produto.",
  },
  CONTAGEM_DESATUALIZADA: {
    title: "Este item está em outra contagem.",
    instruction: "Atualize a lista e conte o item de novo.",
  },
  INVENTARIO_TRANSICAO_INVALIDA: {
    title: "O inventário não pode mudar para esse status.",
    instruction: "Inventário finalizado não volta para contagem. Para corrigir, crie um novo inventário.",
  },
  INVENTARIO_COM_PENDENCIAS: {
    title: "O inventário ainda tem pendências.",
    instruction: "Termine as contagens e resolva as divergências, ou use Encerrar com pendências.",
  },
  INVENTARIO_COM_AJUSTE: {
    title: "Este inventário já ajustou o estoque.",
    instruction: "Ele não pode ser cancelado. Use Encerrar com pendências: os ajustes continuam valendo.",
  },
  INVENTARIO_SOBREPOSTO: {
    title: "Esse escopo já está em outro inventário aberto.",
    instruction: "Finalize, encerre ou cancele o outro inventário antes, ou mude o escopo.",
  },
  COBERTURA_INCOMPLETA: {
    title: "Há endereços com saldo que não foram contados.",
    instruction: "Informe o motivo para finalizar assim mesmo. O saldo desses endereços não muda.",
  },
  ZERAR_RECUSADO: {
    title: "Nada foi gravado: um item recusou o zero.",
    instruction: "Atualize a lista, confira o item indicado e tente de novo.",
  },
  NADA_PARA_ZERAR: {
    title: "Nenhum item sem contagem com esses filtros.",
    instruction: "Mude os filtros ou escolha a outra contagem.",
  },
  LIMITE_EXCEDIDO: {
    title: "Itens demais para zerar de uma vez.",
    instruction: "Use os filtros de rua ou SKU para dividir.",
  },
  CONTAGEM_INVALIDA: {
    title: "Contagem inválida.",
    instruction: "Escolha a 1ª ou a 2ª contagem.",
  },
  // Inventário geral por endereço
  CONTAGEM_POR_ENDERECO: { title: "Este inventário é contado por endereço.", instruction: "Volte à lista e abra o inventário de novo." },
  ENDERECO_JA_FECHADO: { title: "Este endereço já está fechado para contagem.", instruction: "Leia outro endereço." },
  ENDERECO_EM_CONTAGEM: { title: "Este endereço está com outro operador.", instruction: "Escolha outro endereço." },
  ENDERECO_EM_APURACAO: { title: "Este endereço está com o supervisor.", instruction: "Aguarde a decisão e leia outro endereço." },
  OPERADOR_COM_ENDERECO_ABERTO: { title: "Você já tem um endereço aberto.", instruction: "Feche esse endereço antes de abrir outro." },
  MESMO_OPERADOR_RECONTAGEM: { title: "Você já contou este endereço.", instruction: "A recontagem precisa ser feita por outro operador." },
  RODADA_FECHADA: { title: "O endereço já foi fechado.", instruction: "A leitura não foi registrada. Abra outro endereço." },
  RODADA_NAO_ABERTA: { title: "O endereço não está mais aberto.", instruction: "Atualize a tela." },
  CONTAGEM_ENCERRADA: { title: "A contagem deste inventário foi encerrada.", instruction: "O supervisor está apurando as diferenças." },
  ENDERECOS_ABERTOS: { title: "Ainda há endereços abertos.", instruction: "Feche ou peça ao supervisor para fechar ou descartar antes de encerrar." },
  CONTAGEM_NAO_ENCERRADA: { title: "A contagem ainda não foi encerrada.", instruction: "Encerre a contagem antes de finalizar." },
  MODALIDADE_INVALIDA: { title: "Forma de apurar inválida.", instruction: "Escolha contagem × saldo, contagem × contagem ou contagem única." },
  MODALIDADE_SO_GERAL: { title: "A contagem por endereço vale só para o inventário geral.", instruction: "Mude o tipo de inventário ou tire a forma de apurar." },
  MODALIDADE_NAO_PERMITIDA: { title: "Este tipo de inventário não é contado por endereço.", instruction: "Use geral, por produto, por grupo ou por subgrupo de produto." },
  ENDERECO_FORA_DO_ESCOPO: { title: "Este endereço não faz parte do inventário.", instruction: "Leia um endereço da lista do inventário." },
  PRODUTO_FORA_DO_ESCOPO: { title: "Este produto não faz parte do inventário.", instruction: "Leia só os produtos do inventário. A leitura não foi registrada." },
  PRODUTO_LIDO_COM_ZERO: { title: "Este produto foi lido com 0 neste endereço.", instruction: "Desfaça a leitura zero para contar a quantidade. A leitura não foi registrada." },
  PRODUTO_JA_CONTADO: { title: "Este produto já tem quantidade lida neste endereço.", instruction: "Desfaça essas leituras para zerar o produto. A leitura não foi registrada." },
  ESCOPO_SUBGRUPO_OBRIGATORIO: { title: "Escolha o subgrupo de produto.", instruction: "O inventário por subgrupo precisa do subgrupo." },
  TOLERANCIA_INVALIDA: { title: "Tolerância inválida.", instruction: "Use de 0 a 100% e unidades não negativas." },
  INVENTARIO_CONFIG_IMUTAVEL: { title: "A forma de apurar e a tolerância não mudam depois de criadas.", instruction: "Crie outro inventário se precisar mudar." },
  RECONTAGEM_NAO_PERMITIDA: { title: "Recontagem não disponível nesta forma de apurar.", instruction: "Aceite a última contagem ou resolva item a item." },
  RECONTAGEM_ESGOTADA: { title: "Esses endereços já tiveram 3 contagens.", instruction: "Aceite a última contagem ou resolva item a item." },
  NADA_PARA_DECIDIR: { title: "Nenhum endereço selecionado está em apuração.", instruction: "Atualize a lista." },
  ACAO_INVALIDA_PARA_STATUS: {
    title: "Esta ação não vale para o status atual do inventário.",
    instruction: "Atualize a lista e confira o status.",
  },
  TAREFA_NAO_DIVERGENTE: {
    title: "Este item não está com divergência aberta.",
    instruction: "Atualize a lista de itens.",
  },
  MOTIVO_OBRIGATORIO: {
    title: "Informe o motivo.",
    instruction: "Descreva em poucas palavras por que essa é a quantidade final.",
  },
  TIPO_TAREFA_NAO_CONFIGURADO: {
    title: "Tipo de tarefa não configurado.",
    instruction: "Peça ao supervisor para configurar em Configurações > Inventário.",
  },
  ESCOPO_ZONA_OBRIGATORIO: {
    title: "Selecione uma zona de atividade.",
    instruction: "Preencha o campo de zona antes de continuar.",
  },
  ESCOPO_ENDERECO_OBRIGATORIO: {
    title: "Selecione um endereço.",
    instruction: "Preencha o campo de endereço antes de continuar.",
  },
  ESCOPO_PRODUTO_OBRIGATORIO: {
    title: "Selecione um produto.",
    instruction: "Preencha o campo de produto antes de continuar.",
  },
  ESCOPO_GRUPO_OBRIGATORIO: {
    title: "Selecione um grupo de produto.",
    instruction: "Preencha o campo de grupo antes de continuar.",
  },
  CRITERIO_ROTATIVO_OBRIGATORIO: {
    title: "Selecione o critério do inventário rotativo.",
    instruction: "Preencha o critério antes de continuar.",
  },
  CURVA_OBRIGATORIA: {
    title: "Selecione a curva (A, B, C ou D).",
    instruction: "Preencha a curva antes de continuar.",
  },
  ARMAZEM_OBRIGATORIO: {
    title: "Armazém não identificado.",
    instruction: "Recarregue a página e tente novamente.",
  },

  TRANSFERENCIA_ORIGEM_CANCELAMENTO_BLOQUEADA: { title: "A retirada deste endereço é feita pela Armazenagem.", instruction: "Use Armazenagem > Armazenar Cancelamentos." },
  DESTINO_IGUAL_ORIGEM: { title: "O destino não pode ser o endereço de cancelamento.", instruction: "Escaneie um endereço de picking ou pulmão." },
  PARAMETRO_OBRIGATORIO: { title: "Dados obrigatórios ausentes.", instruction: "Volte à lista e selecione o item novamente." },
  // Armazenagem no coletor (finalizar_armazenagem): antes ficavam num catálogo dentro da tela Armazenar
  TAREFA_CONCLUIDA: { title: "Tarefa já concluída.", instruction: "Esta tarefa já foi finalizada. Selecione outra na lista." },
  PICKING_FIXO_INVALIDO: { title: "Endereço de picking inválido.", instruction: "Este produto tem picking fixo. Armazene no picking cadastrado ou no pulmão." },
  PICKING_ENDERECO_DIVERGENTE: { title: "Picking já cadastrado em outro endereço.", instruction: "Armazene no picking cadastrado ou num endereço de pulmão." },
  PICKING_ENDERECO_OUTRO_PRODUTO: { title: "Endereço é picking de outro produto.", instruction: "Bipe outro endereço de picking." },
  ENDERECO_COM_OUTRO_PRODUTO: { title: "Endereço com outro produto.", instruction: "Bipe outro endereço de picking." },
  // === Estoque / Endereço ===
  ESTOQUE_INSUFICIENTE: {
    title: "Estoque insuficiente para esta operação.",
    instruction: "Verifique a quantidade disponível e tente novamente.",
  },
  ENDERECO_NAO_ENCONTRADO: {
    title: "Endereço não encontrado ou inativo.",
    instruction: "Escaneie novamente ou verifique o código.",
  },
  ENDERECO_ARMAZEM_INVALIDO: {
    title: "Endereço não pertence ao armazém deste inventário.",
    instruction: "Verifique se está no armazém correto.",
  },
  ENDERECO_OCUPADO: {
    title: "Este endereço já está ocupado.",
    instruction: "Escolha outro endereço disponível.",
  },
  SALDO_INSUFICIENTE: {
    title: "Saldo insuficiente neste endereço.",
    instruction: "Verifique a quantidade e tente novamente.",
  },
  ESTOQUE_INEXISTENTE: {
    title: "Não há registro de estoque neste endereço para o produto.",
    instruction: "Verifique se o endereço e o produto estão corretos.",
  },

  // === EAN / Produto ===
  EAN_NAO_ENCONTRADO: {
    title: "Código de barras não cadastrado.",
    instruction: "Verifique o produto e tente outro código.",
  },
  PRODUTO_NAO_ENCONTRADO: {
    title: "Produto não encontrado no sistema.",
    instruction: "Verifique o código e tente novamente.",
  },
  PRODUTO_EMPRESA_INVALIDO: {
    title: "Produto não pertence a esta empresa.",
    instruction: "Verifique se está no armazém correto.",
  },
  PRODUTO_INATIVO: {
    title: "Este produto está inativo no sistema.",
    instruction: "Informe ao supervisor.",
  },
  EAN_DIVERGENTE: {
    title: "O código de barras não corresponde ao produto esperado.",
    instruction: "Verifique se escaneou o produto correto.",
  },

  // === Tarefas ===
  TAREFA_NAO_ENCONTRADA: {
    title: "Tarefa não encontrada.",
    instruction: "Atualize a lista e tente novamente.",
  },
  TAREFA_JA_ATRIBUIDA: {
    title: "Esta tarefa já está atribuída a outro operador.",
    instruction: "Volte à lista de tarefas.",
  },
  TAREFA_JA_CONCLUIDA: {
    title: "Esta tarefa já foi concluída.",
    instruction: "Volte à lista de tarefas.",
  },
  TAREFA_STATUS_INVALIDO: {
    title: "Esta tarefa não pode ser executada no status atual.",
    instruction: "Volte à lista e verifique o status.",
  },
  TAREFA_CANCELADA: {
    title: "Esta tarefa foi cancelada.",
    instruction: "Volte à lista de tarefas.",
  },
  EXECUCAO_NAO_ENCONTRADA: {
    title: "Execução de tarefa não encontrada.",
    instruction: "Atualize a lista e tente novamente.",
  },

  // === Separação / Conferência / Expedição ===
  // ONDA_RETIRADA_SOMENTE_VIA_RPC também é reconhecido como prefixo de mensagem do Postgres (findBusinessError usa includes)
  ONDA_RETIRADA_SOMENTE_VIA_RPC: {
    title: "Esta onda só pode ser retirada pela ação Retirar da separação.",
    instruction: "Atualize a página e use o menu da onda.",
  },
  ONDA_STATUS_INVALIDO: {
    title: "A onda não está no status esperado para esta ação.",
    instruction: "Atualize a lista e verifique o status da onda.",
  },
  ONDA_COM_SEPARACAO_INICIADA: {
    title: "A onda já tem separação iniciada ou concluída.",
    instruction: "Use corte ou limpeza de item para ajustar a separação.",
  },
  QUANTIDADE_EXCEDE_ITEM: {
    title: "Quantidade acima do solicitado no pedido.",
    instruction: "Separe no máximo o restante indicado.",
  },
  ONDA_NAO_ENCONTRADA: {
    title: "Onda de separação não encontrada.",
    instruction: "Volte e selecione outra onda.",
  },
  VOLUME_JA_GERADO: {
    title: "Volume já foi gerado para esta conferência.",
    instruction: "Prossiga com o carregamento.",
  },
  DOCUMENTO_SAIDA_NAO_ENCONTRADO: {
    title: "Documento de saída não encontrado.",
    instruction: "Volte e verifique os dados.",
  },
  QUANTIDADE_INVALIDA: {
    title: "Quantidade informada é inválida.",
    instruction: "Informe uma quantidade maior que zero.",
  },
  QUANTIDADE_EXCEDE_SALDO: {
    title: "Quantidade excede o saldo disponível na tarefa.",
    instruction: "Ajuste a quantidade para o valor permitido e tente novamente.",
  },
  SEM_SALDO_PARA_CORTE: {
    title: "Não há saldo disponível para cortar nesta tarefa.",
    instruction: "Verifique se o item já foi cortado ou separado.",
  },
  // Trava de ajustes após envio de itens ao ERP (2026-12-11): limpeza/corte recusados porque o fluxo de retorno
  // já enviou os itens (ou está enviando). O detalhe (onda, pedido, regra e hora) vem na mensagem do banco.
  ONDA_EXPORTADA_ERP: {
    title: "Os itens desta onda já foram enviados ao ERP. O ajuste foi bloqueado.",
    instruction: "Peça a alteração do pedido no ERP (corte, estorno ou devolução). Se o envio ainda estiver em andamento, aguarde o retorno.",
  },
  LIMPEZA_NAO_PERMITIDA: {
    title: "Este item não pode ser limpo no status atual.",
    instruction: "Verifique o status do item e tente novamente.",
  },
  ITEM_MOVIMENTO_NAO_ENCONTRADO: {
    title: "Item do movimento não encontrado.",
    instruction: "Atualize a lista e tente novamente.",
  },
  CONFERENCIA_EM_ANDAMENTO: {
    title: "Existe conferência registrada para este item ou onda.",
    instruction: "Limpe a conferência antes de limpar a separação.",
  },
  CONFERENCIA_NAO_ENCONTRADA: {
    title: "Esta onda não possui conferência para limpar.",
    instruction: "Atualize a lista e verifique o status da onda.",
  },
  ENDERECO_CANCELAMENTO_NAO_CONFIGURADO: {
    title: "Endereço de cancelamento não configurado para este armazém.",
    instruction: "Peça ao supervisor para configurar o endereço de cancelamento.",
  },

  // === Quantidade fracionada (gatilho em tarefa_execucao; vale para conferência, armazenagem, abastecimento) ===
  QUANTIDADE_FRACIONADA: { title: "Este produto não aceita quantidade fracionada.", instruction: "Informe um número inteiro. Fração só para produto com Peso variável no cadastro." },
  // === Abastecimento ===
  // Abastecimento com HU (rpc_abastecimento_* / rpc_coletor_abast_*). A mensagem do banco vira o detalhe.
  ABASTECIMENTO_SEM_ORIGEM: { title: "Nenhum picking tem origem para abastecer agora.", instruction: "Confira os pickings sem origem: falta saldo no pulmão, a HU está em uso ou a mistura não permite." },
  NADA_A_ABASTECER: { title: "Nenhum picking precisa de abastecimento agora.", instruction: "Os pickings estão acima do mínimo ou já têm abastecimento a caminho." },
  ABASTECIMENTO_STATUS_INVALIDO: { title: "Este abastecimento já terminou.", instruction: "Atualize a lista." },
  ABAST_STAGING_OBRIGATORIO: { title: "Este armazém não tem endereço de staging.", instruction: "Configure o staging em Armazéns › Configurações ou use o modo Direto ao picking." },
  ABAST_STAGING_OUTRO_ARMAZEM: { title: "O staging precisa ser deste armazém.", instruction: "Escolha um endereço do mesmo armazém." },
  ABAST_STAGING_PICKING: { title: "O staging não pode ser um endereço de picking.", instruction: "Escolha um pulmão ou área de apoio." },
  ABAST_STAGING_REPETIDO: { title: "Este endereço já é usado para outra rotina.", instruction: "Escolha outro endereço para o staging." },
  ABAST_HU_NO_STAGING: { title: "Ainda há HU no staging.", instruction: "Abasteça ou devolva as HUs do staging antes de mudar o modo." },
  ABAST_SALDO_MUDOU: { title: "O saldo da origem mudou.", instruction: "Atualize a lista. Se faltar saldo, peça ao gestor para gerar de novo." },
  ABAST_RESERVA_INSUFICIENTE: { title: "A quantidade é maior que a reservada para esta tarefa.", instruction: "Informe até a quantidade da tarefa." },
  ABAST_ETAPA_INVALIDA: { title: "A tarefa já passou desta etapa.", instruction: "Volte à lista e atualize." },
  ABAST_EM_EXECUCAO: { title: "Há tarefa em execução neste abastecimento.", instruction: "Peça ao operador para terminar ou sair da etapa e tente de novo." },
  ABAST_DEVOLUCAO_OBRIGATORIA: { title: "A HU precisa voltar ao pulmão.", instruction: "Devolva a HU antes de encerrar." },
  ABAST_HU_EM_MAOS: { title: "A HU está com você.", instruction: "Devolva a HU ao pulmão antes de sair da tarefa." },
  ABASTECIMENTO_NAO_ENCONTRADO: {
    title: "Abastecimento não encontrado.",
    instruction: "Atualize a lista e tente novamente.",
  },
  PICKING_PRODUTO_NAO_ENCONTRADO: {
    title: "Endereço de picking não configurado para este produto.",
    instruction: "Informe ao supervisor.",
  },

  // === Movimentos do pulmão (rpc_coletor_mov_*, rpc_coletor_abast_avulso, rpc_movimentacao_*) ===
  // Depois dos ABAST_*: findBusinessError usa includes() e ABAST_SALDO_MUDOU contém SALDO_MUDOU.
  // A mensagem do banco (HU, endereço, quantidade) vira o detalhe; aqui fica o que fazer.
  USE_MOVIMENTO_PULMAO: { title: "Este movimento agora é feito em Movimentar pulmão.", instruction: "No coletor, abra Movimentos › Movimentar pulmão." },
  SALDO_RESERVADO: { title: "Parte do saldo está reservada.", instruction: "Mova só o disponível ou espere a separação ou o abastecimento terminar." },
  SALDO_MUDOU: { title: "O saldo mudou no endereço.", instruction: "Leia a origem de novo." },
  HU_COM_RESERVA: { title: "A HU tem saldo reservado.", instruction: "Mova só a parte livre com Tirar parte ou espere a reserva terminar." },
  HU_EM_MOVIMENTO: { title: "A HU está em uso em outra tarefa.", instruction: "Espere a outra tarefa terminar." },
  HU_COM_TAREFA: { title: "A HU tem tarefa aberta.", instruction: "Espere a tarefa terminar ou peça ao gestor para cancelar." },
  ENDERECO_COM_TAREFA: { title: "Há tarefa aberta neste endereço.", instruction: "Espere a tarefa terminar." },
  ENDERECO_EM_INVENTARIO: { title: "O endereço está bloqueado ou em inventário.", instruction: "Escolha outro endereço ou espere o inventário terminar." },
  ENDERECO_ESPECIAL: { title: "Este endereço é de uso especial.", instruction: "Avaria, quarentena, cancelamento e staging não recebem movimento de pulmão. Leia outro endereço." },
  HU_NAO_ARMAZENADA: { title: "A HU não está armazenada.", instruction: "Só HU armazenada num pulmão pode ser movida aqui." },
  HU_FORA_DO_DESTINO: { title: "A HU de destino não está neste endereço.", instruction: "Leia uma HU que está no endereço de destino." },
  HU_DESTINO_OBRIGATORIA: { title: "Escolha a HU que vai receber.", instruction: "Use uma HU nova ou uma que já está no destino." },
  HU_DESTINO_CHEIA: { title: "A HU de destino não comporta.", instruction: "Use uma HU nova ou outro destino." },
  ACIMA_DO_PALLET: { title: "Passa do pallet padrão do produto.", instruction: "Confirme se a carga fica firme ou use outro destino." },
  HU_SEM_MEDIDA: { title: "O endereço não tem medidas cadastradas.", instruction: "Regra do armazém: cadastre as medidas do endereço ou escolha outro." },
  PULMAO_EXIGE_HU: { title: "Este pulmão só recebe estoque em HU.", instruction: "Coloque o item numa HU: nova ou uma que já está no destino." },
  PICKING_NAO_GUARDA_HU: { title: "Picking não guarda HU.", instruction: "Para levar ao picking, use Descer para o picking." },
  DESTINO_NAO_PICKING: { title: "O destino não é um picking.", instruction: "Leia um endereço de picking." },
  ORIGEM_NAO_PULMAO: { title: "A origem não é um pulmão.", instruction: "Para picking → picking, use Transferência." },
  MESMA_HU: { title: "Origem e destino são a mesma HU.", instruction: "Leia outra HU." },
  MESMO_ENDERECO: { title: "Origem e destino são o mesmo endereço.", instruction: "Leia outro endereço." },
  MESMO_LUGAR: { title: "Nada muda com este movimento.", instruction: "Leia outro destino." },
  ITEM_JA_EM_HU: { title: "Este item já está numa HU.", instruction: "Para o que já está em HU, use Tirar parte ou Juntar." },
  ITEM_REPETIDO: { title: "Item escolhido duas vezes.", instruction: "Escolha cada item uma vez só." },
  PRODUTO_UNICO: { title: "Desça um produto por vez.", instruction: "O picking é de um produto. Escolha só os lotes dele." },
  NADA_A_MOVER: { title: "Não há nada para mover.", instruction: "Leia outra origem." },
  DIVERGENCIA_HU: { title: "O conteúdo da HU não bate com o estoque.", instruction: "Nada foi gravado. Avise o gestor." },
  MOV_SO_POR_ORDEM: { title: "Mover HU só por tarefa do gestor.", instruction: "Peça a tarefa ao gestor ou use Tarefas de movimentação." },
  DESTINO_DIFERENTE_BLOQUEADO: { title: "Leve para o destino sugerido.", instruction: "A regra do armazém não aceita outro destino." },
  FEFO_VALIDADE_MAIS_CURTA: { title: "Há validade mais curta para descer.", instruction: "Desça primeiro o lote que vence antes." },
  DESFAZER_EXPIRADO: { title: "O prazo para desfazer acabou.", instruction: "Faça um movimento novo com o motivo Correção." },
  DESFAZER_JA_FEITO: { title: "Este movimento já foi desfeito.", instruction: "Confira a HU e o endereço." },
  DESFAZER_NAO_PERMITIDO: { title: "Este movimento não pode ser desfeito.", instruction: "Só movimento avulso de pulmão volta atrás." },
  DESFAZER_SALDO_MUDOU: { title: "Algo mudou depois do movimento.", instruction: "Para corrigir, faça um movimento novo." },
  DESTINO_MUDOU: { title: "O destino da tarefa mudou.", instruction: "Escolha um dos destinos sugeridos." },
  HU_EM_MAOS: { title: "A HU está com você.", instruction: "Entregue a HU no destino antes de sair da tarefa." },
  HU_DIFERENTE: { title: "Esta não é a HU da tarefa.", instruction: "Leia a HU indicada na tarefa." },
  HU_NAO_ESTA_EM_MOVIMENTO: { title: "A HU não está em movimento.", instruction: "Atualize o painel." },
  TAREFA_NAO_EM_MOVIMENTO: { title: "Leia a HU na origem primeiro.", instruction: "Depois leia o destino para entregar." },
  TAREFA_COM_OUTRO: { title: "Esta tarefa está com outro operador.", instruction: "Escolha outra tarefa da lista." },
  TAREFA_ENCERRADA: { title: "Esta tarefa já terminou.", instruction: "Atualize a lista." },
  NADA_GERADO: { title: "Nenhuma tarefa foi gerada.", instruction: "Confira os itens recusados e atualize a sugestão." },
  ORDEM_ENCERRADA: { title: "Esta ordem já terminou.", instruction: "Atualize o painel." },
  ORDEM_NAO_ENCONTRADA: { title: "Ordem não encontrada.", instruction: "Atualize o painel." },
  OPERADOR_INVALIDO: { title: "Operador inválido.", instruction: "Escolha um operador ativo desta empresa." },
  MISTURA_PRODUTO: { title: "O destino não aceita produtos diferentes.", instruction: "Escolha outro destino." },
  MISTURA_LOTE: { title: "O destino não aceita lotes diferentes.", instruction: "Escolha outro destino." },
  MISTURA_VALIDADE: { title: "O destino não aceita esta validade.", instruction: "Escolha outro destino." },
  TIPO_HU_INVALIDO: { title: "Tipo de HU inválido.", instruction: "Escolha o tipo da lista." },
  TAMANHO_INVALIDO: { title: "Tamanho inválido.", instruction: "Escolha o tamanho da lista." },
  // Configurações do armazém (rpc_armazem_config_*)
  CONFIG_CHAVE_INVALIDA: { title: "Configuração desconhecida.", instruction: "Recarregue a tela e tente de novo." },
  CONFIG_VALOR_INVALIDO: { title: "Valor inválido para esta configuração.", instruction: "Escolha um valor da lista." },
  CONFIG_FORA_DA_FAIXA: { title: "Valor fora da faixa permitida.", instruction: "Use um número dentro dos limites mostrados." },
  CONFIG_ENDERECO_INVALIDO: { title: "Endereço inválido para esta configuração.", instruction: "Escolha um endereço ativo deste armazém." },
  CONFIG_CANCELAMENTO_SEM_ENDERECO: { title: "Falta o endereço de cancelamento.", instruction: "Escolha o endereço antes de ligar as tarefas de cancelamento." },
  CONFIG_AREA_REPETIDA: { title: "Este endereço já é de outra área de staging.", instruction: "Cada área de staging usa um endereço próprio. Escolha outro endereço." },

  // === Login / Auth ===
  INVALID_CREDENTIALS: {
    title: "Usuário ou senha incorretos.",
    instruction: "Verifique seus dados e tente novamente.",
  },
  USER_INACTIVE: {
    title: "Seu acesso está desativado.",
    instruction: "Entre em contato com o supervisor.",
  },
  TENANT_NOT_FOUND: {
    title: "Empresa não encontrada.",
    instruction: "Verifique o endereço de acesso.",
  },
  SESSION_EXPIRED: {
    title: "Sua sessão expirou.",
    instruction: "Faça login novamente.",
  },

  // === Integração ERP ===
  ERP_SYNC_FAILED: {
    title: "Falha na sincronização com o ERP.",
    instruction: "Tente novamente. Se persistir, verifique a configuração.",
  },
  ERP_CONNECTION_ERROR: {
    title: "Não foi possível conectar ao ERP.",
    instruction: "Verifique as credenciais de integração.",
  },

  // === Genéricos ===
  REGISTRO_DUPLICADO: {
    title: "Este registro já existe no sistema.",
    instruction: "Verifique se não há duplicidade.",
  },
  REGISTRO_NAO_ENCONTRADO: {
    title: "Registro não encontrado.",
    instruction: "Verifique os dados e tente novamente.",
  },
  SEM_PERMISSAO: {
    title: "Você não tem permissão para esta ação.",
    instruction: "Fale com o administrador.",
  },
  OPERACAO_NAO_PERMITIDA: {
    title: "Esta operação não é permitida.",
    instruction: "Verifique as condições e tente novamente.",
  },
  TENANT_OBRIGATORIO: {
    title: "Identificação da empresa não encontrada.",
    instruction: "Faça logout e entre novamente.",
  },
  ARMAZEM_NAO_IDENTIFICADO: {
    title: "Armazém não identificado para esta operação.",
    instruction: "Verifique suas configurações ou fale com o supervisor.",
  },

  // === Conferência de Entrada ===
  HU_INVALIDA: {
    title: "HU não encontrada ou inativa.",
    instruction: "Verifique o código da HU e tente novamente.",
  },
  HU_NAO_ABERTA: {
    title: "Esta HU não aceita mais itens.",
    instruction: "A HU já foi fechada ou encerrada. Peça ao supervisor para reabrir ou use outra HU.",
  },
  HU_OUTRO_MOVIMENTO: {
    title: "HU de outro recebimento.",
    instruction: "Cada HU guarda itens de um recebimento só. Use uma HU deste recebimento ou crie uma nova.",
  },
  ITEM_EM_HU: {
    title: "Parte deste item está numa HU.",
    instruction: "Leia a HU para armazená-la inteira. Avulso, armazene só o que está fora da HU.",
  },
  ARMAZENAR_PELA_HU: {
    title: "HU se armazena inteira.",
    instruction: "Volte à lista de itens e leia a etiqueta da HU.",
  },
  HU_ITEM_NAO_LIBERADO: {
    title: "A HU tem item ainda não liberado para armazenagem.",
    instruction: "Finalize a conferência do recebimento e libere a armazenagem.",
  },
  HU_JA_ARMAZENADA: {
    title: "Esta HU já foi armazenada.",
    instruction: "Confira a etiqueta da HU.",
  },
  // Armazenagem da HU (rpc_coletor_armz_hu_conferir_endereco / rpc_coletor_armazenar_hu): a mensagem do banco diz o endereço
  HU_DESTINO_PULMAO: {
    title: "Este picking não recebe a HU.",
    instruction: "Leve a HU para o pulmão sugerido.",
  },
  HU_NAO_CABE: {
    title: "A HU não cabe neste endereço.",
    instruction: "Leia o pulmão sugerido ou outro pulmão maior.",
  },
  ESTRUTURA_INCOMPATIVEL: {
    title: "Estrutura do endereço não recebe este tipo de HU.",
    instruction: "Leia o pulmão sugerido ou outro pulmão compatível.",
  },
  ENDERECO_NAO_PULMAO: {
    title: "Endereço não é de pulmão.",
    instruction: "Leia o pulmão sugerido ou outro pulmão livre.",
  },
  ENDERECO_PULMAO_SEM_TAMANHO_HU: {
    title: "Endereço de pulmão sem a maior HU aceita.",
    instruction: "Escolha o tamanho em \"Maior HU aceita\" e salve de novo.",
  },
  USUARIO_ARMAZEM_OUTRA_EMPRESA: {
    title: "Armazém de outra empresa.",
    instruction: "Escolha um armazém da empresa do usuário ou deixe em branco.",
  },
  USUARIO_TURNO_OUTRA_EMPRESA: {
    title: "Turno de outra empresa.",
    instruction: "Escolha um turno de um armazém da empresa do usuário.",
  },
  USUARIO_TURNO_FORA_DO_ARMAZEM: {
    title: "Turno de outro armazém.",
    instruction: "Escolha um turno do armazém do usuário.",
  },
  USUARIO_ZONA_FORA_DO_ARMAZEM: {
    title: "Zona de separação de outro armazém.",
    instruction: "Escolha uma zona do armazém do usuário.",
  },
  ENDERECO_TROCA_TIPO_BLOQUEADA: {
    title: "Não dá para trocar o tipo deste endereço agora.",
    instruction: "Resolva o que está no endereço e troque o tipo de novo.",
  },
  SETOR_NAO_PULMAO: {
    title: "O setor deste endereço não é de pulmão.",
    instruction: "Leia o pulmão sugerido ou outro pulmão livre.",
  },
  ENDERECO_INATIVO: {
    title: "Endereço inativo.",
    instruction: "Leia o pulmão sugerido ou outro endereço ativo.",
  },
  HU_OUTRA_EMPRESA: {
    title: "HU de outra empresa.",
    instruction: "Use uma HU da empresa deste recebimento.",
  },
  HU_OUTRO_ARMAZEM: {
    title: "HU de outro armazém.",
    instruction: "Use uma HU do armazém deste recebimento.",
  },
  MOVIMENTO_NAO_ENCONTRADO: {
    title: "Movimento de entrada não encontrado.",
    instruction: "Volte à lista de movimentos.",
  },
  // Recebimento no coletor (rpc_coletor_recebimento_*): a mensagem do banco traz o nº e o status
  MOVIMENTO_AGUARDANDO_LIBERACAO: {
    title: "Movimento com erro no transporte.",
    instruction: "Os volumes não bateram com a NF. Peça ao supervisor para liberar o movimento.",
  },
  STATUS_NAO_PERMITE_CONFERENCIA: {
    title: "Este movimento não aceita conferência agora.",
    instruction: "Atualize a lista e escolha outro movimento.",
  },
  VOLUMES_INVALIDOS: {
    title: "Quantidade de volumes inválida.",
    instruction: "Informe um número inteiro maior que zero.",
  },
  // Liberar armazenagem pelo coletor (rpc_coletor_recebimento_liberar_armazenagem): o banco refaz a regra no toque
  LIBERAR_SEM_PERMISSAO: {
    title: "Seu perfil não libera armazenagem pelo coletor.",
    instruction: "O supervisor libera no Movimento de Entrada.",
  },
  LIBERAR_COM_DIVERGENCIA: {
    title: "O movimento ficou diferente da NF.",
    instruction: "O supervisor revisa no Movimento de Entrada.",
  },
  LIBERAR_VOLUMES_DIVERGENTES: {
    title: "Os volumes não bateram com a NF.",
    instruction: "O supervisor revisa no Movimento de Entrada.",
  },
  LIBERAR_JA_LIBERADO: {
    title: "A armazenagem deste movimento já foi liberada.",
    instruction: "Siga para a armazenagem ou confira outro movimento.",
  },
  LIBERAR_AUTOMATICA: {
    title: "Este tipo de entrada armazena sozinho.",
    instruction: "A armazenagem começa ao finalizar a conferência; não precisa liberar.",
  },
  LIBERAR_STATUS_INVALIDO: {
    title: "O movimento não pode ser liberado agora.",
    instruction: "Atualize a lista e confira o status do movimento.",
  },
  LIBERAR_FALHOU: {
    title: "Não foi possível liberar a armazenagem.",
    instruction: "O supervisor libera no Movimento de Entrada.",
  },
  SESSAO_SEM_TENANT: {
    title: "Sessão sem empresa válida.",
    instruction: "Saia e entre novamente no sistema.",
  },
  SHELF_LIFE_INSUFICIENTE: {
    title: "Shelf life insuficiente para recebimento.",
    instruction: "A validade informada não atinge o mínimo exigido. Verifique com o supervisor se o produto pode ser recebido.",
  },
  VALIDADE_OBRIGATORIA: {
    title: "Data de validade obrigatória.",
    instruction: "Informe a data de validade para este produto.",
  },

  // === Conferência de Saída ===
  MODO_CONFERENCIA_INVALIDO: {
    title: "Modo de conferência inválido.",
    instruction: "Use 'manual' ou 'checkout'.",
  },

  // === Separação ===
  ENDERECO_DIVERGENTE: {
    title: "Endereço escaneado não corresponde ao esperado.",
    instruction: "Verifique o endereço e escaneie novamente.",
  },
  ENDERECO_IGUAL: {
    title: "A tarefa já está neste endereço.",
    instruction: "Escolha outro endereço ou feche a lista.",
  },
  TAREFA_PARCIALMENTE_SEPARADA: {
    title: "Item já parcialmente separado.",
    instruction: "Finalize a coleta ou registre o corte do restante antes de trocar o endereço.",
  },
  TAREFA_NAO_ATRIBUIDA_USUARIO: {
    title: "Esta tarefa não está atribuída a você.",
    instruction: "Volte para a lista de separações e atualize.",
  },
  ENDERECO_BLOQUEADO: {
    title: "Endereço bloqueado.",
    instruction: "Escolha outro endereço ou procure a supervisão.",
  },
  ENDERECO_SEGREGADO: {
    title: "Endereço de avaria ou quarentena.",
    instruction: "Não é permitido separar deste endereço. Escolha outro.",
  },
  ENDERECO_OUTRO_ARMAZEM: {
    title: "Endereço de outro armazém.",
    instruction: "Leia um endereço do armazém desta operação.",
  },
  ENDERECO_TIPO_NAO_PERMITIDO: {
    title: "Este endereço não pode ser usado para esta separação.",
    instruction: "O tipo de saída não permite separar deste endereço. Escolha outro, pule o item ou registre o corte.",
  },
  PICKING_COM_SALDO_DISPONIVEL: {
    title: "Há saldo no picking deste produto.",
    instruction: "Separe pelo endereço de picking em vez do pulmão.",
  },

  // === Abastecimento ===
  ENDERECO_ORIGEM_INVALIDO: {
    title: "Endereço de origem não corresponde à tarefa.",
    instruction: "Escaneie o endereço correto.",
  },
  QUANTIDADE_EXCEDIDA: {
    title: "Quantidade excede o requerido pela tarefa.",
    instruction: "Ajuste a quantidade e tente novamente.",
  },
  SALDO_DISPONIVEL_INSUFICIENTE: {
    title: "Saldo disponível insuficiente no endereço.",
    instruction: "Verifique o estoque disponível.",
  },
  COLETA_JA_ENTREGUE: {
    title: "Esta coleta já foi entregue ou cancelada.",
    instruction: "Volte à lista de coletas.",
  },
  ENDERECO_DESTINO_INVALIDO: {
    title: "Endereço de destino não corresponde ao picking.",
    instruction: "Escaneie o endereço de picking correto.",
  },
  QUANTIDADE_EXCEDE_COLETA: {
    title: "Quantidade maior que o coletado.",
    instruction: "Ajuste a quantidade para o valor coletado.",
  },

  // === Separação - Conferência ===
  CORTE_REGISTRADO: {
    title: "Corte registrado com sucesso.",
    instruction: "",
  },

  // === Relatório Histórico de movimentações (rpc_relatorio_historico_movimentos) — no fim: EMPRESA_INVALIDA é sufixo de outros códigos ===
  HISTORICO_BUSCA_OBRIGATORIA: { title: "Informe o SKU, a HU ou o lote.", instruction: "Escolha o tipo em \"Buscar por\" e preencha o valor." },
  HISTORICO_HU_NAO_ENCONTRADA: { title: "HU não encontrada.", instruction: "Confira o código da etiqueta e gere de novo." },
  HISTORICO_PERIODO_INVALIDO: { title: "Período inválido.", instruction: "Informe a data inicial e a final, com a final igual ou depois da inicial." },
  HISTORICO_MUITAS_LINHAS: { title: "A busca trouxe movimentos demais.", instruction: "Reduza o período ou use mais filtros." },
  EMPRESA_INVALIDA: { title: "Empresa não encontrada.", instruction: "Selecione uma empresa válida no topo da tela." },
};

export interface RpcResult {
  sucesso: boolean;
  codigo: string;
  mensagem: string;
  dados?: Record<string, unknown>;
}

/**
 * Processa a resposta de uma RPC que retorna jsonb estruturado.
 * Normaliza string JSON → objeto. Retorna o objeto tipado.
 */
export function parseRpcResult(data: unknown): RpcResult {
  let result = data;
  if (typeof data === "string") {
    try {
      result = JSON.parse(data);
    } catch {
      return { sucesso: false, codigo: "ERRO_DESCONHECIDO", mensagem: data };
    }
  }
  if (result && typeof result === "object" && "sucesso" in result) {
    return result as unknown as RpcResult;
  }
  return { sucesso: true, codigo: "OK", mensagem: "Operação realizada." };
}

const SYSTEM_ERROR_PATTERNS: Array<{
  pattern: RegExp;
  title: string;
  instruction: string;
}> = [
  {
    pattern: /CORTE_SOMENTE_VIA_RPC/,
    title: "Corte não permitido por este caminho.",
    instruction: "Atualize a página e tente novamente.",
  },
  {
    pattern: /Invalid login credentials/i,
    title: "Usuário ou senha incorretos.",
    instruction: "Verifique seus dados e tente novamente.",
  },
  {
    pattern: /duplicate key/i,
    title: "Este registro já existe no sistema.",
    instruction: "Verifique se não há dados duplicados.",
  },
  {
    pattern: /row-level security/i,
    title: "Sem permissão para esta ação.",
    instruction: "Verifique suas permissões ou fale com o administrador.",
  },
  {
    pattern: /violates foreign key/i,
    title: "Este registro está vinculado a outros dados.",
    instruction: "Remova os vínculos antes de prosseguir.",
  },
  {
    pattern: /violates not-null/i,
    title: "Um campo obrigatório não foi preenchido.",
    instruction: "Preencha todos os campos obrigatórios.",
  },
  {
    pattern: /violates check constraint/i,
    title: "Um valor informado é inválido.",
    instruction: "Verifique os campos e tente novamente.",
  },
  {
    pattern: /value too long/i,
    title: "Um campo excede o tamanho máximo permitido.",
    instruction: "Reduza o texto e tente novamente.",
  },
  {
    pattern: /invalid input syntax/i,
    title: "Formato de dados inválido.",
    instruction: "Verifique os valores informados.",
  },
  {
    pattern: /network|fetch|ERR_NETWORK|ECONNREFUSED|Failed to fetch/i,
    title: "Falha na comunicação com o servidor.",
    instruction: "Verifique sua conexão e tente novamente.",
  },
  {
    pattern: /timeout|ETIMEDOUT|AbortError/i,
    title: "O servidor demorou para responder.",
    instruction: "Aguarde um momento e tente novamente.",
  },
  {
    pattern: /JWT|token.*expired|token.*invalid/i,
    title: "Sua sessão expirou.",
    instruction: "Faça login novamente.",
  },
];

function extractMessage(error: unknown): string {
  if (error === null || error === undefined) return "Erro desconhecido";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (typeof error === "object") {
    const obj = error as Record<string, unknown>;
    if (typeof obj.message === "string") return obj.message;
    if (typeof obj.error === "string") return obj.error;
    if (typeof obj.error_description === "string") return obj.error_description;
    if (typeof obj.mensagem === "string") return obj.mensagem;
    try {
      return JSON.stringify(error);
    } catch {
      return "Erro desconhecido";
    }
  }
  return String(error);
}

function findBusinessError(
  message: string,
): { code: string; title: string; instruction: string } | null {
  try {
    const parsed = JSON.parse(message) as { codigo?: string };
    if (parsed.codigo && BUSINESS_ERROR_MAP[parsed.codigo]) {
      return {
        code: parsed.codigo,
        ...BUSINESS_ERROR_MAP[parsed.codigo],
      };
    }
  } catch {
    // não é JSON
  }

  for (const [code, mapped] of Object.entries(BUSINESS_ERROR_MAP)) {
    if (message.includes(code)) {
      return { code, ...mapped };
    }
  }

  return null;
}

/**
 * Analisa qualquer erro e retorna um objeto estruturado com mensagem amigável.
 */
const fmtQtd = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString("pt-BR", { maximumFractionDigits: 4 }) : v;
};

/**
 * Detalhe vindo do banco para um erro de negócio conhecido.
 * SALDO_INSUFICIENTE com "Disponível: X, solicitado: Y" vira duas linhas com os números formatados.
 */
export function detalheErroNegocio(codigo: string, mensagem: string | undefined, titulo: string): string | undefined {
  const msg = mensagem?.trim();
  if (!msg || msg === titulo) return undefined;
  if (codigo === "SALDO_INSUFICIENTE") {
    const disp = /dispon[ií]vel:\s*(-?\d+(?:[.,]\d+)?)/i.exec(msg)?.[1];
    const sol = /solicitad[oa]:\s*(-?\d+(?:[.,]\d+)?)/i.exec(msg)?.[1];
    if (disp && sol) return `Saldo disponível: ${fmtQtd(disp.replace(",", "."))}\nQuantidade solicitada: ${fmtQtd(sol.replace(",", "."))}`;
  }
  return msg;
}

/** Mensagem do banco no formato JSON {"codigo","mensagem"} (RAISE com objeto). */
function mensagemJson(raw: string): string | undefined {
  try {
    const p = JSON.parse(raw) as { mensagem?: unknown };
    return typeof p?.mensagem === "string" ? p.mensagem : undefined;
  } catch {
    return undefined;
  }
}

export function parseError(error: unknown, context?: string): ParsedError {
  if (context?.startsWith("armazenagem")) {
    const mensagem = extractMessage(error);
    const codigo = error && typeof error === "object" && "codigo" in error ? String(error.codigo) : findBusinessError(mensagem)?.code;
    if (codigo === "SALDO_INSUFICIENTE" || codigo === "TAREFA_CANCELADA") return {
      type: "business", errorCode: codigo,
      title: codigo === "SALDO_INSUFICIENTE" ? "Saldo mudou no endereço de cancelamento." : "Item já retirado do endereço.",
      instruction: "Atualize a lista de cancelamentos e confira o saldo disponível.",
      technicalMessage: `[${context}] ${mensagem}`,
    };
  }
  // Retorno estruturado das RPCs { sucesso, codigo, mensagem }
  if (error && typeof error === "object" && "codigo" in error) {
    const obj = error as { codigo?: unknown; mensagem?: unknown };
    // RPC que captura a exceção e devolve { codigo: "ERRO_INTERNO", mensagem: "{\"codigo\":…}" }:
    // usa o erro de negócio que veio dentro da mensagem (ex.: ACAO_SEM_PERMISSAO).
    if (typeof obj.mensagem === "string" && obj.mensagem.trimStart().startsWith("{")) {
      try {
        const interno = JSON.parse(obj.mensagem) as { codigo?: unknown; mensagem?: unknown };
        if (typeof interno?.codigo === "string" && interno.codigo !== obj.codigo) return parseError(interno, context);
      } catch {
        // mensagem não é JSON
      }
    }
    const code = typeof obj.codigo === "string" ? obj.codigo : "";
    const msg = typeof obj.mensagem === "string" ? obj.mensagem : "";
    const mapped = code ? BUSINESS_ERROR_MAP[code] : undefined;
    if (mapped || (code && msg)) {
      return {
        type: "business",
        title: mapped?.title ?? msg,
        instruction: mapped?.instruction ?? "",
        details: mapped ? detalheErroNegocio(code, msg, mapped.title) : undefined,
        errorCode: code || undefined,
        technicalMessage: context ? `[${context}] ${msg || code}` : msg || code,
      };
    }
  }

  const rawMessage = extractMessage(error);

  const businessMatch = findBusinessError(rawMessage);
  if (businessMatch) {
    // RAISE '<CODIGO>: <mensagem>' -> a mensagem do banco vira detalhe (ex.: nº da onda, operador)
    // ou RAISE com JSON {"codigo","mensagem"} -> a mensagem do JSON vira detalhe
    const detalheBanco = mensagemJson(rawMessage) ?? rawMessage.split(`${businessMatch.code}: `)[1]?.trim();
    return {
      type: "business",
      title: businessMatch.title,
      instruction: businessMatch.instruction,
      details: detalheErroNegocio(businessMatch.code, detalheBanco, businessMatch.title),
      errorCode: businessMatch.code,
      technicalMessage: context ? `[${context}] ${rawMessage}` : rawMessage,
    };
  }

  const systemMatch = SYSTEM_ERROR_PATTERNS.find((p) => p.pattern.test(rawMessage));
  if (systemMatch) {
    return {
      type: "system",
      title: systemMatch.title,
      instruction: systemMatch.instruction,
      technicalMessage: context ? `[${context}] ${rawMessage}` : rawMessage,
    };
  }

  return {
    type: "system",
    title: "Ocorreu um erro inesperado.",
    instruction: "Tente novamente. Se persistir, informe ao administrador.",
    technicalMessage: context ? `[${context}] ${rawMessage}` : rawMessage,
  };
}

/**
 * Formata o erro para cópia (diagnóstico do admin).
 */
export function formatErrorForCopy(
  parsed: ParsedError,
  extras?: Record<string, unknown>,
): string {
  return JSON.stringify(
    {
      timestamp: new Date().toISOString(),
      type: parsed.type,
      title: parsed.title,
      errorCode: parsed.errorCode ?? null,
      technicalMessage: parsed.technicalMessage ?? null,
      ...extras,
    },
    null,
    2,
  );
}
