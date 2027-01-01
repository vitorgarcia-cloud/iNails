import { formatDataBR, formatHoraBR } from './formatters.js';

export const INTERVALO_ATENDIMENTO_MINUTOS = 120; // 2 horas entre clientes

/**
 * Verifica se há conflito de horário (intervalo mínimo de 2h entre clientes).
 * Agendamentos cancelados são ignorados.
 *
 * @param {string|Date} dataHora
 * @param {Array} agendamentos
 * @param {Object} opcoes
 * @param {string[]} [opcoes.ignorarIds]
 * @param {number} [opcoes.intervaloMinutos]
 * @returns {{ temConflito: boolean, conflito: Object|null, mensagem: string }}
 */
export function verificarConflitoHorario(
  dataHora,
  agendamentos = [],
  { ignorarIds = [], intervaloMinutos = INTERVALO_ATENDIMENTO_MINUTOS } = {}
) {
  if (!dataHora) {
    return { temConflito: false, conflito: null, mensagem: '' };
  }

  const targetDate = dataHora instanceof Date ? dataHora : new Date(dataHora);
  const targetMs = targetDate.getTime();
  if (Number.isNaN(targetMs)) {
    return { temConflito: false, conflito: null, mensagem: '' };
  }

  const janelaMs = intervaloMinutos * 60 * 1000;
  const ignorarSet = new Set(ignorarIds.filter(Boolean));

  for (const a of agendamentos) {
    if (!a || a.status === 'cancelado') continue;
    if (ignorarSet.has(a.id)) continue;
    if (!a.data_hora) continue;

    const existingMs = new Date(a.data_hora).getTime();
    if (Number.isNaN(existingMs)) continue;

    if (Math.abs(existingMs - targetMs) < janelaMs) {
      const nomeCliente = a.clientes?.nome || 'outra cliente';
      const hora = formatHoraBR(a.data_hora);
      const data = formatDataBR(a.data_hora);
      return {
        temConflito: true,
        conflito: a,
        mensagem: `Já existe um atendimento para ${nomeCliente} às ${hora} (${data}). É necessário um intervalo mínimo de 2h entre clientes.`,
      };
    }
  }

  return { temConflito: false, conflito: null, mensagem: '' };
}

/**
 * Extrai a lista de serviços de um agendamento (com fallback para servicos_base e tag [Serviços: ...]).
 *
 * @param {Object} agendamento
 * @param {Array} catalogoServicos
 * @returns {Array}
 */
export function obterServicosDoAgendamento(agendamento, catalogoServicos = []) {
  if (!agendamento) return [];

  if (Array.isArray(agendamento.servicos) && agendamento.servicos.length > 0) {
    return agendamento.servicos.map((s) => {
      if (!s) return null;
      const doCatalogo = catalogoServicos.find((c) => c.id && c.id === s.id);
      return doCatalogo ? { ...doCatalogo, ...s } : s;
    }).filter(Boolean);
  }

  if (typeof agendamento.observacao === 'string') {
    const match = agendamento.observacao.match(/\[Serviços:\s*([^\]]+)\]/i);
    if (match && match[1]) {
      const nomes = match[1]
        .split(/\s*\+\s*/)
        .map((n) => n.trim())
        .filter(Boolean);
      if (nomes.length > 0) {
        return nomes.map((nome, idx) => {
          const doCatalogo = catalogoServicos.find(
            (c) => c.nome?.toLowerCase() === nome.toLowerCase()
          );
          if (doCatalogo) return doCatalogo;
          return {
            id: idx === 0 ? agendamento.servico_id || null : null,
            nome,
          };
        });
      }
    }
  }

  if (agendamento.servicos_base) {
    return [agendamento.servicos_base];
  }

  if (agendamento.servico_id && catalogoServicos.length > 0) {
    const encontrado = catalogoServicos.find((c) => c.id === agendamento.servico_id);
    if (encontrado) return [encontrado];
  }

  return [];
}

/**
 * Formata os nomes dos serviços de um agendamento em uma única string (ex: "Fibra + Esmaltação em Gel").
 *
 * @param {Object} agendamento
 * @param {Array} catalogoServicos
 * @returns {string}
 */
