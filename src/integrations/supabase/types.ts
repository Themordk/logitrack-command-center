export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      abastecimento: {
        Row: {
          armazem_id: string
          criado_em: string
          criado_por: string | null
          empresa_id: string
          finalizado_em: string | null
          id: string
          observacao: string | null
          status: Database["public"]["Enums"]["enum_status_abastecimento"]
          tenant_id: string
          tipo: Database["public"]["Enums"]["enum_tipo_abastecimento"]
          total_itens: number
          total_tarefas: number
        }
        Insert: {
          armazem_id: string
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          finalizado_em?: string | null
          id?: string
          observacao?: string | null
          status?: Database["public"]["Enums"]["enum_status_abastecimento"]
          tenant_id: string
          tipo: Database["public"]["Enums"]["enum_tipo_abastecimento"]
          total_itens?: number
          total_tarefas?: number
        }
        Update: {
          armazem_id?: string
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          finalizado_em?: string | null
          id?: string
          observacao?: string | null
          status?: Database["public"]["Enums"]["enum_status_abastecimento"]
          tenant_id?: string
          tipo?: Database["public"]["Enums"]["enum_tipo_abastecimento"]
          total_itens?: number
          total_tarefas?: number
        }
        Relationships: [
          {
            foreignKeyName: "abastecimento_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "abastecimento_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "abastecimento_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "abastecimento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "abastecimento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      agrupamento_conferencia: {
        Row: {
          created_at: string
          created_by: string | null
          empresa_id: string | null
          id: string
          sequencia: number | null
          tenant_id: string | null
          tipo_agrupamento:
            | Database["public"]["Enums"]["enum_agrupar_conf_por"]
            | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          empresa_id?: string | null
          id?: string
          sequencia?: number | null
          tenant_id?: string | null
          tipo_agrupamento?:
            | Database["public"]["Enums"]["enum_agrupar_conf_por"]
            | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          empresa_id?: string | null
          id?: string
          sequencia?: number | null
          tenant_id?: string | null
          tipo_agrupamento?:
            | Database["public"]["Enums"]["enum_agrupar_conf_por"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "agrupamento_conferencia_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agrupamento_conferencia_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agrupamento_conferencia_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_agrupamento_conferencia_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      agrupamento_separacao: {
        Row: {
          created_at: string
          created_by: string | null
          empresa_id: string | null
          id: string
          sequencia: number | null
          tenant_id: string | null
          tipo_agrupamento:
            | Database["public"]["Enums"]["enum_agrupar_sep_por"]
            | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          empresa_id?: string | null
          id?: string
          sequencia?: number | null
          tenant_id?: string | null
          tipo_agrupamento?:
            | Database["public"]["Enums"]["enum_agrupar_sep_por"]
            | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          empresa_id?: string | null
          id?: string
          sequencia?: number | null
          tenant_id?: string | null
          tipo_agrupamento?:
            | Database["public"]["Enums"]["enum_agrupar_sep_por"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "agrupamento_separacao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agrupamento_separacao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agrupamento_separacao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_agrupamento_separacao_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      armazem: {
        Row: {
          ativo: boolean
          capacidade: number | null
          cidade: string | null
          codigo_erp: string
          created_at: string | null
          created_by: string | null
          descricao: string
          empresa_id: string
          id: string
          painel_tv_limites: Json
          tenant_id: string
          tv_token: string
          uf: string | null
        }
        Insert: {
          ativo?: boolean
          capacidade?: number | null
          cidade?: string | null
          codigo_erp: string
          created_at?: string | null
          created_by?: string | null
          descricao: string
          empresa_id: string
          id?: string
          painel_tv_limites?: Json
          tenant_id: string
          tv_token?: string
          uf?: string | null
        }
        Update: {
          ativo?: boolean
          capacidade?: number | null
          cidade?: string | null
          codigo_erp?: string
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          empresa_id?: string
          id?: string
          painel_tv_limites?: Json
          tenant_id?: string
          tv_token?: string
          uf?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "armazem_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_armazem_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      armazem_config: {
        Row: {
          armazem_id: string
          ativo: boolean
          corte_exige_autorizacao: boolean
          corte_token_validade_seg: number
          created_at: string
          created_by: string | null
          empresa_id: string
          endereco_armazenagem_automatica_id: string | null
          endereco_avaria_id: string | null
          endereco_cancelamento_id: string | null
          endereco_quarentena_id: string | null
          gerar_tarefa_retirada: boolean
          id: string
          lms_faixa_atencao_pct: number
          lms_faixa_bom_pct: number
          lms_faixa_excelente_pct: number
          lms_tempo_inatividade_tarefa_seg: number
          lms_tempo_ocioso_alerta_seg: number
          lms_tempo_transito_seg: number
          prazo_endereco_cancelamento_horas: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          armazem_id: string
          ativo?: boolean
          corte_exige_autorizacao?: boolean
          corte_token_validade_seg?: number
          created_at?: string
          created_by?: string | null
          empresa_id: string
          endereco_armazenagem_automatica_id?: string | null
          endereco_avaria_id?: string | null
          endereco_cancelamento_id?: string | null
          endereco_quarentena_id?: string | null
          gerar_tarefa_retirada?: boolean
          id?: string
          lms_faixa_atencao_pct?: number
          lms_faixa_bom_pct?: number
          lms_faixa_excelente_pct?: number
          lms_tempo_inatividade_tarefa_seg?: number
          lms_tempo_ocioso_alerta_seg?: number
          lms_tempo_transito_seg?: number
          prazo_endereco_cancelamento_horas?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          armazem_id?: string
          ativo?: boolean
          corte_exige_autorizacao?: boolean
          corte_token_validade_seg?: number
          created_at?: string
          created_by?: string | null
          empresa_id?: string
          endereco_armazenagem_automatica_id?: string | null
          endereco_avaria_id?: string | null
          endereco_cancelamento_id?: string | null
          endereco_quarentena_id?: string | null
          gerar_tarefa_retirada?: boolean
          id?: string
          lms_faixa_atencao_pct?: number
          lms_faixa_bom_pct?: number
          lms_faixa_excelente_pct?: number
          lms_tempo_inatividade_tarefa_seg?: number
          lms_tempo_ocioso_alerta_seg?: number
          lms_tempo_transito_seg?: number
          prazo_endereco_cancelamento_horas?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "armazem_config_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_endereco_armazenagem_automatica_id_fkey"
            columns: ["endereco_armazenagem_automatica_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_endereco_armazenagem_automatica_id_fkey"
            columns: ["endereco_armazenagem_automatica_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_endereco_avaria_id_fkey"
            columns: ["endereco_avaria_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_endereco_avaria_id_fkey"
            columns: ["endereco_avaria_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_endereco_cancelamento_id_fkey"
            columns: ["endereco_cancelamento_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_endereco_cancelamento_id_fkey"
            columns: ["endereco_cancelamento_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_endereco_quarentena_id_fkey"
            columns: ["endereco_quarentena_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_endereco_quarentena_id_fkey"
            columns: ["endereco_quarentena_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "armazem_config_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      bkp_funcao_remocao_documento: {
        Row: {
          definicao: string
          funcao: string
          salvo_em: string
        }
        Insert: {
          definicao: string
          funcao: string
          salvo_em?: string
        }
        Update: {
          definicao?: string
          funcao?: string
          salvo_em?: string
        }
        Relationships: []
      }
      box: {
        Row: {
          armazem_id: string
          ativo: boolean
          created_at: string | null
          created_by: string | null
          descricao: string
          id: string
          tenant_id: string
          tipo_box: Database["public"]["Enums"]["enum_tipo_box"] | null
          tipo_box_id: string | null
        }
        Insert: {
          armazem_id: string
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao: string
          id?: string
          tenant_id: string
          tipo_box?: Database["public"]["Enums"]["enum_tipo_box"] | null
          tipo_box_id?: string | null
        }
        Update: {
          armazem_id?: string
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          id?: string
          tenant_id?: string
          tipo_box?: Database["public"]["Enums"]["enum_tipo_box"] | null
          tipo_box_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "box_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "box_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "box_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "box_tipo_box_id_fkey"
            columns: ["tipo_box_id"]
            isOneToOne: false
            referencedRelation: "tipo_box"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_box_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      documento_entrada: {
        Row: {
          armazem_id: string | null
          cancelamento_motivo: string | null
          cancelamento_origem: string | null
          cancelamento_solicitado_em: string | null
          chave_nfe: string | null
          codigo_erp: string | null
          created_at: string | null
          created_by: string | null
          data_emissao: string
          data_entrada: string
          empresa_id: string
          excluido_em: string | null
          excluido_por: string | null
          id: string
          id_alteracao: string | null
          motivo_exclusao_id: string | null
          numero_nota: string
          observacao_exclusao: string | null
          parceiro_id: string
          qtd_volume: number | null
          sincronizado_em: string | null
          status: number
          status_integracao: string | null
          tenant_id: string
          tipo_entrada_id: string
          updated_at: string
          valor_total_nota: number
          valor_total_produtos: number
          vendedor: string | null
        }
        Insert: {
          armazem_id?: string | null
          cancelamento_motivo?: string | null
          cancelamento_origem?: string | null
          cancelamento_solicitado_em?: string | null
          chave_nfe?: string | null
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          data_emissao: string
          data_entrada: string
          empresa_id: string
          excluido_em?: string | null
          excluido_por?: string | null
          id?: string
          id_alteracao?: string | null
          motivo_exclusao_id?: string | null
          numero_nota: string
          observacao_exclusao?: string | null
          parceiro_id: string
          qtd_volume?: number | null
          sincronizado_em?: string | null
          status: number
          status_integracao?: string | null
          tenant_id: string
          tipo_entrada_id: string
          updated_at?: string
          valor_total_nota: number
          valor_total_produtos: number
          vendedor?: string | null
        }
        Update: {
          armazem_id?: string | null
          cancelamento_motivo?: string | null
          cancelamento_origem?: string | null
          cancelamento_solicitado_em?: string | null
          chave_nfe?: string | null
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          data_emissao?: string
          data_entrada?: string
          empresa_id?: string
          excluido_em?: string | null
          excluido_por?: string | null
          id?: string
          id_alteracao?: string | null
          motivo_exclusao_id?: string | null
          numero_nota?: string
          observacao_exclusao?: string | null
          parceiro_id?: string
          qtd_volume?: number | null
          sincronizado_em?: string | null
          status?: number
          status_integracao?: string | null
          tenant_id?: string
          tipo_entrada_id?: string
          updated_at?: string
          valor_total_nota?: number
          valor_total_produtos?: number
          vendedor?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documento_entrada_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_excluido_por_fkey"
            columns: ["excluido_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_motivo_exclusao_id_fkey"
            columns: ["motivo_exclusao_id"]
            isOneToOne: false
            referencedRelation: "motivo_ocorrencia"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_parceiro_id_fkey"
            columns: ["parceiro_id"]
            isOneToOne: false
            referencedRelation: "parceiro"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_tipo_entrada_id_fkey"
            columns: ["tipo_entrada_id"]
            isOneToOne: false
            referencedRelation: "tipo_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_documento_entrada_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      documento_entrada_item: {
        Row: {
          created_at: string | null
          created_by: string | null
          documento_entrada_id: string
          id: string
          produto_id: string
          quantidade: number
          tenant_id: string
          valor_total: number
          valor_unidade: number
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          documento_entrada_id: string
          id?: string
          produto_id: string
          quantidade: number
          tenant_id: string
          valor_total: number
          valor_unidade: number
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          documento_entrada_id?: string
          id?: string
          produto_id?: string
          quantidade?: number
          tenant_id?: string
          valor_total?: number
          valor_unidade?: number
        }
        Relationships: [
          {
            foreignKeyName: "documento_entrada_item_documento_entrada_id_fkey"
            columns: ["documento_entrada_id"]
            isOneToOne: false
            referencedRelation: "documento_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_item_documento_entrada_id_fkey"
            columns: ["documento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_docs_vinculados"
            referencedColumns: ["documento_entrada_id"]
          },
          {
            foreignKeyName: "documento_entrada_item_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_item_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_item_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_item_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_documento_entrada_item_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      documento_entrada_item_lote: {
        Row: {
          created_at: string | null
          created_by: string | null
          documento_entrada_item_id: string
          fabricacao: string
          id: string
          lote: string
          quantidade: number
          serie: string | null
          tenant_id: string
          validade: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          documento_entrada_item_id: string
          fabricacao: string
          id?: string
          lote: string
          quantidade: number
          serie?: string | null
          tenant_id: string
          validade: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          documento_entrada_item_id?: string
          fabricacao?: string
          id?: string
          lote?: string
          quantidade?: number
          serie?: string | null
          tenant_id?: string
          validade?: string
        }
        Relationships: [
          {
            foreignKeyName: "documento_entrada_item_lote_documento_entrada_item_id_fkey"
            columns: ["documento_entrada_item_id"]
            isOneToOne: false
            referencedRelation: "documento_entrada_item"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_item_lote_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_item_lote_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_documento_entrada_item_lote_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      documento_saida: {
        Row: {
          cancelamento_origem: string | null
          cancelamento_solicitado_em: string | null
          codigo_erp: string | null
          created_at: string | null
          created_by: string | null
          data_emissao: string
          empresa_id: string
          excluido_em: string | null
          excluido_por: string | null
          id: string
          id_alteracao: string | null
          id_externo: string | null
          motivo_exclusao_id: string | null
          nf_consultada_em: string | null
          nf_status_consulta: string | null
          nf_tentativas: number
          numero_pedido: number
          observacao: string | null
          observacao_exclusao: string | null
          parceiro_id: string
          prioridade_externa: string | null
          rota_id: string | null
          sincronizado_em: string | null
          sistema_origem: string | null
          status: number
          status_integracao: string | null
          tenant_id: string
          tentativas_processamento: number | null
          tipo_pedido_id: string
          transportador: string | null
          updated_at: string
          valor_pedido: number
          vendedor: string | null
        }
        Insert: {
          cancelamento_origem?: string | null
          cancelamento_solicitado_em?: string | null
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          data_emissao: string
          empresa_id: string
          excluido_em?: string | null
          excluido_por?: string | null
          id?: string
          id_alteracao?: string | null
          id_externo?: string | null
          motivo_exclusao_id?: string | null
          nf_consultada_em?: string | null
          nf_status_consulta?: string | null
          nf_tentativas?: number
          numero_pedido: number
          observacao?: string | null
          observacao_exclusao?: string | null
          parceiro_id: string
          prioridade_externa?: string | null
          rota_id?: string | null
          sincronizado_em?: string | null
          sistema_origem?: string | null
          status: number
          status_integracao?: string | null
          tenant_id: string
          tentativas_processamento?: number | null
          tipo_pedido_id: string
          transportador?: string | null
          updated_at?: string
          valor_pedido: number
          vendedor?: string | null
        }
        Update: {
          cancelamento_origem?: string | null
          cancelamento_solicitado_em?: string | null
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          data_emissao?: string
          empresa_id?: string
          excluido_em?: string | null
          excluido_por?: string | null
          id?: string
          id_alteracao?: string | null
          id_externo?: string | null
          motivo_exclusao_id?: string | null
          nf_consultada_em?: string | null
          nf_status_consulta?: string | null
          nf_tentativas?: number
          numero_pedido?: number
          observacao?: string | null
          observacao_exclusao?: string | null
          parceiro_id?: string
          prioridade_externa?: string | null
          rota_id?: string | null
          sincronizado_em?: string | null
          sistema_origem?: string | null
          status?: number
          status_integracao?: string | null
          tenant_id?: string
          tentativas_processamento?: number | null
          tipo_pedido_id?: string
          transportador?: string | null
          updated_at?: string
          valor_pedido?: number
          vendedor?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documento_saida_excluido_por_fkey"
            columns: ["excluido_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_saida_motivo_exclusao_id_fkey"
            columns: ["motivo_exclusao_id"]
            isOneToOne: false
            referencedRelation: "motivo_ocorrencia"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_empresa"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_parceiro"
            columns: ["parceiro_id"]
            isOneToOne: false
            referencedRelation: "parceiro"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_rota"
            columns: ["rota_id"]
            isOneToOne: false
            referencedRelation: "rotas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_tipo"
            columns: ["tipo_pedido_id"]
            isOneToOne: false
            referencedRelation: "tipo_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_documento_saida_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      documento_saida_alteracao: {
        Row: {
          codigo_erp: string | null
          created_at: string
          documento_entrada_gerado_id: string | null
          documento_entrada_id: string | null
          documento_saida_gerado_id: string | null
          documentos_saida: string[]
          empresa_id: string
          erro: string | null
          id: string
          id_alteracao: string | null
          modo: string
          numero_vinculo: string | null
          origem: string
          payload_hash: string | null
          pedido: Json | null
          processado_em: string | null
          request_id: string | null
          resumo: Json
          situacao: string
          tenant_id: string
          tentativas: number
          updated_at: string
        }
        Insert: {
          codigo_erp?: string | null
          created_at?: string
          documento_entrada_gerado_id?: string | null
          documento_entrada_id?: string | null
          documento_saida_gerado_id?: string | null
          documentos_saida?: string[]
          empresa_id: string
          erro?: string | null
          id?: string
          id_alteracao?: string | null
          modo: string
          numero_vinculo?: string | null
          origem?: string
          payload_hash?: string | null
          pedido?: Json | null
          processado_em?: string | null
          request_id?: string | null
          resumo?: Json
          situacao: string
          tenant_id: string
          tentativas?: number
          updated_at?: string
        }
        Update: {
          codigo_erp?: string | null
          created_at?: string
          documento_entrada_gerado_id?: string | null
          documento_entrada_id?: string | null
          documento_saida_gerado_id?: string | null
          documentos_saida?: string[]
          empresa_id?: string
          erro?: string | null
          id?: string
          id_alteracao?: string | null
          modo?: string
          numero_vinculo?: string | null
          origem?: string
          payload_hash?: string | null
          pedido?: Json | null
          processado_em?: string | null
          request_id?: string | null
          resumo?: Json
          situacao?: string
          tenant_id?: string
          tentativas?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "documento_saida_alteracao_documento_entrada_gerado_id_fkey"
            columns: ["documento_entrada_gerado_id"]
            isOneToOne: false
            referencedRelation: "documento_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_saida_alteracao_documento_entrada_gerado_id_fkey"
            columns: ["documento_entrada_gerado_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_docs_vinculados"
            referencedColumns: ["documento_entrada_id"]
          },
          {
            foreignKeyName: "documento_saida_alteracao_documento_entrada_id_fkey"
            columns: ["documento_entrada_id"]
            isOneToOne: false
            referencedRelation: "documento_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_saida_alteracao_documento_entrada_id_fkey"
            columns: ["documento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_docs_vinculados"
            referencedColumns: ["documento_entrada_id"]
          },
          {
            foreignKeyName: "documento_saida_alteracao_documento_saida_gerado_id_fkey"
            columns: ["documento_saida_gerado_id"]
            isOneToOne: false
            referencedRelation: "documento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_saida_alteracao_documento_saida_gerado_id_fkey"
            columns: ["documento_saida_gerado_id"]
            isOneToOne: false
            referencedRelation: "vw_documento_saida_nf_vigente"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "documento_saida_alteracao_documento_saida_gerado_id_fkey"
            columns: ["documento_saida_gerado_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_docs_vinculados"
            referencedColumns: ["documento_saida_id"]
          },
        ]
      }
      documento_saida_alteracao_item: {
        Row: {
          acao: string
          alteracao_id: string
          created_at: string
          detalhe: Json
          documento_saida_id: string | null
          estagio: string | null
          id: string
          movimento_saida_item_id: string | null
          produto_id: string
          quantidade: number
          tenant_id: string
        }
        Insert: {
          acao: string
          alteracao_id: string
          created_at?: string
          detalhe?: Json
          documento_saida_id?: string | null
          estagio?: string | null
          id?: string
          movimento_saida_item_id?: string | null
          produto_id: string
          quantidade: number
          tenant_id: string
        }
        Update: {
          acao?: string
          alteracao_id?: string
          created_at?: string
          detalhe?: Json
          documento_saida_id?: string | null
          estagio?: string | null
          id?: string
          movimento_saida_item_id?: string | null
          produto_id?: string
          quantidade?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "documento_saida_alteracao_item_alteracao_id_fkey"
            columns: ["alteracao_id"]
            isOneToOne: false
            referencedRelation: "documento_saida_alteracao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_saida_alteracao_item_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "documento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_saida_alteracao_item_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_documento_saida_nf_vigente"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "documento_saida_alteracao_item_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_docs_vinculados"
            referencedColumns: ["documento_saida_id"]
          },
        ]
      }
      documento_saida_cancelamento: {
        Row: {
          codigo_erp: string | null
          codigo_recusa: string | null
          conexao_id: string | null
          created_at: string
          documento_saida_id: string
          empresa_id: string
          endereco_cancelamento_id: string | null
          estagio: string | null
          id: string
          id_alteracao: string | null
          idempotency_key: string | null
          impacto: Json
          mensagem: string | null
          motivo_ocorrencia_id: string | null
          motivo_texto: string | null
          movimento_saida_id: string | null
          numero_onda: number | null
          numero_pedido: number | null
          ocorrencia_id: string | null
          origem: string
          remocao_id: string | null
          request_id: string | null
          resposta: Json | null
          resultado: string
          retirada_concluida_em: string | null
          solicitado_por: string | null
          status_documento_antes: number | null
          status_onda_antes: string | null
          status_onda_depois: string | null
          status_retirada: string
          tenant_id: string
          tipo_onda: string | null
          usuario_id: string | null
        }
        Insert: {
          codigo_erp?: string | null
          codigo_recusa?: string | null
          conexao_id?: string | null
          created_at?: string
          documento_saida_id: string
          empresa_id: string
          endereco_cancelamento_id?: string | null
          estagio?: string | null
          id?: string
          id_alteracao?: string | null
          idempotency_key?: string | null
          impacto?: Json
          mensagem?: string | null
          motivo_ocorrencia_id?: string | null
          motivo_texto?: string | null
          movimento_saida_id?: string | null
          numero_onda?: number | null
          numero_pedido?: number | null
          ocorrencia_id?: string | null
          origem?: string
          remocao_id?: string | null
          request_id?: string | null
          resposta?: Json | null
          resultado: string
          retirada_concluida_em?: string | null
          solicitado_por?: string | null
          status_documento_antes?: number | null
          status_onda_antes?: string | null
          status_onda_depois?: string | null
          status_retirada?: string
          tenant_id: string
          tipo_onda?: string | null
          usuario_id?: string | null
        }
        Update: {
          codigo_erp?: string | null
          codigo_recusa?: string | null
          conexao_id?: string | null
          created_at?: string
          documento_saida_id?: string
          empresa_id?: string
          endereco_cancelamento_id?: string | null
          estagio?: string | null
          id?: string
          id_alteracao?: string | null
          idempotency_key?: string | null
          impacto?: Json
          mensagem?: string | null
          motivo_ocorrencia_id?: string | null
          motivo_texto?: string | null
          movimento_saida_id?: string | null
          numero_onda?: number | null
          numero_pedido?: number | null
          ocorrencia_id?: string | null
          origem?: string
          remocao_id?: string | null
          request_id?: string | null
          resposta?: Json | null
          resultado?: string
          retirada_concluida_em?: string | null
          solicitado_por?: string | null
          status_documento_antes?: number | null
          status_onda_antes?: string | null
          status_onda_depois?: string | null
          status_retirada?: string
          tenant_id?: string
          tipo_onda?: string | null
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documento_saida_cancelamento_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "documento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_saida_cancelamento_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_documento_saida_nf_vigente"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "documento_saida_cancelamento_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_docs_vinculados"
            referencedColumns: ["documento_saida_id"]
          },
        ]
      }
      documento_saida_item: {
        Row: {
          codigo_erp: string | null
          codigo_erp_produto: string | null
          created_at: string | null
          created_by: string | null
          documento_saida_id: string
          id: string
          produto_id: string
          quantidade: number
          quantidade_erp: number | null
          sistema_origem: string | null
          status_mapeamento: string | null
          tenant_id: string
          unidade_erp: string | null
          valor_total: number
          valor_unit: number
        }
        Insert: {
          codigo_erp?: string | null
          codigo_erp_produto?: string | null
          created_at?: string | null
          created_by?: string | null
          documento_saida_id: string
          id?: string
          produto_id: string
          quantidade: number
          quantidade_erp?: number | null
          sistema_origem?: string | null
          status_mapeamento?: string | null
          tenant_id: string
          unidade_erp?: string | null
          valor_total: number
          valor_unit: number
        }
        Update: {
          codigo_erp?: string | null
          codigo_erp_produto?: string | null
          created_at?: string | null
          created_by?: string | null
          documento_saida_id?: string
          id?: string
          produto_id?: string
          quantidade?: number
          quantidade_erp?: number | null
          sistema_origem?: string | null
          status_mapeamento?: string | null
          tenant_id?: string
          unidade_erp?: string | null
          valor_total?: number
          valor_unit?: number
        }
        Relationships: [
          {
            foreignKeyName: "fk_doc_saida_item_doc"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "documento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_item_doc"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_documento_saida_nf_vigente"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "fk_doc_saida_item_doc"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_docs_vinculados"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "fk_doc_saida_item_prod"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_item_prod"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_item_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_item_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_documento_saida_item_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      documento_saida_item_lote: {
        Row: {
          created_at: string | null
          created_by: string | null
          documento_saida_item_id: string
          fabricacao: string
          id: string
          lote: string
          quantidade: number
          serie: string
          tenant_id: string
          validade: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          documento_saida_item_id: string
          fabricacao: string
          id?: string
          lote: string
          quantidade: number
          serie: string
          tenant_id: string
          validade: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          documento_saida_item_id?: string
          fabricacao?: string
          id?: string
          lote?: string
          quantidade?: number
          serie?: string
          tenant_id?: string
          validade?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_doc_saida_item_lote"
            columns: ["documento_saida_item_id"]
            isOneToOne: false
            referencedRelation: "documento_saida_item"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_item_lote_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_item_lote_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_documento_saida_item_lote_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      documento_saida_nf: {
        Row: {
          chave_nfe: string | null
          created_at: string
          created_by: string | null
          data_cancelamento: string | null
          data_emissao: string | null
          data_saida: string | null
          documento_saida_id: string
          empresa_id: string
          erp_provedor_id: string
          finalidade: string | null
          id: string
          id_externo: string
          id_pedido_externo: string | null
          id_transportadora_externo: string | null
          modalidade_frete: string | null
          modelo: string | null
          numero_nf: string
          qtd_itens: number | null
          serie: string | null
          situacao: string
          sync_erro: string | null
          tenant_id: string
          tentativas: number
          tipo_ambiente: string | null
          ultima_sincronizacao_em: string
          updated_at: string
          valor_frete: number | null
          valor_produtos: number | null
          valor_total_nf: number | null
        }
        Insert: {
          chave_nfe?: string | null
          created_at?: string
          created_by?: string | null
          data_cancelamento?: string | null
          data_emissao?: string | null
          data_saida?: string | null
          documento_saida_id: string
          empresa_id: string
          erp_provedor_id?: string
          finalidade?: string | null
          id?: string
          id_externo: string
          id_pedido_externo?: string | null
          id_transportadora_externo?: string | null
          modalidade_frete?: string | null
          modelo?: string | null
          numero_nf: string
          qtd_itens?: number | null
          serie?: string | null
          situacao: string
          sync_erro?: string | null
          tenant_id: string
          tentativas?: number
          tipo_ambiente?: string | null
          ultima_sincronizacao_em?: string
          updated_at?: string
          valor_frete?: number | null
          valor_produtos?: number | null
          valor_total_nf?: number | null
        }
        Update: {
          chave_nfe?: string | null
          created_at?: string
          created_by?: string | null
          data_cancelamento?: string | null
          data_emissao?: string | null
          data_saida?: string | null
          documento_saida_id?: string
          empresa_id?: string
          erp_provedor_id?: string
          finalidade?: string | null
          id?: string
          id_externo?: string
          id_pedido_externo?: string | null
          id_transportadora_externo?: string | null
          modalidade_frete?: string | null
          modelo?: string | null
          numero_nf?: string
          qtd_itens?: number | null
          serie?: string | null
          situacao?: string
          sync_erro?: string | null
          tenant_id?: string
          tentativas?: number
          tipo_ambiente?: string | null
          ultima_sincronizacao_em?: string
          updated_at?: string
          valor_frete?: number | null
          valor_produtos?: number | null
          valor_total_nf?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "documento_saida_nf_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "documento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_saida_nf_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_documento_saida_nf_vigente"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "documento_saida_nf_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_docs_vinculados"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "documento_saida_nf_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_saida_nf_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_saida_nf_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_documento_saida_nf_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      empresa: {
        Row: {
          ativo: boolean
          cnpj: string
          codigo: string | null
          created_at: string | null
          created_by: string | null
          id: string
          razaosocial: string
          tenant_id: string
          url_logo: string | null
        }
        Insert: {
          ativo?: boolean
          cnpj: string
          codigo?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          razaosocial: string
          tenant_id: string
          url_logo?: string | null
        }
        Update: {
          ativo?: boolean
          cnpj?: string
          codigo?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          razaosocial?: string
          tenant_id?: string
          url_logo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "empresa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "empresa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_empresa_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      endereco: {
        Row: {
          altura: number | null
          apto: number
          armazem_id: string
          ativo: boolean
          capacidade_unidades: number | null
          codigo_endereco: number | null
          comprimento: number | null
          created_at: string | null
          created_by: string | null
          curva_acesso: Database["public"]["Enums"]["enum_curva"] | null
          descricao: string
          empresa_id: string | null
          id: string
          lado: Database["public"]["Enums"]["enum_lado"]
          largura: number | null
          m3: number | null
          nivel: number
          peso_total: number | null
          predio: number
          rua: number
          setor_id: string
          situacao: Database["public"]["Enums"]["enum_situacao_endereco"]
          tenant_id: string
          tipo_endereco: Database["public"]["Enums"]["enum_tipo_endereco"]
          tipo_estoque_id: string
          tipo_estrutura:
            | Database["public"]["Enums"]["tipo_estrutura_armazem"]
            | null
          total_pallet: number | null
        }
        Insert: {
          altura?: number | null
          apto: number
          armazem_id: string
          ativo?: boolean
          capacidade_unidades?: number | null
          codigo_endereco?: number | null
          comprimento?: number | null
          created_at?: string | null
          created_by?: string | null
          curva_acesso?: Database["public"]["Enums"]["enum_curva"] | null
          descricao: string
          empresa_id?: string | null
          id?: string
          lado: Database["public"]["Enums"]["enum_lado"]
          largura?: number | null
          m3?: number | null
          nivel: number
          peso_total?: number | null
          predio: number
          rua: number
          setor_id: string
          situacao: Database["public"]["Enums"]["enum_situacao_endereco"]
          tenant_id: string
          tipo_endereco: Database["public"]["Enums"]["enum_tipo_endereco"]
          tipo_estoque_id: string
          tipo_estrutura?:
            | Database["public"]["Enums"]["tipo_estrutura_armazem"]
            | null
          total_pallet?: number | null
        }
        Update: {
          altura?: number | null
          apto?: number
          armazem_id?: string
          ativo?: boolean
          capacidade_unidades?: number | null
          codigo_endereco?: number | null
          comprimento?: number | null
          created_at?: string | null
          created_by?: string | null
          curva_acesso?: Database["public"]["Enums"]["enum_curva"] | null
          descricao?: string
          empresa_id?: string | null
          id?: string
          lado?: Database["public"]["Enums"]["enum_lado"]
          largura?: number | null
          m3?: number | null
          nivel?: number
          peso_total?: number | null
          predio?: number
          rua?: number
          setor_id?: string
          situacao?: Database["public"]["Enums"]["enum_situacao_endereco"]
          tenant_id?: string
          tipo_endereco?: Database["public"]["Enums"]["enum_tipo_endereco"]
          tipo_estoque_id?: string
          tipo_estrutura?:
            | Database["public"]["Enums"]["tipo_estrutura_armazem"]
            | null
          total_pallet?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "endereco_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "endereco_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "endereco_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "endereco_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_endereco_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      endereco_zona_atividade: {
        Row: {
          created_at: string
          created_by: string | null
          endereco_id: string
          id: string
          tenant_id: string
          zona_atividade_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          endereco_id: string
          id?: string
          tenant_id: string
          zona_atividade_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          endereco_id?: string
          id?: string
          tenant_id?: string
          zona_atividade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "endereco_zona_atividade_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "endereco_zona_atividade_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "endereco_zona_atividade_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "endereco_zona_atividade_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "endereco_zona_atividade_zona_atividade_id_fkey"
            columns: ["zona_atividade_id"]
            isOneToOne: false
            referencedRelation: "zona_atividade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_endereco_zona_atividade_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      erp_conexao: {
        Row: {
          ativo: boolean
          created_at: string
          descricao: string | null
          empresa_id: string
          id: string
          sistema: string
          tenant_id: string
          updated_at: string
          webhook_ativo: boolean
          webhook_secret: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          descricao?: string | null
          empresa_id: string
          id?: string
          sistema?: string
          tenant_id: string
          updated_at?: string
          webhook_ativo?: boolean
          webhook_secret: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          descricao?: string | null
          empresa_id?: string
          id?: string
          sistema?: string
          tenant_id?: string
          updated_at?: string
          webhook_ativo?: boolean
          webhook_secret?: string
        }
        Relationships: [
          {
            foreignKeyName: "erp_conexao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "erp_conexao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "erp_conexao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      estoque_geral: {
        Row: {
          atualizado_em: string | null
          created_at: string | null
          created_by: string | null
          data_fabricacao: string
          data_validade: string
          empresa_id: string
          endereco_id: string | null
          hu_id: string
          id: string
          lote: string
          numero_serie: string | null
          produto_id: string
          quantidade_bloqueada: number
          quantidade_disponivel: number
          quantidade_total: number
          tenant_id: string
        }
        Insert: {
          atualizado_em?: string | null
          created_at?: string | null
          created_by?: string | null
          data_fabricacao?: string
          data_validade?: string
          empresa_id: string
          endereco_id?: string | null
          hu_id?: string
          id?: string
          lote?: string
          numero_serie?: string | null
          produto_id: string
          quantidade_bloqueada?: number
          quantidade_disponivel?: number
          quantidade_total?: number
          tenant_id: string
        }
        Update: {
          atualizado_em?: string | null
          created_at?: string | null
          created_by?: string | null
          data_fabricacao?: string
          data_validade?: string
          empresa_id?: string
          endereco_id?: string | null
          hu_id?: string
          id?: string
          lote?: string
          numero_serie?: string | null
          produto_id?: string
          quantidade_bloqueada?: number
          quantidade_disponivel?: number
          quantidade_total?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "estoque_geral_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_geral_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_geral_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_geral_hu_id_fkey"
            columns: ["hu_id"]
            isOneToOne: false
            referencedRelation: "hu"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_geral_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_geral_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_estoque_geral_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      estoque_movimento: {
        Row: {
          criado_em: string | null
          data_fabricacao: string | null
          data_validade: string | null
          documento_origem_id: string | null
          empresa_id: string
          endereco_destino_id: string | null
          endereco_origem_id: string | null
          estorno_da_execucao_id: string | null
          hu_id: string | null
          id: string
          lote: string | null
          numero_serie: string | null
          produto_id: string
          quantidade: number
          saldo_anterior_destino: number | null
          saldo_anterior_origem: number | null
          saldo_posterior_destino: number | null
          saldo_posterior_origem: number | null
          tarefa_execucao_id: string | null
          tenant_id: string
          tipo_documento_origem: string | null
          tipo_movimento: number
          usuario_id: string | null
        }
        Insert: {
          criado_em?: string | null
          data_fabricacao?: string | null
          data_validade?: string | null
          documento_origem_id?: string | null
          empresa_id: string
          endereco_destino_id?: string | null
          endereco_origem_id?: string | null
          estorno_da_execucao_id?: string | null
          hu_id?: string | null
          id?: string
          lote?: string | null
          numero_serie?: string | null
          produto_id: string
          quantidade: number
          saldo_anterior_destino?: number | null
          saldo_anterior_origem?: number | null
          saldo_posterior_destino?: number | null
          saldo_posterior_origem?: number | null
          tarefa_execucao_id?: string | null
          tenant_id: string
          tipo_documento_origem?: string | null
          tipo_movimento: number
          usuario_id?: string | null
        }
        Update: {
          criado_em?: string | null
          data_fabricacao?: string | null
          data_validade?: string | null
          documento_origem_id?: string | null
          empresa_id?: string
          endereco_destino_id?: string | null
          endereco_origem_id?: string | null
          estorno_da_execucao_id?: string | null
          hu_id?: string | null
          id?: string
          lote?: string | null
          numero_serie?: string | null
          produto_id?: string
          quantidade?: number
          saldo_anterior_destino?: number | null
          saldo_anterior_origem?: number | null
          saldo_posterior_destino?: number | null
          saldo_posterior_origem?: number | null
          tarefa_execucao_id?: string | null
          tenant_id?: string
          tipo_documento_origem?: string | null
          tipo_movimento?: number
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "estoque_movimento_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_endereco_destino_id_fkey"
            columns: ["endereco_destino_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_endereco_destino_id_fkey"
            columns: ["endereco_destino_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_endereco_origem_id_fkey"
            columns: ["endereco_origem_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_endereco_origem_id_fkey"
            columns: ["endereco_origem_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_estorno_da_execucao_id_fkey"
            columns: ["estorno_da_execucao_id"]
            isOneToOne: false
            referencedRelation: "tarefa_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_estorno_da_execucao_id_fkey"
            columns: ["estorno_da_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_inventario_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_estorno_da_execucao_id_fkey"
            columns: ["estorno_da_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_lms_timeline_operador"
            referencedColumns: ["execucao_id"]
          },
          {
            foreignKeyName: "estoque_movimento_estorno_da_execucao_id_fkey"
            columns: ["estorno_da_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "estoque_movimento_estorno_da_execucao_id_fkey"
            columns: ["estorno_da_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "estoque_movimento_hu_id_fkey"
            columns: ["hu_id"]
            isOneToOne: false
            referencedRelation: "hu"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "tarefa_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_inventario_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_lms_timeline_operador"
            referencedColumns: ["execucao_id"]
          },
          {
            foreignKeyName: "estoque_movimento_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "estoque_movimento_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "estoque_movimento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      etiqueta_template: {
        Row: {
          altura_mm: number
          ativo: boolean
          campos: Json
          com_cabecalho: boolean
          com_logo: boolean
          corpo_epl: string | null
          corpo_tspl: string | null
          corpo_zpl: string
          created_at: string
          created_by: string | null
          direcao_seta: string
          duas_colunas: boolean
          empresa_id: string | null
          escala_fonte: number
          id: string
          intervalo_colunas_mm: number
          largura_mm: number
          linguagem_padrao: string
          linguagens_suportadas: string[]
          logo_url: string | null
          nome: string
          orientacao: string
          padrao: boolean
          tamanho: string
          tenant_id: string
          tipo: string
          updated_at: string
          updated_by: string | null
          versao: number
        }
        Insert: {
          altura_mm?: number
          ativo?: boolean
          campos?: Json
          com_cabecalho?: boolean
          com_logo?: boolean
          corpo_epl?: string | null
          corpo_tspl?: string | null
          corpo_zpl?: string
          created_at?: string
          created_by?: string | null
          direcao_seta?: string
          duas_colunas?: boolean
          empresa_id?: string | null
          escala_fonte?: number
          id?: string
          intervalo_colunas_mm?: number
          largura_mm?: number
          linguagem_padrao?: string
          linguagens_suportadas?: string[]
          logo_url?: string | null
          nome: string
          orientacao?: string
          padrao?: boolean
          tamanho?: string
          tenant_id: string
          tipo: string
          updated_at?: string
          updated_by?: string | null
          versao?: number
        }
        Update: {
          altura_mm?: number
          ativo?: boolean
          campos?: Json
          com_cabecalho?: boolean
          com_logo?: boolean
          corpo_epl?: string | null
          corpo_tspl?: string | null
          corpo_zpl?: string
          created_at?: string
          created_by?: string | null
          direcao_seta?: string
          duas_colunas?: boolean
          empresa_id?: string | null
          escala_fonte?: number
          id?: string
          intervalo_colunas_mm?: number
          largura_mm?: number
          linguagem_padrao?: string
          linguagens_suportadas?: string[]
          logo_url?: string | null
          nome?: string
          orientacao?: string
          padrao?: boolean
          tamanho?: string
          tenant_id?: string
          tipo?: string
          updated_at?: string
          updated_by?: string | null
          versao?: number
        }
        Relationships: [
          {
            foreignKeyName: "etiqueta_template_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "etiqueta_template_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "etiqueta_template_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_etiqueta_template_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      fila_impressao: {
        Row: {
          armazem_id: string
          cancelado_em: string | null
          cancelado_por: string | null
          comando_gerado: string | null
          criado_em: string
          criado_por: string | null
          dados: Json
          documento_origem_id: string | null
          empresa_id: string
          erro_mensagem: string | null
          id: string
          impresso_em: string | null
          impressora_id: string
          max_tentativas: number
          origem: string
          prioridade: number
          processado_em: string | null
          quantidade_copias: number
          solicitado_por: string | null
          status: Database["public"]["Enums"]["enum_status_impressao"]
          template_id: string
          tenant_id: string
          tentativas: number
          tipo_documento_origem: string | null
        }
        Insert: {
          armazem_id: string
          cancelado_em?: string | null
          cancelado_por?: string | null
          comando_gerado?: string | null
          criado_em?: string
          criado_por?: string | null
          dados: Json
          documento_origem_id?: string | null
          empresa_id: string
          erro_mensagem?: string | null
          id?: string
          impresso_em?: string | null
          impressora_id: string
          max_tentativas?: number
          origem: string
          prioridade?: number
          processado_em?: string | null
          quantidade_copias?: number
          solicitado_por?: string | null
          status?: Database["public"]["Enums"]["enum_status_impressao"]
          template_id: string
          tenant_id: string
          tentativas?: number
          tipo_documento_origem?: string | null
        }
        Update: {
          armazem_id?: string
          cancelado_em?: string | null
          cancelado_por?: string | null
          comando_gerado?: string | null
          criado_em?: string
          criado_por?: string | null
          dados?: Json
          documento_origem_id?: string | null
          empresa_id?: string
          erro_mensagem?: string | null
          id?: string
          impresso_em?: string | null
          impressora_id?: string
          max_tentativas?: number
          origem?: string
          prioridade?: number
          processado_em?: string | null
          quantidade_copias?: number
          solicitado_por?: string | null
          status?: Database["public"]["Enums"]["enum_status_impressao"]
          template_id?: string
          tenant_id?: string
          tentativas?: number
          tipo_documento_origem?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fila_impressao_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fila_impressao_cancelado_por_fkey"
            columns: ["cancelado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fila_impressao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fila_impressao_impressora_id_fkey"
            columns: ["impressora_id"]
            isOneToOne: false
            referencedRelation: "impressora"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fila_impressao_impressora_id_fkey"
            columns: ["impressora_id"]
            isOneToOne: false
            referencedRelation: "vw_template_impressora_compat"
            referencedColumns: ["impressora_id"]
          },
          {
            foreignKeyName: "fila_impressao_solicitado_por_fkey"
            columns: ["solicitado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fila_impressao_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "etiqueta_template"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fila_impressao_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "vw_template_impressora_compat"
            referencedColumns: ["template_id"]
          },
          {
            foreignKeyName: "fila_impressao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fila_impressao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_fila_impressao_criado_por"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      grupo_produto: {
        Row: {
          ativo: boolean
          codigo_erp: string | null
          created_at: string | null
          created_by: string | null
          descricao: string
          empresa_id: string
          id: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          descricao: string
          empresa_id: string
          id?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          empresa_id?: string
          id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_grupo_produto_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "grupo_produto_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "grupo_produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "grupo_produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      hu: {
        Row: {
          altura: number | null
          armazem_id: string | null
          ativo: boolean
          codigo_hu: string | null
          created_at: string
          created_by: string | null
          disponibilidade:
            | Database["public"]["Enums"]["enum_disponibilidade_hu"]
            | null
          empresa_id: string | null
          endereco_id: string | null
          id: string
          m3: number | null
          movimento_entrada_id: string | null
          peso_bruto: number | null
          status: Database["public"]["Enums"]["enum_status_hu"] | null
          tamanho: Database["public"]["Enums"]["enum_tamanho_hu"] | null
          tenant_id: string
          tipo_hu: Database["public"]["Enums"]["enum_tipo_hu"] | null
          updated_at: string
        }
        Insert: {
          altura?: number | null
          armazem_id?: string | null
          ativo?: boolean
          codigo_hu?: string | null
          created_at?: string
          created_by?: string | null
          disponibilidade?:
            | Database["public"]["Enums"]["enum_disponibilidade_hu"]
            | null
          empresa_id?: string | null
          endereco_id?: string | null
          id?: string
          m3?: number | null
          movimento_entrada_id?: string | null
          peso_bruto?: number | null
          status?: Database["public"]["Enums"]["enum_status_hu"] | null
          tamanho?: Database["public"]["Enums"]["enum_tamanho_hu"] | null
          tenant_id: string
          tipo_hu?: Database["public"]["Enums"]["enum_tipo_hu"] | null
          updated_at?: string
        }
        Update: {
          altura?: number | null
          armazem_id?: string | null
          ativo?: boolean
          codigo_hu?: string | null
          created_at?: string
          created_by?: string | null
          disponibilidade?:
            | Database["public"]["Enums"]["enum_disponibilidade_hu"]
            | null
          empresa_id?: string | null
          endereco_id?: string | null
          id?: string
          m3?: number | null
          movimento_entrada_id?: string | null
          peso_bruto?: number | null
          status?: Database["public"]["Enums"]["enum_status_hu"] | null
          tamanho?: Database["public"]["Enums"]["enum_tamanho_hu"] | null
          tenant_id?: string
          tipo_hu?: Database["public"]["Enums"]["enum_tipo_hu"] | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hu_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "movimento_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "v_recebimento_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "hu_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_info"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "hu_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "hu_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      hu_item: {
        Row: {
          created_at: string
          created_by: string | null
          data_fabricacao: string
          data_validade: string
          hu_id: string
          id: string
          lote: string
          numero_serie: string | null
          produto_id: string
          quantidade: number
          tarefa_execucao_id: string | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          data_fabricacao?: string
          data_validade?: string
          hu_id: string
          id?: string
          lote?: string
          numero_serie?: string | null
          produto_id: string
          quantidade: number
          tarefa_execucao_id?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          data_fabricacao?: string
          data_validade?: string
          hu_id?: string
          id?: string
          lote?: string
          numero_serie?: string | null
          produto_id?: string
          quantidade?: number
          tarefa_execucao_id?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hu_item_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_item_hu_id_fkey"
            columns: ["hu_id"]
            isOneToOne: false
            referencedRelation: "hu"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_item_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_item_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_item_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "tarefa_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_item_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_inventario_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_item_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_lms_timeline_operador"
            referencedColumns: ["execucao_id"]
          },
          {
            foreignKeyName: "hu_item_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "hu_item_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "hu_item_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hu_item_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      impressora: {
        Row: {
          agent_id: string | null
          altura_mm: number
          armazem_id: string
          ativo: boolean
          codigo: string
          created_at: string
          created_by: string | null
          dpi: number
          empresa_id: string
          endereco_ip: string | null
          id: string
          largura_mm: number
          linguagem: string
          nome: string
          nome_sistema: string | null
          porta: number | null
          setor_uso: Database["public"]["Enums"]["enum_setor_uso_impressora"]
          status_conexao: Database["public"]["Enums"]["enum_status_conexao_impressora"]
          tenant_id: string
          tipo_conexao: Database["public"]["Enums"]["enum_tipo_conexao_impressora"]
          ultimo_heartbeat: string | null
          updated_at: string
        }
        Insert: {
          agent_id?: string | null
          altura_mm?: number
          armazem_id: string
          ativo?: boolean
          codigo: string
          created_at?: string
          created_by?: string | null
          dpi?: number
          empresa_id: string
          endereco_ip?: string | null
          id?: string
          largura_mm?: number
          linguagem?: string
          nome: string
          nome_sistema?: string | null
          porta?: number | null
          setor_uso?: Database["public"]["Enums"]["enum_setor_uso_impressora"]
          status_conexao?: Database["public"]["Enums"]["enum_status_conexao_impressora"]
          tenant_id: string
          tipo_conexao?: Database["public"]["Enums"]["enum_tipo_conexao_impressora"]
          ultimo_heartbeat?: string | null
          updated_at?: string
        }
        Update: {
          agent_id?: string | null
          altura_mm?: number
          armazem_id?: string
          ativo?: boolean
          codigo?: string
          created_at?: string
          created_by?: string | null
          dpi?: number
          empresa_id?: string
          endereco_ip?: string | null
          id?: string
          largura_mm?: number
          linguagem?: string
          nome?: string
          nome_sistema?: string | null
          porta?: number | null
          setor_uso?: Database["public"]["Enums"]["enum_setor_uso_impressora"]
          status_conexao?: Database["public"]["Enums"]["enum_status_conexao_impressora"]
          tenant_id?: string
          tipo_conexao?: Database["public"]["Enums"]["enum_tipo_conexao_impressora"]
          ultimo_heartbeat?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "impressora_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "print_agent"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impressora_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impressora_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impressora_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impressora_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impressora_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      inventario: {
        Row: {
          acuracidade: number | null
          armazem_id: string | null
          bloquear_movimentacao: boolean | null
          considerar_saldo_atual: boolean | null
          contagem_encerrada_em: string | null
          contagem_encerrada_por: string | null
          modalidade_apuracao: string | null
          permite_mesmo_operador_recontagem: boolean
          subgrupo_produto_id: string | null
          tolerancia_pct: number
          tolerancia_unidades: number
          criado_em: string | null
          criado_por: string | null
          criterio_selecao:
            | Database["public"]["Enums"]["enum_criterio_selecao_inventario"]
            | null
          cursor_processamento: number | null
          curva: Database["public"]["Enums"]["enum_curva"] | null
          data_fim_analise: string | null
          data_inicio_analise: string | null
          data_planejada: string | null
          descricao: string | null
          empresa_id: string
          endereco_id: string | null
          finalizado_em: string | null
          finalizado_por: string | null
          grupo_produto_id: string | null
          id: string
          iniciado_em: string | null
          max_enderecos_dia: number | null
          numero_inventario: number
          observacao: string | null
          origem: Database["public"]["Enums"]["enum_origem_inventario"] | null
          permite_recontagem: boolean | null
          priorizar_picking: boolean | null
          produto_id: string | null
          quantidade_max_recontagem: number | null
          status: Database["public"]["Enums"]["enum_status_inventario"]
          tenant_id: string
          tipo_execucao:
            | Database["public"]["Enums"]["enum_execucao_inventario"]
            | null
          tipo_inventario: Database["public"]["Enums"]["enum_tipo_inventario"]
          total_divergencias: number | null
          total_itens: number | null
          updated_at: string | null
          updated_by: string | null
          zona_atividade_id: string | null
        }
        Insert: {
          acuracidade?: number | null
          armazem_id?: string | null
          bloquear_movimentacao?: boolean | null
          considerar_saldo_atual?: boolean | null
          contagem_encerrada_em?: string | null
          contagem_encerrada_por?: string | null
          modalidade_apuracao?: string | null
          permite_mesmo_operador_recontagem?: boolean
          subgrupo_produto_id?: string | null
          tolerancia_pct?: number
          tolerancia_unidades?: number
          criado_em?: string | null
          criado_por?: string | null
          criterio_selecao?:
            | Database["public"]["Enums"]["enum_criterio_selecao_inventario"]
            | null
          cursor_processamento?: number | null
          curva?: Database["public"]["Enums"]["enum_curva"] | null
          data_fim_analise?: string | null
          data_inicio_analise?: string | null
          data_planejada?: string | null
          descricao?: string | null
          empresa_id: string
          endereco_id?: string | null
          finalizado_em?: string | null
          finalizado_por?: string | null
          grupo_produto_id?: string | null
          id?: string
          iniciado_em?: string | null
          max_enderecos_dia?: number | null
          numero_inventario?: never
          observacao?: string | null
          origem?: Database["public"]["Enums"]["enum_origem_inventario"] | null
          permite_recontagem?: boolean | null
          priorizar_picking?: boolean | null
          produto_id?: string | null
          quantidade_max_recontagem?: number | null
          status?: Database["public"]["Enums"]["enum_status_inventario"]
          tenant_id: string
          tipo_execucao?:
            | Database["public"]["Enums"]["enum_execucao_inventario"]
            | null
          tipo_inventario: Database["public"]["Enums"]["enum_tipo_inventario"]
          total_divergencias?: number | null
          total_itens?: number | null
          updated_at?: string | null
          updated_by?: string | null
          zona_atividade_id?: string | null
        }
        Update: {
          acuracidade?: number | null
          armazem_id?: string | null
          bloquear_movimentacao?: boolean | null
          considerar_saldo_atual?: boolean | null
          contagem_encerrada_em?: string | null
          contagem_encerrada_por?: string | null
          modalidade_apuracao?: string | null
          permite_mesmo_operador_recontagem?: boolean
          subgrupo_produto_id?: string | null
          tolerancia_pct?: number
          tolerancia_unidades?: number
          criado_em?: string | null
          criado_por?: string | null
          criterio_selecao?:
            | Database["public"]["Enums"]["enum_criterio_selecao_inventario"]
            | null
          cursor_processamento?: number | null
          curva?: Database["public"]["Enums"]["enum_curva"] | null
          data_fim_analise?: string | null
          data_inicio_analise?: string | null
          data_planejada?: string | null
          descricao?: string | null
          empresa_id?: string
          endereco_id?: string | null
          finalizado_em?: string | null
          finalizado_por?: string | null
          grupo_produto_id?: string | null
          id?: string
          iniciado_em?: string | null
          max_enderecos_dia?: number | null
          numero_inventario?: never
          observacao?: string | null
          origem?: Database["public"]["Enums"]["enum_origem_inventario"] | null
          permite_recontagem?: boolean | null
          priorizar_picking?: boolean | null
          produto_id?: string | null
          quantidade_max_recontagem?: number | null
          status?: Database["public"]["Enums"]["enum_status_inventario"]
          tenant_id?: string
          tipo_execucao?:
            | Database["public"]["Enums"]["enum_execucao_inventario"]
            | null
          tipo_inventario?: Database["public"]["Enums"]["enum_tipo_inventario"]
          total_divergencias?: number | null
          total_itens?: number | null
          updated_at?: string | null
          updated_by?: string | null
          zona_atividade_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_inventario_endereco"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_inventario_endereco"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_inventario_grupo_produto"
            columns: ["grupo_produto_id"]
            isOneToOne: false
            referencedRelation: "grupo_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_inventario_produto"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_inventario_produto"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_inventario_zona_atividade"
            columns: ["zona_atividade_id"]
            isOneToOne: false
            referencedRelation: "zona_atividade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_armazem_fk"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_empresa_fk"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_usuario_criacao_fk"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_usuario_finalizacao_fk"
            columns: ["finalizado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      inventario_tipo_tarefa: {
        Row: {
          created_at: string | null
          created_by: string | null
          tenant_id: string
          tipo_execucao: Database["public"]["Enums"]["enum_execucao_inventario"]
          tipo_tarefa_id: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          tenant_id: string
          tipo_execucao: Database["public"]["Enums"]["enum_execucao_inventario"]
          tipo_tarefa_id: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          tenant_id?: string
          tipo_execucao?: Database["public"]["Enums"]["enum_execucao_inventario"]
          tipo_tarefa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_inventario_tipo_tarefa_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_tipo_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_tipo_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_tipo_tarefa_tipo_tarefa_id_fkey"
            columns: ["tipo_tarefa_id"]
            isOneToOne: false
            referencedRelation: "tipo_tarefa"
            referencedColumns: ["id"]
          },
        ]
      }
      lms_metrica_diaria: {
        Row: {
          armazem_id: string
          data_referencia: string
          documentos_processados: number | null
          empresa_id: string
          id: string
          peso_total: number | null
          produtividade_hora: number | null
          quantidade_total: number | null
          score_dia: number
          skus_distintos: number | null
          tarefas_canceladas: number | null
          tarefas_concluidas: number | null
          taxa_ocupacao: number | null
          tempo_auxiliar: number | null
          tempo_jornada: number | null
          tempo_ocioso: number | null
          tempo_produtivo: number | null
          tempo_transito: number
          tenant_id: string
          turno_id: string | null
          usuario_id: string
        }
        Insert: {
          armazem_id: string
          data_referencia: string
          documentos_processados?: number | null
          empresa_id: string
          id?: string
          peso_total?: number | null
          produtividade_hora?: number | null
          quantidade_total?: number | null
          score_dia?: number
          skus_distintos?: number | null
          tarefas_canceladas?: number | null
          tarefas_concluidas?: number | null
          taxa_ocupacao?: number | null
          tempo_auxiliar?: number | null
          tempo_jornada?: number | null
          tempo_ocioso?: number | null
          tempo_produtivo?: number | null
          tempo_transito?: number
          tenant_id: string
          turno_id?: string | null
          usuario_id: string
        }
        Update: {
          armazem_id?: string
          data_referencia?: string
          documentos_processados?: number | null
          empresa_id?: string
          id?: string
          peso_total?: number | null
          produtividade_hora?: number | null
          quantidade_total?: number | null
          score_dia?: number
          skus_distintos?: number | null
          tarefas_canceladas?: number | null
          tarefas_concluidas?: number | null
          taxa_ocupacao?: number | null
          tempo_auxiliar?: number | null
          tempo_jornada?: number | null
          tempo_ocioso?: number | null
          tempo_produtivo?: number | null
          tempo_transito?: number
          tenant_id?: string
          turno_id?: string | null
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lms_metrica_diaria_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lms_metrica_diaria_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lms_metrica_diaria_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lms_metrica_diaria_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lms_metrica_diaria_turno_id_fkey"
            columns: ["turno_id"]
            isOneToOne: false
            referencedRelation: "turnos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lms_metrica_diaria_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      lms_metrica_tipo_tarefa: {
        Row: {
          data_referencia: string
          id: string
          quantidade_total: number | null
          tarefas_concluidas: number | null
          tempo_medio_segundos: number | null
          tempo_total_segundos: number | null
          tenant_id: string
          tipo_tarefa_id: string
          usuario_id: string
        }
        Insert: {
          data_referencia: string
          id?: string
          quantidade_total?: number | null
          tarefas_concluidas?: number | null
          tempo_medio_segundos?: number | null
          tempo_total_segundos?: number | null
          tenant_id: string
          tipo_tarefa_id: string
          usuario_id: string
        }
        Update: {
          data_referencia?: string
          id?: string
          quantidade_total?: number | null
          tarefas_concluidas?: number | null
          tempo_medio_segundos?: number | null
          tempo_total_segundos?: number | null
          tenant_id?: string
          tipo_tarefa_id?: string
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lms_metrica_tipo_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lms_metrica_tipo_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lms_metrica_tipo_tarefa_tipo_tarefa_id_fkey"
            columns: ["tipo_tarefa_id"]
            isOneToOne: false
            referencedRelation: "tipo_tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lms_metrica_tipo_tarefa_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      log_cron_execucao: {
        Row: {
          duracao_ms: number | null
          erro: string | null
          executado_em: string
          id: string
          nome_cron: string
          resultado: Json | null
          sucesso: boolean
          tenant_id: string
        }
        Insert: {
          duracao_ms?: number | null
          erro?: string | null
          executado_em?: string
          id?: string
          nome_cron: string
          resultado?: Json | null
          sucesso?: boolean
          tenant_id: string
        }
        Update: {
          duracao_ms?: number | null
          erro?: string | null
          executado_em?: string
          id?: string
          nome_cron?: string
          resultado?: Json | null
          sucesso?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "log_cron_execucao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_cron_execucao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      log_sessao_usuario: {
        Row: {
          fim_sessao: string | null
          id: string
          inicio_sessao: string
          tenant_id: string
          ultimo_heartbeat: string
          usuario_id: string
        }
        Insert: {
          fim_sessao?: string | null
          id?: string
          inicio_sessao?: string
          tenant_id: string
          ultimo_heartbeat?: string
          usuario_id: string
        }
        Update: {
          fim_sessao?: string | null
          id?: string
          inicio_sessao?: string
          tenant_id?: string
          ultimo_heartbeat?: string
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "log_sessao_usuario_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sessao_usuario_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sessao_usuario_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      log_sugestao_armazenagem: {
        Row: {
          aceita: boolean | null
          armazem_id: string
          created_at: string
          empresa_id: string
          endereco_escolhido_id: string | null
          endereco_sugerido_id: string
          id: string
          lote: string | null
          motivo_sugestao: string
          produto_id: string
          quantidade: number
          score: number
          tenant_id: string
          tipo_sugestao: Database["public"]["Enums"]["enum_tipo_sugestao_armazenagem"]
          usuario_id: string | null
          validade: string | null
        }
        Insert: {
          aceita?: boolean | null
          armazem_id: string
          created_at?: string
          empresa_id: string
          endereco_escolhido_id?: string | null
          endereco_sugerido_id: string
          id?: string
          lote?: string | null
          motivo_sugestao: string
          produto_id: string
          quantidade?: number
          score?: number
          tenant_id: string
          tipo_sugestao: Database["public"]["Enums"]["enum_tipo_sugestao_armazenagem"]
          usuario_id?: string | null
          validade?: string | null
        }
        Update: {
          aceita?: boolean | null
          armazem_id?: string
          created_at?: string
          empresa_id?: string
          endereco_escolhido_id?: string | null
          endereco_sugerido_id?: string
          id?: string
          lote?: string | null
          motivo_sugestao?: string
          produto_id?: string
          quantidade?: number
          score?: number
          tenant_id?: string
          tipo_sugestao?: Database["public"]["Enums"]["enum_tipo_sugestao_armazenagem"]
          usuario_id?: string | null
          validade?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "log_sugestao_armazenagem_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sugestao_armazenagem_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sugestao_armazenagem_endereco_escolhido_id_fkey"
            columns: ["endereco_escolhido_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sugestao_armazenagem_endereco_escolhido_id_fkey"
            columns: ["endereco_escolhido_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sugestao_armazenagem_endereco_sugerido_id_fkey"
            columns: ["endereco_sugerido_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sugestao_armazenagem_endereco_sugerido_id_fkey"
            columns: ["endereco_sugerido_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sugestao_armazenagem_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sugestao_armazenagem_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sugestao_armazenagem_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sugestao_armazenagem_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_sugestao_armazenagem_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      modulo: {
        Row: {
          ambiente: Database["public"]["Enums"]["enum_ambiente_modulo"]
          ativo: boolean
          codigo: string
          created_at: string | null
          created_by: string | null
          descricao: string
          id: string
          tenant_id: string | null
        }
        Insert: {
          ambiente?: Database["public"]["Enums"]["enum_ambiente_modulo"]
          ativo?: boolean
          codigo: string
          created_at?: string | null
          created_by?: string | null
          descricao: string
          id?: string
          tenant_id?: string | null
        }
        Update: {
          ambiente?: Database["public"]["Enums"]["enum_ambiente_modulo"]
          ativo?: boolean
          codigo?: string
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_modulo_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modulo_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "modulo_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      motivo_ocorrencia: {
        Row: {
          acao_automatica: string | null
          armazem_id: string | null
          ativo: boolean
          categoria_padrao:
            | Database["public"]["Enums"]["enum_categoria_ocorrencia"]
            | null
          created_at: string | null
          created_by: string | null
          descricao: string
          empresa_id: string | null
          etapa_ocorrencia: Database["public"]["Enums"]["enum_etapa_ocorrencia"]
          exige_observacao: boolean
          id: string
          impede_entrega: boolean
          permite_corte: boolean
          prioridade_padrao:
            | Database["public"]["Enums"]["enum_prioridade_ocorrencia"]
            | null
          sla_horas: number | null
          sla_notificar_percentual: number | null
          tenant_id: string
          tipo_ocorrencia_padrao:
            | Database["public"]["Enums"]["enum_tipo_ocorrencia"]
            | null
        }
        Insert: {
          acao_automatica?: string | null
          armazem_id?: string | null
          ativo?: boolean
          categoria_padrao?:
            | Database["public"]["Enums"]["enum_categoria_ocorrencia"]
            | null
          created_at?: string | null
          created_by?: string | null
          descricao: string
          empresa_id?: string | null
          etapa_ocorrencia: Database["public"]["Enums"]["enum_etapa_ocorrencia"]
          exige_observacao?: boolean
          id?: string
          impede_entrega?: boolean
          permite_corte?: boolean
          prioridade_padrao?:
            | Database["public"]["Enums"]["enum_prioridade_ocorrencia"]
            | null
          sla_horas?: number | null
          sla_notificar_percentual?: number | null
          tenant_id: string
          tipo_ocorrencia_padrao?:
            | Database["public"]["Enums"]["enum_tipo_ocorrencia"]
            | null
        }
        Update: {
          acao_automatica?: string | null
          armazem_id?: string | null
          ativo?: boolean
          categoria_padrao?:
            | Database["public"]["Enums"]["enum_categoria_ocorrencia"]
            | null
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          empresa_id?: string | null
          etapa_ocorrencia?: Database["public"]["Enums"]["enum_etapa_ocorrencia"]
          exige_observacao?: boolean
          id?: string
          impede_entrega?: boolean
          permite_corte?: boolean
          prioridade_padrao?:
            | Database["public"]["Enums"]["enum_prioridade_ocorrencia"]
            | null
          sla_horas?: number | null
          sla_notificar_percentual?: number | null
          tenant_id?: string
          tipo_ocorrencia_padrao?:
            | Database["public"]["Enums"]["enum_tipo_ocorrencia"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_motivo_ocorrencia_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "motivo_ocorrencia_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "motivo_ocorrencia_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "motivo_ocorrencia_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "motivo_ocorrencia_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      movimento_documento_remocao: {
        Row: {
          created_at: string
          created_by: string | null
          documento_id: string
          empresa_id: string
          hash_analise: string
          id: string
          impacto: Json
          motivo_ocorrencia_id: string
          movimento_id: string
          numero_documento: string | null
          numero_movimento: number | null
          observacao: string | null
          ocorrencia_id: string | null
          removido_em: string
          removido_por: string
          status_movimento: string
          status_movimento_final: string | null
          tenant_id: string
          tipo_movimento: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          documento_id: string
          empresa_id: string
          hash_analise: string
          id?: string
          impacto: Json
          motivo_ocorrencia_id: string
          movimento_id: string
          numero_documento?: string | null
          numero_movimento?: number | null
          observacao?: string | null
          ocorrencia_id?: string | null
          removido_em?: string
          removido_por: string
          status_movimento: string
          status_movimento_final?: string | null
          tenant_id: string
          tipo_movimento: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          documento_id?: string
          empresa_id?: string
          hash_analise?: string
          id?: string
          impacto?: Json
          motivo_ocorrencia_id?: string
          movimento_id?: string
          numero_documento?: string | null
          numero_movimento?: number | null
          observacao?: string | null
          ocorrencia_id?: string | null
          removido_em?: string
          removido_por?: string
          status_movimento?: string
          status_movimento_final?: string | null
          tenant_id?: string
          tipo_movimento?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_movimento_documento_remocao_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_documento_remocao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_documento_remocao_motivo_ocorrencia_id_fkey"
            columns: ["motivo_ocorrencia_id"]
            isOneToOne: false
            referencedRelation: "motivo_ocorrencia"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_documento_remocao_ocorrencia_id_fkey"
            columns: ["ocorrencia_id"]
            isOneToOne: false
            referencedRelation: "ocorrencia_operacional"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_documento_remocao_removido_por_fkey"
            columns: ["removido_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_documento_remocao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_documento_remocao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      movimento_entrada: {
        Row: {
          armazem_id: string
          autorizado_em: string | null
          box_id: string
          conferencia_finalizada_em: string | null
          conferencia_finalizada_por: string | null
          conferencia_iniciada_em: string | null
          conferencia_iniciada_por: string | null
          confirma_volume: boolean
          created_at: string | null
          created_by: string | null
          crossdocking: boolean
          empresa_id: string | null
          finalizado_em: string | null
          id: string
          motivo_ocorrencia: string | null
          numero_movimento: number | null
          observacao: string | null
          placa_veiculo: string | null
          status: Database["public"]["Enums"]["enum_status_mov_entrada"] | null
          tenant_id: string
          tipo_entrada_id: string | null
          total_volume: number | null
          total_volume_conferido: number | null
          usuario_autorizou: string | null
          valor_descarga: number | null
        }
        Insert: {
          armazem_id: string
          autorizado_em?: string | null
          box_id: string
          conferencia_finalizada_em?: string | null
          conferencia_finalizada_por?: string | null
          conferencia_iniciada_em?: string | null
          conferencia_iniciada_por?: string | null
          confirma_volume?: boolean
          created_at?: string | null
          created_by?: string | null
          crossdocking?: boolean
          empresa_id?: string | null
          finalizado_em?: string | null
          id?: string
          motivo_ocorrencia?: string | null
          numero_movimento?: number | null
          observacao?: string | null
          placa_veiculo?: string | null
          status?: Database["public"]["Enums"]["enum_status_mov_entrada"] | null
          tenant_id: string
          tipo_entrada_id?: string | null
          total_volume?: number | null
          total_volume_conferido?: number | null
          usuario_autorizou?: string | null
          valor_descarga?: number | null
        }
        Update: {
          armazem_id?: string
          autorizado_em?: string | null
          box_id?: string
          conferencia_finalizada_em?: string | null
          conferencia_finalizada_por?: string | null
          conferencia_iniciada_em?: string | null
          conferencia_iniciada_por?: string | null
          confirma_volume?: boolean
          created_at?: string | null
          created_by?: string | null
          crossdocking?: boolean
          empresa_id?: string | null
          finalizado_em?: string | null
          id?: string
          motivo_ocorrencia?: string | null
          numero_movimento?: number | null
          observacao?: string | null
          placa_veiculo?: string | null
          status?: Database["public"]["Enums"]["enum_status_mov_entrada"] | null
          tenant_id?: string
          tipo_entrada_id?: string | null
          total_volume?: number | null
          total_volume_conferido?: number | null
          usuario_autorizou?: string | null
          valor_descarga?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_movimento_entrada_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_box_id_fkey"
            columns: ["box_id"]
            isOneToOne: false
            referencedRelation: "box"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_conferencia_finalizada_por_fkey"
            columns: ["conferencia_finalizada_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_conferencia_iniciada_por_fkey"
            columns: ["conferencia_iniciada_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_motivo_ocorrencia_fkey"
            columns: ["motivo_ocorrencia"]
            isOneToOne: false
            referencedRelation: "motivo_ocorrencia"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_tipo_entrada_id_fkey"
            columns: ["tipo_entrada_id"]
            isOneToOne: false
            referencedRelation: "tipo_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_usuario_autorizou_fkey"
            columns: ["usuario_autorizou"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      movimento_entrada_documento: {
        Row: {
          created_at: string | null
          created_by: string | null
          documento_entrada_id: string
          id: string
          movimento_entrada_id: string
          tenant_id: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          documento_entrada_id: string
          id?: string
          movimento_entrada_id: string
          tenant_id: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          documento_entrada_id?: string
          id?: string
          movimento_entrada_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_movimento_entrada_documento_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_documento_entrada_id_fkey"
            columns: ["documento_entrada_id"]
            isOneToOne: false
            referencedRelation: "documento_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_documento_entrada_id_fkey"
            columns: ["documento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_docs_vinculados"
            referencedColumns: ["documento_entrada_id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "movimento_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "v_recebimento_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_info"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      movimento_entrada_item: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          movimento_entrada_id: string
          produto_id: string
          qtd_armazenada: number | null
          qtd_conferida: number
          qtd_esperada: number
          qtd_ocorrencia: number | null
          status_item_movimento: Database["public"]["Enums"]["enum_status_item_movimento"]
          tenant_id: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          movimento_entrada_id: string
          produto_id: string
          qtd_armazenada?: number | null
          qtd_conferida?: number
          qtd_esperada: number
          qtd_ocorrencia?: number | null
          status_item_movimento?: Database["public"]["Enums"]["enum_status_item_movimento"]
          tenant_id: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          movimento_entrada_id?: string
          produto_id?: string
          qtd_armazenada?: number | null
          qtd_conferida?: number
          qtd_esperada?: number
          qtd_ocorrencia?: number | null
          status_item_movimento?: Database["public"]["Enums"]["enum_status_item_movimento"]
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_movimento_entrada_item_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "movimento_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "v_recebimento_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_info"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      movimento_saida: {
        Row: {
          box_id: string | null
          chave_agrupamento: string
          created_at: string | null
          created_by: string | null
          data_emissao: string
          destino_carga: string | null
          empresa_id: string
          finalizado_em: string | null
          id: string
          m3: number | null
          motorista: string | null
          numero_onda: number
          observacao: string | null
          peso_total: number | null
          prioridade: Database["public"]["Enums"]["enum_prioridade_onda"]
          rota_id: string | null
          status: Database["public"]["Enums"]["enum_status_onda_carregamento"]
          tenant_id: string
          tipo_saida: string | null
          total_pedidos: number | null
          total_volume: number | null
          veiculo_id: string | null
        }
        Insert: {
          box_id?: string | null
          chave_agrupamento: string
          created_at?: string | null
          created_by?: string | null
          data_emissao: string
          destino_carga?: string | null
          empresa_id: string
          finalizado_em?: string | null
          id?: string
          m3?: number | null
          motorista?: string | null
          numero_onda?: number
          observacao?: string | null
          peso_total?: number | null
          prioridade: Database["public"]["Enums"]["enum_prioridade_onda"]
          rota_id?: string | null
          status: Database["public"]["Enums"]["enum_status_onda_carregamento"]
          tenant_id: string
          tipo_saida?: string | null
          total_pedidos?: number | null
          total_volume?: number | null
          veiculo_id?: string | null
        }
        Update: {
          box_id?: string | null
          chave_agrupamento?: string
          created_at?: string | null
          created_by?: string | null
          data_emissao?: string
          destino_carga?: string | null
          empresa_id?: string
          finalizado_em?: string | null
          id?: string
          m3?: number | null
          motorista?: string | null
          numero_onda?: number
          observacao?: string | null
          peso_total?: number | null
          prioridade?: Database["public"]["Enums"]["enum_prioridade_onda"]
          rota_id?: string | null
          status?: Database["public"]["Enums"]["enum_status_onda_carregamento"]
          tenant_id?: string
          tipo_saida?: string | null
          total_pedidos?: number | null
          total_volume?: number | null
          veiculo_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_movimento_saida_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_box"
            columns: ["box_id"]
            isOneToOne: false
            referencedRelation: "box"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_empresa"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_rota"
            columns: ["rota_id"]
            isOneToOne: false
            referencedRelation: "rotas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_veiculo"
            columns: ["veiculo_id"]
            isOneToOne: false
            referencedRelation: "veiculos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_tipo_saida_fkey"
            columns: ["tipo_saida"]
            isOneToOne: false
            referencedRelation: "tipo_saida"
            referencedColumns: ["id"]
          },
        ]
      }
      movimento_saida_documento: {
        Row: {
          created_at: string | null
          created_by: string | null
          documento_saida_id: string
          id: string
          movimento_saida_id: string
          ordem: number
          tenant_id: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          documento_saida_id: string
          id?: string
          movimento_saida_id: string
          ordem: number
          tenant_id: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          documento_saida_id?: string
          id?: string
          movimento_saida_id?: string
          ordem?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_movimento_saida_documento_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_doc_doc"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "documento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_doc_doc"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_documento_saida_nf_vigente"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "fk_onda_doc_doc"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_docs_vinculados"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "fk_onda_doc_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_doc_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_doc_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_doc_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "fk_onda_doc_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "fk_onda_doc_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_doc_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_documento_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_documento_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_documento_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_documento_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_saida_documento_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
        ]
      }
      movimento_saida_item: {
        Row: {
          autorizado_em: string | null
          corte_autorizacao_id: string | null
          created_at: string | null
          created_by: string | null
          id: string
          motivo_ocorrencia: string | null
          movimento_saida_id: string
          produto_id: string
          qtd_conferida: number
          qtd_esperada: number
          qtd_separada: number | null
          qtde_cortada: number | null
          status: Database["public"]["Enums"]["enum_status_item_onda"] | null
          tenant_id: string
          usuario_autorizou: string | null
          usuario_solicitou_corte: string | null
          valor_total: number
          valor_unit: number
        }
        Insert: {
          autorizado_em?: string | null
          corte_autorizacao_id?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          motivo_ocorrencia?: string | null
          movimento_saida_id: string
          produto_id: string
          qtd_conferida?: number
          qtd_esperada: number
          qtd_separada?: number | null
          qtde_cortada?: number | null
          status?: Database["public"]["Enums"]["enum_status_item_onda"] | null
          tenant_id: string
          usuario_autorizou?: string | null
          usuario_solicitou_corte?: string | null
          valor_total: number
          valor_unit: number
        }
        Update: {
          autorizado_em?: string | null
          corte_autorizacao_id?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          motivo_ocorrencia?: string | null
          movimento_saida_id?: string
          produto_id?: string
          qtd_conferida?: number
          qtd_esperada?: number
          qtd_separada?: number | null
          qtde_cortada?: number | null
          status?: Database["public"]["Enums"]["enum_status_item_onda"] | null
          tenant_id?: string
          usuario_autorizou?: string | null
          usuario_solicitou_corte?: string | null
          valor_total?: number
          valor_unit?: number
        }
        Relationships: [
          {
            foreignKeyName: "fk_movimento_saida_item_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "fk_onda_item_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "fk_onda_item_prod"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_prod"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_item_corte_autorizacao_id_fkey"
            columns: ["corte_autorizacao_id"]
            isOneToOne: false
            referencedRelation: "separacao_corte_autorizacao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_item_motivo_ocorrencia_fkey"
            columns: ["motivo_ocorrencia"]
            isOneToOne: false
            referencedRelation: "motivo_ocorrencia"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_item_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_item_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_item_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_item_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_saida_item_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_saida_item_usuario_autorizou_fkey"
            columns: ["usuario_autorizou"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_item_usuario_solicitou_corte_fkey"
            columns: ["usuario_solicitou_corte"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      notificacao_painel: {
        Row: {
          cor: string | null
          criado_em: string | null
          descricao: string | null
          empresa_id: string | null
          icone: string | null
          id: string
          lida: boolean | null
          lida_em: string | null
          referencia_id: string | null
          referencia_rota: string | null
          tenant_id: string
          tipo: string
          titulo: string
          usuario_id: string | null
        }
        Insert: {
          cor?: string | null
          criado_em?: string | null
          descricao?: string | null
          empresa_id?: string | null
          icone?: string | null
          id?: string
          lida?: boolean | null
          lida_em?: string | null
          referencia_id?: string | null
          referencia_rota?: string | null
          tenant_id: string
          tipo?: string
          titulo: string
          usuario_id?: string | null
        }
        Update: {
          cor?: string | null
          criado_em?: string | null
          descricao?: string | null
          empresa_id?: string | null
          icone?: string | null
          id?: string
          lida?: boolean | null
          lida_em?: string | null
          referencia_id?: string | null
          referencia_rota?: string | null
          tenant_id?: string
          tipo?: string
          titulo?: string
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_notificacao_painel_empresa"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_notificacao_painel_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_notificacao_painel_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_notificacao_painel_usuario"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      ocorrencia_anexo: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          nome_arquivo: string
          ocorrencia_historico_id: string | null
          ocorrencia_id: string
          origem: string
          storage_path: string
          tamanho_bytes: number
          tenant_id: string
          thumbnail_path: string | null
          tipo_arquivo: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          nome_arquivo: string
          ocorrencia_historico_id?: string | null
          ocorrencia_id: string
          origem?: string
          storage_path: string
          tamanho_bytes?: number
          tenant_id: string
          thumbnail_path?: string | null
          tipo_arquivo: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          nome_arquivo?: string
          ocorrencia_historico_id?: string | null
          ocorrencia_id?: string
          origem?: string
          storage_path?: string
          tamanho_bytes?: number
          tenant_id?: string
          thumbnail_path?: string | null
          tipo_arquivo?: string
        }
        Relationships: [
          {
            foreignKeyName: "ocorrencia_anexo_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_anexo_ocorrencia_historico_id_fkey"
            columns: ["ocorrencia_historico_id"]
            isOneToOne: false
            referencedRelation: "ocorrencia_historico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_anexo_ocorrencia_id_fkey"
            columns: ["ocorrencia_id"]
            isOneToOne: false
            referencedRelation: "ocorrencia_operacional"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_anexo_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_anexo_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      ocorrencia_historico: {
        Row: {
          criado_em: string
          id: string
          observacao: string | null
          ocorrencia_id: string
          status_anterior:
            | Database["public"]["Enums"]["enum_status_ocorrencia"]
            | null
          status_novo: Database["public"]["Enums"]["enum_status_ocorrencia"]
          tenant_id: string
          usuario_id: string | null
        }
        Insert: {
          criado_em?: string
          id?: string
          observacao?: string | null
          ocorrencia_id: string
          status_anterior?:
            | Database["public"]["Enums"]["enum_status_ocorrencia"]
            | null
          status_novo: Database["public"]["Enums"]["enum_status_ocorrencia"]
          tenant_id: string
          usuario_id?: string | null
        }
        Update: {
          criado_em?: string
          id?: string
          observacao?: string | null
          ocorrencia_id?: string
          status_anterior?:
            | Database["public"]["Enums"]["enum_status_ocorrencia"]
            | null
          status_novo?: Database["public"]["Enums"]["enum_status_ocorrencia"]
          tenant_id?: string
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ocorrencia_historico_ocorrencia_id_fkey"
            columns: ["ocorrencia_id"]
            isOneToOne: false
            referencedRelation: "ocorrencia_operacional"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_historico_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_historico_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_historico_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      ocorrencia_operacional: {
        Row: {
          armazem_id: string | null
          autorizado_por: string | null
          categoria:
            | Database["public"]["Enums"]["enum_categoria_ocorrencia"]
            | null
          criado_em: string
          criado_por: string | null
          documento_origem_id: string | null
          empresa_id: string
          endereco_id: string | null
          etapa_ocorrencia: Database["public"]["Enums"]["enum_etapa_ocorrencia"]
          evidencia_url: string | null
          id: string
          lote: string | null
          motivo_ocorrencia_id: string | null
          numero_ocorrencia: number
          observacao: string | null
          prioridade: Database["public"]["Enums"]["enum_prioridade_ocorrencia"]
          produto_id: string | null
          quantidade_divergente: number
          quantidade_esperada: number
          quantidade_real: number
          resolucao: string | null
          resolvido_em: string | null
          resolvido_por: string | null
          status: Database["public"]["Enums"]["enum_status_ocorrencia"]
          tarefa_execucao_id: string | null
          tarefa_id: string | null
          tenant_id: string
          tipo_documento_origem: string | null
          tipo_ocorrencia: Database["public"]["Enums"]["enum_tipo_ocorrencia"]
          updated_at: string
          updated_by: string | null
          usuario_causador_id: string | null
          validade: string | null
        }
        Insert: {
          armazem_id?: string | null
          autorizado_por?: string | null
          categoria?:
            | Database["public"]["Enums"]["enum_categoria_ocorrencia"]
            | null
          criado_em?: string
          criado_por?: string | null
          documento_origem_id?: string | null
          empresa_id: string
          endereco_id?: string | null
          etapa_ocorrencia: Database["public"]["Enums"]["enum_etapa_ocorrencia"]
          evidencia_url?: string | null
          id?: string
          lote?: string | null
          motivo_ocorrencia_id?: string | null
          numero_ocorrencia?: number
          observacao?: string | null
          prioridade?: Database["public"]["Enums"]["enum_prioridade_ocorrencia"]
          produto_id?: string | null
          quantidade_divergente?: number
          quantidade_esperada?: number
          quantidade_real?: number
          resolucao?: string | null
          resolvido_em?: string | null
          resolvido_por?: string | null
          status?: Database["public"]["Enums"]["enum_status_ocorrencia"]
          tarefa_execucao_id?: string | null
          tarefa_id?: string | null
          tenant_id: string
          tipo_documento_origem?: string | null
          tipo_ocorrencia: Database["public"]["Enums"]["enum_tipo_ocorrencia"]
          updated_at?: string
          updated_by?: string | null
          usuario_causador_id?: string | null
          validade?: string | null
        }
        Update: {
          armazem_id?: string | null
          autorizado_por?: string | null
          categoria?:
            | Database["public"]["Enums"]["enum_categoria_ocorrencia"]
            | null
          criado_em?: string
          criado_por?: string | null
          documento_origem_id?: string | null
          empresa_id?: string
          endereco_id?: string | null
          etapa_ocorrencia?: Database["public"]["Enums"]["enum_etapa_ocorrencia"]
          evidencia_url?: string | null
          id?: string
          lote?: string | null
          motivo_ocorrencia_id?: string | null
          numero_ocorrencia?: number
          observacao?: string | null
          prioridade?: Database["public"]["Enums"]["enum_prioridade_ocorrencia"]
          produto_id?: string | null
          quantidade_divergente?: number
          quantidade_esperada?: number
          quantidade_real?: number
          resolucao?: string | null
          resolvido_em?: string | null
          resolvido_por?: string | null
          status?: Database["public"]["Enums"]["enum_status_ocorrencia"]
          tarefa_execucao_id?: string | null
          tarefa_id?: string | null
          tenant_id?: string
          tipo_documento_origem?: string | null
          tipo_ocorrencia?: Database["public"]["Enums"]["enum_tipo_ocorrencia"]
          updated_at?: string
          updated_by?: string | null
          usuario_causador_id?: string | null
          validade?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ocorrencia_operacional_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_autorizado_por_fkey"
            columns: ["autorizado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_motivo_ocorrencia_id_fkey"
            columns: ["motivo_ocorrencia_id"]
            isOneToOne: false
            referencedRelation: "motivo_ocorrencia"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_resolvido_por_fkey"
            columns: ["resolvido_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "tarefa_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_inventario_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_lms_timeline_operador"
            referencedColumns: ["execucao_id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "inventario_item_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_operacional_usuario_causador_id_fkey"
            columns: ["usuario_causador_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      ocorrencia_sla_config: {
        Row: {
          armazem_id: string | null
          ativo: boolean
          created_at: string
          created_by: string | null
          id: string
          notificar_percentual: number
          prioridade: Database["public"]["Enums"]["enum_prioridade_ocorrencia"]
          sla_horas: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          armazem_id?: string | null
          ativo?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          notificar_percentual?: number
          prioridade: Database["public"]["Enums"]["enum_prioridade_ocorrencia"]
          sla_horas: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          armazem_id?: string | null
          ativo?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          notificar_percentual?: number
          prioridade?: Database["public"]["Enums"]["enum_prioridade_ocorrencia"]
          sla_horas?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ocorrencia_sla_config_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_sla_config_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_sla_config_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_sla_config_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ocorrencia_sla_config_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      ordem_expedicao: {
        Row: {
          armazem_id: string | null
          created_at: string
          created_by: string | null
          empresa_id: string | null
          id: string
          ordem: string | null
          rua: number | null
          sequencia: number | null
          tenant_id: string | null
        }
        Insert: {
          armazem_id?: string | null
          created_at?: string
          created_by?: string | null
          empresa_id?: string | null
          id?: string
          ordem?: string | null
          rua?: number | null
          sequencia?: number | null
          tenant_id?: string | null
        }
        Update: {
          armazem_id?: string | null
          created_at?: string
          created_by?: string | null
          empresa_id?: string | null
          id?: string
          ordem?: string | null
          rua?: number | null
          sequencia?: number | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_ordem_expedicao_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordem_expedicao_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordem_expedixao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordem_expedixao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ordem_expedixao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      parceiro: {
        Row: {
          ativo: boolean
          bairro: string
          cep: string | null
          cidade: string
          cnpj: string
          codigo_erp: string | null
          codigo_erp_omie: string | null
          contato: string | null
          created_at: string | null
          created_by: string | null
          dias_shelf: number | null
          eh_cliente: boolean
          eh_fornecedor: boolean
          eh_transportador: boolean
          email: string | null
          empresa_id: string
          endereco: string
          estado: string
          id: string
          inscricao_estadual: string | null
          nome_fantasia: string | null
          razaosocial: string
          rota_id: string | null
          telefone: string | null
          tenant_id: string
          tipo_parceiro: Database["public"]["Enums"]["enum_tipo_parceiro"]
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          bairro: string
          cep?: string | null
          cidade: string
          cnpj: string
          codigo_erp?: string | null
          codigo_erp_omie?: string | null
          contato?: string | null
          created_at?: string | null
          created_by?: string | null
          dias_shelf?: number | null
          eh_cliente?: boolean
          eh_fornecedor?: boolean
          eh_transportador?: boolean
          email?: string | null
          empresa_id: string
          endereco: string
          estado: string
          id?: string
          inscricao_estadual?: string | null
          nome_fantasia?: string | null
          razaosocial: string
          rota_id?: string | null
          telefone?: string | null
          tenant_id: string
          tipo_parceiro: Database["public"]["Enums"]["enum_tipo_parceiro"]
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          bairro?: string
          cep?: string | null
          cidade?: string
          cnpj?: string
          codigo_erp?: string | null
          codigo_erp_omie?: string | null
          contato?: string | null
          created_at?: string | null
          created_by?: string | null
          dias_shelf?: number | null
          eh_cliente?: boolean
          eh_fornecedor?: boolean
          eh_transportador?: boolean
          email?: string | null
          empresa_id?: string
          endereco?: string
          estado?: string
          id?: string
          inscricao_estadual?: string | null
          nome_fantasia?: string | null
          razaosocial?: string
          rota_id?: string | null
          telefone?: string | null
          tenant_id?: string
          tipo_parceiro?: Database["public"]["Enums"]["enum_tipo_parceiro"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_parceiro_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parceiro_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parceiro_rota_id_fkey"
            columns: ["rota_id"]
            isOneToOne: false
            referencedRelation: "rotas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parceiro_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parceiro_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      parceiro_codigo_erp: {
        Row: {
          ativo: boolean
          atualizado_em: string
          codigo_erp: string
          criado_em: string
          empresa_id: string
          id: string
          origem: string
          parceiro_id: string
          tenant_id: string
          tipo_parceiro:
            | Database["public"]["Enums"]["enum_tipo_parceiro"]
            | null
        }
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          codigo_erp: string
          criado_em?: string
          empresa_id: string
          id?: string
          origem?: string
          parceiro_id: string
          tenant_id: string
          tipo_parceiro?:
            | Database["public"]["Enums"]["enum_tipo_parceiro"]
            | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          codigo_erp?: string
          criado_em?: string
          empresa_id?: string
          id?: string
          origem?: string
          parceiro_id?: string
          tenant_id?: string
          tipo_parceiro?:
            | Database["public"]["Enums"]["enum_tipo_parceiro"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "parceiro_codigo_erp_parceiro_id_fkey"
            columns: ["parceiro_id"]
            isOneToOne: false
            referencedRelation: "parceiro"
            referencedColumns: ["id"]
          },
        ]
      }
      perfil: {
        Row: {
          ativo: boolean
          created_at: string | null
          created_by: string | null
          descricao: string | null
          id: string
          nome: string
          sistema: boolean
          tenant_id: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao?: string | null
          id?: string
          nome: string
          sistema?: boolean
          tenant_id: string
        }
        Update: {
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao?: string | null
          id?: string
          nome?: string
          sistema?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_perfil_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "perfil_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "perfil_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      perfil_permissao: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          perfil_id: string
          permissao_id: string
          tenant_id: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          perfil_id: string
          permissao_id: string
          tenant_id: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          perfil_id?: string
          permissao_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_perfil_permissao_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "perfil_permissao_perfil_id_fkey"
            columns: ["perfil_id"]
            isOneToOne: false
            referencedRelation: "perfil"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "perfil_permissao_permissao_id_fkey"
            columns: ["permissao_id"]
            isOneToOne: false
            referencedRelation: "permissao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "perfil_permissao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "perfil_permissao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      permissao: {
        Row: {
          acao: Database["public"]["Enums"]["enum_acao_permissao"]
          created_at: string | null
          created_by: string | null
          descricao: string | null
          id: string
          modulo_id: string
          tenant_id: string | null
        }
        Insert: {
          acao: Database["public"]["Enums"]["enum_acao_permissao"]
          created_at?: string | null
          created_by?: string | null
          descricao?: string | null
          id?: string
          modulo_id: string
          tenant_id?: string | null
        }
        Update: {
          acao?: Database["public"]["Enums"]["enum_acao_permissao"]
          created_at?: string | null
          created_by?: string | null
          descricao?: string | null
          id?: string
          modulo_id?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_permissao_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "permissao_modulo_id_fkey"
            columns: ["modulo_id"]
            isOneToOne: false
            referencedRelation: "modulo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "permissao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "permissao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      picking_produto: {
        Row: {
          armazem_id: string
          ativo: boolean
          created_at: string | null
          created_by: string | null
          empresa_id: string
          endereco_id: string
          est_maximo: number
          est_minimo: number
          id: string
          produto_id: string
          tenant_id: string
          tipo_picking: Database["public"]["Enums"]["enum_tipo_picking"]
        }
        Insert: {
          armazem_id: string
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          empresa_id: string
          endereco_id: string
          est_maximo: number
          est_minimo: number
          id?: string
          produto_id: string
          tenant_id: string
          tipo_picking: Database["public"]["Enums"]["enum_tipo_picking"]
        }
        Update: {
          armazem_id?: string
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          empresa_id?: string
          endereco_id?: string
          est_maximo?: number
          est_minimo?: number
          id?: string
          produto_id?: string
          tenant_id?: string
          tipo_picking?: Database["public"]["Enums"]["enum_tipo_picking"]
        }
        Relationships: [
          {
            foreignKeyName: "fk_picking_produto_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "picking_produto_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "picking_produto_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "picking_produto_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "picking_produto_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "picking_produto_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "picking_produto_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "picking_produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "picking_produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_support_user: {
        Row: {
          ativo: boolean
          auth_user_id: string
          created_at: string
          email: string
          id: string
          nome: string
        }
        Insert: {
          ativo?: boolean
          auth_user_id: string
          created_at?: string
          email: string
          id?: string
          nome: string
        }
        Update: {
          ativo?: boolean
          auth_user_id?: string
          created_at?: string
          email?: string
          id?: string
          nome?: string
        }
        Relationships: []
      }
      print_agent: {
        Row: {
          armazem_id: string
          ativado_em: string | null
          ativado_hostname: string | null
          ativado_ip: string | null
          ativo: boolean
          auth_user_id: string | null
          chave_api: string
          chave_api_ativada: boolean
          chave_api_expira_em: string | null
          created_at: string
          created_by: string | null
          hostname: string | null
          id: string
          intervalo_polling_ms: number
          ip_local: string | null
          nome: string
          sistema_operacional: string | null
          status: string
          tenant_id: string
          ultimo_heartbeat: string | null
          updated_at: string
          versao: string | null
        }
        Insert: {
          armazem_id: string
          ativado_em?: string | null
          ativado_hostname?: string | null
          ativado_ip?: string | null
          ativo?: boolean
          auth_user_id?: string | null
          chave_api?: string
          chave_api_ativada?: boolean
          chave_api_expira_em?: string | null
          created_at?: string
          created_by?: string | null
          hostname?: string | null
          id?: string
          intervalo_polling_ms?: number
          ip_local?: string | null
          nome: string
          sistema_operacional?: string | null
          status?: string
          tenant_id: string
          ultimo_heartbeat?: string | null
          updated_at?: string
          versao?: string | null
        }
        Update: {
          armazem_id?: string
          ativado_em?: string | null
          ativado_hostname?: string | null
          ativado_ip?: string | null
          ativo?: boolean
          auth_user_id?: string | null
          chave_api?: string
          chave_api_ativada?: boolean
          chave_api_expira_em?: string | null
          created_at?: string
          created_by?: string | null
          hostname?: string | null
          id?: string
          intervalo_polling_ms?: number
          ip_local?: string | null
          nome?: string
          sistema_operacional?: string | null
          status?: string
          tenant_id?: string
          ultimo_heartbeat?: string | null
          updated_at?: string
          versao?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "print_agent_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "print_agent_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "print_agent_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "print_agent_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      produto: {
        Row: {
          ativo: boolean
          camada: number | null
          codigo_erp: string | null
          created_at: string | null
          created_by: string | null
          curva_acesso: Database["public"]["Enums"]["enum_curva"] | null
          curva_venda: Database["public"]["Enums"]["enum_curva"] | null
          descricao: string
          dias_shelf: number | null
          empresa_id: string
          fator_caixa: number | null
          foto: string | null
          grupo_id: string | null
          id: string
          lastro: number | null
          marca: string | null
          parceiro_id: string
          peso_bruto: number | null
          peso_liquido: number | null
          peso_variavel: boolean
          preco_custo: number | null
          referencia: string
          shelf_devolucao: number | null
          shelf_entrada: number | null
          sku: string
          subgrupo_id: string | null
          tenant_id: string
          tipo_controle: Database["public"]["Enums"]["enum_tipo_controle"]
          tipo_separacao: Database["public"]["Enums"]["enum_tipo_separacao"]
          tolerancia: number | null
          updated_at: string
          updated_by: string | null
          url_imagem: string | null
          usa_picking: boolean
          varios_pickings: boolean
        }
        Insert: {
          ativo?: boolean
          camada?: number | null
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          curva_acesso?: Database["public"]["Enums"]["enum_curva"] | null
          curva_venda?: Database["public"]["Enums"]["enum_curva"] | null
          descricao: string
          dias_shelf?: number | null
          empresa_id: string
          fator_caixa?: number | null
          foto?: string | null
          grupo_id?: string | null
          id?: string
          lastro?: number | null
          marca?: string | null
          parceiro_id: string
          peso_bruto?: number | null
          peso_liquido?: number | null
          peso_variavel?: boolean
          preco_custo?: number | null
          referencia: string
          shelf_devolucao?: number | null
          shelf_entrada?: number | null
          sku: string
          subgrupo_id?: string | null
          tenant_id: string
          tipo_controle: Database["public"]["Enums"]["enum_tipo_controle"]
          tipo_separacao: Database["public"]["Enums"]["enum_tipo_separacao"]
          tolerancia?: number | null
          updated_at?: string
          updated_by?: string | null
          url_imagem?: string | null
          usa_picking?: boolean
          varios_pickings?: boolean
        }
        Update: {
          ativo?: boolean
          camada?: number | null
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          curva_acesso?: Database["public"]["Enums"]["enum_curva"] | null
          curva_venda?: Database["public"]["Enums"]["enum_curva"] | null
          descricao?: string
          dias_shelf?: number | null
          empresa_id?: string
          fator_caixa?: number | null
          foto?: string | null
          grupo_id?: string | null
          id?: string
          lastro?: number | null
          marca?: string | null
          parceiro_id?: string
          peso_bruto?: number | null
          peso_liquido?: number | null
          peso_variavel?: boolean
          preco_custo?: number | null
          referencia?: string
          shelf_devolucao?: number | null
          shelf_entrada?: number | null
          sku?: string
          subgrupo_id?: string | null
          tenant_id?: string
          tipo_controle?: Database["public"]["Enums"]["enum_tipo_controle"]
          tipo_separacao?: Database["public"]["Enums"]["enum_tipo_separacao"]
          tolerancia?: number | null
          updated_at?: string
          updated_by?: string | null
          url_imagem?: string | null
          usa_picking?: boolean
          varios_pickings?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "fk_produto_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "grupo_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_parceiro_id_fkey"
            columns: ["parceiro_id"]
            isOneToOne: false
            referencedRelation: "parceiro"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_subgrupo_id_fkey"
            columns: ["subgrupo_id"]
            isOneToOne: false
            referencedRelation: "subgrupo_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      produto_embalagem: {
        Row: {
          altura: number | null
          ativo: boolean
          codigo_erp: string | null
          comprimento: number | null
          created_at: string | null
          created_by: string | null
          ean: string
          embalagem: string
          empresa_id: string
          fator: number
          id: string
          largura: number | null
          m3: number | null
          peso_bruto: number | null
          peso_liquido: number | null
          produto_id: string
          tenant_id: string
        }
        Insert: {
          altura?: number | null
          ativo?: boolean
          codigo_erp?: string | null
          comprimento?: number | null
          created_at?: string | null
          created_by?: string | null
          ean: string
          embalagem: string
          empresa_id: string
          fator: number
          id?: string
          largura?: number | null
          m3?: number | null
          peso_bruto?: number | null
          peso_liquido?: number | null
          produto_id: string
          tenant_id: string
        }
        Update: {
          altura?: number | null
          ativo?: boolean
          codigo_erp?: string | null
          comprimento?: number | null
          created_at?: string | null
          created_by?: string | null
          ean?: string
          embalagem?: string
          empresa_id?: string
          fator?: number
          id?: string
          largura?: number | null
          m3?: number | null
          peso_bruto?: number | null
          peso_liquido?: number | null
          produto_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_produto_embalagem_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_embalagem_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_embalagem_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_embalagem_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_embalagem_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_embalagem_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      regra_armazenagem: {
        Row: {
          armazem_id: string
          ativo: boolean
          created_at: string
          created_by: string | null
          empresa_id: string
          id: string
          permite_mistura_lote: boolean
          permite_mistura_sku: boolean
          permite_mistura_validade: boolean
          priorizar_consolidacao: boolean
          tenant_id: string
          tolerancia_validade_dias: number
          updated_at: string
          updated_by: string | null
          usar_cruzamento_curvas: boolean
        }
        Insert: {
          armazem_id: string
          ativo?: boolean
          created_at?: string
          created_by?: string | null
          empresa_id: string
          id?: string
          permite_mistura_lote?: boolean
          permite_mistura_sku?: boolean
          permite_mistura_validade?: boolean
          priorizar_consolidacao?: boolean
          tenant_id: string
          tolerancia_validade_dias?: number
          updated_at?: string
          updated_by?: string | null
          usar_cruzamento_curvas?: boolean
        }
        Update: {
          armazem_id?: string
          ativo?: boolean
          created_at?: string
          created_by?: string | null
          empresa_id?: string
          id?: string
          permite_mistura_lote?: boolean
          permite_mistura_sku?: boolean
          permite_mistura_validade?: boolean
          priorizar_consolidacao?: boolean
          tenant_id?: string
          tolerancia_validade_dias?: number
          updated_at?: string
          updated_by?: string | null
          usar_cruzamento_curvas?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "regra_armazenagem_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "regra_armazenagem_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "regra_armazenagem_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "regra_armazenagem_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "regra_armazenagem_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "regra_armazenagem_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      rotas: {
        Row: {
          armazem_id: string
          ativo: boolean
          codigo_erp: string | null
          created_at: string | null
          created_by: string | null
          descricao: string
          empresa_id: string | null
          id: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          armazem_id: string
          ativo?: boolean
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          descricao: string
          empresa_id?: string | null
          id?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          armazem_id?: string
          ativo?: boolean
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          empresa_id?: string | null
          id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_rotas_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rotas_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rotas_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rotas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rotas_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      separacao_corte_autorizacao: {
        Row: {
          armazem_id: string | null
          autorizador_usuario_id: string
          created_at: string
          created_by: string | null
          dispositivo: string | null
          empresa_id: string | null
          expira_em: string | null
          id: string
          ip_origem: string | null
          metodo: Database["public"]["Enums"]["enum_metodo_autorizacao_corte"]
          motivo_ocorrencia_id: string
          movimento_saida_id: string | null
          movimento_saida_item_id: string | null
          observacao: string | null
          ocorrencia_id: string | null
          origem: Database["public"]["Enums"]["enum_origem_corte"]
          produto_id: string | null
          quantidade_autorizada: number
          solicitante_usuario_id: string
          status: Database["public"]["Enums"]["enum_status_autorizacao_corte"]
          tarefa_id: string | null
          tenant_id: string
          token_hash: string | null
          updated_at: string
          updated_by: string | null
          utilizada_em: string | null
        }
        Insert: {
          armazem_id?: string | null
          autorizador_usuario_id: string
          created_at?: string
          created_by?: string | null
          dispositivo?: string | null
          empresa_id?: string | null
          expira_em?: string | null
          id?: string
          ip_origem?: string | null
          metodo: Database["public"]["Enums"]["enum_metodo_autorizacao_corte"]
          motivo_ocorrencia_id: string
          movimento_saida_id?: string | null
          movimento_saida_item_id?: string | null
          observacao?: string | null
          ocorrencia_id?: string | null
          origem: Database["public"]["Enums"]["enum_origem_corte"]
          produto_id?: string | null
          quantidade_autorizada: number
          solicitante_usuario_id: string
          status?: Database["public"]["Enums"]["enum_status_autorizacao_corte"]
          tarefa_id?: string | null
          tenant_id: string
          token_hash?: string | null
          updated_at?: string
          updated_by?: string | null
          utilizada_em?: string | null
        }
        Update: {
          armazem_id?: string | null
          autorizador_usuario_id?: string
          created_at?: string
          created_by?: string | null
          dispositivo?: string | null
          empresa_id?: string | null
          expira_em?: string | null
          id?: string
          ip_origem?: string | null
          metodo?: Database["public"]["Enums"]["enum_metodo_autorizacao_corte"]
          motivo_ocorrencia_id?: string
          movimento_saida_id?: string | null
          movimento_saida_item_id?: string | null
          observacao?: string | null
          ocorrencia_id?: string | null
          origem?: Database["public"]["Enums"]["enum_origem_corte"]
          produto_id?: string | null
          quantidade_autorizada?: number
          solicitante_usuario_id?: string
          status?: Database["public"]["Enums"]["enum_status_autorizacao_corte"]
          tarefa_id?: string | null
          tenant_id?: string
          token_hash?: string | null
          updated_at?: string
          updated_by?: string | null
          utilizada_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "separacao_corte_autorizacao_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_autorizador_usuario_id_fkey"
            columns: ["autorizador_usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_motivo_ocorrencia_id_fkey"
            columns: ["motivo_ocorrencia_id"]
            isOneToOne: false
            referencedRelation: "motivo_ocorrencia"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_movimento_saida_item_id_fkey"
            columns: ["movimento_saida_item_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida_item"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_movimento_saida_item_id_fkey"
            columns: ["movimento_saida_item_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_item_id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_ocorrencia_id_fkey"
            columns: ["ocorrencia_id"]
            isOneToOne: false
            referencedRelation: "ocorrencia_operacional"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_solicitante_usuario_id_fkey"
            columns: ["solicitante_usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "inventario_item_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_autorizacao_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      separacao_corte_tentativa: {
        Row: {
          autorizador_usuario_id: string | null
          created_at: string
          id: string
          ip_origem: string | null
          login_informado: string | null
          motivo_falha: string | null
          solicitante_usuario_id: string
          sucesso: boolean
          tarefa_id: string | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          autorizador_usuario_id?: string | null
          created_at?: string
          id?: string
          ip_origem?: string | null
          login_informado?: string | null
          motivo_falha?: string | null
          solicitante_usuario_id: string
          sucesso: boolean
          tarefa_id?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          autorizador_usuario_id?: string | null
          created_at?: string
          id?: string
          ip_origem?: string | null
          login_informado?: string | null
          motivo_falha?: string | null
          solicitante_usuario_id?: string
          sucesso?: boolean
          tarefa_id?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "separacao_corte_tentativa_autorizador_usuario_id_fkey"
            columns: ["autorizador_usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_tentativa_solicitante_usuario_id_fkey"
            columns: ["solicitante_usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_tentativa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "inventario_item_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_tentativa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_tentativa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "separacao_corte_tentativa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "separacao_corte_tentativa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "separacao_corte_tentativa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      sequencia: {
        Row: {
          created_at: string
          created_by: string | null
          endereco: number | null
          hu: number | null
          id: number
          tenant_id: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          endereco?: number | null
          hu?: number | null
          id?: number
          tenant_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          endereco?: number | null
          hu?: number | null
          id?: number
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_sequencia_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequencia_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequencia_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequencia_tenant_id_fkey1"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sequencia_tenant_id_fkey1"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      setor: {
        Row: {
          armazem_id: string
          ativo: boolean
          created_at: string | null
          created_by: string | null
          descricao: string
          id: string
          tenant_id: string
          tipo: Database["public"]["Enums"]["enum_tipo_setor"] | null
        }
        Insert: {
          armazem_id: string
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao: string
          id?: string
          tenant_id: string
          tipo?: Database["public"]["Enums"]["enum_tipo_setor"] | null
        }
        Update: {
          armazem_id?: string
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          id?: string
          tenant_id?: string
          tipo?: Database["public"]["Enums"]["enum_tipo_setor"] | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_setor_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setor_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setor_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setor_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      subgrupo_produto: {
        Row: {
          ativo: boolean
          codigo_erp: string | null
          created_at: string | null
          created_by: string | null
          descricao: string
          empresa_id: string
          grupo_id: string
          id: string
          tenant_id: string
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          descricao: string
          empresa_id: string
          grupo_id: string
          id?: string
          tenant_id: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          empresa_id?: string
          grupo_id?: string
          id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_subgrupo_produto_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subgrupo_produto_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subgrupo_produto_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "grupo_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subgrupo_produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subgrupo_produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      support_chamado: {
        Row: {
          atendido_em: string | null
          atendido_por: string | null
          criado_em: string
          criado_por: string | null
          descricao: string | null
          id: string
          prioridade: string
          resposta: string | null
          status: string
          tenant_id: string
          titulo: string
        }
        Insert: {
          atendido_em?: string | null
          atendido_por?: string | null
          criado_em?: string
          criado_por?: string | null
          descricao?: string | null
          id?: string
          prioridade?: string
          resposta?: string | null
          status?: string
          tenant_id: string
          titulo: string
        }
        Update: {
          atendido_em?: string | null
          atendido_por?: string | null
          criado_em?: string
          criado_por?: string | null
          descricao?: string | null
          id?: string
          prioridade?: string
          resposta?: string | null
          status?: string
          tenant_id?: string
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_support_chamado_criado_por"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_chamado_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_chamado_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      tarefa: {
        Row: {
          armazem_id: string | null
          auto_separacao: boolean
          cancelado_em: string | null
          cancelado_origem: string | null
          cancelado_por: string | null
          cancelamento_documento_id: string | null
          concluido_em: string | null
          contagem_inventario: number | null
          corte_autorizacao_id: string | null
          criado_em: string
          criado_por: string | null
          empresa_id: string
          id: string
          id_documento_origem: string | null
          id_local_destino: string | null
          id_local_origem: string | null
          motivo_ocorrencia: string | null
          motivo_pendencia: string | null
          ordem_tarefa: number | null
          percentual_execucao: number | null
          prioridade_tarefa:
            | Database["public"]["Enums"]["enum_prioridade_onda"]
            | null
          produto_id: string | null
          quantidade_cortada: number | null
          quantidade_executada: number
          quantidade_executada2: number | null
          quantidade_executada3: number | null
          quantidade_executada4: number | null
          quantidade_requerida: number | null
          remocao_documento_id: string | null
          sem_saldo_na_liberacao: boolean
          status: Database["public"]["Enums"]["enum_status_tarefa"]
          tenant_id: string
          tipo_documento_origem: string | null
          tipo_tarefa_id: string
          usuario_cortou: string | null
        }
        Insert: {
          armazem_id?: string | null
          auto_separacao?: boolean
          cancelado_em?: string | null
          cancelado_origem?: string | null
          cancelado_por?: string | null
          cancelamento_documento_id?: string | null
          concluido_em?: string | null
          contagem_inventario?: number | null
          corte_autorizacao_id?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id: string
          id?: string
          id_documento_origem?: string | null
          id_local_destino?: string | null
          id_local_origem?: string | null
          motivo_ocorrencia?: string | null
          motivo_pendencia?: string | null
          ordem_tarefa?: number | null
          percentual_execucao?: number | null
          prioridade_tarefa?:
            | Database["public"]["Enums"]["enum_prioridade_onda"]
            | null
          produto_id?: string | null
          quantidade_cortada?: number | null
          quantidade_executada?: number
          quantidade_executada2?: number | null
          quantidade_executada3?: number | null
          quantidade_executada4?: number | null
          quantidade_requerida?: number | null
          remocao_documento_id?: string | null
          sem_saldo_na_liberacao?: boolean
          status?: Database["public"]["Enums"]["enum_status_tarefa"]
          tenant_id: string
          tipo_documento_origem?: string | null
          tipo_tarefa_id: string
          usuario_cortou?: string | null
        }
        Update: {
          armazem_id?: string | null
          auto_separacao?: boolean
          cancelado_em?: string | null
          cancelado_origem?: string | null
          cancelado_por?: string | null
          cancelamento_documento_id?: string | null
          concluido_em?: string | null
          contagem_inventario?: number | null
          corte_autorizacao_id?: string | null
          criado_em?: string
          criado_por?: string | null
          empresa_id?: string
          id?: string
          id_documento_origem?: string | null
          id_local_destino?: string | null
          id_local_origem?: string | null
          motivo_ocorrencia?: string | null
          motivo_pendencia?: string | null
          ordem_tarefa?: number | null
          percentual_execucao?: number | null
          prioridade_tarefa?:
            | Database["public"]["Enums"]["enum_prioridade_onda"]
            | null
          produto_id?: string | null
          quantidade_cortada?: number | null
          quantidade_executada?: number
          quantidade_executada2?: number | null
          quantidade_executada3?: number | null
          quantidade_executada4?: number | null
          quantidade_requerida?: number | null
          remocao_documento_id?: string | null
          sem_saldo_na_liberacao?: boolean
          status?: Database["public"]["Enums"]["enum_status_tarefa"]
          tenant_id?: string
          tipo_documento_origem?: string | null
          tipo_tarefa_id?: string
          usuario_cortou?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tarefa_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_cancelado_por_fkey"
            columns: ["cancelado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_cancelamento_documento_id_fkey"
            columns: ["cancelamento_documento_id"]
            isOneToOne: false
            referencedRelation: "documento_saida_cancelamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_corte_autorizacao_id_fkey"
            columns: ["corte_autorizacao_id"]
            isOneToOne: false
            referencedRelation: "separacao_corte_autorizacao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_id_local_destino_fkey"
            columns: ["id_local_destino"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_id_local_destino_fkey"
            columns: ["id_local_destino"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_id_local_origem_fkey"
            columns: ["id_local_origem"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_id_local_origem_fkey"
            columns: ["id_local_origem"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_motivo_ocorrencia_fkey"
            columns: ["motivo_ocorrencia"]
            isOneToOne: false
            referencedRelation: "motivo_ocorrencia"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_remocao_documento_id_fkey"
            columns: ["remocao_documento_id"]
            isOneToOne: false
            referencedRelation: "movimento_documento_remocao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_tipo_tarefa_id_fkey"
            columns: ["tipo_tarefa_id"]
            isOneToOne: false
            referencedRelation: "tipo_tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_usuario_cortou_fkey"
            columns: ["usuario_cortou"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      tarefa_armz_cancelamento: {
        Row: {
          alerta_atencao_em: string | null
          alerta_vencido_em: string | null
          armazem_id: string
          ativo: boolean
          created_at: string
          created_by: string | null
          data_fabricacao: string
          data_validade: string
          empresa_id: string
          encerrado_em: string | null
          endereco_id: string
          entrada_em: string
          hu_id: string
          id: string
          lote: string
          motivo_encerramento: string | null
          produto_id: string
          tarefa_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          alerta_atencao_em?: string | null
          alerta_vencido_em?: string | null
          armazem_id: string
          ativo?: boolean
          created_at?: string
          created_by?: string | null
          data_fabricacao?: string
          data_validade?: string
          empresa_id: string
          encerrado_em?: string | null
          endereco_id: string
          entrada_em?: string
          hu_id?: string
          id?: string
          lote?: string
          motivo_encerramento?: string | null
          produto_id: string
          tarefa_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          alerta_atencao_em?: string | null
          alerta_vencido_em?: string | null
          armazem_id?: string
          ativo?: boolean
          created_at?: string
          created_by?: string | null
          data_fabricacao?: string
          data_validade?: string
          empresa_id?: string
          encerrado_em?: string | null
          endereco_id?: string
          entrada_em?: string
          hu_id?: string
          id?: string
          lote?: string
          motivo_encerramento?: string | null
          produto_id?: string
          tarefa_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tarefa_armz_cancelamento_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_endereco_id_fkey"
            columns: ["endereco_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: true
            referencedRelation: "inventario_item_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: true
            referencedRelation: "tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: true
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: true
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_armz_cancelamento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      tarefa_atribuicao: {
        Row: {
          atribuido_em: string
          created_at: string | null
          created_by: string | null
          empresa_id: string
          id: string
          liberado_em: string | null
          liberado_por: string | null
          motivo_liberacao: string | null
          observacao: string | null
          status: string
          tarefa_id: string
          tenant_id: string
          tipo_convocacao:
            | Database["public"]["Enums"]["enum_tipo_convocacao"]
            | null
          usuario_id: string
        }
        Insert: {
          atribuido_em?: string
          created_at?: string | null
          created_by?: string | null
          empresa_id: string
          id?: string
          liberado_em?: string | null
          liberado_por?: string | null
          motivo_liberacao?: string | null
          observacao?: string | null
          status?: string
          tarefa_id: string
          tenant_id: string
          tipo_convocacao?:
            | Database["public"]["Enums"]["enum_tipo_convocacao"]
            | null
          usuario_id: string
        }
        Update: {
          atribuido_em?: string
          created_at?: string | null
          created_by?: string | null
          empresa_id?: string
          id?: string
          liberado_em?: string | null
          liberado_por?: string | null
          motivo_liberacao?: string | null
          observacao?: string | null
          status?: string
          tarefa_id?: string
          tenant_id?: string
          tipo_convocacao?:
            | Database["public"]["Enums"]["enum_tipo_convocacao"]
            | null
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_tarefa_atribuicao_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_tarefa_atribuicao_tarefa"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "inventario_item_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_tarefa_atribuicao_tarefa"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_tarefa_atribuicao_tarefa"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "fk_tarefa_atribuicao_tarefa"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_id"]
          },
        ]
      }
      tarefa_evento_execucao: {
        Row: {
          carga_util: Json | null
          created_at: string | null
          created_by: string | null
          execucao_tarefa_id: string | null
          id: number
          tarefa_id: string | null
          tenant_id: string
          timestamp_evento: string
          tipo_evento: Database["public"]["Enums"]["enum_tipo_evento_execucao"]
        }
        Insert: {
          carga_util?: Json | null
          created_at?: string | null
          created_by?: string | null
          execucao_tarefa_id?: string | null
          id?: number
          tarefa_id?: string | null
          tenant_id: string
          timestamp_evento?: string
          tipo_evento: Database["public"]["Enums"]["enum_tipo_evento_execucao"]
        }
        Update: {
          carga_util?: Json | null
          created_at?: string | null
          created_by?: string | null
          execucao_tarefa_id?: string | null
          id?: number
          tarefa_id?: string | null
          tenant_id?: string
          timestamp_evento?: string
          tipo_evento?: Database["public"]["Enums"]["enum_tipo_evento_execucao"]
        }
        Relationships: [
          {
            foreignKeyName: "evento_execucao_tarefa_execucao_tarefa_id_fkey"
            columns: ["execucao_tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefa_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evento_execucao_tarefa_execucao_tarefa_id_fkey"
            columns: ["execucao_tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_inventario_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evento_execucao_tarefa_execucao_tarefa_id_fkey"
            columns: ["execucao_tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_lms_timeline_operador"
            referencedColumns: ["execucao_id"]
          },
          {
            foreignKeyName: "evento_execucao_tarefa_execucao_tarefa_id_fkey"
            columns: ["execucao_tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "evento_execucao_tarefa_execucao_tarefa_id_fkey"
            columns: ["execucao_tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "evento_execucao_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evento_execucao_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_tarefa_evento_execucao_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_evento_execucao_tarefa_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "inventario_item_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_evento_execucao_tarefa_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_evento_execucao_tarefa_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "tarefa_evento_execucao_tarefa_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_id"]
          },
        ]
      }
      tarefa_execucao: {
        Row: {
          atribuido_em: string
          cancelado_em: string | null
          cancelado_origem: string | null
          cancelado_por: string | null
          concluido_em: string | null
          endereco_destino_id: string | null
          endereco_origem_id: string | null
          fabricacao: string | null
          hu: string | null
          id: string
          iniciado_em: string | null
          lote: string | null
          modo_conferencia: string
          motivo_ocorrencia: string | null
          quantidade_cortada: number | null
          quantidade_executada: number | null
          serie: string | null
          status: Database["public"]["Enums"]["enum_status_execucao_tarefa"]
          tarefa_id: string
          tenant_id: string
          usuario_corte: string | null
          usuario_id: string
          validade: string | null
        }
        Insert: {
          atribuido_em?: string
          cancelado_em?: string | null
          cancelado_origem?: string | null
          cancelado_por?: string | null
          concluido_em?: string | null
          endereco_destino_id?: string | null
          endereco_origem_id?: string | null
          fabricacao?: string | null
          hu?: string | null
          id?: string
          iniciado_em?: string | null
          lote?: string | null
          modo_conferencia?: string
          motivo_ocorrencia?: string | null
          quantidade_cortada?: number | null
          quantidade_executada?: number | null
          serie?: string | null
          status?: Database["public"]["Enums"]["enum_status_execucao_tarefa"]
          tarefa_id: string
          tenant_id: string
          usuario_corte?: string | null
          usuario_id: string
          validade?: string | null
        }
        Update: {
          atribuido_em?: string
          cancelado_em?: string | null
          cancelado_origem?: string | null
          cancelado_por?: string | null
          concluido_em?: string | null
          endereco_destino_id?: string | null
          endereco_origem_id?: string | null
          fabricacao?: string | null
          hu?: string | null
          id?: string
          iniciado_em?: string | null
          lote?: string | null
          modo_conferencia?: string
          motivo_ocorrencia?: string | null
          quantidade_cortada?: number | null
          quantidade_executada?: number | null
          serie?: string | null
          status?: Database["public"]["Enums"]["enum_status_execucao_tarefa"]
          tarefa_id?: string
          tenant_id?: string
          usuario_corte?: string | null
          usuario_id?: string
          validade?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "inventario_item_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_cancelado_por_fkey"
            columns: ["cancelado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_endereco_destino_id_fkey"
            columns: ["endereco_destino_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_endereco_destino_id_fkey"
            columns: ["endereco_destino_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_endereco_origem_id_fkey"
            columns: ["endereco_origem_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_endereco_origem_id_fkey"
            columns: ["endereco_origem_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_hu_fkey"
            columns: ["hu"]
            isOneToOne: false
            referencedRelation: "hu"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_motivo_ocorrencia_fkey"
            columns: ["motivo_ocorrencia"]
            isOneToOne: false
            referencedRelation: "motivo_ocorrencia"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_usuario_corte_fkey"
            columns: ["usuario_corte"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant: {
        Row: {
          ativo: boolean
          created_at: string
          id: string
          nome: string
          slug: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          id?: string
          nome: string
          slug: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          id?: string
          nome?: string
          slug?: string
        }
        Relationships: []
      }
      tipo_box: {
        Row: {
          armazem_id: string | null
          ativo: boolean
          created_at: string | null
          created_by: string | null
          descricao: string
          id: string
          tenant_id: string | null
          tipo: Database["public"]["Enums"]["enum_tipo_box"]
        }
        Insert: {
          armazem_id?: string | null
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao: string
          id?: string
          tenant_id?: string | null
          tipo: Database["public"]["Enums"]["enum_tipo_box"]
        }
        Update: {
          armazem_id?: string | null
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          id?: string
          tenant_id?: string | null
          tipo?: Database["public"]["Enums"]["enum_tipo_box"]
        }
        Relationships: [
          {
            foreignKeyName: "fk_tipo_box_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_box_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_box_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_box_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      tipo_entrada: {
        Row: {
          armazenagem_automatica: boolean
          ativo: boolean
          codigo_erp: string | null
          created_at: string | null
          created_by: string | null
          descricao: string
          devolucao: boolean
          empresa_id: string
          gera_mov_automatico: boolean
          id: string
          interceptador_modo: string
          libera_mov_automatico: boolean
          prioridade: Database["public"]["Enums"]["enum_prioridade_onda"]
          realiza_conferencia: boolean
          retorno_de_saida: boolean
          retorno_tipo_saida_id: string | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          armazenagem_automatica?: boolean
          ativo?: boolean
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          descricao: string
          devolucao?: boolean
          empresa_id: string
          gera_mov_automatico?: boolean
          id?: string
          interceptador_modo?: string
          libera_mov_automatico?: boolean
          prioridade?: Database["public"]["Enums"]["enum_prioridade_onda"]
          realiza_conferencia?: boolean
          retorno_de_saida?: boolean
          retorno_tipo_saida_id?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          armazenagem_automatica?: boolean
          ativo?: boolean
          codigo_erp?: string | null
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          devolucao?: boolean
          empresa_id?: string
          gera_mov_automatico?: boolean
          id?: string
          interceptador_modo?: string
          libera_mov_automatico?: boolean
          prioridade?: Database["public"]["Enums"]["enum_prioridade_onda"]
          realiza_conferencia?: boolean
          retorno_de_saida?: boolean
          retorno_tipo_saida_id?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_tipo_entrada_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_entrada_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_entrada_retorno_tipo_saida_id_fkey"
            columns: ["retorno_tipo_saida_id"]
            isOneToOne: false
            referencedRelation: "tipo_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      tipo_estoque: {
        Row: {
          armazem_id: string | null
          ativo: boolean
          codigo_erp: string
          created_at: string | null
          created_by: string | null
          descricao: string
          empresa_id: string
          id: string
          sigla: string | null
          tenant_id: string
        }
        Insert: {
          armazem_id?: string | null
          ativo?: boolean
          codigo_erp: string
          created_at?: string | null
          created_by?: string | null
          descricao: string
          empresa_id: string
          id?: string
          sigla?: string | null
          tenant_id: string
        }
        Update: {
          armazem_id?: string | null
          ativo?: boolean
          codigo_erp?: string
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          empresa_id?: string
          id?: string
          sigla?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_tipo_estoque_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_estoque_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_estoque_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_estoque_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_estoque_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      tipo_saida: {
        Row: {
          alteracao_modo: string
          ativo: boolean
          cancelamento_conferido: string
          codigo_erp: string | null
          conferencia_cega: boolean
          conferencia_checkout: boolean
          created_at: string | null
          created_by: string | null
          descricao: string
          empresa_id: string
          exibe_parceiro_conferencia: boolean
          exibe_parceiro_separacao: boolean
          exibe_vendedor_conferencia: boolean
          exibe_vendedor_separacao: boolean
          gera_abastecimento_automatico: boolean
          gera_mov_automatico: boolean
          gera_volume_etapa: Database["public"]["Enums"]["enum_momento_geracao_volume"]
          id: string
          libera_mov_automatico: boolean
          libera_sem_saldo_picking: boolean
          marco_retirada: string
          momento_conferencia: string
          prioridade: Database["public"]["Enums"]["enum_prioridade_onda"]
          realiza_conferencia: boolean
          permite_mesmo_operador_sep_conf: boolean
          reserva_conferencia_movimento: boolean
          reserva_separacao_movimento: boolean
          separa_pulmao: boolean
          tenant_id: string
          tipo_entrada_devolucao_id: string | null
          updated_at: string
        }
        Insert: {
          alteracao_modo?: string
          ativo?: boolean
          cancelamento_conferido?: string
          codigo_erp?: string | null
          conferencia_cega?: boolean
          conferencia_checkout?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao: string
          empresa_id: string
          exibe_parceiro_conferencia?: boolean
          exibe_parceiro_separacao?: boolean
          exibe_vendedor_conferencia?: boolean
          exibe_vendedor_separacao?: boolean
          gera_abastecimento_automatico?: boolean
          gera_mov_automatico?: boolean
          gera_volume_etapa?: Database["public"]["Enums"]["enum_momento_geracao_volume"]
          id?: string
          libera_mov_automatico?: boolean
          libera_sem_saldo_picking?: boolean
          marco_retirada?: string
          momento_conferencia?: string
          prioridade?: Database["public"]["Enums"]["enum_prioridade_onda"]
          realiza_conferencia?: boolean
          permite_mesmo_operador_sep_conf?: boolean
          reserva_conferencia_movimento?: boolean
          reserva_separacao_movimento?: boolean
          separa_pulmao?: boolean
          tenant_id: string
          tipo_entrada_devolucao_id?: string | null
          updated_at?: string
        }
        Update: {
          alteracao_modo?: string
          ativo?: boolean
          cancelamento_conferido?: string
          codigo_erp?: string | null
          conferencia_cega?: boolean
          conferencia_checkout?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          empresa_id?: string
          exibe_parceiro_conferencia?: boolean
          exibe_parceiro_separacao?: boolean
          exibe_vendedor_conferencia?: boolean
          exibe_vendedor_separacao?: boolean
          gera_abastecimento_automatico?: boolean
          gera_mov_automatico?: boolean
          gera_volume_etapa?: Database["public"]["Enums"]["enum_momento_geracao_volume"]
          id?: string
          libera_mov_automatico?: boolean
          libera_sem_saldo_picking?: boolean
          marco_retirada?: string
          momento_conferencia?: string
          prioridade?: Database["public"]["Enums"]["enum_prioridade_onda"]
          realiza_conferencia?: boolean
          permite_mesmo_operador_sep_conf?: boolean
          reserva_conferencia_movimento?: boolean
          reserva_separacao_movimento?: boolean
          separa_pulmao?: boolean
          tenant_id?: string
          tipo_entrada_devolucao_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_tipo_saida_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_tipo_saida_empresa"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_tipo_saida_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_tipo_saida_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_saida_tipo_entrada_devolucao_id_fkey"
            columns: ["tipo_entrada_devolucao_id"]
            isOneToOne: false
            referencedRelation: "tipo_entrada"
            referencedColumns: ["id"]
          },
        ]
      }
      tipo_tarefa: {
        Row: {
          ativo: boolean
          bloqueia_estoque: boolean | null
          categoria: Database["public"]["Enums"]["enum_etapa_ocorrencia"] | null
          codigo: string
          cor_interface: string | null
          created_at: string | null
          created_by: string | null
          descricao: string
          empresa_id: string | null
          exige_conferencia: boolean | null
          gera_movimento_estoque: boolean | null
          id: string
          meta_tarefas_hora: number | null
          meta_unidades_hora: number | null
          peso_produtividade: number
          prioridade_padrao: number | null
          reserva_acao: string
          reserva_expira_min: number
          tempo_estimado_segundos: number | null
          tenant_id: string
          tipo_movimento: number | null
          unidade_medida: string | null
          updated_at: string
        }
        Insert: {
          ativo?: boolean
          bloqueia_estoque?: boolean | null
          categoria?:
            | Database["public"]["Enums"]["enum_etapa_ocorrencia"]
            | null
          codigo: string
          cor_interface?: string | null
          created_at?: string | null
          created_by?: string | null
          descricao: string
          empresa_id?: string | null
          exige_conferencia?: boolean | null
          gera_movimento_estoque?: boolean | null
          id?: string
          meta_tarefas_hora?: number | null
          meta_unidades_hora?: number | null
          peso_produtividade?: number
          prioridade_padrao?: number | null
          reserva_acao?: string
          reserva_expira_min?: number
          tempo_estimado_segundos?: number | null
          tenant_id: string
          tipo_movimento?: number | null
          unidade_medida?: string | null
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          bloqueia_estoque?: boolean | null
          categoria?:
            | Database["public"]["Enums"]["enum_etapa_ocorrencia"]
            | null
          codigo?: string
          cor_interface?: string | null
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          empresa_id?: string | null
          exige_conferencia?: boolean | null
          gera_movimento_estoque?: boolean | null
          id?: string
          meta_tarefas_hora?: number | null
          meta_unidades_hora?: number | null
          peso_produtividade?: number
          prioridade_padrao?: number | null
          reserva_acao?: string
          reserva_expira_min?: number
          tempo_estimado_segundos?: number | null
          tenant_id?: string
          tipo_movimento?: number | null
          unidade_medida?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_tipo_tarefa_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_tarefa_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tipo_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      turnos: {
        Row: {
          armazem_id: string
          ativo: boolean
          created_at: string | null
          created_by: string | null
          descricao: string
          hora_fim: string
          hora_inicio: string
          id: string
          tempo_intervalo: number
          tenant_id: string
        }
        Insert: {
          armazem_id: string
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao: string
          hora_fim: string
          hora_inicio: string
          id?: string
          tempo_intervalo: number
          tenant_id: string
        }
        Update: {
          armazem_id?: string
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          hora_fim?: string
          hora_inicio?: string
          id?: string
          tempo_intervalo?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_turnos_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turnos_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turnos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turnos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      usuario: {
        Row: {
          armazem_id: string | null
          ativo: boolean
          auth_user_id: string | null
          codigo_erp: string | null
          created_at: string
          created_by: string | null
          deve_trocar_senha: boolean
          email: string | null
          empresa_id: string
          habilidade: Database["public"]["Enums"]["enum_habilidade"]
          id: string
          login: string
          nome: string
          permite_checkout: boolean
          tenant_id: string
          tipo_operacao: Database["public"]["Enums"]["enum_tipo_operacao"]
          tipo_usuario: Database["public"]["Enums"]["enum_tipo_usuario"] | null
          turno_id: string | null
          zona_atividade_separacao: string | null
        }
        Insert: {
          armazem_id?: string | null
          ativo?: boolean
          auth_user_id?: string | null
          codigo_erp?: string | null
          created_at?: string
          created_by?: string | null
          deve_trocar_senha?: boolean
          email?: string | null
          empresa_id: string
          habilidade?: Database["public"]["Enums"]["enum_habilidade"]
          id?: string
          login: string
          nome: string
          permite_checkout?: boolean
          tenant_id: string
          tipo_operacao: Database["public"]["Enums"]["enum_tipo_operacao"]
          tipo_usuario?: Database["public"]["Enums"]["enum_tipo_usuario"] | null
          turno_id?: string | null
          zona_atividade_separacao?: string | null
        }
        Update: {
          armazem_id?: string | null
          ativo?: boolean
          auth_user_id?: string | null
          codigo_erp?: string | null
          created_at?: string
          created_by?: string | null
          deve_trocar_senha?: boolean
          email?: string | null
          empresa_id?: string
          habilidade?: Database["public"]["Enums"]["enum_habilidade"]
          id?: string
          login?: string
          nome?: string
          permite_checkout?: boolean
          tenant_id?: string
          tipo_operacao?: Database["public"]["Enums"]["enum_tipo_operacao"]
          tipo_usuario?: Database["public"]["Enums"]["enum_tipo_usuario"] | null
          turno_id?: string | null
          zona_atividade_separacao?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_usuario_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_turno_id_fkey"
            columns: ["turno_id"]
            isOneToOne: false
            referencedRelation: "turnos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_zona_atividade_separacao_fkey"
            columns: ["zona_atividade_separacao"]
            isOneToOne: false
            referencedRelation: "zona_atividade"
            referencedColumns: ["id"]
          },
        ]
      }
      usuario_perfil: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          perfil_id: string
          tenant_id: string
          usuario_id: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          perfil_id: string
          tenant_id: string
          usuario_id: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          perfil_id?: string
          tenant_id?: string
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_usuario_perfil_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_perfil_perfil_id_fkey"
            columns: ["perfil_id"]
            isOneToOne: false
            referencedRelation: "perfil"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_perfil_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_perfil_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_perfil_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      v_reg: {
        Row: {
          empresa_id: string | null
          endereco_destino_id: string | null
          endereco_origem_id: string | null
          fabricacao: string | null
          gera_movimento_estoque: boolean | null
          hu: string | null
          id: string | null
          lote: string | null
          produto_id: string | null
          quantidade_executada: number | null
          tenant_id: string | null
          tipo_movimento: number | null
          usuario_id: string | null
          validade: string | null
        }
        Insert: {
          empresa_id?: string | null
          endereco_destino_id?: string | null
          endereco_origem_id?: string | null
          fabricacao?: string | null
          gera_movimento_estoque?: boolean | null
          hu?: string | null
          id?: string | null
          lote?: string | null
          produto_id?: string | null
          quantidade_executada?: number | null
          tenant_id?: string | null
          tipo_movimento?: number | null
          usuario_id?: string | null
          validade?: string | null
        }
        Update: {
          empresa_id?: string | null
          endereco_destino_id?: string | null
          endereco_origem_id?: string | null
          fabricacao?: string | null
          gera_movimento_estoque?: boolean | null
          hu?: string | null
          id?: string | null
          lote?: string | null
          produto_id?: string | null
          quantidade_executada?: number | null
          tenant_id?: string | null
          tipo_movimento?: number | null
          usuario_id?: string | null
          validade?: string | null
        }
        Relationships: []
      }
      veiculos: {
        Row: {
          ano: number
          ativo: boolean
          created_at: string | null
          created_by: string | null
          descricao: string
          empresa_id: string
          id: string
          m3: number | null
          peso_total: number | null
          placa: string
          tenant_id: string
          tipo_veiculo: Database["public"]["Enums"]["enum_tipo_veiculo"]
          total_pallet: number | null
          usuario_id: string | null
        }
        Insert: {
          ano: number
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao: string
          empresa_id: string
          id?: string
          m3?: number | null
          peso_total?: number | null
          placa: string
          tenant_id: string
          tipo_veiculo: Database["public"]["Enums"]["enum_tipo_veiculo"]
          total_pallet?: number | null
          usuario_id?: string | null
        }
        Update: {
          ano?: number
          ativo?: boolean
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          empresa_id?: string
          id?: string
          m3?: number | null
          peso_total?: number | null
          placa?: string
          tenant_id?: string
          tipo_veiculo?: Database["public"]["Enums"]["enum_tipo_veiculo"]
          total_pallet?: number | null
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_veiculos_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veiculos_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veiculos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veiculos_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      volume_expedicao: {
        Row: {
          codigo_volume: string
          created_at: string
          created_by: string | null
          documento_saida_id: string | null
          empresa_id: string
          id: string
          m3: number | null
          movimento_saida_id: string
          numero_volume: number | null
          peso_bruto: number | null
          status: Database["public"]["Enums"]["enum_status_volume"]
          tenant_id: string
        }
        Insert: {
          codigo_volume: string
          created_at?: string
          created_by?: string | null
          documento_saida_id?: string | null
          empresa_id: string
          id?: string
          m3?: number | null
          movimento_saida_id: string
          numero_volume?: number | null
          peso_bruto?: number | null
          status?: Database["public"]["Enums"]["enum_status_volume"]
          tenant_id: string
        }
        Update: {
          codigo_volume?: string
          created_at?: string
          created_by?: string | null
          documento_saida_id?: string | null
          empresa_id?: string
          id?: string
          m3?: number | null
          movimento_saida_id?: string
          numero_volume?: number | null
          peso_bruto?: number | null
          status?: Database["public"]["Enums"]["enum_status_volume"]
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_volume_expedicao_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "documento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_documento_saida_nf_vigente"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "volume_expedicao_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_docs_vinculados"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "volume_expedicao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "volume_expedicao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "volume_expedicao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_log_pedido_saida: {
        Row: {
          created_at: string
          documento_saida_id: string | null
          empresa_id: string | null
          id: string
          id_chamada: string
          mensagem_erro: string | null
          numero_pedido_externo: string | null
          payload_recebido: Json | null
          payload_resposta: Json | null
          sistema_origem: string
          status: string
          tempo_processamento_ms: number | null
          tenant_id: string
          total_itens_mapeados: number
          total_itens_recebidos: number
        }
        Insert: {
          created_at?: string
          documento_saida_id?: string | null
          empresa_id?: string | null
          id?: string
          id_chamada: string
          mensagem_erro?: string | null
          numero_pedido_externo?: string | null
          payload_recebido?: Json | null
          payload_resposta?: Json | null
          sistema_origem?: string
          status: string
          tempo_processamento_ms?: number | null
          tenant_id: string
          total_itens_mapeados?: number
          total_itens_recebidos?: number
        }
        Update: {
          created_at?: string
          documento_saida_id?: string | null
          empresa_id?: string | null
          id?: string
          id_chamada?: string
          mensagem_erro?: string | null
          numero_pedido_externo?: string | null
          payload_recebido?: Json | null
          payload_resposta?: Json | null
          sistema_origem?: string
          status?: string
          tempo_processamento_ms?: number | null
          tenant_id?: string
          total_itens_mapeados?: number
          total_itens_recebidos?: number
        }
        Relationships: [
          {
            foreignKeyName: "webhook_log_pedido_saida_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "documento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_log_pedido_saida_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_documento_saida_nf_vigente"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "webhook_log_pedido_saida_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_docs_vinculados"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "webhook_log_pedido_saida_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_log_pedido_saida_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_log_pedido_saida_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      zona_atividade: {
        Row: {
          armazem_id: string
          Ativo: boolean | null
          created_at: string | null
          created_by: string | null
          descricao: string
          id: string
          tenant_id: string
          tipo_grupo: Database["public"]["Enums"]["enum_tipo_grupo"]
        }
        Insert: {
          armazem_id: string
          Ativo?: boolean | null
          created_at?: string | null
          created_by?: string | null
          descricao: string
          id?: string
          tenant_id: string
          tipo_grupo: Database["public"]["Enums"]["enum_tipo_grupo"]
        }
        Update: {
          armazem_id?: string
          Ativo?: boolean | null
          created_at?: string | null
          created_by?: string | null
          descricao?: string
          id?: string
          tenant_id?: string
          tipo_grupo?: Database["public"]["Enums"]["enum_tipo_grupo"]
        }
        Relationships: [
          {
            foreignKeyName: "fk_zona_atividade_created_by"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "zona_atividade_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "zona_atividade_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "zona_atividade_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      inventario_item_resumo: {
        Row: {
          apto: number | null
          descricao: string | null
          divergência: number | null
          id: string | null
          inventario_id: string | null
          nivel: number | null
          predio: number | null
          primeira_contagem: number | null
          quantidade_requerida: number | null
          referencia: string | null
          rua: number | null
          saldo_final: number | null
          segunda_contagem: number | null
          sku: string | null
          status: Database["public"]["Enums"]["enum_status_tarefa"] | null
        }
        Relationships: []
      }
      v_inventario_iniciar: {
        Row: {
          id: string | null
          numero_inventario: number | null
          origem: Database["public"]["Enums"]["enum_origem_inventario"] | null
          status: Database["public"]["Enums"]["enum_status_inventario"] | null
          tipo_inventario:
            | Database["public"]["Enums"]["enum_tipo_inventario"]
            | null
        }
        Insert: {
          id?: string | null
          numero_inventario?: number | null
          origem?: Database["public"]["Enums"]["enum_origem_inventario"] | null
          status?: Database["public"]["Enums"]["enum_status_inventario"] | null
          tipo_inventario?:
            | Database["public"]["Enums"]["enum_tipo_inventario"]
            | null
        }
        Update: {
          id?: string | null
          numero_inventario?: number | null
          origem?: Database["public"]["Enums"]["enum_origem_inventario"] | null
          status?: Database["public"]["Enums"]["enum_status_inventario"] | null
          tipo_inventario?:
            | Database["public"]["Enums"]["enum_tipo_inventario"]
            | null
        }
        Relationships: []
      }
      v_recebimento_iniciar: {
        Row: {
          box: string | null
          id: string | null
          numero_movimento: number | null
          parceiro: string | null
          status: Database["public"]["Enums"]["enum_status_mov_entrada"] | null
        }
        Relationships: []
      }
      v_separacao_iniciar: {
        Row: {
          box: string | null
          id: string | null
          numero_onda: number | null
          parceiro: string | null
          status:
            | Database["public"]["Enums"]["enum_status_onda_carregamento"]
            | null
        }
        Relationships: []
      }
      vw_abastecimento_lista: {
        Row: {
          armazem_descricao: string | null
          armazem_id: string | null
          criado_em: string | null
          criado_por: string | null
          criado_por_login: string | null
          empresa_id: string | null
          finalizado_em: string | null
          id: string | null
          observacao: string | null
          status:
            | Database["public"]["Enums"]["enum_status_abastecimento"]
            | null
          tarefas_concluidas: number | null
          tarefas_vinculadas: number | null
          tenant_id: string | null
          tipo: Database["public"]["Enums"]["enum_tipo_abastecimento"] | null
          total_itens: number | null
          total_tarefas: number | null
        }
        Relationships: [
          {
            foreignKeyName: "abastecimento_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "abastecimento_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "abastecimento_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "abastecimento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "abastecimento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_documento_saida_nf_vigente: {
        Row: {
          chave_nfe: string | null
          codigo_erp: string | null
          documento_saida_id: string | null
          empresa_id: string | null
          id_transportadora_externo: string | null
          modalidade_frete: string | null
          modelo: string | null
          nf_consultada_em: string | null
          nf_data_cancelamento: string | null
          nf_data_emissao: string | null
          nf_data_saida: string | null
          nf_id: string | null
          nf_situacao: string | null
          nf_status_consulta: string | null
          numero_nf: string | null
          numero_pedido: number | null
          qtd_nfs: number | null
          qtd_nfs_autorizadas: number | null
          serie: string | null
          tenant_id: string | null
          valor_total_nf: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_doc_saida_empresa"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_documento_sem_item: {
        Row: {
          codigo_erp: string | null
          data_emissao: string | null
          documento_id: string | null
          empresa_id: string | null
          id_alteracao: string | null
          numero: string | null
          sistema_origem: string | null
          status: number | null
          tenant_id: string | null
          tipo: string | null
        }
        Relationships: []
      }
      vw_endereco_listagem: {
        Row: {
          apto: number | null
          armazem_descricao: string | null
          armazem_id: string | null
          ativo: boolean | null
          codigo_endereco: number | null
          curva_acesso: Database["public"]["Enums"]["enum_curva"] | null
          descricao: string | null
          empresa_id: string | null
          id: string | null
          lado: Database["public"]["Enums"]["enum_lado"] | null
          nivel: number | null
          predio: number | null
          rua: number | null
          setor_descricao: string | null
          setor_id: string | null
          situacao: Database["public"]["Enums"]["enum_situacao_endereco"] | null
          tenant_id: string | null
          tipo_endereco:
            | Database["public"]["Enums"]["enum_tipo_endereco"]
            | null
          tipo_estoque_descricao: string | null
          tipo_estoque_id: string | null
          tipo_estrutura:
            | Database["public"]["Enums"]["tipo_estrutura_armazem"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "armazem_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "endereco_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "endereco_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "endereco_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_estoque_movimento_relatorio: {
        Row: {
          criado_em: string | null
          empresa_id: string | null
          endereco_destino: string | null
          endereco_origem: string | null
          hu_id: string | null
          id: string | null
          lote: string | null
          produto_descricao: string | null
          quantidade: number | null
          sku: string | null
          tarefa_execucao_id: string | null
          tarefa_execucao_status:
            | Database["public"]["Enums"]["enum_status_execucao_tarefa"]
            | null
          tarefa_usuario_id: string | null
          tarefa_usuario_nome: string | null
          tenant_id: string | null
          tipo_documento_origem: string | null
          tipo_movimento: number | null
          tipo_tarefa_codigo: string | null
          tipo_tarefa_descricao: string | null
          usuario_id: string | null
          usuario_nome: string | null
        }
        Relationships: [
          {
            foreignKeyName: "estoque_movimento_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_hu_id_fkey"
            columns: ["hu_id"]
            isOneToOne: false
            referencedRelation: "hu"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "tarefa_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_inventario_execucao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_lms_timeline_operador"
            referencedColumns: ["execucao_id"]
          },
          {
            foreignKeyName: "estoque_movimento_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "estoque_movimento_tarefa_execucao_id_fkey"
            columns: ["tarefa_execucao_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_execucao_id"]
          },
          {
            foreignKeyName: "estoque_movimento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimento_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_usuario_id_fkey"
            columns: ["tarefa_usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_inventario_execucao: {
        Row: {
          concluido_em: string | null
          endereco_descricao: string | null
          endereco_origem_id: string | null
          fabricacao: string | null
          hu: string | null
          hu_codigo: string | null
          id: string | null
          lote: string | null
          quantidade_executada: number | null
          tarefa_id: string | null
          tenant_id: string | null
          usuario_id: string | null
          usuario_login: string | null
          validade: string | null
        }
        Relationships: [
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "inventario_item_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_endereco_origem_id_fkey"
            columns: ["endereco_origem_id"]
            isOneToOne: false
            referencedRelation: "endereco"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_endereco_origem_id_fkey"
            columns: ["endereco_origem_id"]
            isOneToOne: false
            referencedRelation: "vw_endereco_listagem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_execucao_hu_fkey"
            columns: ["hu"]
            isOneToOne: false
            referencedRelation: "hu"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_inventario_lista: {
        Row: {
          acuracidade: number | null
          armazem_id: string | null
          criado_em: string | null
          criado_por: string | null
          criado_por_nome: string | null
          descricao: string | null
          dias_aberto: number | null
          empresa_id: string | null
          modalidade_apuracao: string | null
          id: string | null
          integracao_status: string | null
          numero_inventario: number | null
          observacao: string | null
          origem: Database["public"]["Enums"]["enum_origem_inventario"] | null
          prazo_alerta_dias: number | null
          prazo_excedido: boolean | null
          status: Database["public"]["Enums"]["enum_status_inventario"] | null
          tenant_id: string | null
          tipo_execucao:
            | Database["public"]["Enums"]["enum_execucao_inventario"]
            | null
          tipo_inventario:
            | Database["public"]["Enums"]["enum_tipo_inventario"]
            | null
          total_divergencias: number | null
          total_itens: number | null
        }
        Relationships: [
          {
            foreignKeyName: "inventario_armazem_fk"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_empresa_fk"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_usuario_criacao_fk"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_lms_timeline_operador: {
        Row: {
          aderencia_meta_pct: number | null
          armazem_id: string | null
          atribuido_em: string | null
          concluido_em: string | null
          cor_interface: string | null
          criado_em: string | null
          duracao_segundos: number | null
          empresa_id: string | null
          espera_atribuicao_inicio: number | null
          espera_criacao_atribuicao: number | null
          execucao_id: string | null
          habilidade: Database["public"]["Enums"]["enum_habilidade"] | null
          id_documento_origem: string | null
          iniciado_em: string | null
          meta_tarefas_hora: number | null
          meta_unidades_hora: number | null
          performance_pct: number | null
          peso_produtividade: number | null
          quantidade_cortada: number | null
          quantidade_executada: number | null
          quantidade_requerida: number | null
          status:
            | Database["public"]["Enums"]["enum_status_execucao_tarefa"]
            | null
          tarefa_id: string | null
          tempo_estimado_segundos: number | null
          tenant_id: string | null
          tipo_documento_origem: string | null
          tipo_operacao:
            | Database["public"]["Enums"]["enum_tipo_operacao"]
            | null
          tipo_tarefa_categoria:
            | Database["public"]["Enums"]["enum_etapa_ocorrencia"]
            | null
          tipo_tarefa_codigo: string | null
          tipo_tarefa_descricao: string | null
          turno_descricao: string | null
          turno_fim: string | null
          turno_id: string | null
          turno_inicio: string | null
          unidade_medida: string | null
          usuario_id: string | null
          usuario_nome: string | null
        }
        Relationships: [
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "inventario_item_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "tarefa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tarefa_id_fkey"
            columns: ["tarefa_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["tarefa_id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execucao_tarefa_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_turno_id_fkey"
            columns: ["turno_id"]
            isOneToOne: false
            referencedRelation: "turnos"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_movimento_entrada_armazenagem_detalhe: {
        Row: {
          codigo_hu: string | null
          concluido_em: string | null
          descricao_sku: string | null
          empresa_id: string | null
          endereco: string | null
          fabricacao: string | null
          iniciado_em: string | null
          login: string | null
          lote: string | null
          movimento_entrada_id: string | null
          quantidade_executada: number | null
          sku: string | null
          tenant_id: string | null
          validade: string | null
        }
        Relationships: [
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "movimento_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "v_recebimento_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_info"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_item_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "tarefa_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_movimento_entrada_conferencia_detalhe: {
        Row: {
          codigo_hu: string | null
          concluido_em: string | null
          descricao: string | null
          fabricacao: string | null
          iniciado_em: string | null
          lote: string | null
          movimento_id: string | null
          operador: string | null
          quantidade_executada: number | null
          serie: string | null
          sku: string | null
          status:
            | Database["public"]["Enums"]["enum_status_execucao_tarefa"]
            | null
          tarefa_execucao_id: string | null
          tarefa_id: string | null
          tarefa_status:
            | Database["public"]["Enums"]["enum_status_tarefa"]
            | null
          validade: string | null
        }
        Relationships: []
      }
      vw_movimento_entrada_docs_vinculados: {
        Row: {
          documento_entrada_id: string | null
          movimento_entrada_id: string | null
          numero_nota: string | null
          qtd_volume: number | null
          razaosocial: string | null
          tenant_id: string | null
          total_skus: number | null
          valor_total_nota: number | null
        }
        Relationships: [
          {
            foreignKeyName: "documento_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "movimento_entrada"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "v_recebimento_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_conferencia_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_info"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_documento_movimento_entrada_id_fkey"
            columns: ["movimento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_entrada_resumo"
            referencedColumns: ["movimento_id"]
          },
        ]
      }
      vw_movimento_entrada_info: {
        Row: {
          armazem_descricao: string | null
          box_descricao: string | null
          confirma_volume: boolean | null
          created_at: string | null
          crossdocking: boolean | null
          movimento_id: string | null
          numero_movimento: number | null
          observacao: string | null
          placa_veiculo: string | null
          status: Database["public"]["Enums"]["enum_status_mov_entrada"] | null
          tenant_id: string | null
          tipo_entrada_descricao: string | null
          tipo_entrada_id: string | null
          total_volume: number | null
          total_volume_conferido: number | null
          valor_descarga: number | null
        }
        Relationships: [
          {
            foreignKeyName: "movimento_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_tipo_entrada_id_fkey"
            columns: ["tipo_entrada_id"]
            isOneToOne: false
            referencedRelation: "tipo_entrada"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_movimento_entrada_lista: {
        Row: {
          armazem_id: string | null
          created_at: string | null
          empresa_id: string | null
          id: string | null
          numero_movimento: number | null
          parceiro_nome: string | null
          placa_veiculo: string | null
          status: Database["public"]["Enums"]["enum_status_mov_entrada"] | null
          tenant_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "movimento_entrada_armazem_id_fkey"
            columns: ["armazem_id"]
            isOneToOne: false
            referencedRelation: "armazem"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_entrada_tenant_fk"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_movimento_entrada_resumo: {
        Row: {
          descricao: string | null
          movimento_id: string | null
          movimento_item_id: string | null
          qtd_armazenada: number | null
          qtd_conferida: number | null
          qtd_esperada: number | null
          sku: string | null
          status_item_movimento:
            | Database["public"]["Enums"]["enum_status_item_movimento"]
            | null
        }
        Relationships: []
      }
      vw_movimento_saida_conferencia_detalhe: {
        Row: {
          codigo_hu: string | null
          concluido_em: string | null
          descricao_sku: string | null
          empresa_id: string | null
          endereco: string | null
          fabricacao: string | null
          iniciado_em: string | null
          login: string | null
          lote: string | null
          movimento_saida_id: string | null
          quantidade_executada: number | null
          sku: string | null
          tenant_id: string | null
          validade: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_onda_item_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "fk_onda_item_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_saida_item_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_item_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_item_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_item_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_saida_item_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "tarefa_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarefa_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_movimento_saida_docs_vinculados: {
        Row: {
          chave_nfe: string | null
          data_emissao: string | null
          documento_saida_id: string | null
          movimento_saida_id: string | null
          nf_situacao: string | null
          numero_nf: string | null
          numero_pedido: number | null
          ordem: number | null
          parceiro: string | null
          serie_nf: string | null
          tenant_id: string | null
          valor_pedido: number | null
          vendedor: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_doc_saida_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_doc_saida_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_doc_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_doc_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_doc_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_doc_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "fk_onda_doc_onda"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_saida_documento_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_documento_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_documento_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimento_saida_documento_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "movimento_saida_documento_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
        ]
      }
      vw_movimento_saida_lista: {
        Row: {
          box_id: string | null
          box_nome: string | null
          data_emissao: string | null
          destino_carga: string | null
          empresa_id: string | null
          id: string | null
          m3: number | null
          motorista: string | null
          numero_onda: number | null
          observacao: string | null
          parceiro_nome: string | null
          peso_total: number | null
          prioridade: Database["public"]["Enums"]["enum_prioridade_onda"] | null
          rota_id: string | null
          status:
            | Database["public"]["Enums"]["enum_status_onda_carregamento"]
            | null
          tenant_id: string | null
          total_pedidos: number | null
          total_volume: number | null
          veiculo_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_onda_box"
            columns: ["box_id"]
            isOneToOne: false
            referencedRelation: "box"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_empresa"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_rota"
            columns: ["rota_id"]
            isOneToOne: false
            referencedRelation: "rotas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_tenant"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_veiculo"
            columns: ["veiculo_id"]
            isOneToOne: false
            referencedRelation: "veiculos"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_movimento_saida_resumo: {
        Row: {
          descricao: string | null
          movimento_id: string | null
          movimento_item_id: string | null
          produto_id: string | null
          qtd_conferida: number | null
          qtd_cortada: number | null
          qtd_esperada: number | null
          qtd_separada: number | null
          sku: string | null
          status: Database["public"]["Enums"]["enum_status_item_onda"] | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_onda_item_prod"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_item_prod"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "vw_produto_listagem"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_movimento_saida_separacao_detalhe: {
        Row: {
          auto_separacao: boolean | null
          codigo_hu: string | null
          concluido_em: string | null
          descricao: string | null
          fabricacao: string | null
          iniciado_em: string | null
          lote: string | null
          movimento_id: string | null
          operador: string | null
          quantidade_executada: number | null
          serie: string | null
          sku: string | null
          status:
            | Database["public"]["Enums"]["enum_status_execucao_tarefa"]
            | null
          tarefa_execucao_id: string | null
          tarefa_id: string | null
          tarefa_status:
            | Database["public"]["Enums"]["enum_status_tarefa"]
            | null
          validade: string | null
        }
        Relationships: []
      }
      vw_produto_listagem: {
        Row: {
          ativo: boolean | null
          camada: number | null
          codigo_erp: string | null
          curva_acesso: Database["public"]["Enums"]["enum_curva"] | null
          curva_venda: Database["public"]["Enums"]["enum_curva"] | null
          descricao: string | null
          dias_shelf: number | null
          empresa_id: string | null
          fator_caixa: number | null
          foto: string | null
          grupo_id: string | null
          id: string | null
          lastro: number | null
          marca: string | null
          parceiro_id: string | null
          peso_bruto: number | null
          peso_liquido: number | null
          peso_variavel: boolean | null
          preco_custo: number | null
          referencia: string | null
          shelf_devolucao: number | null
          shelf_entrada: number | null
          sku: string | null
          subgrupo_id: string | null
          tem_ean: boolean | null
          tenant_id: string | null
          tipo_controle:
            | Database["public"]["Enums"]["enum_tipo_controle"]
            | null
          tipo_separacao:
            | Database["public"]["Enums"]["enum_tipo_separacao"]
            | null
          tolerancia: number | null
          url_imagem: string | null
          usa_picking: boolean | null
          varios_pickings: boolean | null
        }
        Insert: {
          ativo?: boolean | null
          camada?: number | null
          codigo_erp?: string | null
          curva_acesso?: Database["public"]["Enums"]["enum_curva"] | null
          curva_venda?: Database["public"]["Enums"]["enum_curva"] | null
          descricao?: string | null
          dias_shelf?: number | null
          empresa_id?: string | null
          fator_caixa?: number | null
          foto?: string | null
          grupo_id?: string | null
          id?: string | null
          lastro?: number | null
          marca?: string | null
          parceiro_id?: string | null
          peso_bruto?: number | null
          peso_liquido?: number | null
          peso_variavel?: boolean | null
          preco_custo?: number | null
          referencia?: string | null
          shelf_devolucao?: number | null
          shelf_entrada?: number | null
          sku?: string | null
          subgrupo_id?: string | null
          tem_ean?: never
          tenant_id?: string | null
          tipo_controle?:
            | Database["public"]["Enums"]["enum_tipo_controle"]
            | null
          tipo_separacao?:
            | Database["public"]["Enums"]["enum_tipo_separacao"]
            | null
          tolerancia?: number | null
          url_imagem?: string | null
          usa_picking?: boolean | null
          varios_pickings?: boolean | null
        }
        Update: {
          ativo?: boolean | null
          camada?: number | null
          codigo_erp?: string | null
          curva_acesso?: Database["public"]["Enums"]["enum_curva"] | null
          curva_venda?: Database["public"]["Enums"]["enum_curva"] | null
          descricao?: string | null
          dias_shelf?: number | null
          empresa_id?: string | null
          fator_caixa?: number | null
          foto?: string | null
          grupo_id?: string | null
          id?: string | null
          lastro?: number | null
          marca?: string | null
          parceiro_id?: string | null
          peso_bruto?: number | null
          peso_liquido?: number | null
          peso_variavel?: boolean | null
          preco_custo?: number | null
          referencia?: string | null
          shelf_devolucao?: number | null
          shelf_entrada?: number | null
          sku?: string | null
          subgrupo_id?: string | null
          tem_ean?: never
          tenant_id?: string | null
          tipo_controle?:
            | Database["public"]["Enums"]["enum_tipo_controle"]
            | null
          tipo_separacao?:
            | Database["public"]["Enums"]["enum_tipo_separacao"]
            | null
          tolerancia?: number | null
          url_imagem?: string | null
          usa_picking?: boolean | null
          varios_pickings?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "produto_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_grupo_id_fkey"
            columns: ["grupo_id"]
            isOneToOne: false
            referencedRelation: "grupo_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_parceiro_id_fkey"
            columns: ["parceiro_id"]
            isOneToOne: false
            referencedRelation: "parceiro"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_subgrupo_id_fkey"
            columns: ["subgrupo_id"]
            isOneToOne: false
            referencedRelation: "subgrupo_produto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_template_impressora_compat: {
        Row: {
          compativel: boolean | null
          impressora_id: string | null
          impressora_linguagem: string | null
          impressora_nome: string | null
          linguagens_suportadas: string[] | null
          template_id: string | null
          template_nome: string | null
          template_tipo: string | null
          tenant_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "etiqueta_template_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "etiqueta_template_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_tenant_resumo: {
        Row: {
          ativo: boolean | null
          created_at: string | null
          id: string | null
          nome: string | null
          total_empresas: number | null
          total_entradas: number | null
          total_movimentos: number | null
          total_ondas: number | null
          total_produtos: number | null
          total_usuarios: number | null
        }
        Insert: {
          ativo?: boolean | null
          created_at?: string | null
          id?: string | null
          nome?: string | null
          total_empresas?: never
          total_entradas?: never
          total_movimentos?: never
          total_ondas?: never
          total_produtos?: never
          total_usuarios?: never
        }
        Update: {
          ativo?: boolean | null
          created_at?: string | null
          id?: string | null
          nome?: string | null
          total_empresas?: never
          total_entradas?: never
          total_movimentos?: never
          total_ondas?: never
          total_produtos?: never
          total_usuarios?: never
        }
        Relationships: []
      }
      vw_volume_expedicao_lista: {
        Row: {
          codigo_volume: string | null
          created_at: string | null
          destino_carga: string | null
          documento_saida_id: string | null
          empresa_id: string | null
          id: string | null
          m3: number | null
          motorista: string | null
          movimento_saida_id: string | null
          numero_onda: number | null
          numero_volume: number | null
          parceiro_id: string | null
          parceiro_nome: string | null
          peso_bruto: number | null
          rota_id: string | null
          status: Database["public"]["Enums"]["enum_status_volume"] | null
          tenant_id: string | null
          total_volumes_movimento: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_doc_saida_parceiro"
            columns: ["parceiro_id"]
            isOneToOne: false
            referencedRelation: "parceiro"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_onda_rota"
            columns: ["rota_id"]
            isOneToOne: false
            referencedRelation: "rotas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "documento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_documento_saida_nf_vigente"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "volume_expedicao_documento_saida_id_fkey"
            columns: ["documento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_docs_vinculados"
            referencedColumns: ["documento_saida_id"]
          },
          {
            foreignKeyName: "volume_expedicao_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "empresa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "movimento_saida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "v_separacao_iniciar"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_lista"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_resumo"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "volume_expedicao_movimento_saida_id_fkey"
            columns: ["movimento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_movimento_saida_separacao_detalhe"
            referencedColumns: ["movimento_id"]
          },
          {
            foreignKeyName: "volume_expedicao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenant"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "volume_expedicao_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "vw_tenant_resumo"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      fn_tipo_tarefa_reserva_acoes: {
        Args: { p_codigo: string }
        Returns: string[]
      }
      rpc_inventario_alterar_status: {
        Args: { p_acao: string; p_inventario_id: string; p_motivo?: string }
        Returns: Json
      }
      rpc_coletor_inventario_endereco_abrir: {
        Args: { p_endereco_codigo: number; p_id_operacao?: string; p_inventario_id: string }
        Returns: Json
      }
      rpc_coletor_inventario_endereco_desfazer_parte: {
        Args: { p_parte_id: string }
        Returns: Json
      }
      rpc_coletor_inventario_endereco_fechar: {
        Args: { p_id_operacao?: string; p_rodada_id: string }
        Returns: Json
      }
      rpc_coletor_inventario_endereco_parte: {
        Args: {
          p_ean: string
          p_fabricacao?: string
          p_id_operacao?: string
          p_lote?: string
          p_quantidade: number
          p_rodada_id: string
          p_validade?: string
        }
        Returns: Json
      }
      rpc_coletor_inventario_endereco_resumo: {
        Args: { p_rodada_id: string }
        Returns: Json
      }
      rpc_coletor_inventario_enderecos_a_contar: {
        Args: { p_inventario_id: string }
        Returns: Json
      }
      rpc_coletor_inventario_enderecos_situacao: {
        Args: { p_inventario_id: string }
        Returns: Json
      }
      rpc_inventario_apuracao: {
        Args: {
          p_busca?: string
          p_inventario_id: string
          p_limite?: number
          p_offset?: number
          p_situacao?: string
        }
        Returns: Json
      }
      rpc_inventario_apuracao_decidir: {
        Args: { p_acao: string; p_endereco_ids?: string[]; p_inventario_id: string; p_motivo: string }
        Returns: Json
      }
      rpc_inventario_apuracao_endereco: {
        Args: { p_endereco_id: string; p_inventario_id: string }
        Returns: Json
      }
      rpc_inventario_config_recontagem: {
        Args: { p_inventario_id: string; p_motivo: string; p_permite: boolean }
        Returns: Json
      }
      rpc_inventario_encerrar_contagem: {
        Args: { p_inventario_id: string; p_motivo?: string }
        Returns: Json
      }
      rpc_inventario_endereco_supervisor: {
        Args: { p_acao: string; p_endereco_id: string; p_inventario_id: string; p_motivo: string }
        Returns: Json
      }
      rpc_coletor_inventario_cards: {
        Args: { p_inventario_ids: string[] }
        Returns: Json
      }
      rpc_inventario_preview_escopo: {
        Args: { p_armazem_id: string; p_grupo_id?: string; p_produto_id?: string; p_subgrupo_id?: string; p_tipo: string }
        Returns: Json
      }
      rpc_inventario_endereco_supervisor_abrir: {
        Args: { p_abrir?: boolean; p_endereco_codigo: number; p_inventario_id: string }
        Returns: Json
      }
      rpc_inventario_acompanhamento: {
        Args: { p_inventario_id: string; p_ordem?: string }
        Returns: Json
      }
      rpc_inventario_integracao: {
        Args: { p_inventario_id: string }
        Returns: Json
      }
      rpc_inventario_itens: {
        Args: {
          p_apto?: number
          p_desc?: boolean
          p_inventario_id: string
          p_limit?: number
          p_nivel?: number
          p_offset?: number
          p_ordenar?: string
          p_predio?: number
          p_resultado?: string
          p_rua?: number
          p_sku?: string
        }
        Returns: Json
      }
      rpc_inventario_zerar_nao_contados: {
        Args: {
          p_apto?: number
          p_contagem: number
          p_inventario_id: string
          p_motivo: string
          p_nivel?: number
          p_predio?: number
          p_rua?: number
          p_sku?: string
        }
        Returns: Json
      }
      rpc_inventario_resolver_divergencia: {
        Args: { p_motivo: string; p_quantidade: number; p_tarefa_id: string }
        Returns: Json
      }
      rpc_inventario_resolver_produto: {
        Args: { p_endereco_id: string; p_inventario_id: string; p_linhas: Json; p_motivo: string; p_produto_id: string }
        Returns: Json
      }
      rpc_coletor_assumir_etapa: {
        Args: { p_empresa_id: string; p_etapa: string; p_movimento_saida_id: string; p_tenant_id: string; p_usuario_id: string }
        Returns: Json
      }
      rpc_coletor_onda_resumo: {
        Args: { p_empresa_id: string; p_etapa: string; p_movimento_saida_id: string; p_tenant_id: string; p_usuario_id: string }
        Returns: Json
      }
      rpc_coletor_sair_etapa: {
        Args: { p_empresa_id: string; p_etapa: string; p_movimento_saida_id: string; p_tenant_id: string; p_usuario_id: string }
        Returns: Json
      }
      rpc_onda_operadores_elegiveis: {
        Args: { p_busca?: string | null; p_movimento_saida_id: string; p_tipo_tarefa_id: string; p_usuario_id?: string | null }
        Returns: Json
      }
      rpc_onda_responsaveis_obter: {
        Args: { p_movimento_saida_id: string; p_usuario_id?: string | null }
        Returns: Json
      }
      rpc_onda_responsaveis_salvar: {
        Args: {
          p_alteracoes: Json
          p_confirmar_progresso?: boolean
          p_motivo?: string | null
          p_movimento_saida_id: string
          p_simular?: boolean
          p_usuario_id?: string | null
        }
        Returns: Json
      }
      _fn_alteracao_saida_executar: {
        Args: {
          p_alteracao_id: string
          p_empresa_id: string
          p_linha: Json
          p_produto_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      _fn_alteracao_saida_gerar_devolucao: {
        Args: {
          p_alteracao_id: string
          p_doc_base_id: string
          p_id_alteracao: string
          p_itens: Json
        }
        Returns: string
      }
      _fn_alteracao_saida_recalcular_onda: {
        Args: { p_movimento_saida_id: string; p_tenant_id: string }
        Returns: string
      }
      _fn_alteracao_saida_reduzir_dsi: {
        Args: {
          p_documento_saida_id: string
          p_produto_id: string
          p_quantidade: number
          p_tenant_id: string
        }
        Returns: number
      }
      _fn_alteracao_saida_sync_conf: {
        Args: { p_msi_id: string; p_tenant_id: string }
        Returns: undefined
      }
      _fn_alterar_documento_saida_executar: {
        Args: { p_alteracao_id: string; p_simular?: boolean }
        Returns: Json
      }
      _fn_cancel_saida_motivo: {
        Args: { p_tenant_id: string }
        Returns: string
      }
      _fn_cancelar_onda_com_estorno: {
        Args: {
          p_armazem_id: string
          p_cancelamento_id: string
          p_empresa_id: string
          p_endereco_cancel_id: string
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      _fn_cortar_item_separacao_core: {
        Args: {
          p_motivo_ocorrencia: string
          p_observacao: string
          p_tarefa_id: string
          p_tenant_id: string
          p_token_autorizacao: string
        }
        Returns: Json
      }
      _fn_corte_bloqueado_ate: {
        Args: { p_login: string; p_solicitante_id: string; p_tenant_id: string }
        Returns: string
      }
      _fn_corte_exige_autorizacao: {
        Args: {
          p_armazem_id: string
          p_empresa_id?: string
          p_tenant_id: string
        }
        Returns: boolean
      }
      _fn_corte_ret: {
        Args: {
          p_codigo: string
          p_dados?: Json
          p_mensagem: string
          p_sucesso: boolean
        }
        Returns: Json
      }
      _fn_corte_tem_permissao: {
        Args: { p_modulo: string; p_usuario_id: string }
        Returns: boolean
      }
      _fn_mov_saida_status_pos_limpeza: {
        Args: { p_movimento_saida_id: string; p_tenant_id: string }
        Returns: string
      }
      _fn_msi_recalcular_quantidades: {
        Args: { p_msi_id: string }
        Returns: undefined
      }
      _fn_remocao_doc_entrada_core: {
        Args: {
          p_documento_entrada_id: string
          p_empresa_id: string
          p_hash_analise: string
          p_motivo_ocorrencia_id: string
          p_movimento_entrada_id: string
          p_observacao: string
          p_simular: boolean
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      _fn_remocao_doc_operador_tarefa: {
        Args: { p_tarefa_id: string }
        Returns: Json
      }
      _fn_remocao_doc_ret: {
        Args: {
          p_codigo: string
          p_dados?: Json
          p_mensagem: string
          p_sucesso: boolean
        }
        Returns: Json
      }
      _fn_remocao_doc_saida_core: {
        Args: {
          p_documento_saida_id: string
          p_empresa_id: string
          p_hash_analise: string
          p_motivo_ocorrencia_id: string
          p_movimento_saida_id: string
          p_observacao: string
          p_simular: boolean
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      _fn_remocao_doc_saida_core_bkp_20261020: {
        Args: {
          p_documento_saida_id: string
          p_empresa_id: string
          p_hash_analise: string
          p_motivo_ocorrencia_id: string
          p_movimento_saida_id: string
          p_observacao: string
          p_simular: boolean
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      _fn_remocao_doc_validar_usuario: {
        Args: { p_tenant_id: string; p_tipo: string; p_usuario_id: string }
        Returns: Json
      }
      assert_tenant_access: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      assert_tenant_match: { Args: { p_tenant_id: string }; Returns: undefined }
      assert_tenant_match_seed: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      ativar_agent_por_chave_api: {
        Args: {
          p_auth_user_id: string
          p_chave_api: string
          p_hostname?: string
          p_ip?: string
        }
        Returns: Json
      }
      atribuir_tarefa: {
        Args: {
          p_empresa_id: string
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: undefined
      }
      atualizar_status_job: {
        Args: {
          p_comando_gerado?: string
          p_erro_mensagem?: string
          p_job_id: string
          p_status: string
        }
        Returns: Json
      }
      atualizar_status_jobs_batch: {
        Args: { p_resultados: Json }
        Returns: Json
      }
      buscar_hu_por_codigo: {
        Args: { p_codigo_hu: string; p_tenant_id: string }
        Returns: Json
      }
      buscar_itens_movimento_entrada: {
        Args: { p_movimento_entrada_id: string; p_tenant_id: string }
        Returns: {
          descricao: string
          id: string
          movimento_item_id: string
          qtd_armazenada: number
          qtd_conferida: number
          qtd_esperada: number
          qtd_ocorrencia: number
          sku: string
          status_item_movimento: string
        }[]
      }
      buscar_itens_onda_carregamento: {
        Args: { p_movimento_saida_id: string; p_tenant_id: string }
        Returns: {
          auto_separacao: boolean
          descricao: string
          id: string
          motivo_descricao: string
          movimento_item_id: string
          produto_id: string
          qtd_conferida: number
          qtd_cortada: number
          qtd_esperada: number
          qtd_separada: number
          sku: string
          status: string
        }[]
      }
      buscar_jobs_pendentes: {
        Args: { p_agent_id: string; p_limite?: number }
        Returns: Json
      }
      cancelar_job_impressao: { Args: { p_job_id: string }; Returns: Json }
      conferencia_ondas_aguardando_nf: {
        Args: { p_movimento_ids: string[]; p_tenant_id: string }
        Returns: {
          docs_sem_nf: number
          movimento_saida_id: string
        }[]
      }
      conferencia_contar_aguardando_nf: {
        Args: { p_empresa_id: string; p_tenant_id: string; p_usuario_id: string }
        Returns: number
      }
      conferencia_buscar_ondas: {
        Args: {
          p_empresa_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: {
          exibe_parceiro: boolean
          exibe_vendedor: boolean
          movimento_saida_id: string
          numero_onda: number
          parceiro_nome: string
          pedidos: string
          prioridade: string
          status: string
          tipo_venda: string
          vendedor_nome: string
        }[]
      }
      conferencia_buscar_tarefas: {
        Args: {
          p_empresa_id: string
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: {
          conferido: number
          descricao: string
          fator_caixa: number
          id: string
          ordem_tarefa: number
          produto_id: string
          quantidade_requerida: number
          sku: string
          status: string
          tarefa_id: string
        }[]
      }
      conferencia_saida_confirmacao:
        | {
            Args: {
              p_quantidade: number
              p_tarefa_id: string
              p_tenant_id: string
              p_usuario_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_modo_conferencia?: string
              p_quantidade: number
              p_tarefa_id: string
              p_tenant_id: string
              p_usuario_id: string
            }
            Returns: Json
          }
      conferencia_saida_confirmacao_bkp_20261012:
        | {
            Args: {
              p_quantidade: number
              p_tarefa_id: string
              p_tenant_id: string
              p_usuario_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_modo_conferencia?: string
              p_quantidade: number
              p_tarefa_id: string
              p_tenant_id: string
              p_usuario_id: string
            }
            Returns: Json
          }
      cortar_item_onda_web: {
        Args: {
          p_motivo_ocorrencia: string
          p_movimento_saida_id: string
          p_observacao?: string
          p_produto_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      cortar_item_separacao:
        | {
            Args: {
              p_motivo_ocorrencia: string
              p_observacao?: string
              p_tarefa_id: string
              p_tenant_id: string
              p_token_autorizacao?: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_motivo_ocorrencia: string
              p_observacao?: string
              p_tarefa_id: string
              p_tenant_id: string
              p_usuario: string
            }
            Returns: Json
          }
      cortar_item_separacao_bkp_20261012:
        | {
            Args: {
              p_motivo_ocorrencia: string
              p_tarefa_id: string
              p_tenant_id: string
              p_usuario: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_motivo_ocorrencia: string
              p_observacao?: string
              p_tarefa_id: string
              p_tenant_id: string
              p_usuario: string
            }
            Returns: Json
          }
      cortar_item_separacao_bkp_20261103:
        | {
            Args: {
              p_motivo_ocorrencia: string
              p_tarefa_id: string
              p_tenant_id: string
              p_usuario: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_motivo_ocorrencia: string
              p_observacao?: string
              p_tarefa_id: string
              p_tenant_id: string
              p_usuario: string
            }
            Returns: Json
          }
      corte_emitir_autorizacao: {
        Args: {
          p_autorizador_auth_uid: string
          p_dispositivo?: string
          p_ip?: string
          p_login: string
          p_motivo_ocorrencia: string
          p_observacao?: string
          p_quantidade?: number
          p_solicitante_auth_uid: string
          p_tarefa_id: string
        }
        Returns: Json
      }
      corte_pre_validar: {
        Args: { p_ip?: string; p_login: string; p_solicitante_auth_uid: string }
        Returns: Json
      }
      corte_registrar_tentativa: {
        Args: {
          p_autorizador_usuario_id?: string
          p_ip?: string
          p_login: string
          p_motivo_falha: string
          p_solicitante_auth_uid: string
          p_sucesso: boolean
          p_tarefa_id: string
        }
        Returns: Json
      }
      corte_verificar_acesso: {
        Args: {
          p_armazem_id?: string
          p_empresa_id?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      criar_hu_recebimento: {
        Args: {
          p_armazem_id: string
          p_empresa_id: string
          p_movimento_entrada_id?: string
          p_tamanho?: string
          p_tenant_id: string
          p_tipo_hu?: string
          p_usuario_id?: string
        }
        Returns: Json
      }
      criar_movimento_saida_registro: {
        Args: {
          p_box_id?: string
          p_chave_agrupamento: string
          p_empresa_id: string
          p_prioridade: Database["public"]["Enums"]["enum_prioridade_onda"]
          p_rota_id?: string
          p_tenant_id: string
          p_tipo_saida_id: string
          p_veiculo_id?: string
        }
        Returns: string
      }
      cron_alerta_endereco_cancelamento: { Args: never; Returns: Json }
      cron_armz_cancelamento_monitor: { Args: never; Returns: Json }
      cron_disparar_sync_entidade: { Args: never; Returns: undefined }
      cron_liberar_conferencia_automatica: { Args: never; Returns: Json }
      cron_liberar_separacao_automatica: {
        Args: { p_tenant_id?: string }
        Returns: Json
      }
      cron_liberar_separacao_automatica_bkp_20261008: {
        Args: never
        Returns: Json
      }
      cron_liberar_separacao_automatica_bkp_20261012: {
        Args: never
        Returns: Json
      }
      cron_reprocessar_alteracoes_saida: { Args: never; Returns: Json }
      dados_etiqueta_endereco: {
        Args: { p_endereco_ids: string[] }
        Returns: Json
      }
      dados_etiqueta_hu: {
        Args: { p_hu_ids: string[]; p_tenant_id: string }
        Returns: Json
      }
      dashboard_kpis: {
        Args: {
          p_armazem_id?: string
          p_data_fim?: string
          p_data_ini?: string
          p_empresa_id?: string
          p_tenant_id: string
          p_turno_id?: string
        }
        Returns: Json
      }
      dashboard_ocorrencias: {
        Args: {
          p_armazem_id?: string
          p_data_fim?: string
          p_data_ini?: string
          p_empresa_id?: string
          p_limite?: number
          p_tenant_id: string
        }
        Returns: Json
      }
      dashboard_operadores_ativos: {
        Args: {
          p_armazem_id?: string
          p_empresa_id?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      dashboard_ranking_operadores: {
        Args: {
          p_armazem_id?: string
          p_data_fim?: string
          p_data_ini?: string
          p_empresa_id?: string
          p_limite?: number
          p_tenant_id: string
          p_turno_id?: string
        }
        Returns: Json
      }
      dashboard_scorecard_operador: {
        Args: {
          p_data_fim?: string
          p_data_ini?: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      dashboard_tarefas_ativas: {
        Args: {
          p_armazem_id?: string
          p_empresa_id?: string
          p_limite?: number
          p_tenant_id: string
        }
        Returns: Json
      }
      dashboard_tendencia_tarefas: {
        Args: {
          p_armazem_id?: string
          p_data_fim?: string
          p_data_ini?: string
          p_empresa_id?: string
          p_tenant_id: string
          p_turno_id?: string
        }
        Returns: {
          hora: number
          tarefas: number
          unidades: number
        }[]
      }
      desvincular_item_hu: {
        Args: {
          p_hu_item_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      docs_listar_changelog: {
        Args: never
        Returns: {
          data: string
          descricao: string
          detalhes: string
          id: string
          tipo: string
          versao: string
        }[]
      }
      docs_listar_endpoints: {
        Args: { p_grupo?: string }
        Returns: {
          batch_limite: number
          campos: Json
          curl_exemplo: string
          descricao: string
          descricao_longa: string
          endpoint: string
          entidade: string
          grupo: string
          headers_exemplo: Json
          id: string
          metodo: string
          notas: string
          ordem: number
          parametros_query: Json
          payload_exemplo: Json
          response_exemplo: Json
          tags: string[]
          versao_desde: string
        }[]
      }
      docs_listar_enums: {
        Args: { p_categoria?: string }
        Returns: {
          categoria: string
          contexto: string
          descricao: string
          id: string
          ordem: number
          valor: string
        }[]
      }
      docs_listar_erros: {
        Args: never
        Returns: {
          acao_recomendada: string
          codigo: string
          descricao: string
          http_status: number
          id: string
          ordem: number
        }[]
      }
      docs_listar_guias: {
        Args: { p_secao?: string }
        Returns: {
          conteudo: string
          icone: string
          id: string
          ordem: number
          secao: string
          slug: string
          subtitulo: string
          titulo: string
        }[]
      }
      entrada_conferencia_buscar_tarefas: {
        Args: {
          p_empresa_id: string
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: {
          conferido: number
          descricao: string
          fator_caixa: number
          id: string
          ordem_tarefa: number
          quantidade_requerida: number
          sku: string
          status: string
        }[]
      }
      finalizar_armazenagem: {
        Args: {
          p_endereco_destino_id: string
          p_fabricacao: string
          p_hu: string
          p_lote: string
          p_movimento_entrada_id: string
          p_picking_est_maximo?: number
          p_picking_est_minimo?: number
          p_picking_tipo?: Database["public"]["Enums"]["enum_tipo_picking"]
          p_quantidade: number
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario: string
          p_validade: string
        }
        Returns: Json
      }
      finalizar_armazenagem_cancelamento: {
        Args: {
          p_endereco_destino_id: string
          p_picking_est_maximo?: number
          p_picking_est_minimo?: number
          p_picking_tipo?: Database["public"]["Enums"]["enum_tipo_picking"]
          p_quantidade: number
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario: string
        }
        Returns: Json
      }
      finalizar_conferencia_entrada_item: {
        Args: {
          p_fabricacao: string
          p_hu: string
          p_lote: string
          p_quantidade: number
          p_tarefa_id: string
          p_usuario: string
          p_validade: string
        }
        Returns: Json
      }
      finalizar_conferencia_entrada_movimento: {
        Args: {
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_usuario: string
        }
        Returns: Json
      }
      fn_alteracao_saida_liberar_entrada: {
        Args: {
          p_documento_entrada_id: string
          p_motivo: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_alteracao_saida_planejar: {
        Args: {
          p_documentos: string[]
          p_ignorar_alteracao_id?: string
          p_modo?: string
          p_produto_id: string
          p_quantidade: number
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_alterar_documento_saida: {
        Args: {
          p_cancelar_documento?: boolean
          p_codigo_erp: string
          p_empresa_id: string
          p_escopo_documento?: boolean
          p_hash_analise?: string
          p_id_alteracao: string
          p_id_documento_saida?: string
          p_itens: Json
          p_modo?: string
          p_request_id?: string
          p_simular?: boolean
          p_somente_devolucao?: boolean
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_armazem_padrao_empresa: {
        Args: { p_empresa_id: string; p_tenant_id: string }
        Returns: string
      }
      fn_armz_canc_reconciliar: {
        Args: { p_armazem_id?: string; p_tenant_id?: string }
        Returns: Json
      }
      fn_armz_canc_sincronizar: {
        Args: {
          p_empresa_id: string
          p_endereco_id: string
          p_entrada_em?: string
          p_fabricacao: string
          p_hu_id: string
          p_lote: string
          p_produto_id: string
          p_tenant_id: string
          p_validade: string
        }
        Returns: string
      }
      fn_armz_canc_tipo_tarefa_id: {
        Args: { p_tenant_id: string }
        Returns: string
      }
      fn_audit_usuario_atual: { Args: never; Returns: string }
      fn_buscar_dados_armazenagem: {
        Args: { p_ean: string; p_empresa_ids: string[]; p_tenant_id: string }
        Returns: {
          descricao: string
          enderecos_picking: string
          fabricacao: string
          fator_caixa: number
          lote: string
          produto_id: string
          qtd_a_armazenar: number
          qtd_armazenada: number
          qtd_conferida: number
          sku: string
          tarefa_id: string
          validade: string
          varios_pickings: string
        }[]
      }
      fn_buscar_dados_armazenagem_: {
        Args: { p_ean: string; p_empresa_ids: string[]; p_tenant_id: string }
        Returns: {
          descricao: string
          enderecos_picking: string
          fabricacao: string
          lote: string
          produto_id: string
          qtd_a_armazenar: number
          qtd_armazenada: number
          qtd_conferida: number
          sku: string
          tarefa_id: string
          validade: string
          varios_pickings: string
        }[]
      }
      fn_buscar_email_por_login: {
        Args: { p_login: string; p_tenant_id?: string }
        Returns: string
      }
      fn_buscar_endereco_por_codigo: {
        Args: {
          p_armazem_id: string
          p_limite?: number
          p_tenant_id: string
          p_termo: string
        }
        Returns: {
          codigo_endereco: number
          descricao: string
          id: string
        }[]
      }
      fn_cancelar_documento_entrada: {
        Args: {
          p_codigo_erp?: string
          p_documento_entrada_id?: string
          p_empresa_id: string
          p_motivo?: string
          p_solicitado_por?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_cancelar_documento_saida: {
        Args: {
          p_codigo_erp?: string
          p_conexao_id?: string
          p_documento_saida_id?: string
          p_empresa_id: string
          p_idempotency_key?: string
          p_motivo?: string
          p_request_id?: string
          p_solicitado_por?: string
          p_solicitante?: string
          p_tenant_id: string
          p_usuario_id?: string
        }
        Returns: Json
      }
      fn_cancelar_documento_saida_bkp_20261020: {
        Args: {
          p_codigo_erp?: string
          p_documento_saida_id?: string
          p_empresa_id: string
          p_solicitado_por?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_cancelar_documento_saida_v3: {
        Args: {
          p_codigo_erp?: string
          p_conexao_id?: string
          p_documento_saida_id?: string
          p_empresa_id: string
          p_idempotency_key?: string
          p_motivo?: string
          p_request_id?: string
          p_solicitado_por?: string
          p_solicitante?: string
          p_tenant_id: string
          p_usuario_id?: string
        }
        Returns: Json
      }
      fn_cancelar_movimento_entrada: {
        Args: { p_movimento_entrada_id: string; p_tenant_id: string }
        Returns: Json
      }
      fn_cancelar_onda_carregamento: {
        Args: { p_movimento_saida_id: string; p_tenant_id: string }
        Returns: Json
      }
      fn_cancelar_onda_carregamento_bkp_20261103: {
        Args: { p_movimento_saida_id: string; p_tenant_id: string }
        Returns: Json
      }
      fn_cancelar_saida_por_nf_cancelada: {
        Args: {
          p_documento_saida_id: string
          p_empresa_id: string
          p_origem?: string
          p_tenant_id: string
          p_usuario_id?: string
        }
        Returns: Json
      }
      fn_coletor_menu_badges: {
        Args: {
          p_armazem_id?: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_coletor_menu_badges__sem_checagem: {
        Args: {
          p_armazem_id?: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_coletor_metas_operador: {
        Args: { p_periodo?: string; p_tenant_id: string; p_usuario_id: string }
        Returns: Json
      }
      fn_conferencia_buscar_produto_por_barcode: {
        Args: {
          p_codigo_barras: string
          p_movimento_entrada_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_conferencia_validar_onda: {
        Args: {
          p_empresa_id: string
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_consolidar_lms_diario: { Args: { p_data?: string }; Returns: Json }
      fn_consultar_alteracao_saida: {
        Args: {
          p_codigo_erp: string
          p_empresa_id: string
          p_id_alteracao: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_criar_inventario: {
        Args: {
          p_armazem_id: string
          p_chunk_size?: number
          p_descricao: string
          p_empresa_id: string
          p_endereco_id?: string
          p_grupo_produto_id?: string
          p_inventario_id?: string
          p_produto_id?: string
          p_tenant_id: string
          p_tipo_execucao: Database["public"]["Enums"]["enum_execucao_inventario"]
          p_tipo_inventario: Database["public"]["Enums"]["enum_tipo_inventario"]
          p_usuario_id: string
          p_zona_atividade_id?: string
        }
        Returns: Json
      }
      fn_criar_inventario_v2: {
        Args: {
          p_armazem_id: string
          p_bloquear_movimentacao?: boolean
          p_criterio_selecao?: Database["public"]["Enums"]["enum_criterio_selecao_inventario"]
          p_curva?: Database["public"]["Enums"]["enum_curva"]
          p_data_fim_analise?: string
          p_data_inicio_analise?: string
          p_data_planejada?: string
          p_descricao: string
          p_empresa_id: string
          p_endereco_id?: string
          p_grupo_produto_id?: string
          p_max_enderecos_dia?: number
          p_modalidade_apuracao?: string
          p_permite_mesmo_operador_recontagem?: boolean
          p_subgrupo_produto_id?: string
          p_priorizar_picking?: boolean
          p_produto_id?: string
          p_tenant_id: string
          p_tolerancia_pct?: number
          p_tolerancia_unidades?: number
          p_tipo_execucao: Database["public"]["Enums"]["enum_execucao_inventario"]
          p_tipo_inventario: Database["public"]["Enums"]["enum_tipo_inventario"]
          p_usuario_id: string
          p_zona_atividade_id?: string
        }
        Returns: Json
      }
      fn_criar_inventario_v2_bkp_20261103: {
        Args: {
          p_armazem_id: string
          p_bloquear_movimentacao?: boolean
          p_criterio_selecao?: Database["public"]["Enums"]["enum_criterio_selecao_inventario"]
          p_curva?: Database["public"]["Enums"]["enum_curva"]
          p_data_fim_analise?: string
          p_data_inicio_analise?: string
          p_data_planejada?: string
          p_descricao: string
          p_empresa_id: string
          p_endereco_id?: string
          p_grupo_produto_id?: string
          p_max_enderecos_dia?: number
          p_priorizar_picking?: boolean
          p_produto_id?: string
          p_tenant_id: string
          p_tipo_execucao: Database["public"]["Enums"]["enum_execucao_inventario"]
          p_tipo_inventario: Database["public"]["Enums"]["enum_tipo_inventario"]
          p_usuario_id: string
          p_zona_atividade_id?: string
        }
        Returns: Json
      }
      fn_doc_saida_importacao_concluida: {
        Args: {
          p_codigo_erp: string
          p_documento_saida_id: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: boolean
      }
      fn_endereco_cancelamento_com_tarefa: {
        Args: { p_endereco_id: string; p_tenant_id: string }
        Returns: boolean
      }
      fn_endereco_valores_filtro: {
        Args: {
          p_armazem_id: string
          p_tenant_id: string
          p_zona_atividade_id?: string
        }
        Returns: Json
      }
      fn_enderecos_disponiveis_zona: {
        Args: {
          p_busca?: string
          p_limite?: number
          p_nivel?: number
          p_offset?: number
          p_predio?: number
          p_rua?: number
          p_tenant_id: string
          p_zona_atividade_id: string
        }
        Returns: {
          apto: number
          descricao: string
          id: string
          nivel: number
          predio: number
          rua: number
          total_count: number
        }[]
      }
      fn_etiqueta_num: {
        Args: { p_casas?: number; p_valor: number }
        Returns: string
      }
      fn_etiqueta_pad: {
        Args: { p_min?: number; p_valor: number }
        Returns: string
      }
      fn_etiqueta_sanitizar: { Args: { p_valor: string }; Returns: string }
      fn_excluir_documento_entrada: {
        Args: {
          p_documento_entrada_id: string
          p_empresa_id: string
          p_motivo_ocorrencia_id: string
          p_observacao?: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_excluir_documento_saida: {
        Args: {
          p_documento_saida_id: string
          p_empresa_id: string
          p_motivo_ocorrencia_id: string
          p_observacao?: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_excluir_volume_expedicao: {
        Args: {
          p_observacao?: string
          p_usuario_id: string
          p_volume_id: string
        }
        Returns: Json
      }
      fn_gerar_abastecimento: {
        Args: {
          p_armazem_id: string
          p_empresa_id: string
          p_itens?: Json
          p_simular?: boolean
          p_tenant_id: string
          p_tipo: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_gerar_abastecimento_old: {
        Args: {
          p_armazem_id: string
          p_empresa_id: string
          p_simular?: boolean
          p_tenant_id: string
          p_tipo: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_gerar_conferencia_saida: {
        Args: { p_movimento_saida_id: string; p_tenant_id: string }
        Returns: Json
      }
      fn_gerar_conferencia_saida_bkp_20261103: {
        Args: { p_movimento_saida_id: string; p_tenant_id: string }
        Returns: Json
      }
      fn_gerar_tarefas_inventario: {
        Args: {
          p_chunk_size?: number
          p_inventario_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_gerar_tarefas_inventario_internal: {
        Args: {
          p_chunk_size?: number
          p_inventario_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_gerar_tarefas_inventario_internal_bkp_20261103: {
        Args: {
          p_chunk_size?: number
          p_inventario_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_gme_analisar_documentos: {
        Args: { p_documento_entrada_ids: string[]; p_tenant_id: string }
        Returns: Record<string, unknown>
      }
      fn_gme_criar_manual: {
        Args: {
          p_armazem_id: string
          p_box_id: string
          p_confirma_volume: boolean
          p_crossdocking: boolean
          p_documento_entrada_ids: string[]
          p_observacao: string
          p_placa_veiculo: string
          p_tenant_id: string
          p_usuario_id: string
          p_valor_descarga: number
        }
        Returns: Json
      }
      fn_gme_persistir_movimento: {
        Args: {
          p_armazem_id: string
          p_box_id: string
          p_confirma_volume: boolean
          p_crossdocking: boolean
          p_documento_entrada_ids: string[]
          p_empresa_id: string
          p_observacao: string
          p_placa_veiculo: string
          p_tenant_id: string
          p_tipo_entrada_id: string
          p_total_volume: number
          p_usuario_id: string
          p_valor_descarga: number
        }
        Returns: Record<string, unknown>
      }
      fn_gme_processar_automatico: {
        Args: { p_tenant_id: string; p_usuario_id: string }
        Returns: Json
      }
      fn_gme_validar_box: {
        Args: { p_armazem_id: string; p_box_id: string; p_tenant_id: string }
        Returns: undefined
      }
      fn_interceptar_retorno_saida: {
        Args: { p_documento_entrada_id: string }
        Returns: Json
      }
      fn_inventario_buscar_tarefas: {
        Args: {
          p_contagem_inventario: number
          p_empresa_id: string
          p_inventario_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: {
          conferido: number
          descricao: string
          fator_caixa: number
          id: string
          id_local_origem: string
          ordem_tarefa: number
          produto_id: string
          quantidade_requerida: number
          sku: string
          status: string
        }[]
      }
      fn_inventario_cobertura: {
        Args: { p_inventario_id: string; p_tenant_id: string }
        Returns: Json
      }
      fn_inventario_contagem_livre:
        | {
            Args: {
              p_ean: string
              p_endereco_codigo: number
              p_inventario_id: string
              p_quantidade: number
              p_tenant_id: string
              p_usuario_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_ean: string
              p_endereco_codigo: number
              p_fabricacao?: string
              p_id_operacao?: string
              p_inventario_id: string
              p_lote?: string
              p_quantidade: number
              p_tenant_id: string
              p_usuario_id: string
              p_validade?: string
            }
            Returns: Json
          }
      fn_inventario_finalizar_conferencia_endereco: {
        Args: {
          p_endereco_origem_id: string
          p_fabricacao: string
          p_hu: string
          p_lote: string
          p_quantidade: number
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario: string
          p_validade: string
        }
        Returns: string
      }
      fn_inventario_finalizar_geral: {
        Args: {
          p_inventario_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_inventario_itens_elegiveis: {
        Args: {
          p_armazem_id: string
          p_criterio_selecao?: Database["public"]["Enums"]["enum_criterio_selecao_inventario"]
          p_curva?: Database["public"]["Enums"]["enum_curva"]
          p_data_fim_analise?: string
          p_data_inicio_analise?: string
          p_empresa_id: string
          p_endereco_id?: string
          p_grupo_produto_id?: string
          p_produto_id?: string
          p_tenant_id: string
          p_tipo_inventario: Database["public"]["Enums"]["enum_tipo_inventario"]
          p_zona_atividade_id?: string
        }
        Returns: {
          codigo_endereco: number
          endereco_id: string
          estoque_geral_id: string
          ordem_execucao: number
          produto_id: string
          quantidade_total: number
          tipo_endereco: string
        }[]
      }
      fn_inventario_itens_elegiveis_bkp_20261103: {
        Args: {
          p_armazem_id: string
          p_criterio_selecao?: Database["public"]["Enums"]["enum_criterio_selecao_inventario"]
          p_curva?: Database["public"]["Enums"]["enum_curva"]
          p_data_fim_analise?: string
          p_data_inicio_analise?: string
          p_empresa_id: string
          p_endereco_id?: string
          p_grupo_produto_id?: string
          p_produto_id?: string
          p_tenant_id: string
          p_tipo_inventario: Database["public"]["Enums"]["enum_tipo_inventario"]
          p_zona_atividade_id?: string
        }
        Returns: {
          codigo_endereco: number
          endereco_id: string
          estoque_geral_id: string
          ordem_execucao: number
          produto_id: string
          quantidade_total: number
          tipo_endereco: string
        }[]
      }
      fn_inventario_registrar_contagem: {
        Args: {
          p_contagem: number
          p_endereco_origem_id?: string
          p_fabricacao?: string
          p_hu?: string
          p_id_operacao?: string
          p_lote?: string
          p_quantidade: number
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario: string
          p_validade?: string
        }
        Returns: Json
      }
      fn_liberar_armz_carregar_contexto: {
        Args: { p_movimento_entrada_id: string; p_tenant_id: string }
        Returns: Record<string, unknown>
      }
      fn_liberar_armz_concluir_conferencia: {
        Args: {
          p_item_ids: string[]
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_tipo_tarefa_armz_id: string
        }
        Returns: number
      }
      fn_liberar_armz_contar_itens: {
        Args: { p_movimento_entrada_id: string; p_tenant_id: string }
        Returns: Record<string, unknown>
      }
      fn_liberar_armz_criar_tarefas: {
        Args: {
          p_armazem_id: string
          p_automatica: boolean
          p_empresa_id: string
          p_endereco_auto_id: string
          p_item_ids: string[]
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_tipo_tarefa_armz_id: string
          p_usuario_id: string
        }
        Returns: number
      }
      fn_liberar_armz_executar_automatica: {
        Args: {
          p_endereco_auto_id: string
          p_item_ids: string[]
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_tipo_tarefa_armz_id: string
          p_usuario_id: string
        }
        Returns: number
      }
      fn_liberar_armz_finalizar_automatico: {
        Args: {
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: undefined
      }
      fn_liberar_armz_finalizar_manual: {
        Args: {
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: string
      }
      fn_liberar_armz_normalizar_divergentes: {
        Args: { p_itens_divergentes: Json }
        Returns: Json
      }
      fn_liberar_armz_processar_divergentes: {
        Args: {
          p_armazem_id: string
          p_divergentes: Json
          p_empresa_id: string
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: number
      }
      fn_limpar_conferencia_entrada: {
        Args: {
          p_quantidade: number
          p_tarefa_execucao_id: string
          p_tarefa_id: string
          p_tenant_id: string
        }
        Returns: undefined
      }
      fn_marcar_notificacoes_lidas: {
        Args: {
          p_notificacao_ids?: string[]
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_mudanca_picking_pendencias: {
        Args: { p_enderecos: string[]; p_tenant_id: string }
        Returns: Json
      }
      fn_painel_endereco_cancelamento: {
        Args: { p_empresa_id?: string; p_tenant_id: string }
        Returns: Json
      }
      fn_pme_atualizar_situacao_endereco: {
        Args: {
          p_endereco_destino_id: string
          p_endereco_origem_id: string
          p_tenant_id: string
          p_tipo_movimento: number
        }
        Returns: undefined
      }
      fn_pme_baixar_estoque_origem: {
        Args: {
          p_empresa_id: string
          p_endereco_origem_id: string
          p_fabricacao: string
          p_hu_id: string
          p_lote: string
          p_produto_id: string
          p_quantidade: number
          p_tenant_id: string
          p_validade: string
        }
        Returns: undefined
      }
      fn_pme_capturar_saldos_anteriores: {
        Args: {
          p_empresa_id: string
          p_endereco_destino_id: string
          p_endereco_origem_id: string
          p_produto_id: string
          p_tenant_id: string
          p_tipo_movimento: number
        }
        Returns: Record<string, unknown>
      }
      fn_pme_carregar_execucao: {
        Args: { p_tarefa_execucao_id: string }
        Returns: Record<string, unknown>
      }
      fn_pme_creditar_estoque_destino: {
        Args: {
          p_empresa_id: string
          p_endereco_destino_id: string
          p_fabricacao: string
          p_hu_id: string
          p_lote: string
          p_produto_id: string
          p_quantidade: number
          p_tenant_id: string
          p_validade: string
        }
        Returns: undefined
      }
      fn_pme_processar_inventario: {
        Args: {
          p_empresa_id: string
          p_endereco_origem_id: string
          p_fabricacao: string
          p_hu_id: string
          p_id_documento_origem: string
          p_lote: string
          p_produto_id: string
          p_tarefa_id: string
          p_te_id: string
          p_tenant_id: string
          p_tipo_documento_origem: string
          p_tipo_movimento: number
          p_usuario_id: string
          p_validade: string
        }
        Returns: undefined
      }
      fn_pme_processar_normal: {
        Args: {
          p_empresa_id: string
          p_endereco_destino_id: string
          p_endereco_origem_id: string
          p_fabricacao: string
          p_hu_id: string
          p_id_documento_origem: string
          p_lote: string
          p_produto_id: string
          p_quantidade: number
          p_te_id: string
          p_tenant_id: string
          p_tipo_documento_origem: string
          p_tipo_movimento: number
          p_usuario_id: string
          p_validade: string
        }
        Returns: undefined
      }
      fn_posicao_documento_saida: {
        Args: {
          p_codigo_erp?: string
          p_documento_saida_id?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_posicao_os: {
        Args: {
          p_codigo_erp: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      fn_preview_inventario: {
        Args: {
          p_armazem_id: string
          p_criterio_selecao?: Database["public"]["Enums"]["enum_criterio_selecao_inventario"]
          p_curva?: Database["public"]["Enums"]["enum_curva"]
          p_data_fim_analise?: string
          p_data_inicio_analise?: string
          p_empresa_id: string
          p_endereco_id?: string
          p_grupo_produto_id?: string
          p_produto_id?: string
          p_tenant_id: string
          p_tipo_inventario: Database["public"]["Enums"]["enum_tipo_inventario"]
          p_zona_atividade_id?: string
        }
        Returns: Json
      }
      fn_preview_inventario_bkp_20261103: {
        Args: {
          p_armazem_id: string
          p_criterio_selecao?: Database["public"]["Enums"]["enum_criterio_selecao_inventario"]
          p_curva?: Database["public"]["Enums"]["enum_curva"]
          p_data_fim_analise?: string
          p_data_inicio_analise?: string
          p_empresa_id: string
          p_endereco_id?: string
          p_grupo_produto_id?: string
          p_produto_id?: string
          p_tenant_id: string
          p_tipo_inventario: Database["public"]["Enums"]["enum_tipo_inventario"]
          p_zona_atividade_id?: string
        }
        Returns: Json
      }
      fn_produto_atualizar_dados_operacionais: {
        Args: {
          p_camada: number
          p_fator_caixa: number
          p_lastro: number
          p_produto_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_produto_grupos_filtro: {
        Args: { p_empresa_id: string; p_tenant_id: string }
        Returns: {
          codigo_erp: string
          descricao: string
          id: string
          qtd_produtos: number
        }[]
      }
      fn_produto_marcas_distintas: {
        Args: { p_empresa_id?: string; p_tenant_id: string }
        Returns: {
          marca: string
        }[]
      }
      fn_provisionar_tenant_completo: {
        Args: { p_tenant_id: string }
        Returns: Json
      }
      fn_realocar_tarefas_pendentes_picking: {
        Args: { p_movimento_saida_id: string; p_tenant_id: string }
        Returns: number
      }
      fn_realocar_tarefas_pendentes_picking_bkp_20261027: {
        Args: { p_movimento_saida_id: string; p_tenant_id: string }
        Returns: number
      }
      fn_relatorio_documentos_cancelados: {
        Args: {
          p_data_fim: string
          p_data_inicio: string
          p_empresa_id?: string
          p_tenant_id: string
          p_tipo_documento?: string
        }
        Returns: {
          cancelamento_motivo: string
          cancelamento_origem: string
          cancelamento_solicitado_em: string
          codigo_erp: string
          data_documento: string
          empresa_id: string
          id: string
          numero_documento: string
          parceiro_cnpj: string
          parceiro_nome: string
          qtd_itens: number
          status: number
          status_label: string
          tipo_doc_descricao: string
          tipo_documento: string
          valor_total: number
        }[]
      }
      fn_remocao_doc_entrada_analisar: {
        Args: {
          p_documento_entrada_id: string
          p_empresa_id: string
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_remocao_doc_saida_analisar: {
        Args: {
          p_documento_saida_id: string
          p_empresa_id: string
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_remover_doc_movimento_entrada: {
        Args: {
          p_documento_entrada_id: string
          p_empresa_id: string
          p_hash_analise: string
          p_motivo_ocorrencia_id: string
          p_movimento_entrada_id: string
          p_observacao: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_remover_doc_onda_carregamento: {
        Args: {
          p_documento_saida_id: string
          p_empresa_id: string
          p_hash_analise: string
          p_motivo_ocorrencia_id: string
          p_movimento_saida_id: string
          p_observacao: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      fn_resolve_tenant_by_slug: {
        Args: { p_slug: string }
        Returns: {
          ativo: boolean
          id: string
          nome: string
          slug: string
        }[]
      }
      fn_restaurar_bkp_remocao_documento: { Args: never; Returns: number }
      fn_seed_permissoes_corte: {
        Args: { p_tenant_id: string }
        Returns: number
      }
      fn_seed_rbac_para_tenant: {
        Args: { p_tenant_id: string }
        Returns: undefined
      }
      fn_separacao_automatica_pdv: {
        Args: {
          p_empresa_id: string
          p_movimento_saida_id: string
          p_tenant_id: string
        }
        Returns: Database["public"]["CompositeTypes"]["resultado_separacao_pdv"]
        SetofOptions: {
          from: "*"
          to: "resultado_separacao_pdv"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      fn_separacao_endereco_elegivel: {
        Args: {
          p_endereco_id: string
          p_tarefa_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      fn_user_belongs_to_tenant: {
        Args: { p_tenant_id: string }
        Returns: boolean
      }
      fn_usuario_permissoes: {
        Args: { p_usuario_id: string }
        Returns: {
          acao: string
          modulo_codigo: string
        }[]
      }
      fn_usuario_tem_empresa: {
        Args: { p_empresa_id: string }
        Returns: boolean
      }
      fn_usuario_tem_permissao: {
        Args: { p_acao: string; p_modulo_codigo: string; p_usuario_id: string }
        Returns: boolean
      }
      fn_usuario_tenant: { Args: never; Returns: string }
      fn_vincular_tarefas_pendentes_picking: {
        Args: {
          p_endereco_id: string
          p_produto_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      gerar_movimento_entrada: {
        Args: {
          p_armazem_id?: string
          p_box_id?: string
          p_confirma_volume?: boolean
          p_crossdocking?: boolean
          p_documento_entrada_ids?: string[]
          p_modo?: string
          p_observacao?: string
          p_placa_veiculo?: string
          p_tenant_id: string
          p_usuario_id: string
          p_valor_descarga?: number
        }
        Returns: Json
      }
      gerar_onda_separacao: {
        Args: {
          p_box_id?: string
          p_documentos?: string[]
          p_empresa_id: string
          p_modo?: string
          p_prioridade?: Database["public"]["Enums"]["enum_prioridade_onda"]
          p_rota_id?: string
          p_tenant_id: string
          p_usuario_id: string
          p_veiculo_id?: string
        }
        Returns: Json
      }
      gerar_onda_separacao_bkp_20261008: {
        Args: {
          p_box_id?: string
          p_documentos?: string[]
          p_empresa_id: string
          p_modo?: string
          p_prioridade?: Database["public"]["Enums"]["enum_prioridade_onda"]
          p_rota_id?: string
          p_tenant_id: string
          p_usuario_id: string
          p_veiculo_id?: string
        }
        Returns: Json
      }
      gerar_tarefas_armazenagem_c_divergencia: {
        Args: {
          p_motivo_ocorrencia: string
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_usuario: string
        }
        Returns: string
      }
      gerar_tarefas_armazenagem_s_divergencia: {
        Args: { p_movimento_entrada_id: string; p_tenant_id: string }
        Returns: string
      }
      gerar_tarefas_conferencia_entrada: {
        Args: {
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      gerar_tv_token: { Args: never; Returns: string }
      gerar_volumes_expedicao: {
        Args: {
          p_empresa_id: string
          p_etapa_origem?: string
          p_movimento_saida_id: string
          p_quantidade_volumes: number
          p_tenant_id: string
        }
        Returns: Json
      }
      get_current_tenant: { Args: never; Returns: string }
      get_my_tenant_id: { Args: never; Returns: string }
      get_user_tenant_id: { Args: never; Returns: string }
      hu_padrao: { Args: never; Returns: string }
      impressora_elegivel: {
        Args: { p_impressora_id: string }
        Returns: boolean
      }
      integracao_atualizar_teste: {
        Args: {
          p_empresa_id: string
          p_erp_provedor_id: string
          p_erro?: string
          p_tenant_id: string
          p_teste_ok: boolean
        }
        Returns: undefined
      }
      integracao_autenticar_api: {
        Args: { p_chave: string }
        Returns: {
          conexao_id: string
          config_extra: Json
          credenciais: Json
          empresa_id: string
          erp_provedor_id: string
          permitir_reenvio_cancelado: boolean
          rl_limite: number
          rl_modo: string
          rl_reset_em: string
          rl_usado: number
          tenant_id: string
        }[]
      }
      integracao_criar_documento_entrada_alteracao: {
        Args: {
          p_chave_nfe: string
          p_codigo_erp: string
          p_conexao_id?: string
          p_data_emissao: string
          p_data_entrada: string
          p_empresa_id: string
          p_id_alteracao: string
          p_numero_nota: string
          p_parceiro_id: string
          p_payload: Json
          p_payload_hash: string
          p_qtd_volume: number
          p_request_id?: string
          p_status: number
          p_tenant_id: string
          p_tipo_entrada_id: string
          p_valor_total_nota: number
          p_valor_total_prod: number
          p_vendedor?: string
        }
        Returns: Json
      }
      integracao_criar_documento_saida_alteracao: {
        Args: {
          p_codigo_erp: string
          p_conexao_id?: string
          p_data_emissao: string
          p_empresa_id: string
          p_id_alteracao: string
          p_numero_pedido: number
          p_observacao: string
          p_parceiro_id: string
          p_payload: Json
          p_payload_hash: string
          p_request_id?: string
          p_rota_id: string
          p_status: number
          p_tenant_id: string
          p_tipo_pedido_id: string
          p_transportador: string
          p_valor_pedido: number
          p_vendedor?: string
        }
        Returns: Json
      }
      integracao_descartar_fila: {
        Args: {
          p_direcao?: string
          p_empresa_id: string
          p_fila_id: string
          p_tenant_id: string
        }
        Returns: boolean
      }
      integracao_documento_evento_detalhe: {
        Args: {
          p_documento_id: string
          p_empresa_id: string
          p_entidade: string
          p_fonte: string
          p_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_documento_eventos: {
        Args: {
          p_direcao?: string
          p_documento_id: string
          p_empresa_id: string
          p_entidade: string
          p_limite?: number
          p_offset?: number
          p_ordem?: string
          p_somente_problemas?: boolean
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_expurgar_api_controle: { Args: never; Returns: Json }
      integracao_expurgar_api_erro: { Args: never; Returns: Json }
      integracao_finalizar_alteracao: {
        Args: {
          p_alteracao_id: string
          p_documentos_gerados?: Json
          p_motivo?: string
          p_situacao: string
        }
        Returns: undefined
      }
      integracao_get_credenciais: {
        Args: {
          p_empresa_id: string
          p_erp_provedor_id?: string
          p_tenant_id: string
        }
        Returns: {
          conexao_id: string
          config_extra: Json
          credenciais: Json
          erp_provedor_id: string
          tipo_integracao: string
        }[]
      }
      integracao_get_id_interno: {
        Args: {
          p_empresa_id: string
          p_entidade: string
          p_erp_provedor_id?: string
          p_id_externo: string
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_get_regras_api: {
        Args: {
          p_empresa_id: string
          p_erp_provedor_id: string
          p_tenant_id: string
        }
        Returns: {
          atualizado_em: string
          atualizado_por_nome: string
          conexao_id: string
          permitir_reenvio_cancelado: boolean
        }[]
      }
      integracao_get_sync_configs: {
        Args: {
          p_empresa_id?: string
          p_entidade: string
          p_modulo: string
          p_tenant_id?: string
        }
        Returns: {
          config_extra: Json
          config_id: string
          credenciais: Json
          cursor_state: Json
          empresa_id: string
          erp_provedor_id: string
          intervalo_minutos: number
          tenant_id: string
          ultimo_sync_em: string
        }[]
      }
      integracao_get_webhook_info: {
        Args: {
          p_empresa_id: string
          p_erp_provedor_id: string
          p_revelar?: boolean
          p_tenant_id: string
        }
        Returns: {
          conexao_id: string
          tipo_integracao: string
          webhook_ativo: boolean
          webhook_criado_em: string
          webhook_label: string
          webhook_secret_display: string
          webhook_ultimo_uso_em: string
        }[]
      }
      integracao_gravar_documento_entrada: {
        Args: {
          p_cabecalho: Json
          p_conexao_id?: string
          p_empresa_id: string
          p_id_alteracao?: string
          p_itens: Json
          p_payload?: Json
          p_payload_hash?: string
          p_permitir_reenvio_cancelado?: boolean
          p_request_id?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_gravar_documento_saida: {
        Args: {
          p_cabecalho: Json
          p_conexao_id?: string
          p_empresa_id: string
          p_id_alteracao?: string
          p_itens: Json
          p_payload?: Json
          p_payload_hash?: string
          p_permitir_reenvio_cancelado?: boolean
          p_request_id?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_gravar_produtos_lote: {
        Args: {
          p_empresa_id: string
          p_erp_provedor_id: string
          p_itens: Json
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_idempotencia_concluir: {
        Args: {
          p_id: string
          p_resposta_texto: string
          p_status_http: number
          p_tenant_id: string
        }
        Returns: undefined
      }
      integracao_idempotencia_liberar: {
        Args: { p_id: string; p_tenant_id: string }
        Returns: undefined
      }
      integracao_idempotencia_reservar: {
        Args: {
          p_chave: string
          p_conexao_id: string
          p_empresa_id: string
          p_metodo: string
          p_payload_hash: string
          p_request_id: string
          p_rota: string
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_listar_alteracoes: {
        Args: {
          p_codigo_erp: string
          p_empresa_id: string
          p_tenant_id: string
          p_tipo: string
        }
        Returns: Json
      }
      integracao_listar_api_docs: {
        Args: { p_grupo?: string }
        Returns: {
          batch_limite: number
          campos: Json
          descricao: string
          descricao_longa: string
          endpoint: string
          entidade: string
          grupo: string
          id: string
          metodo: string
          notas: string
          ordem: number
          payload_exemplo: Json
          response_exemplo: Json
        }[]
      }
      integracao_listar_fila: {
        Args: {
          p_direcao?: string
          p_empresa_id: string
          p_limite?: number
          p_status?: string
          p_tenant_id: string
        }
        Returns: {
          criado_em: string
          entidade: string
          erp_provedor_id: string
          id: string
          id_externo: string
          max_tentativas: number
          mensagem_erro: string
          processado_em: string
          processar_apos: string
          status: string
          tentativas: number
        }[]
      }
      integracao_listar_logs:
        | {
            Args: {
              p_empresa_id: string
              p_entidade?: string
              p_erp_provedor_id?: string
              p_limite?: number
              p_offset?: number
              p_status?: string
              p_tenant_id: string
            }
            Returns: {
              criado_em: string
              direcao: string
              disparado_por: string
              duracao_ms: number
              entidade: string
              erp_provedor_id: string
              id: string
              id_chamada: string
              mensagem_erro: string
              modulo: string
              operacao: string
              registros_atualizados: number
              registros_buscados: number
              registros_erro: number
              registros_inseridos: number
              status: string
            }[]
          }
        | {
            Args: {
              p_disparado_por?: string
              p_empresa_id: string
              p_entidade?: string
              p_erp_provedor_id?: string
              p_limite?: number
              p_offset?: number
              p_status?: string
              p_tenant_id: string
            }
            Returns: {
              criado_em: string
              direcao: string
              disparado_por: string
              duracao_ms: number
              entidade: string
              erp_provedor_id: string
              id: string
              id_chamada: string
              mensagem_erro: string
              modulo: string
              operacao: string
              registros_atualizados: number
              registros_buscados: number
              registros_erro: number
              registros_inseridos: number
              status: string
            }[]
          }
      integracao_listar_pedidos_pendentes_nf: {
        Args: {
          p_dias_retroativos?: number
          p_empresa_id: string
          p_intervalo_min?: number
          p_limite?: number
          p_max_tentativas?: number
          p_tenant_id: string
        }
        Returns: {
          codigo_erp: string
          documento_saida_id: string
          nf_consultada_em: string
          nf_tentativas: number
          numero_pedido: number
        }[]
      }
      integracao_listar_provedores: {
        Args: never
        Returns: {
          disponivel: boolean
          esquema_credencial: Json
          id: string
          nome: string
          ordem: number
          tipo: string
        }[]
      }
      integracao_listar_sync_configs: {
        Args: {
          p_empresa_id: string
          p_entidade?: string
          p_modulo?: string
          p_tenant_id: string
        }
        Returns: {
          ativo: boolean
          config_id: string
          cursor_state: Json
          direcao: string
          entidade: string
          estrategia: string
          intervalo_minutos: number
          modulo: string
          proximo_sync_em: string
          ultimo_sync_em: string
        }[]
      }
      integracao_log_sync: {
        Args: {
          p_atualizados?: number
          p_buscados?: number
          p_disparado_por?: string
          p_duracao_ms?: number
          p_empresa_id: string
          p_entidade: string
          p_erp_provedor_id: string
          p_erros?: number
          p_id_chamada?: string
          p_inseridos?: number
          p_mensagem_erro?: string
          p_modulo: string
          p_operacao?: string
          p_payload_amostra?: Json
          p_status?: string
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_marcar_exportado: {
        Args: { p_documento_id: string; p_entidade: string }
        Returns: undefined
      }
      integracao_regenerar_webhook_secret: {
        Args: {
          p_empresa_id: string
          p_erp_provedor_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_registrar_alteracao_recusada: {
        Args: {
          p_codigo_erp: string
          p_conexao_id?: string
          p_empresa_id: string
          p_id_alteracao: string
          p_motivo: string
          p_payload: Json
          p_payload_hash: string
          p_request_id?: string
          p_tenant_id: string
          p_tipo: string
        }
        Returns: string
      }
      integracao_registrar_consulta_nf_pedido: {
        Args: {
          p_documento_saida_id: string
          p_empresa_id: string
          p_erro?: string
          p_max_tentativas?: number
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_registrar_erro_api: {
        Args: {
          p_conexao_id: string
          p_empresa_id: string
          p_registro: Json
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_registrar_erro_autenticacao: {
        Args: { p_registro: Json }
        Returns: Json
      }
      integracao_reprocessar_fila: {
        Args: {
          p_direcao?: string
          p_empresa_id: string
          p_fila_id: string
          p_tenant_id: string
        }
        Returns: boolean
      }
      integracao_reprocessar_fila_todos: {
        Args: { p_direcao?: string; p_empresa_id: string; p_tenant_id: string }
        Returns: number
      }
      integracao_resetar_cursor: {
        Args: { p_empresa_id: string; p_entidade: string; p_tenant_id: string }
        Returns: undefined
      }
      integracao_resolver_parceiro: {
        Args: { p_codigo_erp: string; p_tenant_id: string }
        Returns: string
      }
      integracao_resolver_tipo_cfop: {
        Args: {
          p_cfops: string[]
          p_direcao: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: {
          cfop: string
          origem: string
          tipo_id: string
        }[]
      }
      integracao_resolver_webhook: {
        Args: { p_webhook_secret: string }
        Returns: {
          conexao_id: string
          config_extra: Json
          credenciais: Json
          empresa_id: string
          erp_provedor_id: string
          permitir_reenvio_cancelado: boolean
          tenant_id: string
        }[]
      }
      integracao_resumo_sync_hoje: {
        Args: { p_empresa_id: string; p_tenant_id: string }
        Returns: {
          registros_atualizados_hoje: number
          registros_erro_hoje: number
          registros_inseridos_hoje: number
          total_erro: number
          total_parcial: number
          total_sucesso: number
          total_syncs: number
          ultima_entidade: string
          ultimo_status: string
          ultimo_sync_em: string
        }[]
      }
      integracao_retorno_arquivar_fluxo: {
        Args: { p_arquivar?: boolean; p_fluxo_id: string }
        Returns: Json
      }
      integracao_retorno_ativar_fluxo: {
        Args: { p_ativo: boolean; p_fluxo_id: string }
        Returns: Json
      }
      integracao_retorno_catalogo: { Args: never; Returns: Json }
      integracao_retorno_config: {
        Args: { p_empresa_id: string; p_tenant_id: string }
        Returns: Json
      }
      integracao_retorno_contexto_documento: {
        Args: {
          p_documento_id: string
          p_empresa_id: string
          p_entidade: string
          p_evento?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_retorno_definir_motor: {
        Args: { p_empresa_id: string; p_motor: string; p_tenant_id: string }
        Returns: Json
      }
      integracao_retorno_descartar: {
        Args: { p_execucao_id: string; p_motivo?: string }
        Returns: Json
      }
      integracao_retorno_documentos_recentes: {
        Args: {
          p_busca?: string
          p_combinador?: string
          p_empresa_id: string
          p_evento: string
          p_filtros?: Json
          p_limite?: number
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_retorno_execucoes_documento: {
        Args: {
          p_documento_id: string
          p_empresa_id: string
          p_entidade: string
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_retorno_executar: {
        Args: {
          p_descartar_bloqueios?: boolean
          p_documento_id: string
          p_fluxo_id: string
          p_modo?: string
          p_usar_rascunho?: boolean
        }
        Returns: Json
      }
      integracao_retorno_listar_destinos: {
        Args: { p_empresa_id: string; p_tenant_id: string }
        Returns: Json
      }
      integracao_retorno_listar_execucoes: {
        Args: {
          p_empresa_id: string
          p_filtros?: Json
          p_limite?: number
          p_offset?: number
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_retorno_listar_fluxos: {
        Args: {
          p_empresa_id: string
          p_incluir_arquivados?: boolean
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_retorno_listar_mapa: {
        Args: { p_empresa_id: string; p_fluxo_id?: string; p_tenant_id: string }
        Returns: Json
      }
      integracao_retorno_obter_execucao: {
        Args: { p_execucao_id: string }
        Returns: Json
      }
      integracao_retorno_obter_fluxo: {
        Args: { p_fluxo_id: string }
        Returns: Json
      }
      integracao_retorno_pode_editar: {
        Args: { p_empresa_id: string; p_tenant_id: string }
        Returns: boolean
      }
      integracao_retorno_publicar_fluxo: {
        Args: { p_ativar?: boolean; p_fluxo_id: string }
        Returns: Json
      }
      integracao_retorno_reprocessar: {
        Args: { p_a_partir_no?: string; p_execucao_id: string }
        Returns: Json
      }
      integracao_retorno_restaurar_versao: {
        Args: { p_fluxo_id: string; p_versao: number }
        Returns: Json
      }
      integracao_retorno_salvar_destino: {
        Args: {
          p_destino: Json
          p_empresa_id: string
          p_remover_segredo?: boolean
          p_segredo?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_retorno_salvar_fluxo: {
        Args: { p_empresa_id: string; p_fluxo: Json; p_tenant_id: string }
        Returns: Json
      }
      integracao_retorno_salvar_mapa: {
        Args: {
          p_dominio: string
          p_empresa_id: string
          p_fluxo_id: string
          p_itens: Json
          p_tenant_id: string
        }
        Returns: Json
      }
      integracao_retorno_svc_atualizar_documento: {
        Args: {
          p_execucao_id: string
          p_marcar_exportado?: boolean
          p_status_integracao: string
        }
        Returns: Json
      }
      integracao_retorno_svc_concluir: {
        Args: { p_execucao_id: string; p_resultado: Json }
        Returns: Json
      }
      integracao_retorno_svc_destino_resultado: {
        Args: { p_destino_id: string; p_erro?: string; p_sucesso: boolean }
        Returns: Json
      }
      integracao_retorno_svc_destino_teste: {
        Args: { p_destino_id: string }
        Returns: Json
      }
      integracao_retorno_svc_notificar: {
        Args: {
          p_cor?: string
          p_descricao: string
          p_execucao_id: string
          p_titulo: string
        }
        Returns: Json
      }
      integracao_retorno_svc_reservar: {
        Args: { p_execucao_id?: string; p_limite?: number }
        Returns: Json
      }
      integracao_retorno_svc_teste_registrar: {
        Args: {
          p_caminho: string
          p_chave: string
          p_corpo: string
          p_headers: Json
          p_metodo: string
          p_query: Json
          p_status: number
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_retorno_svc_token_valido: {
        Args: { p_token: string }
        Returns: boolean
      }
      integracao_retorno_validar_fluxo: {
        Args: { p_definicao: Json; p_empresa_id: string; p_tenant_id: string }
        Returns: Json
      }
      integracao_retorno_verificar_envio: {
        Args: { p_documento_id: string; p_fluxo_id: string }
        Returns: Json
      }
      integracao_retorno_versoes_fluxo: {
        Args: { p_fluxo_id: string }
        Returns: Json
      }
      integracao_salvar_conexao: {
        Args: {
          p_ativo?: boolean
          p_config_extra?: Json
          p_credenciais: Json
          p_empresa_id: string
          p_erp_provedor_id: string
          p_tenant_id: string
          p_tipo_integracao?: string
          p_usuario_id?: string
        }
        Returns: string
      }
      integracao_save_cursor: {
        Args: {
          p_concluido?: boolean
          p_cursor: Json
          p_empresa_id: string
          p_entidade: string
          p_tenant_id: string
        }
        Returns: undefined
      }
      integracao_set_reenvio_cancelado: {
        Args: {
          p_empresa_id: string
          p_erp_provedor_id: string
          p_permitir: boolean
          p_tenant_id: string
        }
        Returns: boolean
      }
      integracao_toggle_webhook: {
        Args: {
          p_ativo: boolean
          p_empresa_id: string
          p_erp_provedor_id: string
          p_tenant_id: string
        }
        Returns: boolean
      }
      integracao_upsert_documento_entrada: {
        Args: {
          p_chave_nfe: string
          p_codigo_erp: string
          p_data_emissao: string
          p_data_entrada: string
          p_empresa_id: string
          p_numero_nota: string
          p_parceiro_id: string
          p_permitir_reenvio_cancelado?: boolean
          p_qtd_volume: number
          p_status: number
          p_tenant_id: string
          p_tipo_entrada_id: string
          p_valor_total_nota: number
          p_valor_total_prod: number
          p_vendedor?: string
        }
        Returns: string
      }
      integracao_upsert_documento_entrada_item: {
        Args: {
          p_documento_entrada_id: string
          p_produto_id: string
          p_quantidade: number
          p_tenant_id: string
          p_valor_total: number
          p_valor_unidade: number
        }
        Returns: string
      }
      integracao_upsert_documento_entrada_item_lote: {
        Args: {
          p_documento_entrada_item_id: string
          p_fabricacao: string
          p_lote: string
          p_quantidade: number
          p_serie?: string
          p_tenant_id: string
          p_validade: string
        }
        Returns: string
      }
      integracao_upsert_documento_saida: {
        Args: {
          p_codigo_erp: string
          p_data_emissao: string
          p_empresa_id: string
          p_numero_pedido: number
          p_observacao: string
          p_parceiro_id: string
          p_permitir_reenvio_cancelado?: boolean
          p_rota_id: string
          p_status: number
          p_tenant_id: string
          p_tipo_pedido_id: string
          p_transportador: string
          p_valor_pedido: number
          p_vendedor?: string
        }
        Returns: string
      }
      integracao_upsert_documento_saida_item: {
        Args: {
          p_documento_saida_id: string
          p_produto_id: string
          p_quantidade: number
          p_tenant_id: string
          p_valor_total: number
          p_valor_unit: number
        }
        Returns: string
      }
      integracao_upsert_documento_saida_item_lote: {
        Args: {
          p_documento_saida_item_id: string
          p_fabricacao: string
          p_lote: string
          p_quantidade: number
          p_serie?: string
          p_tenant_id: string
          p_validade: string
        }
        Returns: string
      }
      integracao_upsert_documento_saida_nf: {
        Args: {
          p_chave_nfe: string
          p_data_cancelamento: string
          p_data_emissao: string
          p_data_saida: string
          p_empresa_id: string
          p_erp_provedor_id: string
          p_finalidade: string
          p_id_externo: string
          p_id_pedido_externo: string
          p_id_transportadora_externo: string
          p_modalidade_frete: string
          p_modelo: string
          p_numero_nf: string
          p_qtd_itens: number
          p_serie: string
          p_situacao: string
          p_sync_log_id?: string
          p_tenant_id: string
          p_tipo_ambiente: string
          p_valor_frete: number
          p_valor_produtos: number
          p_valor_total_nf: number
        }
        Returns: Json
      }
      integracao_upsert_documento_saida_nf_bkp_20261008: {
        Args: {
          p_chave_nfe: string
          p_data_cancelamento: string
          p_data_emissao: string
          p_data_saida: string
          p_empresa_id: string
          p_erp_provedor_id: string
          p_finalidade: string
          p_id_externo: string
          p_id_pedido_externo: string
          p_id_transportadora_externo: string
          p_modalidade_frete: string
          p_modelo: string
          p_numero_nf: string
          p_qtd_itens: number
          p_serie: string
          p_situacao: string
          p_sync_log_id?: string
          p_tenant_id: string
          p_tipo_ambiente: string
          p_valor_frete: number
          p_valor_produtos: number
          p_valor_total_nf: number
        }
        Returns: Json
      }
      integracao_upsert_embalagem: {
        Args: {
          p_altura: number
          p_ativo: boolean
          p_codigo_erp: string
          p_comprimento: number
          p_ean: string
          p_embalagem: string
          p_empresa_id: string
          p_fator: number
          p_largura: number
          p_peso_bruto: number
          p_peso_liq: number
          p_produto_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_upsert_grupo_produto: {
        Args: {
          p_ativo?: boolean
          p_codigo_erp: string
          p_descricao: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_upsert_id_map: {
        Args: {
          p_codigo_externo?: string
          p_empresa_id: string
          p_entidade: string
          p_erp_provedor_id: string
          p_id_externo: string
          p_id_interno: string
          p_tenant_id: string
        }
        Returns: undefined
      }
      integracao_upsert_parceiro: {
        Args: {
          p_ativo: boolean
          p_bairro: string
          p_cep: string
          p_cidade: string
          p_cnpj: string
          p_codigo_erp: string
          p_codigo_erp_omie?: string
          p_complemento: string
          p_contato?: string
          p_email: string
          p_empresa_id: string
          p_endereco: string
          p_estado: string
          p_inscricao_estadual?: string
          p_nome_fantasia: string
          p_numero: string
          p_razao_social: string
          p_rota_id?: string
          p_telefone: string
          p_tenant_id: string
          p_tipo_parceiro: string
        }
        Returns: string
      }
      integracao_upsert_parceiro_: {
        Args: {
          p_ativo: boolean
          p_bairro: string
          p_cep: string
          p_cidade: string
          p_cnpj: string
          p_codigo_erp: string
          p_complemento: string
          p_email: string
          p_empresa_id: string
          p_endereco: string
          p_estado: string
          p_nome_fantasia: string
          p_numero: string
          p_razao_social: string
          p_rota_id?: string
          p_telefone: string
          p_tenant_id: string
          p_tipo_parceiro: string
        }
        Returns: string
      }
      integracao_upsert_produto: {
        Args: {
          p_ativo: boolean
          p_codigo_erp: string
          p_descricao: string
          p_empresa_id: string
          p_grupo_id?: string
          p_marca: string
          p_parceiro_id: string
          p_peso_bruto?: number
          p_peso_liquido?: number
          p_peso_variavel: boolean
          p_preco_custo: number
          p_referencia: string
          p_sku: string
          p_tenant_id: string
          p_tipo_controle: string
          p_tipo_separacao: string
          p_url_imagem?: string
          p_usa_picking: boolean
          p_varios_pickings: boolean
        }
        Returns: {
          inserido: boolean
          produto_id: string
        }[]
      }
      integracao_upsert_produto_: {
        Args: {
          p_ativo: boolean
          p_codigo_erp: string
          p_descricao: string
          p_empresa_id: string
          p_grupo_id?: string
          p_marca: string
          p_parceiro_id: string
          p_peso_variavel: boolean
          p_preco_custo: number
          p_referencia: string
          p_sku: string
          p_tenant_id: string
          p_tipo_controle: string
          p_tipo_separacao: string
          p_usa_picking: boolean
          p_varios_pickings: boolean
        }
        Returns: {
          inserido: boolean
          produto_id: string
        }[]
      }
      integracao_upsert_rota: {
        Args: {
          p_armazem_id: string
          p_ativo?: boolean
          p_codigo_erp: string
          p_descricao: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_upsert_subgrupo_produto: {
        Args: {
          p_ativo?: boolean
          p_codigo_erp: string
          p_descricao: string
          p_empresa_id: string
          p_grupo_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_upsert_sync_config: {
        Args: {
          p_ativo?: boolean
          p_cursor_state?: Json
          p_direcao?: string
          p_empresa_id: string
          p_entidade: string
          p_erp_conexao_id?: string
          p_estrategia?: string
          p_intervalo_minutos?: number
          p_modulo: string
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_upsert_tipo_entrada: {
        Args: {
          p_ativo?: boolean
          p_codigo_erp: string
          p_descricao: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: string
      }
      integracao_upsert_tipo_saida: {
        Args: {
          p_ativo?: boolean
          p_codigo_erp: string
          p_conferencia_checkout?: boolean
          p_descricao: string
          p_empresa_id: string
          p_realiza_conferencia?: boolean
          p_separa_pulmao?: boolean
          p_tenant_id: string
        }
        Returns: string
      }
      is_platform_support: {
        Args: { p_auth_user_id: string }
        Returns: boolean
      }
      liberar_armazenagem: {
        Args: {
          p_item_ids?: string[]
          p_itens_divergentes?: Json
          p_modo?: string
          p_movimento_entrada_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      liberar_onda_separacao: {
        Args: {
          p_empresa_id: string
          p_ignorar_shelf_life?: boolean
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      liberar_onda_separacao_bkp_20261012: {
        Args: {
          p_empresa_id: string
          p_ignorar_shelf_life?: boolean
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      liberar_onda_separacao_bkp_20261020: {
        Args: {
          p_empresa_id: string
          p_ignorar_shelf_life?: boolean
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      liberar_recebimento_erro_transporte: {
        Args: {
          p_motivo_ocorrencia_id: string
          p_movimento_entrada_id: string
          p_observacao?: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      listar_etiqueta_templates: {
        Args: { p_empresa_id?: string; p_tipo: string }
        Returns: {
          altura_mm: number
          ativo: boolean
          campos: Json
          com_cabecalho: boolean
          com_logo: boolean
          corpo_epl: string | null
          corpo_tspl: string | null
          corpo_zpl: string
          created_at: string
          created_by: string | null
          direcao_seta: string
          duas_colunas: boolean
          empresa_id: string | null
          escala_fonte: number
          id: string
          intervalo_colunas_mm: number
          largura_mm: number
          linguagem_padrao: string
          linguagens_suportadas: string[]
          logo_url: string | null
          nome: string
          orientacao: string
          padrao: boolean
          tamanho: string
          tenant_id: string
          tipo: string
          updated_at: string
          updated_by: string | null
          versao: number
        }[]
        SetofOptions: {
          from: "*"
          to: "etiqueta_template"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      listar_impressoras_disponiveis: {
        Args: { p_armazem_id: string }
        Returns: Json
      }
      listar_itens_hu: {
        Args: { p_hu_id: string; p_tenant_id: string }
        Returns: Json
      }
      listar_movimentos_entrada: {
        Args: {
          p_box_id?: string
          p_data_ate?: string
          p_data_de?: string
          p_empresa_id?: string
          p_numero_movimento?: number
          p_numero_nf?: string
          p_page?: number
          p_page_size?: number
          p_parceiro_codigo_erp?: string
          p_placa_veiculo?: string
          p_sku?: string
          p_status?: string
          p_tenant_id: string
          p_tipo_entrada_id?: string
        }
        Returns: {
          box_descricao: string
          created_at: string
          id: string
          numero_movimento: number
          operador_nome: string
          parceiro_nome: string
          status: string
          tipo_entrada_descricao: string
          total_armazenado: number
          total_conferido: number
          total_esperado: number
          total_itens: number
          total_registros: number
        }[]
      }
      listar_ondas_carregamento: {
        Args: {
          p_data_ate?: string
          p_data_de?: string
          p_empresa_id?: string
          p_numero_documento?: number
          p_numero_nf?: string
          p_numero_onda?: number
          p_page?: number
          p_page_size?: number
          p_parceiro_codigo_erp?: string
          p_parceiro_nome?: string
          p_sku?: string
          p_status?: string
          p_tenant_id: string
          p_tipo_saida_id?: string
          p_transportador?: string
          p_vendedor?: string
        }
        Returns: {
          box_descricao: string
          data_emissao: string
          id: string
          motorista: string
          numero_onda: number
          operador_nome: string
          parceiro_nome: string
          prioridade: string
          rota_descricao: string
          status: string
          total_conferido: number
          total_cortado: number
          total_esperado: number
          total_itens: number
          total_pedidos: number
          total_registros: number
          total_separado: number
          veiculo_placa: string
        }[]
      }
      marcar_agents_offline: { Args: never; Returns: undefined }
      obter_config_impressao: { Args: { p_agent_id: string }; Returns: Json }
      obter_template_renderizado: {
        Args: { p_dados: Json; p_linguagem?: string; p_template_id: string }
        Returns: Json
      }
      preparar_dados_agrupamento: {
        Args: {
          p_documentos: string[]
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: undefined
      }
      processar_movimento_estoque: {
        Args: { p_tarefa_execucao_id: string }
        Returns: undefined
      }
      recebimento_buscar_movimentos: {
        Args: {
          p_armazem_id?: string
          p_empresa_id: string
          p_tenant_id: string
          p_usuario_id?: string
        }
        Returns: {
          box: string
          conferencia_iniciada_em: string
          conferente_nome: string
          confirma_volume: boolean
          created_at: string
          crossdocking: boolean
          devolucao: boolean
          id: string
          iniciado_pelo_usuario: boolean
          notas: string
          numero_movimento: number
          parceiro: string
          parceiro_busca: string
          placa_veiculo: string
          prioridade: string
          qtd_documentos: number
          qtd_itens: number
          qtd_itens_pendentes: number
          status: string
          tipo_entrada: string
          tipo_entrada_id: string
          total_volume: number
          total_volume_conferido: number
        }[]
      }
      regenerar_chave_api_agent: { Args: { p_agent_id: string }; Returns: Json }
      registrar_heartbeat_agent: {
        Args: {
          p_agent_id: string
          p_hostname?: string
          p_impressoras_status?: Json
          p_ip_local?: string
          p_sistema_operacional?: string
          p_versao?: string
        }
        Returns: Json
      }
      registrar_ocorrencia_operacional: {
        Args: {
          p_armazem_id: string
          p_categoria?: string
          p_documento_origem_id?: string
          p_empresa_id: string
          p_endereco_id?: string
          p_etapa_ocorrencia: string
          p_lote?: string
          p_motivo_ocorrencia_id?: string
          p_observacao?: string
          p_prioridade?: string
          p_produto_id?: string
          p_quantidade_esperada?: number
          p_quantidade_real?: number
          p_tarefa_execucao_id?: string
          p_tarefa_id?: string
          p_tenant_id: string
          p_tipo_documento_origem?: string
          p_tipo_ocorrencia: string
          p_usuario_causador_id?: string
          p_usuario_criador_id?: string
          p_validade?: string
        }
        Returns: Json
      }
      reimprimir_etiqueta: {
        Args: {
          p_impressora_id?: string
          p_job_original_id: string
          p_quantidade_copias?: number
        }
        Returns: Json
      }
      resolver_etiqueta_template: {
        Args: { p_empresa_id?: string; p_tipo: string }
        Returns: {
          altura_mm: number
          ativo: boolean
          campos: Json
          com_cabecalho: boolean
          com_logo: boolean
          corpo_epl: string | null
          corpo_tspl: string | null
          corpo_zpl: string
          created_at: string
          created_by: string | null
          direcao_seta: string
          duas_colunas: boolean
          empresa_id: string | null
          escala_fonte: number
          id: string
          intervalo_colunas_mm: number
          largura_mm: number
          linguagem_padrao: string
          linguagens_suportadas: string[]
          logo_url: string | null
          nome: string
          orientacao: string
          padrao: boolean
          tamanho: string
          tenant_id: string
          tipo: string
          updated_at: string
          updated_by: string | null
          versao: number
        }[]
        SetofOptions: {
          from: "*"
          to: "etiqueta_template"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      retirar_onda_separacao: {
        Args: {
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      rpc_coletor_abastecimento_confirmar_coleta: {
        Args: {
          p_empresa_id: string
          p_endereco_origem_id: string
          p_quantidade: number
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      rpc_coletor_abastecimento_confirmar_entrega: {
        Args: {
          p_empresa_id: string
          p_endereco_destino_id: string
          p_quantidade: number
          p_tarefa_execucao_id: string
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      rpc_coletor_abastecimento_listar_tarefas: {
        Args: { p_empresa_id: string; p_tenant_id: string }
        Returns: {
          coleta_pendente: boolean
          criado_em: string
          descricao: string
          destino_apto: number
          destino_nivel: number
          destino_predio: number
          destino_rua: number
          endereco_destino_desc: string
          endereco_destino_id: string
          endereco_origem_desc: string
          endereco_origem_id: string
          origem_apto: number
          origem_nivel: number
          origem_predio: number
          origem_rua: number
          prioridade_tarefa: string
          produto_id: string
          qtd_coletada: number
          qtd_restante: number
          quantidade_executada: number
          quantidade_requerida: number
          referencia: string
          saldo_origem: number
          sku: string
          status_tarefa: string
          tarefa_execucao_id: string
          tarefa_id: string
        }[]
      }
      rpc_coletor_armazenagem_buscar_tarefa: {
        Args: {
          p_codigo_scan: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: {
          produto_descricao: string
          produto_id: string
          quantidade_armazenada: number
          quantidade_requerida: number
          quantidade_restante: number
          tarefa_id: string
        }[]
      }
      rpc_coletor_armazenagem_dashboard: {
        Args: { p_empresa_id: string; p_tenant_id: string }
        Returns: {
          documentos_pendentes: number
          percentual_concluido: number
          produtos_pendentes: number
          total_a_armazenar: number
          total_armazenado: number
        }[]
      }
      rpc_coletor_armazenagem_destino: {
        Args: {
          p_armazem_id: string
          p_empresa_id: string
          p_produto_id: string
          p_quantidade?: number
          p_tarefa_id?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      rpc_coletor_armazenagem_execucao: {
        Args: {
          p_empresa_id: string
          p_produto_id: string
          p_tenant_id: string
        }
        Returns: {
          estoque_picking: number
          estoque_pulmao: number
          total_a_armazenar: number
          total_armazenado: number
        }[]
      }
      rpc_coletor_armazenagem_itens_movimento: {
        Args: {
          p_empresa_id: string
          p_movimento_entrada_id: string
          p_tenant_id: string
        }
        Returns: {
          descricao: string
          fabricacao: string
          fator_caixa: number
          lote: string
          movimento_entrada_item_id: string
          picking_apto: number
          picking_endereco_desc: string
          picking_endereco_id: string
          picking_est_maximo: number
          picking_est_minimo: number
          picking_nivel: number
          picking_ok: boolean
          picking_predio: number
          picking_rua: number
          produto_id: string
          qtd_restante: number
          quantidade_executada: number
          quantidade_requerida: number
          referencia: string
          saldo_picking: number
          sku: string
          tarefa_id: string
          validade: string
          varios_pickings: boolean
        }[]
      }
      rpc_coletor_armazenagem_listar_movimentos: {
        Args: {
          p_armazem_id?: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: {
          box_descricao: string
          created_at: string
          crossdocking: boolean
          devolucao: boolean
          itens_armazenados: number
          itens_pendentes: number
          movimento_entrada_id: string
          notas: string
          numero_movimento: number
          parceiro: string
          parceiro_busca: string
          parceiro_nome: string
          percentual_concluido: number
          placa_veiculo: string
          prioridade: string
          qtd_documentos: number
          qtd_total_executada: number
          qtd_total_requerida: number
          status_movimento: string
          tipo_entrada: string
          tipo_entrada_id: string
          total_itens: number
        }[]
      }
      rpc_coletor_armazenagem_listar_movimentos_bkp_20261002: {
        Args: { p_empresa_id: string; p_tenant_id: string }
        Returns: {
          box_descricao: string
          created_at: string
          itens_armazenados: number
          itens_pendentes: number
          movimento_entrada_id: string
          numero_movimento: number
          percentual_concluido: number
          qtd_total_executada: number
          qtd_total_requerida: number
          status_movimento: string
          total_itens: number
        }[]
      }
      rpc_coletor_armz_cancelamento_dashboard: {
        Args: {
          p_armazem_id?: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      rpc_coletor_armz_cancelamento_itens: {
        Args: {
          p_armazem_id?: string
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: {
          armazem_id: string
          descricao: string
          endereco_origem_desc: string
          endereco_origem_id: string
          entrada_em: string
          fabricacao: string
          fator_caixa: number
          horas_parado: number
          hu_id: string
          lote: string
          ordem: number
          picking_apto: number
          picking_endereco_desc: string
          picking_endereco_id: string
          picking_est_maximo: number
          picking_est_minimo: number
          picking_nivel: number
          picking_ok: boolean
          picking_predio: number
          picking_rua: number
          prazo_horas: number
          prioridade_tarefa: string
          produto_id: string
          qtd_restante: number
          quantidade_executada: number
          quantidade_requerida: number
          referencia: string
          saldo_origem: number
          saldo_picking: number
          sku: string
          status_prazo: string
          tarefa_id: string
          validade: string
          varios_pickings: boolean
        }[]
      }
      rpc_coletor_transferencia_picking: {
        Args: {
          p_armazem_id: string
          p_empresa_id: string
          p_endereco_origem_id?: string
          p_produto_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      rpc_historico_movimento_com_saldo: {
        Args: {
          p_apto?: number
          p_armazem_id?: string
          p_data_fim: string
          p_data_inicio: string
          p_empresa_id: string
          p_nivel?: number
          p_predio?: number
          p_rua?: number
          p_sku?: string
          p_tenant_id: string
          p_tipo_mov?: number
        }
        Returns: {
          criado_em: string
          endereco_destino: string
          endereco_origem: string
          estorno_da_execucao_id: string
          hu_id: string
          id: string
          lote: string
          produto_descricao: string
          quantidade: number
          saldo_anterior_destino: number
          saldo_anterior_origem: number
          saldo_final: number
          saldo_global_anterior: number
          saldo_global_posterior: number
          saldo_inicial: number
          saldo_posterior_destino: number
          saldo_posterior_origem: number
          sku: string
          tarefa_execucao_id: string
          tarefa_execucao_status: string
          tipo_documento_origem: string
          tipo_movimento: number
          tipo_tarefa_codigo: string
          tipo_tarefa_descricao: string
          usuario_nome: string
        }[]
      }
      rpc_mapear_picking: {
        Args: {
          p_armazem_id: string
          p_empresa_id: string
          p_endereco_id: string
          p_est_maximo: number
          p_est_minimo: number
          p_produto_id: string
          p_tenant_id: string
          p_tipo_picking: Database["public"]["Enums"]["enum_tipo_picking"]
        }
        Returns: Json
      }
      rpc_mapear_picking_bkp_20261020: {
        Args: {
          p_armazem_id: string
          p_empresa_id: string
          p_endereco_id: string
          p_est_maximo: number
          p_est_minimo: number
          p_produto_id: string
          p_tenant_id: string
          p_tipo_picking: Database["public"]["Enums"]["enum_tipo_picking"]
        }
        Returns: Json
      }
      rpc_mudanca_picking_executar: {
        Args: {
          p_decisoes?: Json
          p_destino_id: string
          p_origem_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      rpc_mudanca_picking_preview: {
        Args: { p_origem_id: string; p_tenant_id: string }
        Returns: Json
      }
      rpc_onda_pendencias_picking: {
        Args: { p_movimento_saida_ids: string[]; p_tenant_id: string }
        Returns: {
          abastecimento_pendente: boolean
          endereco: string
          endereco_id: string
          motivo_pendencia: string
          movimento_saida_id: string
          movimento_saida_item_id: string
          produto: string
          produto_id: string
          quantidade_pendente: number
          saldo_endereco: number
          saldo_pulmao: number
          situacao_saldo: string
          sku: string
          tarefa_id: string
        }[]
      }
      rpc_painel_tv_operacional: { Args: { p_tv_token: string }; Returns: Json }
      rpc_painel_tv_vendas: { Args: { p_tv_token: string }; Returns: Json }
      rpc_produto_listagem: {
        Args: {
          p_com_total?: boolean
          p_descricao?: string
          p_ean?: string
          p_empresa_id: string
          p_grupo_id?: string
          p_limit?: number
          p_marca?: string
          p_offset?: number
          p_parceiro_id?: string
          p_referencia?: string
          p_sem_ean?: boolean
          p_sku?: string
          p_subgrupo_id?: string
          p_tenant_id: string
        }
        Returns: {
          ativo: boolean
          camada: number
          codigo_erp: string
          curva_acesso: Database["public"]["Enums"]["enum_curva"]
          curva_venda: Database["public"]["Enums"]["enum_curva"]
          descricao: string
          dias_shelf: number
          empresa_id: string
          fator_caixa: number
          foto: string
          grupo_descricao: string
          grupo_id: string
          id: string
          lastro: number
          marca: string
          parceiro_id: string
          parceiro_nome: string
          peso_bruto: number
          peso_liquido: number
          peso_variavel: boolean
          preco_custo: number
          referencia: string
          shelf_devolucao: number
          shelf_entrada: number
          sku: string
          subgrupo_descricao: string
          subgrupo_id: string
          tem_ean: boolean
          tenant_id: string
          tipo_controle: Database["public"]["Enums"]["enum_tipo_controle"]
          tipo_separacao: Database["public"]["Enums"]["enum_tipo_separacao"]
          tolerancia: number
          total_count: number
          url_imagem: string
          usa_picking: boolean
          varios_pickings: boolean
        }[]
      }
      rpc_produto_regra_padrao_aplicar: {
        Args: { p_empresa_id: string; p_simular?: boolean }
        Returns: Json
      }
      rpc_produto_regra_padrao_listar: {
        Args: { p_empresa_id: string }
        Returns: {
          ativo: boolean
          atualizado_por: string
          campo: string
          modo: string
          observacao: string
          updated_at: string
          valor: Json
        }[]
      }
      rpc_produto_regra_padrao_remover: {
        Args: { p_campo: string; p_empresa_id: string }
        Returns: Json
      }
      rpc_produto_regra_padrao_salvar: {
        Args: {
          p_ativo?: boolean
          p_campo: string
          p_empresa_id: string
          p_modo: string
          p_observacao?: string
          p_valor: Json
        }
        Returns: Json
      }
      rpc_relatorio_baixo_giro: {
        Args: {
          p_armazem_id?: string
          p_classificacao?: string
          p_dias_baixo_giro?: number
          p_dias_obsoleto?: number
          p_empresa_id: string
          p_fuso?: string
          p_grupo_id?: string
          p_limit?: number
          p_marca?: string
          p_offset?: number
          p_ordenacao?: string
          p_saldo_minimo?: number
          p_sku?: string
          p_subgrupo_id?: string
          p_tenant_id: string
        }
        Returns: {
          classificacao: string
          custo_total: number
          descricao: string
          dias_parado: number
          entrada_mais_antiga: string
          grupo_descricao: string
          grupo_id: string
          marca: string
          nunca_saiu: boolean
          preco_custo: number
          produto_id: string
          qtd_baixo_giro: number
          qtd_obsoleto: number
          qtd_posicoes: number
          qtd_sem_custo: number
          qtd_sem_movimento: number
          saldo: number
          saldo_bloqueado: number
          sku: string
          subgrupo_descricao: string
          subgrupo_id: string
          total_custo: number
          total_registros: number
          total_saldo: number
          ultima_saida: string
        }[]
      }
      rpc_relatorio_ciclo_pedido: {
        Args: {
          p_armazem_id?: string
          p_data_fim?: string
          p_data_inicio?: string
          p_empresa_id?: string
          p_prioridade?: string
          p_sla_horas?: number
          p_status_onda?: string
          p_tenant_id: string
        }
        Returns: {
          box_id: string
          cliente: string
          movimento_saida_id: string
          numero_onda: number
          parceiro_id: string
          pedidos: string
          perc_sla: number
          prioridade: string
          sla_horas: number
          status_onda: string
          status_sla: string
          t0_criacao: string
          t1_liberado: string
          t2_inicio_sep: string
          t3_fim_sep: string
          t4_fim_conf: string
          t4_inicio_conf: string
          t5_expedicao: string
          tempo_conferencia_min: number
          tempo_fila_min: number
          tempo_ocioso_min: number
          tempo_picking_min: number
          tempo_pos_conf_min: number
          tempo_total_min: number
        }[]
      }
      rpc_relatorio_curva_abc: {
        Args: {
          p_armazem_id?: string
          p_classe?: string
          p_criterio?: string
          p_data_fim: string
          p_data_inicio: string
          p_empresa_id: string
          p_fuso?: string
          p_grupo_id?: string
          p_limite_a?: number
          p_limite_b?: number
          p_marca?: string
          p_saldo_max?: number
          p_saldo_min?: number
          p_sku?: string
          p_subgrupo_id?: string
          p_tenant_id: string
        }
        Returns: Json
      }
      rpc_relatorio_dock_to_stock: {
        Args: {
          p_armazem_id?: string
          p_data_fim?: string
          p_data_inicio?: string
          p_empresa_id?: string
          p_sla_horas?: number
          p_tenant_id: string
        }
        Returns: {
          documento: string
          fornecedor: string
          movimento_entrada_id: string
          numero_movimento: number
          parceiro_id: string
          perc_sla: number
          sla_horas: number
          status_movimento: string
          status_sla: string
          t0_dock: string
          t1_autorizado: string
          t2_conf_inicio: string
          t3_conf_fim: string
          t4_armz_inicio: string
          t5_stock: string
          tempo_armazenagem_min: number
          tempo_conferencia_min: number
          tempo_liberacao_min: number
          tempo_ocioso_min: number
          tempo_total_min: number
          total_volume: number
        }[]
      }
      rpc_relatorio_tarefas_colaborador: {
        Args: {
          p_armazem_id?: string
          p_data_fim: string
          p_data_inicio: string
          p_empresa_id?: string
          p_status?: string
          p_tenant_id: string
          p_tipo_tarefa_id?: string
          p_usuario_id?: string
        }
        Returns: {
          armazem_id: string
          atribuido_em: string
          concluido_em: string
          cor_interface: string
          documento_origem_id: string
          documento_origem_tipo: string
          duracao_segundos: number
          empresa_id: string
          endereco_destino: string
          endereco_origem: string
          espera_segundos: number
          execucao_id: string
          iniciado_em: string
          lote: string
          meta_tarefas_hora: number
          meta_unidades_hora: number
          peso_produtividade: number
          produto_descricao: string
          produto_sku: string
          quantidade_cortada: number
          quantidade_executada: number
          quantidade_requerida: number
          status_execucao: string
          tarefa_id: string
          tempo_estimado_seg: number
          tipo_tarefa_categoria: string
          tipo_tarefa_codigo: string
          tipo_tarefa_descricao: string
          unidade_medida: string
          usuario_id: string
          usuario_nome: string
        }[]
      }
      rpc_relatorio_tarefas_colaborador__sem_checagem: {
        Args: {
          p_armazem_id?: string
          p_data_fim: string
          p_data_inicio: string
          p_empresa_id?: string
          p_status?: string
          p_tenant_id: string
          p_tipo_tarefa_id?: string
          p_usuario_id?: string
        }
        Returns: {
          armazem_id: string
          atribuido_em: string
          concluido_em: string
          cor_interface: string
          documento_origem_id: string
          documento_origem_tipo: string
          duracao_segundos: number
          empresa_id: string
          endereco_destino: string
          endereco_origem: string
          espera_segundos: number
          execucao_id: string
          iniciado_em: string
          lote: string
          meta_tarefas_hora: number
          meta_unidades_hora: number
          peso_produtividade: number
          produto_descricao: string
          produto_sku: string
          quantidade_cortada: number
          quantidade_executada: number
          quantidade_requerida: number
          status_execucao: string
          tarefa_id: string
          tempo_estimado_seg: number
          tipo_tarefa_categoria: string
          tipo_tarefa_codigo: string
          tipo_tarefa_descricao: string
          unidade_medida: string
          usuario_id: string
          usuario_nome: string
        }[]
      }
      rpc_sugerir_endereco_picking: {
        Args: {
          p_armazem_id: string
          p_limite?: number
          p_lote?: string
          p_produto_id: string
          p_quantidade?: number
          p_tenant_id: string
          p_validade?: string
        }
        Returns: {
          apto: number
          capacidade_livre: number
          curva_acesso: string
          descricao: string
          endereco_id: string
          motivo: string
          nivel: number
          predio: number
          rua: number
          saldo_atual: number
          score: number
          tipo_sugestao: string
        }[]
      }
      rpc_validar_endereco_picking: {
        Args: {
          p_armazem_id: string
          p_endereco_id: string
          p_lote?: string
          p_produto_id: string
          p_quantidade?: number
          p_tenant_id: string
          p_validade?: string
        }
        Returns: Json
      }
      separacao_buscar_ondas: {
        Args: {
          p_empresa_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: {
          atribuida_ao_usuario: boolean
          exibe_parceiro: boolean
          exibe_vendedor: boolean
          movimento_saida_id: string
          notas_fiscais: Json
          numero_onda: number
          operador_nome: string
          parceiro_nome: string
          pedidos: string
          prioridade: string
          qtd_operadores: number
          status: string
          tipo_venda: string
          vendedor_nome: string
        }[]
      }
      separacao_buscar_ondas_bkp_20261002: {
        Args: {
          p_empresa_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: {
          movimento_saida_id: string
          numero_onda: number
          pedidos: string
          prioridade: string
          status: string
          tipo_venda: string
        }[]
      }
      separacao_buscar_ondas_bkp_20261020: {
        Args: {
          p_empresa_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: {
          atribuida_ao_usuario: boolean
          exibe_parceiro: boolean
          exibe_vendedor: boolean
          movimento_saida_id: string
          numero_onda: number
          operador_nome: string
          parceiro_nome: string
          pedidos: string
          prioridade: string
          qtd_operadores: number
          status: string
          tipo_venda: string
          vendedor_nome: string
        }[]
      }
      separacao_buscar_tarefas:
        | {
            Args: {
              p_armazem_id: string
              p_empresa_id: string
              p_movimento_saida_id: string
              p_tenant_id: string
              p_usuario_id: string
            }
            Returns: {
              abastecimento_pendente: boolean
              armazem: string
              descricao: string
              endereco: string
              endereco_id: string
              fator_caixa: number
              id: string
              motivo_pendencia: string
              ordem_tarefa: number
              produto_id: string
              quantidade_requerida: number
              saldo_endereco: number
              saldo_pulmao: number
              sem_saldo_na_liberacao: boolean
              separado: number
              setor: string
              situacao_saldo: string
              sku: string
              status: string
              tipo_endereco: string
            }[]
          }
        | {
            Args: {
              p_empresa_id: string
              p_movimento_saida_id: string
              p_tenant_id: string
              p_usuario_id: string
            }
            Returns: {
              abastecimento_pendente: boolean
              armazem: string
              endereco: string
              endereco_id: string
              fator_caixa: number
              motivo_pendencia: string
              ordem_tarefa: number
              produto: string
              produto_id: string
              quantidade_requerida: number
              saldo_endereco: number
              saldo_pulmao: number
              sem_saldo_na_liberacao: boolean
              separado: number
              setor: string
              situacao_saldo: string
              sku: string
              status: string
              tarefa_id: string
              tipo_endereco: string
            }[]
          }
      separacao_buscar_tarefas_bkp_20261020:
        | {
            Args: {
              p_armazem_id: string
              p_empresa_id: string
              p_movimento_saida_id: string
              p_tenant_id: string
              p_usuario_id: string
            }
            Returns: {
              armazem: string
              descricao: string
              endereco: string
              endereco_id: string
              fator_caixa: number
              id: string
              ordem_tarefa: number
              quantidade_requerida: number
              saldo_endereco: number
              separado: number
              setor: string
              sku: string
              status: string
            }[]
          }
        | {
            Args: {
              p_empresa_id: string
              p_movimento_saida_id: string
              p_tenant_id: string
              p_usuario_id: string
            }
            Returns: {
              armazem: string
              endereco: string
              endereco_id: string
              fator_caixa: number
              ordem_tarefa: number
              produto: string
              quantidade_requerida: number
              saldo_endereco: number
              separado: number
              setor: string
              sku: string
              status: string
              tarefa_id: string
            }[]
          }
      separacao_conferencia_limpar_item: {
        Args: {
          p_movimento_saida_id: string
          p_produto_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      separacao_conferencia_limpar_item_bkp_20261103: {
        Args: {
          p_movimento_saida_id: string
          p_produto_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      separacao_conferencia_limpar_total: {
        Args: {
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      separacao_confirmar_endereco: {
        Args: {
          p_endereco_lido: string
          p_tarefa_id: string
          p_tenant_id: string
        }
        Returns: Json
      }
      separacao_confirmar_entrega_cancelamento: {
        Args: {
          p_endereco_destino_id: string
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      separacao_confirmar_entrega_cancelamento_bkp_20261020: {
        Args: {
          p_endereco_destino_id: string
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      separacao_executar_coleta: {
        Args: {
          p_endereco_id: string
          p_fabricacao: string
          p_hu: string
          p_lote: string
          p_quantidade: number
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario_id: string
          p_validade: string
        }
        Returns: Json
      }
      separacao_executar_coleta_bkp_20261012: {
        Args: {
          p_endereco_id: string
          p_fabricacao: string
          p_hu: string
          p_lote: string
          p_quantidade: number
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario_id: string
          p_validade: string
        }
        Returns: Json
      }
      separacao_executar_coleta_bkp_20261020: {
        Args: {
          p_endereco_id: string
          p_fabricacao: string
          p_hu: string
          p_lote: string
          p_quantidade: number
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario_id: string
          p_validade: string
        }
        Returns: Json
      }
      separacao_executar_coleta_old: {
        Args: {
          p_endereco_id: string
          p_quantidade: number
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: string
      }
      separacao_limpar_item: {
        Args: {
          p_empresa_id: string
          p_movimento_saida_id: string
          p_produto_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      separacao_limpar_item_bkp_20261103: {
        Args: {
          p_empresa_id: string
          p_movimento_saida_id: string
          p_produto_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      separacao_limpar_total: {
        Args: {
          p_empresa_id: string
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      separacao_listar_enderecos_alternativos: {
        Args: { p_tarefa_id: string; p_tenant_id: string }
        Returns: {
          atende_total: boolean
          data_validade: string
          endereco: string
          endereco_id: string
          lote: string
          picking_mapeado: boolean
          saldo: number
          tipo_endereco: string
        }[]
      }
      separacao_trocar_endereco: {
        Args: {
          p_endereco_id: string
          p_tarefa_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      separacao_verificar_itens_cancelados: {
        Args: {
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      separacao_verificar_itens_cancelados_bkp_20261020: {
        Args: {
          p_movimento_saida_id: string
          p_tenant_id: string
          p_usuario_id: string
        }
        Returns: Json
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      solicitar_impressao: {
        Args: {
          p_armazem_id: string
          p_dados: Json
          p_documento_origem_id: string
          p_impressora_id: string
          p_origem: string
          p_prioridade: number
          p_quantidade_copias: number
          p_setor_uso: string
          p_template_id: string
          p_tipo_documento_origem: string
          p_tipo_etiqueta: string
        }
        Returns: Json
      }
      solicitar_impressao_: {
        Args: {
          p_armazem_id: string
          p_dados: Json
          p_documento_origem_id?: string
          p_impressora_id?: string
          p_origem: string
          p_prioridade?: number
          p_quantidade_copias?: number
          p_setor_uso?: string
          p_tipo_documento_origem?: string
          p_tipo_etiqueta: string
        }
        Returns: Json
      }
      solicitar_impressao__: {
        Args: {
          p_armazem_id: string
          p_dados: Json
          p_documento_origem_id?: string
          p_impressora_id?: string
          p_origem: string
          p_prioridade?: number
          p_quantidade_copias?: number
          p_setor_uso?: string
          p_template_id?: string
          p_tipo_documento_origem?: string
          p_tipo_etiqueta: string
        }
        Returns: Json
      }
      user_has_empresa_access: {
        Args: { _empresa: string; _tenant: string }
        Returns: boolean
      }
      validar_documentos_onda: {
        Args: {
          p_documentos: string[]
          p_empresa_id: string
          p_tenant_id: string
        }
        Returns: Database["public"]["CompositeTypes"]["resultado_validacao_docs_onda"]
        SetofOptions: {
          from: "*"
          to: "resultado_validacao_docs_onda"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      enum_acao_permissao: "CREATE" | "READ" | "UPDATE" | "DELETE" | "EXECUTE"
      enum_agrupar_conf_por: "DOCUMENTO" | "HU" | "BOX" | "ROTA"
      enum_agrupar_sep_por:
        | "DOCUMENTO"
        | "PRODUTO"
        | "PARCEIRO"
        | "ROTA"
        | "ZONA_ATIVIDADE"
        | "TIPO_POSICAO"
        | "TIPO_SEP_SKU"
        | "CAPACDADE_HU"
        | "QUANTIDADE_MAX_SKU"
      enum_ambiente_modulo: "WEB" | "COLETOR" | "AMBOS"
      enum_categoria_ocorrencia: "PREVENTIVA" | "CORRETIVA"
      enum_criterio_selecao_inventario:
        | "CURVA_VENDAS"
        | "CURVA_ACESSO"
        | "CORTES"
        | "ESTORNOS"
        | "SAIDAS"
        | "DEVOLUCOES"
      enum_curva: "A" | "B" | "C" | "D"
      enum_disponibilidade_hu:
        | "DISPONIVEL"
        | "RESERVADA"
        | "BLOQUEADA"
        | "EM_MOVIMENTO"
        | "DESCARTADA"
      enum_etapa_ocorrencia:
        | "RECEBIMENTO"
        | "ARMAZENAGEM"
        | "ABASTECIMENTO"
        | "MOVIMENTACAO"
        | "SEPARACAO"
        | "EXPEDICAO"
        | "INVENTARIO"
        | "AUDITORIA"
        | "CONFERENCIA"
        | "OUTROS"
        | "EXCLUSAO"
        | "CANCELAMENTO"
        | "ENTREGA"
      enum_execucao_inventario: "AUDITORIA" | "ATUALIZACAO"
      enum_habilidade: "TREINANDO" | "BASICO" | "BOM" | "ESPECIALISTA"
      enum_lado: "PAR" | "IMPAR"
      enum_metodo_autorizacao_corte:
        | "PERMISSAO_PROPRIA"
        | "SENHA"
        | "DISPENSADA"
        | "CRACHA_PIN"
        | "REMOTO"
      enum_momento_geracao_volume:
        | "NENHUMA"
        | "SEPARAÇÃO"
        | "CONFERÊNCIA"
        | "CARREGAMENTO"
      enum_origem_corte: "COLETOR_SEPARACAO" | "WEB_LIBERACAO_ONDA"
      enum_origem_inventario: "MANUAL" | "AUTOMATICO" | "ROTATIVO_SISTEMA"
      enum_prioridade_ocorrencia: "BAIXA" | "NORMAL" | "ALTA" | "CRITICA"
      enum_prioridade_onda: "URGENTE" | "ALTA" | "NORMAL" | "BAIXA"
      enum_setor_uso_impressora:
        | "RECEBIMENTO"
        | "EXPEDICAO"
        | "GERAL"
        | "INVENTARIO"
      enum_situacao_endereco:
        | "LIVRE"
        | "OCUPADO"
        | "BLOQUEADO"
        | "BLOQUEADO_INVENTARIO"
      enum_status_abastecimento:
        | "GERADO"
        | "EM_EXECUCAO"
        | "FINALIZADO"
        | "CANCELADO"
      enum_status_autorizacao_corte:
        | "EMITIDA"
        | "UTILIZADA"
        | "EXPIRADA"
        | "REVOGADA"
      enum_status_conexao_impressora:
        | "ONLINE"
        | "OFFLINE"
        | "ERRO"
        | "DESCONHECIDO"
      enum_status_execucao_tarefa:
        | "ATRIBUIDA"
        | "EM_ANDAMENTO"
        | "PAUSADA"
        | "CONCLUIDA"
        | "CANCELADA"
        | "COLETA_PENDENTE"
      enum_status_hu:
        | "ABERTA"
        | "FECHADA"
        | "EM_TRANSITO"
        | "ARMAZENADA"
        | "EXPEDIDA"
        | "DESCARTADA"
      enum_status_impressao:
        | "PENDENTE"
        | "PROCESSANDO"
        | "IMPRESSO"
        | "ERRO"
        | "CANCELADO"
        | "REIMPRESSAO"
      enum_status_inventario:
        | "CRIADO"
        | "GERANDO_TAREFAS"
        | "EM_CONTAGEM"
        | "AGUARDANDO_RECONTAGEM"
        | "EM_ANALISE"
        | "EM_APURACAO"
        | "FINALIZADO"
        | "CANCELADO"
      enum_status_item_movimento:
        | "PENDENTE"
        | "EM_ANDAMENTO"
        | "CONCLUIDO"
        | "CANCELADO"
        | "CONFERIDO"
        | "DIVERGENTE"
        | "ARMAZENADO"
        | "COM_OCORRENCIA"
      enum_status_item_onda:
        | "PENDENTE"
        | "EM_PICKING"
        | "CORTE_TOTAL"
        | "SEPARADO"
        | "EM_CONFERENCIA"
        | "CONFERIDO"
        | "EMBARCADO"
        | "CANCELADO"
      enum_status_mov_entrada:
        | "GERADO"
        | "LIBERADO"
        | "ERRO_TRANSPORTADOR"
        | "EM_CONFERENCIA"
        | "CONFERIDO"
        | "DIVERGENCIA"
        | "LIB_ARMAZENAGEM"
        | "ARMAZENAGEM_PARCIAL"
        | "ARMAZENADO"
        | "EXPORTADO"
        | "CANCELADO"
      enum_status_ocorrencia:
        | "ABERTA"
        | "EM_INVESTIGACAO"
        | "EM_TRATAMENTO"
        | "RESOLVIDA"
        | "CANCELADA"
      enum_status_onda_carregamento:
        | "CRIADA"
        | "LIBERADO"
        | "EM_PICKING"
        | "SEPARADO"
        | "EM_CONFERENCIA"
        | "CONFERIDO"
        | "EM_CARREGAMENTO"
        | "CONCLUIDA"
        | "CANCELADA"
        | "EXPORTADA_ERP"
      enum_status_tarefa:
        | "CRIADA"
        | "ATRIBUIDA"
        | "EM_ANDAMENTO"
        | "PAUSADA"
        | "CONCLUIDA"
        | "AUDITADA"
        | "CANCELADA"
        | "DIVERGENTE"
      enum_status_volume: "ABERTO" | "FECHADO" | "CONFERIDO" | "EXPEDIDO"
      enum_tamanho_hu: "P" | "M" | "G" | "GG" | "EG"
      enum_tipo_abastecimento: "PREVENTIVO" | "CORRETIVO"
      enum_tipo_box: "RECEBIMENTO" | "SEPARACAO" | "EXPEDICAO"
      enum_tipo_conexao_impressora: "USB" | "REDE" | "BLUETOOTH"
      enum_tipo_conferencia:
        | "Nenhuma"
        | "Por item"
        | "Por volume"
        | "Por HU"
        | "Por pedido/Item"
        | "Por HU/Item"
      enum_tipo_controle: "UNIDADE" | "LOTE" | "VALIDADE" | "SERIE" | "METROS"
      enum_tipo_convocacao:
        | "AUTO_CONVOCADO"
        | "CONVOCACAO_GESTOR"
        | "CONVOCACAO_ATIVA"
      enum_tipo_endereco: "PULMAO" | "PICKING"
      enum_tipo_evento_execucao:
        | "SCAN"
        | "PESAGEM"
        | "CONFIRMACAO_LOCAL"
        | "PAUSE"
        | "RESUME"
        | "ERRO"
        | "DIVERGENCIA"
        | "INICIO_EXECUCAO"
        | "FIM_EXECUCAO"
        | "ATRIBUICAO"
        | "SCAN_LOTE"
        | "CONFIRMACAO_LOTE"
        | "CONFERENCIA"
        | "AJUSTE_REMOCAO_DOCUMENTO"
        | "TROCA_ENDERECO"
      enum_tipo_execucao_tarefa_movimento:
        | "Individual"
        | "Paralela"
        | "Sequencial"
      enum_tipo_grupo: "PICKING" | "ARMAZENAGEM" | "INVENTARIO"
      enum_tipo_hu: "PALLET" | "CAIXA" | "VOLUME" | "OUTRO"
      enum_tipo_inventario:
        | "GERAL"
        | "ROTATIVO"
        | "ENDERECO"
        | "PRODUTO"
        | "ZONA"
        | "GRUPO_PRODUTO"
        | "SUBGRUPO_PRODUTO"
        | "LIVRE"
      enum_tipo_ocorrencia:
        | "FALTA"
        | "SOBRA"
        | "AVARIA"
        | "DIVERGENCIA_INVENTARIO"
        | "EXTRAVIO"
        | "PRODUTO_INCORRETO"
        | "VALIDADE_INCORRETA"
        | "LOTE_INCORRETO"
        | "OUTROS"
        | "EXCLUSAO_DOCUMENTO"
        | "CANCELAMENTO_DOCUMENTO"
        | "REMOCAO_DOCUMENTO_MOVIMENTO"
      enum_tipo_operacao:
        | "RECEBIMENTO"
        | "ARMAZENAGEM"
        | "MOVIMENTOS"
        | "SEPARACAO"
        | "CONFERENCIA"
        | "EXPEDICAO"
        | "AUDITORIA"
      enum_tipo_parceiro: "CLIENTE" | "FORNECEDOR" | "TRANSPORTADOR"
      enum_tipo_picking: "MASTER" | "FRACIONADO" | "PDV"
      enum_tipo_separacao: "FRACIONADO" | "EMBALAGEM_TOTAL" | "CAIXARIA"
      enum_tipo_setor:
        | "PICKING"
        | "PULMAO"
        | "RECEBIMENTO"
        | "QUARENTENA"
        | "EXPEDICAO"
      enum_tipo_sugestao_armazenagem:
        | "CONSOLIDACAO"
        | "CURVA_MATCH"
        | "ENDERECO_LIVRE"
        | "FALLBACK"
      enum_tipo_usuario: "ADMINISTRADOR" | "GESTOR" | "OPERADOR"
      enum_tipo_veiculo:
        | "VUC"
        | "3/4"
        | "TOCO"
        | "TRUCK"
        | "BITRUCK"
        | "BITREM"
        | "RODOTREM"
        | "OUTROS"
      tipo_estrutura_armazem:
        | "PORTA PALLET"
        | "BLOCADO"
        | "PRATELEIRA"
        | "FLOW RACK"
        | "DRIVE IN"
        | "MEZANINO"
        | "DOCA"
    }
    CompositeTypes: {
      resultado_separacao_pdv: {
        total_itens_pdv: number | null
        total_auto_separados: number | null
        total_parciais: number | null
        total_sem_saldo: number | null
        mensagem: string | null
      }
      resultado_validacao_docs_onda: {
        tipo_saida_id: string | null
        libera_mov_auto: boolean | null
        prioridade: Database["public"]["Enums"]["enum_prioridade_onda"] | null
        total_docs: number | null
        realiza_conferencia: boolean | null
        conferencia_cega: boolean | null
        gera_volume_etapa:
          | Database["public"]["Enums"]["enum_momento_geracao_volume"]
          | null
        gera_abastecimento_automatico: boolean | null
      }
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      enum_acao_permissao: ["CREATE", "READ", "UPDATE", "DELETE", "EXECUTE"],
      enum_agrupar_conf_por: ["DOCUMENTO", "HU", "BOX", "ROTA"],
      enum_agrupar_sep_por: [
        "DOCUMENTO",
        "PRODUTO",
        "PARCEIRO",
        "ROTA",
        "ZONA_ATIVIDADE",
        "TIPO_POSICAO",
        "TIPO_SEP_SKU",
        "CAPACDADE_HU",
        "QUANTIDADE_MAX_SKU",
      ],
      enum_ambiente_modulo: ["WEB", "COLETOR", "AMBOS"],
      enum_categoria_ocorrencia: ["PREVENTIVA", "CORRETIVA"],
      enum_criterio_selecao_inventario: [
        "CURVA_VENDAS",
        "CURVA_ACESSO",
        "CORTES",
        "ESTORNOS",
        "SAIDAS",
        "DEVOLUCOES",
      ],
      enum_curva: ["A", "B", "C", "D"],
      enum_disponibilidade_hu: [
        "DISPONIVEL",
        "RESERVADA",
        "BLOQUEADA",
        "EM_MOVIMENTO",
        "DESCARTADA",
      ],
      enum_etapa_ocorrencia: [
        "RECEBIMENTO",
        "ARMAZENAGEM",
        "ABASTECIMENTO",
        "MOVIMENTACAO",
        "SEPARACAO",
        "EXPEDICAO",
        "INVENTARIO",
        "AUDITORIA",
        "CONFERENCIA",
        "OUTROS",
        "EXCLUSAO",
        "CANCELAMENTO",
        "ENTREGA",
      ],
      enum_execucao_inventario: ["AUDITORIA", "ATUALIZACAO"],
      enum_habilidade: ["TREINANDO", "BASICO", "BOM", "ESPECIALISTA"],
      enum_lado: ["PAR", "IMPAR"],
      enum_metodo_autorizacao_corte: [
        "PERMISSAO_PROPRIA",
        "SENHA",
        "DISPENSADA",
        "CRACHA_PIN",
        "REMOTO",
      ],
      enum_momento_geracao_volume: [
        "NENHUMA",
        "SEPARAÇÃO",
        "CONFERÊNCIA",
        "CARREGAMENTO",
      ],
      enum_origem_corte: ["COLETOR_SEPARACAO", "WEB_LIBERACAO_ONDA"],
      enum_origem_inventario: ["MANUAL", "AUTOMATICO", "ROTATIVO_SISTEMA"],
      enum_prioridade_ocorrencia: ["BAIXA", "NORMAL", "ALTA", "CRITICA"],
      enum_prioridade_onda: ["URGENTE", "ALTA", "NORMAL", "BAIXA"],
      enum_setor_uso_impressora: [
        "RECEBIMENTO",
        "EXPEDICAO",
        "GERAL",
        "INVENTARIO",
      ],
      enum_situacao_endereco: [
        "LIVRE",
        "OCUPADO",
        "BLOQUEADO",
        "BLOQUEADO_INVENTARIO",
      ],
      enum_status_abastecimento: [
        "GERADO",
        "EM_EXECUCAO",
        "FINALIZADO",
        "CANCELADO",
      ],
      enum_status_autorizacao_corte: [
        "EMITIDA",
        "UTILIZADA",
        "EXPIRADA",
        "REVOGADA",
      ],
      enum_status_conexao_impressora: [
        "ONLINE",
        "OFFLINE",
        "ERRO",
        "DESCONHECIDO",
      ],
      enum_status_execucao_tarefa: [
        "ATRIBUIDA",
        "EM_ANDAMENTO",
        "PAUSADA",
        "CONCLUIDA",
        "CANCELADA",
        "COLETA_PENDENTE",
      ],
      enum_status_hu: [
        "ABERTA",
        "FECHADA",
        "EM_TRANSITO",
        "ARMAZENADA",
        "EXPEDIDA",
        "DESCARTADA",
      ],
      enum_status_impressao: [
        "PENDENTE",
        "PROCESSANDO",
        "IMPRESSO",
        "ERRO",
        "CANCELADO",
        "REIMPRESSAO",
      ],
      enum_status_inventario: [
        "CRIADO",
        "GERANDO_TAREFAS",
        "EM_CONTAGEM",
        "AGUARDANDO_RECONTAGEM",
        "EM_ANALISE",
        "EM_APURACAO",
        "FINALIZADO",
        "CANCELADO",
      ],
      enum_status_item_movimento: [
        "PENDENTE",
        "EM_ANDAMENTO",
        "CONCLUIDO",
        "CANCELADO",
        "CONFERIDO",
        "DIVERGENTE",
        "ARMAZENADO",
        "COM_OCORRENCIA",
      ],
      enum_status_item_onda: [
        "PENDENTE",
        "EM_PICKING",
        "CORTE_TOTAL",
        "SEPARADO",
        "EM_CONFERENCIA",
        "CONFERIDO",
        "EMBARCADO",
        "CANCELADO",
      ],
      enum_status_mov_entrada: [
        "GERADO",
        "LIBERADO",
        "ERRO_TRANSPORTADOR",
        "EM_CONFERENCIA",
        "CONFERIDO",
        "DIVERGENCIA",
        "LIB_ARMAZENAGEM",
        "ARMAZENAGEM_PARCIAL",
        "ARMAZENADO",
        "EXPORTADO",
        "CANCELADO",
      ],
      enum_status_ocorrencia: [
        "ABERTA",
        "EM_INVESTIGACAO",
        "EM_TRATAMENTO",
        "RESOLVIDA",
        "CANCELADA",
      ],
      enum_status_onda_carregamento: [
        "CRIADA",
        "LIBERADO",
        "EM_PICKING",
        "SEPARADO",
        "EM_CONFERENCIA",
        "CONFERIDO",
        "EM_CARREGAMENTO",
        "CONCLUIDA",
        "CANCELADA",
        "EXPORTADA_ERP",
      ],
      enum_status_tarefa: [
        "CRIADA",
        "ATRIBUIDA",
        "EM_ANDAMENTO",
        "PAUSADA",
        "CONCLUIDA",
        "AUDITADA",
        "CANCELADA",
        "DIVERGENTE",
      ],
      enum_status_volume: ["ABERTO", "FECHADO", "CONFERIDO", "EXPEDIDO"],
      enum_tamanho_hu: ["P", "M", "G", "GG", "EG"],
      enum_tipo_abastecimento: ["PREVENTIVO", "CORRETIVO"],
      enum_tipo_box: ["RECEBIMENTO", "SEPARACAO", "EXPEDICAO"],
      enum_tipo_conexao_impressora: ["USB", "REDE", "BLUETOOTH"],
      enum_tipo_conferencia: [
        "Nenhuma",
        "Por item",
        "Por volume",
        "Por HU",
        "Por pedido/Item",
        "Por HU/Item",
      ],
      enum_tipo_controle: ["UNIDADE", "LOTE", "VALIDADE", "SERIE", "METROS"],
      enum_tipo_convocacao: [
        "AUTO_CONVOCADO",
        "CONVOCACAO_GESTOR",
        "CONVOCACAO_ATIVA",
      ],
      enum_tipo_endereco: ["PULMAO", "PICKING"],
      enum_tipo_evento_execucao: [
        "SCAN",
        "PESAGEM",
        "CONFIRMACAO_LOCAL",
        "PAUSE",
        "RESUME",
        "ERRO",
        "DIVERGENCIA",
        "INICIO_EXECUCAO",
        "FIM_EXECUCAO",
        "ATRIBUICAO",
        "SCAN_LOTE",
        "CONFIRMACAO_LOTE",
        "CONFERENCIA",
        "AJUSTE_REMOCAO_DOCUMENTO",
        "TROCA_ENDERECO",
      ],
      enum_tipo_execucao_tarefa_movimento: [
        "Individual",
        "Paralela",
        "Sequencial",
      ],
      enum_tipo_grupo: ["PICKING", "ARMAZENAGEM", "INVENTARIO"],
      enum_tipo_hu: ["PALLET", "CAIXA", "VOLUME", "OUTRO"],
      enum_tipo_inventario: [
        "GERAL",
        "ROTATIVO",
        "ENDERECO",
        "PRODUTO",
        "ZONA",
        "GRUPO_PRODUTO",
        "SUBGRUPO_PRODUTO",
        "LIVRE",
      ],
      enum_tipo_ocorrencia: [
        "FALTA",
        "SOBRA",
        "AVARIA",
        "DIVERGENCIA_INVENTARIO",
        "EXTRAVIO",
        "PRODUTO_INCORRETO",
        "VALIDADE_INCORRETA",
        "LOTE_INCORRETO",
        "OUTROS",
        "EXCLUSAO_DOCUMENTO",
        "CANCELAMENTO_DOCUMENTO",
        "REMOCAO_DOCUMENTO_MOVIMENTO",
      ],
      enum_tipo_operacao: [
        "RECEBIMENTO",
        "ARMAZENAGEM",
        "MOVIMENTOS",
        "SEPARACAO",
        "CONFERENCIA",
        "EXPEDICAO",
        "AUDITORIA",
      ],
      enum_tipo_parceiro: ["CLIENTE", "FORNECEDOR", "TRANSPORTADOR"],
      enum_tipo_picking: ["MASTER", "FRACIONADO", "PDV"],
      enum_tipo_separacao: ["FRACIONADO", "EMBALAGEM_TOTAL", "CAIXARIA"],
      enum_tipo_setor: [
        "PICKING",
        "PULMAO",
        "RECEBIMENTO",
        "QUARENTENA",
        "EXPEDICAO",
      ],
      enum_tipo_sugestao_armazenagem: [
        "CONSOLIDACAO",
        "CURVA_MATCH",
        "ENDERECO_LIVRE",
        "FALLBACK",
      ],
      enum_tipo_usuario: ["ADMINISTRADOR", "GESTOR", "OPERADOR"],
      enum_tipo_veiculo: [
        "VUC",
        "3/4",
        "TOCO",
        "TRUCK",
        "BITRUCK",
        "BITREM",
        "RODOTREM",
        "OUTROS",
      ],
      tipo_estrutura_armazem: [
        "PORTA PALLET",
        "BLOCADO",
        "PRATELEIRA",
        "FLOW RACK",
        "DRIVE IN",
        "MEZANINO",
        "DOCA",
      ],
    },
  },
} as const
