import React, { useState, useEffect, useMemo } from 'react';
import Modal from '../ui/Modal';
import Input from '../ui/Input';
import Select from '../ui/Select';
import Button from '../ui/Button';
import {
  Calendar,
  Clock,
  DollarSign,
  Repeat,
  Plus,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { useAuth } from '../../hooks/useAuth';
import { calcularProximasManutencoes } from '../../utils/recurrence';
import { formatMoeda } from '../../utils/formatters';
import { verificarConflitoHorario } from '../../utils/agendamentoHelpers';

const QTD_CICLOS_PADRAO = 3;

export function NovoAgendamentoModal({
  isOpen,
  onClose,
  clientes = [],
  servicos = [],
  agendamentos = [],
  dataInicial,
  onSalvar,
}) {
  const { profile } = useAuth();
  const diasTrabalho = profile?.dias_trabalho || [1, 2, 3, 4, 5, 6];

  const [clienteId, setClienteId] = useState('');
  const [servicosIds, setServicosIds] = useState(['']);
  const [dataAtendimento, setDataAtendimento] = useState(() => {
    const d = dataInicial ? new Date(dataInicial) : new Date();
    return format(d, 'yyyy-MM-dd');
  });
  const [horarioAtendimento, setHorarioAtendimento] = useState(() => {
    if (dataInicial && typeof dataInicial === 'string' && dataInicial.includes('T')) {
      return format(new Date(dataInicial), 'HH:mm');
    }
    return '14:00';
  });
  const [valor, setValor] = useState('');
  const [observacao, setObservacao] = useState('');
  const [gerarProjecoes, setGerarProjecoes] = useState(true);
  const [erroEnvio, setErroEnvio] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const d = dataInicial ? new Date(dataInicial) : new Date();
      setDataAtendimento(format(d, 'yyyy-MM-dd'));
      if (dataInicial && typeof dataInicial === 'string' && dataInicial.includes('T')) {
        setHorarioAtendimento(format(new Date(dataInicial), 'HH:mm'));
      } else {
        setHorarioAtendimento('14:00');
      }
      setClienteId('');
      setServicosIds(['']);
      setValor('');
      setObservacao('');
      setGerarProjecoes(true);
      setErroEnvio('');
    }
  }, [isOpen, dataInicial]);

  const recalcularValorTotal = (ids) => {
    const selecionados = ids
      .map((id) => servicos.find((s) => s.id === id))
      .filter(Boolean);
    if (selecionados.length === 0) {
      setValor('');
      return;
    }
    const soma = selecionados.reduce(
      (acc, s) => acc + (parseFloat(s.valor_padrao) || 0),
      0
    );
    setValor(soma.toFixed(2));
  };

  // Ao selecionar ou alterar um serviço, recalcula a soma dos valores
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
  const intervaloDias = servicoPrincipal?.intervalo_dias_manutencao || 21;

  const valorManutencao = useMemo(() => {
    if (servicosSelecionados.length === 0) return parseFloat(valor) || 0;
    if (servicosSelecionados.length === 1) {
      const s = servicosSelecionados[0];
      return s.valor_manutencao !== undefined &&
        s.valor_manutencao !== null &&
        s.valor_manutencao !== ''
        ? parseFloat(s.valor_manutencao)
        : parseFloat(valor) || 0;
    }
    return servicosSelecionados.reduce((acc, s) => {
      const vMan =
        s.valor_manutencao !== undefined &&
        s.valor_manutencao !== null &&
        s.valor_manutencao !== ''
          ? parseFloat(s.valor_manutencao)
          : parseFloat(s.valor_padrao) || 0;
      return acc + (Number.isNaN(vMan) ? 0 : vMan);
    }, 0);
  }, [servicosSelecionados, valor]);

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

  // Verificação em tempo real de conflito de horário (intervalo de 2h entre clientes)
  const conflitoHorario = useMemo(() => {
    if (!dataHoraObj) return { temConflito: false, conflito: null, mensagem: '' };
    return verificarConflitoHorario(dataHoraObj.toISOString(), agendamentos);
  }, [dataHoraObj, agendamentos]);

  // Pré-visualização das 3 próximas manutenções + aviso se alguma cair perto de outro cliente
  const projecoesPrevia = useMemo(() => {
    if (!dataHoraObj || !intervaloDias) return [];
    try {
      const lista = calcularProximasManutencoes(
        dataHoraObj,
        intervaloDias,
        QTD_CICLOS_PADRAO,
        diasTrabalho
      );
      return lista.map((p) => ({
        ...p,
        conflito: verificarConflitoHorario(p.dataISO, agendamentos),
      }));
    } catch {
      return [];
    }
  }, [dataHoraObj, intervaloDias, diasTrabalho, agendamentos]);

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
        {
          cliente_id: clienteId,
          servico_id: servicosSelecionados[0].id,
          servicos: servicosSelecionados,
          data_hora: dataHoraObj.toISOString(),
          valor: parseFloat(valor) || 0,
          observacao,
          gerarProjecoes,
          intervaloDias,
          qtdCiclos: QTD_CICLOS_PADRAO,
          diasTrabalho,
          valorManutencao,
        },
        {
          gerarProjecoes,
          intervaloDias,
          qtdCiclos: QTD_CICLOS_PADRAO,
          diasTrabalho,
          valorManutencao,
        }
      );

      if (res?.error) {
        setErroEnvio(res.error.message || 'Não foi possível salvar o agendamento.');
        return;
      }

      onClose();
    } finally {
      setLoading(false);
    }
  };

  let textoDataPreset = '';
  try {
    if (dataAtendimento) {
      const [ano, mes, dia] = dataAtendimento.split('-').map(Number);
      const d = new Date(ano, mes - 1, dia);
      const str = format(d, "EEEE, dd 'de' MMMM", { locale: ptBR });
      textoDataPreset = str.charAt(0).toUpperCase() + str.slice(1);
    }
  } catch {
    textoDataPreset = '';
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Novo Agendamento"
      description="Agende o atendimento e projete manutenções automáticas"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {/* Banner do Dia Pré-Setado */}
        {textoDataPreset && (
          <div className="bg-brand-50/90 border border-brand-200/90 rounded-2xl p-2.5 px-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-brand-500 text-white flex items-center justify-center">
                <Calendar className="w-4 h-4" />
              </div>
              <div>
                <span className="text-[10px] text-brand-700 font-bold uppercase tracking-wider block leading-tight">
                  Dia Selecionado na Agenda
                </span>
                <span className="text-xs font-black text-brand-950">
                  {textoDataPreset}
                </span>
              </div>
            </div>
            <span className="text-[10px] bg-brand-200/70 text-brand-800 font-bold px-2 py-0.5 rounded-full">
              Pré-setado
            </span>
          </div>
        )}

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
                    {s.nome} - R$ {Number(s.valor_padrao).toFixed(2)}
                    {s.valor_manutencao
                      ? ` (Manutenção: R$ ${Number(s.valor_manutencao).toFixed(2)})`
                      : ''}{' '}
                    (Ciclo {s.intervalo_dias_manutencao}d)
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

        {/* Valor Cobrado */}
        <Input
          label="Valor Total do Atendimento (R$)"
          type="number"
          step="0.01"
          placeholder="0.00"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          icon={DollarSign}
          helperText={
            servicosSelecionados.length > 1
              ? `Soma de ${servicosSelecionados.length} serviços selecionados (editável)`
              : undefined
          }
        />

        {/* Observações */}
        <Input
          label="Observações / Detalhes da Unha"
          placeholder="Ex: Formato bailarina, esmalte nude, manutenção rápida"
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
        />

        {/* Card de Recorrência Inteligente (Próximas 3 Manutenções) */}
        {servicoPrincipal && (
          <div className="bg-brand-50/80 border border-brand-200 rounded-2xl p-3.5 flex flex-col gap-2.5">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={gerarProjecoes}
                onChange={(e) => setGerarProjecoes(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded text-brand-600 focus:ring-brand-500 border-slate-300 cursor-pointer accent-brand-600"
              />
              <div className="flex-1">
                <div className="flex items-center gap-1.5">
                  <Repeat className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-900">
                    Agendar próximas {QTD_CICLOS_PADRAO} manutenções automaticamente
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                  Gera {QTD_CICLOS_PADRAO} manutenções a cada <strong>{intervaloDias} dias</strong>. Folgas e feriados são jogados automaticamente para o dia mais próximo.
                </p>
              </div>
            </label>

            {/* Pré-visualização das 3 datas geradas */}
            {gerarProjecoes && projecoesPrevia.length > 0 && (
              <div className="bg-white/90 rounded-xl p-2.5 border border-brand-200/70 flex flex-col gap-1.5 mt-0.5 text-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-brand-700">
                  Datas programadas das manutenções:
                </span>
                {projecoesPrevia.map((p) => (
                  <div
                    key={p.ciclo}
                    className="flex flex-col py-1 border-b last:border-b-0 border-slate-100 gap-1"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-md bg-brand-100 text-brand-700 text-[10px] font-black flex items-center justify-center shrink-0">
                          {p.ciclo}ª
                        </span>
                        <span className="font-semibold text-slate-800 text-xs">
                          {format(p.data, "EEEE, dd 'de' MMMM", { locale: ptBR })} às {horarioAtendimento} •{' '}
                          <strong className="text-brand-700 font-bold">
                            {formatMoeda(valorManutencao)}
                          </strong>
                        </span>
                      </div>

                      {p.ajustado && (
                        <span
                          className="text-[10px] font-bold text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded-md self-start sm:self-auto"
                          title={`Data original (${format(p.dataCalculada, 'dd/MM')}) era ${p.motivo}`}
                        >
                          Ajustado ({p.motivo})
                        </span>
                      )}
                    </div>

                    {p.conflito?.temConflito && (
                      <span className="text-[10px] font-bold text-amber-900 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1 self-start">
                        <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                        Conflito de 2h neste dia: {p.conflito.mensagem}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Botão de Ação */}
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
          >
            Salvar Agendamento
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default NovoAgendamentoModal;
