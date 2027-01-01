import { useState, useEffect, useCallback } from 'react';
import { agendamentosService } from '../services/agendamentosService';
import { useToast } from './useToast';

import { formatDataBR } from '../utils/formatters';

export function useAgendamentos(filtros = {}) {
  const [agendamentos, setAgendamentos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const toast = useToast();

  const carregarAgendamentos = useCallback(async () => {
    setCarregando(true);
    try {
      const { data, error } = await agendamentosService.listar(filtros);
      if (error) throw error;
      setAgendamentos(data || []);
    } catch (err) {
      console.error('Erro ao carregar agendamentos:', err);
    } finally {
      setCarregando(false);
    }
  }, [JSON.stringify(filtros)]);

  useEffect(() => {
    carregarAgendamentos();
  }, [carregarAgendamentos]);

  const criarAgendamento = async (dados, opcoes) => {
    try {
      const { data, error, meta } = await agendamentosService.criar(dados, opcoes);
      if (error) throw error;
      await carregarAgendamentos();
      const qtd = meta?.qtdProjecoes ?? opcoes?.qtdCiclos ?? dados?.qtdCiclos ?? 3;
      toast.success(
        opcoes?.gerarProjecoes || dados?.gerarProjecoes
          ? `Agendamento e as ${qtd} próximas manutenções agendadas com sucesso!`
          : 'Agendamento salvo com sucesso!'
      );
      if (meta?.conflitosProjecoes?.length > 0) {
        const datas = meta.conflitosProjecoes
          .map((c) => formatDataBR(c.dataISO, true))
          .join(', ');
        toast.warning(
          `Atenção: ${meta.conflitosProjecoes.length} manutenção(ões) projetada(s) tem conflito de 2h (${datas}). Revise na agenda.`,
          6000
        );
      }
      return { data, error: null, meta };
    } catch (err) {
      toast.error(err?.message || 'Erro ao salvar agendamento.');
      return { data: null, error: err, meta: null };
    }
  };

  const atualizarAgendamento = async (id, dados, opcoes) => {
    try {
      const { data, error, meta } = await agendamentosService.atualizar(id, dados, opcoes);
      if (error) throw error;
      await carregarAgendamentos();
      if (meta?.manutencoesAtualizadas > 0) {
        toast.success(
          `Agendamento e ${meta.manutencoesAtualizadas} manutenção(ões) vinculada(s) atualizados!`
        );
      } else {
        toast.success('Agendamento atualizado com sucesso!');
      }
      if (meta?.conflitosManutencoes?.length > 0) {
        const datas = meta.conflitosManutencoes
          .map((c) => formatDataBR(c.dataISO, true))
          .join(', ');
        toast.warning(
          `Atenção: ${meta.conflitosManutencoes.length} manutenção(ões) movida(s) conflita(m) com o intervalo de 2h (${datas}).`,
          6000
        );
      }
      return { data, error: null, meta };
    } catch (err) {
      toast.error(err?.message || 'Erro ao atualizar agendamento.');
      return { data: null, error: err, meta: null };
    }
  };

  const atualizarStatus = async (id, status) => {
    try {
      const { data, error } = await agendamentosService.atualizarStatus(id, status);
      if (error) throw error;
      setAgendamentos((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status } : a))
      );
      toast.success(`Status atualizado para "${status}"`);
      return { data, error: null };
    } catch (err) {
      toast.error('Erro ao atualizar status.');
      return { data: null, error: err };
    }
  };

  const removerAgendamento = async (id) => {
    try {
      const { error } = await agendamentosService.excluir(id);
      if (error) throw error;
      setAgendamentos((prev) => prev.filter((a) => a.id !== id));
      toast.success('Agendamento excluído.');
      return { error: null };
    } catch (err) {
      toast.error('Erro ao excluir agendamento.');
      return { error: err };
    }
  };

  return {
    agendamentos,
    carregando,
    recarregar: carregarAgendamentos,
    criarAgendamento,
    atualizarAgendamento,
    atualizarStatus,
    removerAgendamento,
  };
}
