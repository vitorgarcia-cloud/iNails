import React, { useState, useEffect, useMemo } from 'react';
import Modal from '../ui/Modal';
import Input from '../ui/Input';
import Select from '../ui/Select';
import Button from '../ui/Button';
import {
  Calendar,
  Clock,
  DollarSign,
  CheckCircle2,
  Plus,
  Trash2,
  AlertTriangle,
  Repeat,
} from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { useAuth } from '../../hooks/useAuth';
import { calcularProximasManutencoes } from '../../utils/recurrence';
import {
  verificarConflitoHorario,
  obterServicosDoAgendamento,
  limparTagServicosObservacao,
  encontrarManutencoesVinculadas,
} from '../../utils/agendamentoHelpers';

export function EditarAgendamentoModal({
  isOpen,
  onClose,
  agendamento,
  clientes = [],
  servicos = [],
  agendamentos = [],
  onSalvar,
}) {
  const { profile } = useAuth();
  const diasTrabalho = profile?.dias_trabalho || [1, 2, 3, 4, 5, 6];

  const [clienteId, setClienteId] = useState('');
  const [servicosIds, setServicosIds] = useState(['']);
  const [dataAtendimento, setDataAtendimento] = useState('');
  const [horarioAtendimento, setHorarioAtendimento] = useState('');
  const [valor, setValor] = useState('');
  const [status, setStatus] = useState('pendente');
  const [observacao, setObservacao] = useState('');
  const [erroEnvio, setErroEnvio] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (agendamento && isOpen) {
      setClienteId(agendamento.cliente_id || '');
      const servicosAtuais = obterServicosDoAgendamento(agendamento, servicos);
      const idsAtuais = servicosAtuais.map((s) => s.id).filter(Boolean);
      setServicosIds(
        idsAtuais.length > 0
          ? idsAtuais
          : agendamento.servico_id
          ? [agendamento.servico_id]
          : ['']
      );
      setValor(agendamento.valor !== undefined ? String(agendamento.valor) : '');
      setStatus(agendamento.status || 'pendente');
      setObservacao(limparTagServicosObservacao(agendamento.observacao || ''));
      setErroEnvio('');

      if (agendamento.data_hora) {
        try {
          const d = new Date(agendamento.data_hora);
          setDataAtendimento(format(d, 'yyyy-MM-dd'));
          setHorarioAtendimento(format(d, 'HH:mm'));
        } catch {
          setDataAtendimento('');
          setHorarioAtendimento('14:00');
        }
      }
    }
  }, [agendamento, isOpen, servicos]);

  const recalcularValorTotal = (ids) => {
    const selecionados = ids
      .map((id) => servicos.find((s) => s.id === id))
      .filter(Boolean);
    if (selecionados.length === 0) return;
    const soma = selecionados.reduce(
      (acc, s) => acc + (parseFloat(s.valor_padrao) || 0),
      0
    );
    setValor(soma.toFixed(2));
  };

  const handleServicoChange = (index, novoId) => {
    const novosIds = [...servicosIds];
    novosIds[index] = novoId;
    setServicosIds(novosIds);
    recalcularValorTotal(novosIds);
  };

  const handleAdicionarServico = () => {
    setServicosIds((prev) => [...prev, '']);
  };

  const handleRemoverServico = (index) => {
    setServicosIds((prev) => {
      if (prev.length <= 1) return [''];
      const novos = prev.filter((_, i) => i !== index);
      recalcularValorTotal(novos);
      return novos;
    });
  };

  const servicosSelecionados = useMemo(
    () =>
      servicosIds
        .map((id) => servicos.find((s) => s.id === id))
        .filter(Boolean),
    [servicosIds, servicos]
  );

  const servicoPrincipal = servicosSelecionados[0] || null;
  const intervaloDias =
    servicoPrincipal?.intervalo_dias_manutencao ||
    agendamento?.servicos_base?.intervalo_dias_manutencao ||
    21;

  const dataHoraObj = useMemo(() => {
    if (!dataAtendimento || !horarioAtendimento) return null;
    try {
      const [ano, mes, dia] = dataAtendimento.split('-').map(Number);
      const [hora, min] = horarioAtendimento.split(':').map(Number);
      const d = new Date(ano, mes - 1, dia, hora, min, 0);
      return Number.isNaN(d.getTime()) ? null : d;
    } catch {
      return null;
    }
  }, [dataAtendimento, horarioAtendimento]);

  const manutencoesVinculadas = useMemo(() => {
    if (!agendamento) return [];
    return encontrarManutencoesVinculadas(agendamento, agendamentos);
  }, [agendamento, agendamentos]);

  const ignorarIds = useMemo(() => {
    if (!agendamento) return [];
    return [agendamento.id, ...manutencoesVinculadas.map((m) => m.id)];
  }, [agendamento, manutencoesVinculadas]);

  const conflitoHorario = useMemo(() => {
    if (!dataHoraObj || status === 'cancelado') {
      return { temConflito: false, conflito: null, mensagem: '' };
    }
    return verificarConflitoHorario(dataHoraObj.toISOString(), agendamentos, {
      ignorarIds,
    });
  }, [dataHoraObj, status, agendamentos, ignorarIds]);

  const dataHoraMudou = useMemo(() => {
    if (!agendamento?.data_hora || !dataHoraObj) return false;
    return dataHoraObj.getTime() !== new Date(agendamento.data_hora).getTime();
  }, [agendamento, dataHoraObj]);

  const projecoesAtualizadas = useMemo(() => {
    if (
      !dataHoraObj ||
      manutencoesVinculadas.length === 0 ||
      status === 'cancelado'
    ) {
      return [];
    }
    return calcularProximasManutencoes(
      dataHoraObj,
      intervaloDias,
      manutencoesVinculadas.length,
      diasTrabalho
    );
  }, [dataHoraObj, manutencoesVinculadas.length, status, intervaloDias, diasTrabalho]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErroEnvio('');

    if (!clienteId || servicosSelecionados.length === 0 || !dataAtendimento || !horarioAtendimento) {
      setErroEnvio('Por favor, preencha cliente, pelo menos um serviço, dia e horário.');
      return;
    }

    if (conflitoHorario.temConflito) {
      setErroEnvio(conflitoHorario.mensagem);
      return;
    }

    if (!dataHoraObj) {
      setErroEnvio('Data ou horário inválidos.');
      return;
    }

    setLoading(true);
    try {
      const res = await onSalvar(
        agendamento.id,
        {
          cliente_id: clienteId,
          servico_id: servicosSelecionados[0].id,
          servicos: servicosSelecionados,
          data_hora: dataHoraObj.toISOString(),
          valor: parseFloat(valor) || 0,
          status,
          observacao,
        },
        {
          diasTrabalho,
          intervaloDias,
          atualizarManutencoesVinculadas: true,
        }
      );

      if (res?.error) {
        setErroEnvio(res.error.message || 'Não foi possível atualizar o agendamento.');
        return;
      }

      onClose();
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Editar Agendamento"
      description="Atualize o procedimento, data, horário, valor ou status"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {/* Seleção de Cliente */}
        <Select
          label="Cliente *"
          value={clienteId}
          onChange={(e) => setClienteId(e.target.value)}
          placeholder="Selecione a cliente"
          required
        >
          {clientes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </Select>

        {/* Seleção de Serviço(s) com botão + */}
        <div className="flex flex-col gap-2">
          {servicosIds.map((sId, idx) => (
            <div key={idx} className="flex items-end gap-2">
              <Select
                label={idx === 0 ? 'Procedimento / Serviço *' : `Serviço adicional ${idx + 1}`}
                value={sId}
                onChange={(e) => handleServicoChange(idx, e.target.value)}
                placeholder="Selecione o procedimento"
                required={idx === 0}
                containerClassName="flex-1"
              >
                {servicos.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nome} - R$ {Number(s.valor_padrao).toFixed(2)} (Ciclo {s.intervalo_dias_manutencao}d)
                  </option>
                ))}
              </Select>

              {servicosIds.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleRemoverServico(idx)}
                  className="mb-0.5 p-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-500 hover:bg-rose-100 hover:text-rose-700 transition-colors shrink-0"
                  title="Remover serviço"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}

          <button
            type="button"
            onClick={handleAdicionarServico}
            className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-brand-300 bg-brand-50/70 text-brand-700 hover:bg-brand-100 text-xs font-bold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar outro serviço</span>
          </button>
        </div>

        {/* Dia e Horário em Labels Separados */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Dia do Atendimento *"
            type="date"
            value={dataAtendimento}
            onChange={(e) => {
              setDataAtendimento(e.target.value);
              setErroEnvio('');
            }}
            icon={Calendar}
            required
          />

          <Input
            label="Horário *"
            type="time"
            value={horarioAtendimento}
            onChange={(e) => {
              setHorarioAtendimento(e.target.value);
              setErroEnvio('');
            }}
            icon={Clock}
            required
          />
        </div>

        {/* Aviso de Conflito de Horário (intervalo mínimo de 2h) */}
        {(conflitoHorario.temConflito || erroEnvio) && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 flex items-start gap-2.5 text-xs text-rose-800">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block">
                {conflitoHorario.temConflito
                  ? 'Horário indisponível (intervalo de 2h)'
                  : 'Atenção'}
              </span>
              <span className="leading-relaxed">
                {conflitoHorario.temConflito ? conflitoHorario.mensagem : erroEnvio}
              </span>
            </div>
          </div>
        )}

        {/* Pré-visualização de manutenções vinculadas que serão atualizadas */}
        {manutencoesVinculadas.length > 0 && status !== 'cancelado' && projecoesAtualizadas.length > 0 && (
          <div
            className={`rounded-2xl p-3 border flex flex-col gap-2 text-xs ${
              dataHoraMudou
                ? 'bg-brand-50 border-brand-200 text-brand-900'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex items-center gap-1.5 font-bold">
              <Repeat className="w-3.5 h-3.5 text-brand-600 shrink-0" />
              <span>
                {dataHoraMudou
                  ? `${manutencoesVinculadas.length} manutenção(ões) vinculada(s) serão reagendadas automaticamente:`
                  : `${manutencoesVinculadas.length} manutenção(ões) vinculada(s) (ciclo de ${intervaloDias}d):`}
              </span>
            </div>
            <div className="flex flex-col gap-1 bg-white/80 rounded-xl p-2 border border-slate-100">
              {projecoesAtualizadas.map((p, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-800">
                    {idx + 1}ª: {format(p.data, "EEEE, dd 'de' MMMM", { locale: ptBR })} às {horarioAtendimento}
                  </span>
                  {p.ajustado && (
                    <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                      {p.motivo}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Valor Cobrado e Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Valor Total do Serviço (R$)"
            type="number"
            step="0.01"
            placeholder="0.00"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            icon={DollarSign}
          />

          <Select
            label="Status do Atendimento"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="pendente">Pendente</option>
            <option value="confirmado">Confirmado</option>
            <option value="concluido">Concluído</option>
            <option value="cancelado">Cancelado</option>
          </Select>
        </div>

        {/* Observações */}
        <Input
          label="Observações / Detalhes da Unha"
          placeholder="Ex: Formato bailarina, esmalte nude, manutenção rápida"
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
        />

        {/* Botões de Ação */}
        <div className="pt-2 flex items-center gap-2">
          <Button variant="outline" fullWidth onClick={onClose} type="button">
            Cancelar
          </Button>
          <Button
            variant="primary"
            fullWidth
            type="submit"
            loading={loading}
            disabled={conflitoHorario.temConflito}
            icon={CheckCircle2}
          >
            Salvar Alterações
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default EditarAgendamentoModal;