export function formatarNomesServicos(agendamento, catalogoServicos = []) {
  const lista = obterServicosDoAgendamento(agendamento, catalogoServicos);
  const texto = lista.map((s) => s?.nome).filter(Boolean).join(' + ');
  return texto || 'Serviço';
}

/**
 * Remove a tag fallback [Serviços: ...] da observação para exibição limpa ou edição.
 *
 * @param {string} observacao
 * @returns {string}
 */
export function limparTagServicosObservacao(observacao = '') {
  if (typeof observacao !== 'string') return '';
  return observacao.replace(/\s*\[Serviços:\s*[^\]]+\]\s*/gi, ' ').trim();
}

/**
 * Encontra as manutenções futuras vinculadas a um agendamento (para recalcular datas ao editar).
 * Considera apenas manutenções ativas (não concluídas e não canceladas).
 *
 * @param {Object} agendamentoAlvo
 * @param {Array} todosAgendamentos
 * @returns {Array}
 */
export function encontrarManutencoesVinculadas(agendamentoAlvo, todosAgendamentos = []) {
  if (!agendamentoAlvo || !Array.isArray(todosAgendamentos)) return [];

  const elegiveis = todosAgendamentos.filter(
    (a) =>
      a &&
      a.id !== agendamentoAlvo.id &&
      a.status !== 'concluido' &&
      a.status !== 'cancelado'
  );

  // Caso 1: filhos diretos pelo agendamento_pai_id
  const filhosDiretos = elegiveis
    .filter((a) => a.agendamento_pai_id && a.agendamento_pai_id === agendamentoAlvo.id)
    .sort((a, b) => {
      const ca = a.ciclo_manutencao ?? 999;
      const cb = b.ciclo_manutencao ?? 999;
      if (ca !== cb) return ca - cb;
      return new Date(a.data_hora) - new Date(b.data_hora);
    });

  if (filhosDiretos.length > 0) {
    return filhosDiretos;
  }

  // Caso 2: editando uma manutenção no meio de uma cadeia
  if (agendamentoAlvo.agendamento_pai_id && agendamentoAlvo.ciclo_manutencao != null) {
    const cicloAtual = Number(agendamentoAlvo.ciclo_manutencao);
    const irmaosPosteriores = elegiveis
      .filter(
        (a) =>
          a.agendamento_pai_id === agendamentoAlvo.agendamento_pai_id &&
          a.ciclo_manutencao != null &&
          Number(a.ciclo_manutencao) > cicloAtual
      )
      .sort((a, b) => Number(a.ciclo_manutencao) - Number(b.ciclo_manutencao));

    if (irmaosPosteriores.length > 0) {
      return irmaosPosteriores;
    }
  }

  // Caso 3: fallback legado para registros antigos sem agendamento_pai_id
  if (!agendamentoAlvo.is_recorrente && agendamentoAlvo.created_at && agendamentoAlvo.data_hora) {
    const alvoCreatedMs = new Date(agendamentoAlvo.created_at).getTime();
    const alvoDataMs = new Date(agendamentoAlvo.data_hora).getTime();
    if (!Number.isNaN(alvoCreatedMs) && !Number.isNaN(alvoDataMs)) {
      const legados = elegiveis
        .filter((a) => {
          if (a.cliente_id !== agendamentoAlvo.cliente_id) return false;
          if (a.is_recorrente !== true) return false;
          if (a.agendamento_pai_id) return false;
          if (!a.created_at || !a.data_hora) return false;
          const itemDataMs = new Date(a.data_hora).getTime();
          const itemCreatedMs = new Date(a.created_at).getTime();
          if (Number.isNaN(itemDataMs) || Number.isNaN(itemCreatedMs)) return false;
          return itemDataMs > alvoDataMs && Math.abs(itemCreatedMs - alvoCreatedMs) <= 15000;
        })
        .sort((a, b) => new Date(a.data_hora) - new Date(b.data_hora));

      if (legados.length > 0) {
        return legados;
      }
    }
  }

  return [];
}

export default {
  INTERVALO_ATENDIMENTO_MINUTOS,
  verificarConflitoHorario,
  obterServicosDoAgendamento,
  formatarNomesServicos,
  limparTagServicosObservacao,
  encontrarManutencoesVinculadas,
};
