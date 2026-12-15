import React, { useState, useEffect, useCallback } from 'react';
import { despesasService } from '../../services/despesasService';
import InsumoCard from '../../components/estoque/InsumoCard';
import DespesaModal from '../../components/estoque/DespesaModal';
import Tabs from '../../components/ui/Tabs';
import Card from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import EmptyState from '../../components/common/EmptyState';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import { useToast } from '../../hooks/useToast';
import { formatDataBR, formatMoeda } from '../../utils/formatters';
import {
  Layers,
  Package,
  ShoppingBag,
  Plus,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Trash2,
  Edit2
} from 'lucide-react';

export function CustosEstoquePage() {
  const [activeTab, setActiveTab] = useState('despesa_insumos'); // 'despesa_insumos' | 'fixas'
  const [itens, setItens] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalAberto, setModalAberto] = useState(false);
  const [modalEstoqueAberto, setModalEstoqueAberto] = useState(false);
  const [itemEmEdicao, setItemEmEdicao] = useState(null);
  const toast = useToast();

  const carregarDados = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await despesasService.listar();
      if (error) throw error;
      setItens(data || []);
    } catch (err) {
      console.error('Erro ao listar custos:', err);
      toast.error('Erro ao carregar despesas e insumos.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    carregarDados();
  }, [carregarDados]);

  const handleSalvar = async (dados) => {
    try {
      if (itemEmEdicao) {
        const { data, error } = await despesasService.atualizar(itemEmEdicao.id, dados);
        if (error) throw error;
        setItens((prev) => prev.map((item) => (item.id === itemEmEdicao.id ? data : item)));
        const msgSucesso =
          dados.tipo === 'insumo'
            ? 'Item atualizado no estoque!'
            : dados.tipo === 'despesa_insumo'
              ? 'Despesa variável atualizada!'
              : 'Despesa fixa atualizada!';
        toast.success(msgSucesso);
      } else {
        const { data, error } = await despesasService.criar(dados);
        if (error) throw error;
        setItens((prev) => [data, ...prev]);
        const msgSucesso =
          dados.tipo === 'insumo'
            ? 'Item adicionado ao estoque!'
            : dados.tipo === 'despesa_insumo'
              ? 'Despesa variável registrada!'
              : 'Despesa fixa cadastrada!';
        toast.success(msgSucesso);
      }
      setItemEmEdicao(null);
    } catch (err) {
      toast.error('Erro ao salvar item.');
    }
  };

  const handleUpdateEstoque = async (id, novosValores) => {
    try {
      const { data, error } = await despesasService.atualizarEstoque(id, novosValores);
      if (error) throw error;
      setItens((prev) => prev.map((item) => (item.id === id ? { ...item, ...novosValores } : item)));
    } catch (err) {
      toast.error('Erro ao atualizar estoque.');
    }
  };

  const handleAlternarPagamento = async (id, statusAtual) => {
    try {
      const { data, error } = await despesasService.alternarStatusPagamento(id, statusAtual);
      if (error) throw error;
      setItens((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, status_pagamento: statusAtual === 'pago' ? 'pendente' : 'pago' }
            : item
        )
      );
      toast.success('Status de pagamento atualizado!');
    } catch (err) {
      toast.error('Erro ao atualizar pagamento.');
    }
  };

  const handleExcluir = async (id) => {
    try {
      const { error } = await despesasService.excluir(id);
      if (error) throw error;
      setItens((prev) => prev.filter((item) => item.id !== id));
      toast.success('Item removido com sucesso.');
    } catch (err) {
      toast.error('Erro ao remover item.');
    }
  };

  const handleAbrirNovo = () => {
    setItemEmEdicao(null);
    setModalAberto(true);
  };

  const handleEditarItem = (item) => {
    setItemEmEdicao(item);
    setModalAberto(true);
  };

  const insumos = itens.filter((i) => i.tipo === 'insumo');
  const despesasInsumos = itens.filter((i) => i.tipo === 'despesa_insumo');
  const fixas = itens.filter((i) => i.tipo === 'fixa');

  const tipoPadraoModal = modalEstoqueAberto
    ? 'insumo'
    : activeTab === 'fixas'
      ? 'fixa'
      : 'despesa_insumo';

  const renderListaDespesas = (lista, prefixoData, emptyConfig) => {
    if (lista.length === 0) {
      return (
        <EmptyState
          icon={emptyConfig.icon}
          title={emptyConfig.title}
          description={emptyConfig.description}
          actionLabel={emptyConfig.actionLabel}
          onAction={handleAbrirNovo}
        />
      );
    }

    return (
      <div className="flex flex-col gap-3">
        {lista.map((despesa) => {
          const estaPago = despesa.status_pagamento === 'pago';
          const dataReferencia = despesa.data_vencimento || despesa.created_at;
          return (
            <Card key={despesa.id} padding="p-3.5" className="flex flex-col gap-2.5">
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="text-sm font-bold text-slate-800">{despesa.nome}</h4>
                  {dataReferencia && (
                    <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                      <Clock className="w-3 h-3" />
                      <span>
                        {prefixoData} {formatDataBR(dataReferencia)}
                      </span>
                    </p>
                  )}
                </div>
                <span className="text-sm font-extrabold text-slate-900">
                  {formatMoeda(despesa.valor)}
                </span>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                <button
                  onClick={() => handleAlternarPagamento(despesa.id, despesa.status_pagamento)}
                  className={`text-xs font-semibold px-3 py-1 rounded-xl border flex items-center gap-1.5 transition-colors ${estaPago
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                      : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                    }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{estaPago ? 'Pago' : 'Marcar como Pago'}</span>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleEditarItem(despesa)}
                    className="p-1.5 text-slate-400 hover:text-brand-600 rounded-lg hover:bg-brand-50 transition-colors"
                    title="Editar despesa"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleExcluir(despesa.id)}
                    className="p-1.5 text-slate-300 hover:text-rose-500 rounded-lg hover:bg-rose-50 transition-colors"
                    title="Excluir despesa"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    );
  };

  // Quantidade de insumos com reserva <= limite personalizado de alerta urgente
  const insumosEmAlerta = insumos.filter((i) => {
    const limite = i.qtd_minima_alerta !== undefined ? i.qtd_minima_alerta : 1;
    return (i.qtd_reserva ?? 0) <= limite;
  }).length;

  return (
    <div className="flex flex-col gap-4">
      {/* Topo com Título e Botões (Novo + Estoque abaixo) */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Custos e Estoque
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Despesas de estúdio e controle de estoque com alerta de urgência
          </p>
        </div>

        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <Button
            variant="primary"
            size="100%"
            onClick={handleAbrirNovo}
            icon={Plus}
          >
            Novo
          </Button>
          <Button
            variant={insumosEmAlerta > 0 ? 'danger' : 'outline'}
            size="sm"
            onClick={() => setModalEstoqueAberto(true)}
            icon={Package}
          >
            Estoque
          </Button>
        </div>
      </div>

      {/* Alternador de Abas (Apenas Despesas) */}
      <Tabs
        tabs={[
          { id: 'despesa_insumos', label: 'Despesas Variáveis', icon: ShoppingBag, count: despesasInsumos.length },
          { id: 'fixas', label: 'Despesas Fixas', icon: Layers, count: fixas.length },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {loading ? (
        <LoadingSpinner text="Carregando despesas..." />
      ) : activeTab === 'despesa_insumos' ? (
        /* ABA DE DESPESAS VARIÁVEIS (CONTABILIZADA NO MÊS ADICIONADO) */
        renderListaDespesas(despesasInsumos, 'Adicionado em', {
          icon: ShoppingBag,
          title: 'Nenhuma despesa variável registrada',
          description: 'Registre aqui compras de insumos, materiais ou outros gastos variáveis para contabilizar no mês.',
          actionLabel: 'Registrar Despesa Variável',
        })
      ) : (
        /* ABA DE DESPESAS FIXAS */
        renderListaDespesas(fixas, 'Vence em', {
          icon: Layers,
          title: 'Nenhuma despesa fixa cadastrada',
          description: 'Cadastre custos fixos como aluguel do espaço, eletricidade, água e internet.',
          actionLabel: 'Cadastrar Despesa Fixa',
        })
      )}

      {/* Modal de Visualização e Gestão do Estoque */}
      <Modal
        isOpen={modalEstoqueAberto}
        onClose={() => setModalEstoqueAberto(false)}
        title="Meu Estoque"
        description="Toque em um item para editar a quantidade ou o limite de alerta"
        maxWidth="max-w-2xl"
      >
        <div className="flex flex-col gap-4">
          {insumosEmAlerta > 0 && (
            <div className="bg-rose-50 border border-rose-200/80 rounded-2xl p-3 flex items-center gap-2.5 text-rose-800">
              <div className="w-8 h-8 rounded-xl bg-rose-100 flex items-center justify-center flex-shrink-0 text-rose-600">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold leading-tight">
                  {insumosEmAlerta} {insumosEmAlerta === 1 ? 'produto atingiu' : 'produtos atingiram'} o ponto crítico!
                </p>
                <p className="text-[11px] text-rose-600 leading-tight mt-0.5">
                  Itens em vermelho estão com estoque menor ou igual ao limite configurado.
                </p>
              </div>
            </div>
          )}



          {insumos.length === 0 ? (
            <EmptyState
              icon={Package}
              title="Nenhum item no estoque"
              description="Adicione seus géis, top coats e fibras para acompanhar a quantidade em estoque e limites de urgência."
              actionLabel="Adicionar ao Estoque"
              onAction={handleAbrirNovo}
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {insumos.map((item) => (
                <InsumoCard
                  key={item.id}
                  insumo={item}
                  onDelete={handleExcluir}
                  onEdit={handleEditarItem}
                />
              ))}
            </div>
          )}
          <div className="flex justify-end">
            <Button
              variant="primary"
              size="sm"
              onClick={handleAbrirNovo}
              icon={Plus}
            >
              Adicionar ao Estoque
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal de Cadastro / Edição */}
      <DespesaModal
        isOpen={modalAberto}
        onClose={() => {
          setModalAberto(false);
          setItemEmEdicao(null);
        }}
        onSalvar={handleSalvar}
        tipoPadrao={tipoPadraoModal}
        itemParaEdicao={itemEmEdicao}
      />
    </div>
  );
}

export default CustosEstoquePage;
