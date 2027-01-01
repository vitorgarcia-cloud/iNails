import { supabase, isSupabaseConfigured } from '../config/supabaseClient';
import { getMockDB, saveMockDB } from './mockData';
import { isDemoSession } from './authService';
import { calcularProximasManutencoes } from '../utils/recurrence';
import {
  verificarConflitoHorario,
  encontrarManutencoesVinculadas,
  INTERVALO_ATENDIMENTO_MINUTOS,
} from '../utils/agendamentoHelpers';
import { startOfDay, endOfDay, addDays, isSameDay, parseISO } from 'date-fns';

const SELECT_AGENDAMENTO_COMPLETO =
  '*, clientes(id, nome, telefone), servicos_base(id, nome, intervalo_dias_manutencao, valor_padrao, valor_manutencao)';

function erroColunaInexistente(error) {
  if (!error) return false;
  return (
    error.code === 'PGRST204' ||
    (typeof error.message === 'string' &&
      (error.message.includes('column') || error.message.includes('schema cache')))
  );
}

function normalizarServicosLista(servicos) {
  if (!Array.isArray(servicos)) return [];
  return servicos
    .filter((s) => s && (s.id || s.nome))
    .map((s) => ({
      id: s.id || null,
      nome: s.nome || '',
      valor_padrao: Number(s.valor_padrao ?? 0),
      valor_manutencao:
        s.valor_manutencao !== undefined && s.valor_manutencao !== null && s.valor_manutencao !== ''
          ? Number(s.valor_manutencao)
          : null,
      intervalo_dias_manutencao: Number(s.intervalo_dias_manutencao ?? 21),
    }));
}

function anexarTagServicos(observacao = '', servicosLista = []) {
  if (!Array.isArray(servicosLista) || servicosLista.length <= 1) return observacao || '';
  const nomes = servicosLista.map((s) => s.nome).filter(Boolean).join(' + ');
  if (!nomes) return observacao || '';
  const tag = `[Serviços: ${nomes}]`;
  const limpa = (observacao || '').replace(/\s*\[Serviços:\s*[^\]]+\]\s*/gi, ' ').trim();
  return limpa ? `${limpa} ${tag}` : tag;
}

function popularMockAgendamentos(db) {
  return (db.agendamentos || []).map((a) => ({
    ...a,
    clientes: (db.clientes || []).find((c) => c.id === a.cliente_id) || null,
    servicos_base: (db.servicos_base || []).find((s) => s.id === a.servico_id) || null,
  }));
}

export const agendamentosService = {
  /**
   * Lista todos os agendamentos com filtros opcionais
   */
  async listar({ dataInicio, dataFim, clienteId } = {}) {
    if (isDemoSession() || !isSupabaseConfigured) {
      const db = getMockDB();
      let list = [...(db.agendamentos || [])];

      if (clienteId) {
        list = list.filter((a) => a.cliente_id === clienteId);
      }

      if (dataInicio && dataFim) {
        const dIni = new Date(dataInicio).getTime();
        const dFim = new Date(dataFim).getTime();
        list = list.filter((a) => {
          const t = new Date(a.data_hora).getTime();
          return t >= dIni && t <= dFim;
        });
      }

      // Preenche relacionamentos com clientes e servicos
      const populados = list.map((a) => {
        const cliente = db.clientes.find((c) => c.id === a.cliente_id);
        const servico = db.servicos_base.find((s) => s.id === a.servico_id);
        return {
          ...a,
          clientes: cliente || null,
          servicos_base: servico || null,
        };
      });

      populados.sort((a, b) => new Date(a.data_hora) - new Date(b.data_hora));
      return { data: populados, error: null };
    }

    let query = supabase
      .from('agendamentos')
      .select(SELECT_AGENDAMENTO_COMPLETO)
      .order('data_hora', { ascending: true });

    if (clienteId) {
      query = query.eq('cliente_id', clienteId);
    }

    if (dataInicio && dataFim) {
      query = query.gte('data_hora', dataInicio).lte('data_hora', dataFim);
    }

    const { data, error } = await query;
    return { data, error };
  },

  /**
   * Retorna os agendamentos de uma data específica que ainda NÃO estão confirmados
   */
  async listarNaoConfirmadosPorData(dataAlvo = new Date()) {
    const inicioDia = startOfDay(dataAlvo);
    const fimDia = endOfDay(dataAlvo);

    if (isDemoSession() || !isSupabaseConfigured) {
      const db = getMockDB();
      const list = (db.agendamentos || []).filter((a) => {
        const d = parseISO(a.data_hora);
        const mesmoDia = isSameDay(d, dataAlvo);
        const statusNaoConfirmado = a.status === 'pendente';
        return mesmoDia && statusNaoConfirmado;
      });

      const populados = list.map((a) => ({
        ...a,
        clientes: db.clientes.find((c) => c.id === a.cliente_id) || null,
        servicos_base: db.servicos_base.find((s) => s.id === a.servico_id) || null,
      }));

      return { data: populados, error: null };
    }

    const { data, error } = await supabase
      .from('agendamentos')
      .select('*, clientes(id, nome, telefone), servicos_base(id, nome, valor_padrao)')
      .gte('data_hora', inicioDia.toISOString())
      .lte('data_hora', fimDia.toISOString())
      .eq('status', 'pendente')
      .order('data_hora', { ascending: true });

    return { data, error };
  },

  /**
   * Retorna os agendamentos de hoje que ainda NÃO estão confirmados
   */
  async listarDeHojeNaoConfirmados() {
    return this.listarNaoConfirmadosPorData(new Date());
  },

  /**
   * Retorna os agendamentos de amanhã que ainda NÃO estão confirmados (D-1 WhatsApp)
   */
  async listarDeAmanhaNaoConfirmados() {
    return this.listarNaoConfirmadosPorData(addDays(new Date(), 1));
  },

  /**
   * Cria novo agendamento com validação de intervalo de 2h, múltiplos serviços e projeção de recorrência automática
   */
  async criar(dados = {}, opcoes = {}) {
    const {
      cliente_id,
      data_hora,
      valor,
      observacao = '',
    } = dados;

    const servicosLista = normalizarServicosLista(dados.servicos);
    const servico_id = dados.servico_id || servicosLista[0]?.id || null;

    const gerarProjecoes = Boolean(opcoes.gerarProjecoes ?? dados.gerarProjecoes ?? false);
    const intervaloDias = Number(opcoes.intervaloDias ?? dados.intervaloDias ?? 21);
    const qtdCiclos = Number(opcoes.qtdCiclos ?? dados.qtdCiclos ?? 3);
    const diasTrabalho = opcoes.diasTrabalho ?? dados.diasTrabalho ?? [1, 2, 3, 4, 5, 6];
    const valorManutencaoFinal = Number(
      opcoes.valorManutencao !== undefined && opcoes.valorManutencao !== null
        ? opcoes.valorManutencao
        : dados.valorManutencao !== undefined && dados.valorManutencao !== null
        ? dados.valorManutencao
        : valor || 0
    );

    const novoAgendamento = {
      cliente_id,
      servico_id,
      data_hora,
      valor: Number(valor || 0),
      observacao,
      status: 'pendente',
      is_recorrente: false,
      servicos: servicosLista.length > 0 ? servicosLista : null,
    };

    if (isDemoSession() || !isSupabaseConfigured) {
      const db = getMockDB();
      const existentesPopulados = popularMockAgendamentos(db);

      // Validação de conflito (intervalo mínimo de 2h entre clientes)
      const conflito = verificarConflitoHorario(data_hora, existentesPopulados);
      if (conflito.temConflito) {
        return {
          data: null,
          error: { code: 'CONFLITO_HORARIO', message: conflito.mensagem },
          meta: null,
        };
      }

      const agoraISO = new Date().toISOString();
      const idPrincipal = 'a_' + Date.now();
      const principal = {
        ...novoAgendamento,
        id: idPrincipal,
        user_id: db.profile?.user_id || 'demo-user-id',
        created_at: agoraISO,
      };
      db.agendamentos.push(principal);

      const conflitosProjecoes = [];
      let qtdProjecoes = 0;

      // Gerar manutenções futuras se solicitado
      if (gerarProjecoes && intervaloDias > 0 && qtdCiclos > 0) {
        const perfilDias = db.profile?.dias_trabalho || diasTrabalho;
        const projecoes = calcularProximasManutencoes(data_hora, intervaloDias, qtdCiclos, perfilDias);
        qtdProjecoes = projecoes.length;

        projecoes.forEach((proj) => {
          const checkProj = verificarConflitoHorario(proj.dataISO, existentesPopulados);
          if (checkProj.temConflito) {
            conflitosProjecoes.push({
              ciclo: proj.ciclo,
              dataISO: proj.dataISO,
              mensagem: checkProj.mensagem,
            });
          }

          db.agendamentos.push({
            id: 'a_rec_' + Date.now() + '_' + proj.ciclo + '_' + Math.random().toString(36).substring(2, 6),
            user_id: db.profile?.user_id || 'demo-user-id',
            cliente_id,
            servico_id,
            servicos: servicosLista.length > 0 ? servicosLista : null,
            agendamento_pai_id: idPrincipal,
            ciclo_manutencao: proj.ciclo,
            data_hora: proj.dataISO,
            valor: valorManutencaoFinal,
            status: 'pendente',
            is_recorrente: true,
            observacao: `[Manutenção ${proj.ciclo}/${qtdCiclos}] Próxima manutenção sugerida`,
            created_at: agoraISO,
          });
        });
      }

      saveMockDB(db);
      return {
        data: principal,
        error: null,
        meta: { qtdProjecoes, conflitosProjecoes },
      };
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    // Validação de conflito no Supabase (janela de ±121 min para garantir margem de 2h)
    const targetMs = new Date(data_hora).getTime();
    const bufferMs = (INTERVALO_ATENDIMENTO_MINUTOS + 1) * 60 * 1000;
    const { data: proximos } = await supabase
      .from('agendamentos')
      .select('id, data_hora, status, clientes(nome)')
      .neq('status', 'cancelado')
      .gte('data_hora', new Date(targetMs - bufferMs).toISOString())
      .lte('data_hora', new Date(targetMs + bufferMs).toISOString());

    const conflito = verificarConflitoHorario(data_hora, proximos || []);
    if (conflito.temConflito) {
      return {
        data: null,
        error: { code: 'CONFLITO_HORARIO', message: conflito.mensagem },
        meta: null,
      };
    }

    // 1. Cria agendamento principal (com fallback caso colunas novas não existam no banco ainda)
    let { data: principal, error: errPrincipal } = await supabase
      .from('agendamentos')
      .insert({
        ...novoAgendamento,
        user_id: user?.id,
      })
      .select()
      .single();

    let usaFallbackColunas = false;
    if (errPrincipal && erroColunaInexistente(errPrincipal)) {
      usaFallbackColunas = true;
      const { servicos: _s, ...baseSemNovasColunas } = novoAgendamento;
      const resFallback = await supabase
        .from('agendamentos')
        .insert({
          ...baseSemNovasColunas,
          observacao: anexarTagServicos(observacao, servicosLista),
          user_id: user?.id,
        })
        .select()
        .single();
      principal = resFallback.data;
      errPrincipal = resFallback.error;
    }

    if (errPrincipal) return { data: null, error: errPrincipal, meta: null };

    const conflitosProjecoes = [];
    let qtdProjecoes = 0;

    // 2. Cria projeções de agendamentos no banco para as próximas manutenções
    if (gerarProjecoes && intervaloDias > 0 && qtdCiclos > 0) {
      const projecoes = calcularProximasManutencoes(data_hora, intervaloDias, qtdCiclos, diasTrabalho);
      qtdProjecoes = projecoes.length;

      // Checa conflitos das projeções (sem bloquear o salvamento principal)
      if (projecoes.length > 0) {
        const minProjMs = Math.min(...projecoes.map((p) => p.data.getTime())) - bufferMs;
        const maxProjMs = Math.max(...projecoes.map((p) => p.data.getTime())) + bufferMs;
        const { data: existentesFuturos } = await supabase
          .from('agendamentos')
          .select('id, data_hora, status, clientes(nome)')
          .neq('status', 'cancelado')
          .neq('id', principal.id)
          .gte('data_hora', new Date(minProjMs).toISOString())
          .lte('data_hora', new Date(maxProjMs).toISOString());

        projecoes.forEach((proj) => {
          const checkProj = verificarConflitoHorario(proj.dataISO, existentesFuturos || []);
          if (checkProj.temConflito) {
            conflitosProjecoes.push({
              ciclo: proj.ciclo,
              dataISO: proj.dataISO,
              mensagem: checkProj.mensagem,
            });
          }
        });
      }

      const registrosProjecoes = projecoes.map((proj) => {
        const obsBase = `[Manutenção ${proj.ciclo}/${qtdCiclos}] Próxima manutenção sugerida`;
        if (usaFallbackColunas) {
          return {
            user_id: user?.id,
            cliente_id,
            servico_id,
            data_hora: proj.dataISO,
            valor: valorManutencaoFinal,
            status: 'pendente',
            is_recorrente: true,
            observacao: anexarTagServicos(obsBase, servicosLista),
          };
        }
        return {
          user_id: user?.id,
          cliente_id,
          servico_id,
          servicos: servicosLista.length > 0 ? servicosLista : null,
          agendamento_pai_id: principal.id,
          ciclo_manutencao: proj.ciclo,
          data_hora: proj.dataISO,
          valor: valorManutencaoFinal,
          status: 'pendente',
          is_recorrente: true,
          observacao: obsBase,
        };
      });

      const resProj = await supabase.from('agendamentos').insert(registrosProjecoes);
      if (resProj.error && !usaFallbackColunas && erroColunaInexistente(resProj.error)) {
        const registrosFallback = projecoes.map((proj) => ({
          user_id: user?.id,
          cliente_id,
          servico_id,
          data_hora: proj.dataISO,
          valor: valorManutencaoFinal,
          status: 'pendente',
          is_recorrente: true,
          observacao: anexarTagServicos(
            `[Manutenção ${proj.ciclo}/${qtdCiclos}] Próxima manutenção sugerida`,
            servicosLista
          ),
        }));
        await supabase.from('agendamentos').insert(registrosFallback);
      }
    }

    return {
      data: principal,
      error: null,
      meta: { qtdProjecoes, conflitosProjecoes },
    };
  },

  /**
   * Atualiza os dados de um agendamento (com validação de conflito de 2h e cascata nas manutenções vinculadas)
   */
  async atualizar(id, dados = {}, opcoes = {}) {
    const servicosLista =
      dados.servicos !== undefined ? normalizarServicosLista(dados.servicos) : undefined;
    const payloadLimpo = {
      ...dados,
      ...(servicosLista !== undefined
        ? {
            servicos: servicosLista.length > 0 ? servicosLista : null,
            servico_id: dados.servico_id || servicosLista[0]?.id || null,
          }
        : {}),
    };

    if (isDemoSession() || !isSupabaseConfigured) {
      const db = getMockDB();
      const index = db.agendamentos.findIndex((a) => a.id === id);
      if (index === -1) {
        return { data: null, error: 'Agendamento não encontrado', meta: null };
      }

      const atual = db.agendamentos[index];
      const todosPopulados = popularMockAgendamentos(db);
      const vinculadas = encontrarManutencoesVinculadas(atual, todosPopulados);
      const ignorarIds = [id, ...vinculadas.map((v) => v.id)];
      const novoStatus = payloadLimpo.status ?? atual.status;

      // Validação de conflito de 2h ao alterar data/hora (se não cancelado)
      if (payloadLimpo.data_hora && novoStatus !== 'cancelado') {
        const conflito = verificarConflitoHorario(payloadLimpo.data_hora, todosPopulados, {
          ignorarIds,
        });
        if (conflito.temConflito) {
          return {
            data: null,
            error: { code: 'CONFLITO_HORARIO', message: conflito.mensagem },
            meta: null,
          };
        }
      }

      db.agendamentos[index] = {
        ...atual,
        ...payloadLimpo,
        valor:
          payloadLimpo.valor !== undefined ? Number(payloadLimpo.valor) : atual.valor,
        updated_at: new Date().toISOString(),
      };

      const dataMudou =
        Boolean(payloadLimpo.data_hora) &&
        new Date(payloadLimpo.data_hora).getTime() !== new Date(atual.data_hora).getTime();
      const servicoAtual = (db.servicos_base || []).find((s) => s.id === atual.servico_id);
      const novoServicoId = payloadLimpo.servico_id ?? atual.servico_id;
      const novoServico = (db.servicos_base || []).find((s) => s.id === novoServicoId);
      const intervaloMudou =
        novoServico &&
        servicoAtual &&
        Number(novoServico.intervalo_dias_manutencao) !==
          Number(servicoAtual.intervalo_dias_manutencao);

      let manutencoesAtualizadas = 0;
      const conflitosManutencoes = [];

      if (
        (dataMudou || (opcoes.atualizarManutencoesVinculadas && intervaloMudou)) &&
        vinculadas.length > 0 &&
        novoStatus !== 'cancelado'
      ) {
        const intervaloDias = Number(
          opcoes.intervaloDias ||
            novoServico?.intervalo_dias_manutencao ||
            servicosLista?.[0]?.intervalo_dias_manutencao ||
            21
        );
        const diasTrabalho =
          opcoes.diasTrabalho || db.profile?.dias_trabalho || [1, 2, 3, 4, 5, 6];
        const baseDataHora = payloadLimpo.data_hora || atual.data_hora;
        const novasProjecoes = calcularProximasManutencoes(
          baseDataHora,
          intervaloDias,
          vinculadas.length,
          diasTrabalho
        );

        const outrosParaConflito = popularMockAgendamentos(db).filter(
          (a) => !ignorarIds.includes(a.id)
        );
        const servicoMudou =
          payloadLimpo.servico_id !== undefined || servicosLista !== undefined;

        vinculadas.forEach((v, idx) => {
          const proj = novasProjecoes[idx];
          if (!proj) return;
          const vIndex = db.agendamentos.findIndex((a) => a.id === v.id);
          if (vIndex === -1) return;

          const checkProj = verificarConflitoHorario(proj.dataISO, outrosParaConflito);
          if (checkProj.temConflito) {
            conflitosManutencoes.push({
              id: v.id,
              dataISO: proj.dataISO,
              mensagem: checkProj.mensagem,
            });
          }

          db.agendamentos[vIndex] = {
            ...db.agendamentos[vIndex],
            data_hora: proj.dataISO,
            ...(servicoMudou
              ? {
                  servico_id: novoServicoId,
                  ...(servicosLista !== undefined
                    ? { servicos: servicosLista.length > 0 ? servicosLista : null }
                    : {}),
                }
              : {}),
            updated_at: new Date().toISOString(),
          };
          manutencoesAtualizadas += 1;
        });
      }

      saveMockDB(db);

      const atualizado = db.agendamentos[index];
      const populado = {
        ...atualizado,
        clientes: db.clientes.find((c) => c.id === atualizado.cliente_id) || null,
        servicos_base: db.servicos_base.find((s) => s.id === atualizado.servico_id) || null,
      };
      return {
        data: populado,
        error: null,
        meta: { manutencoesAtualizadas, conflitosManutencoes },
      };
    }

    // Modo Supabase: carrega agendamento atual + demais agendamentos para validar conflito e vínculo
    const { data: todos, error: errTodos } = await supabase
      .from('agendamentos')
      .select(SELECT_AGENDAMENTO_COMPLETO);

    if (errTodos) {
      return { data: null, error: errTodos, meta: null };
    }

    const todosAgendamentos = todos || [];
    const atual = todosAgendamentos.find((a) => a.id === id);
    if (!atual) {
      return { data: null, error: 'Agendamento não encontrado', meta: null };
    }

    const vinculadas = encontrarManutencoesVinculadas(atual, todosAgendamentos);
    const ignorarIds = [id, ...vinculadas.map((v) => v.id)];
    const novoStatus = payloadLimpo.status ?? atual.status;

    if (payloadLimpo.data_hora && novoStatus !== 'cancelado') {
      const conflito = verificarConflitoHorario(payloadLimpo.data_hora, todosAgendamentos, {
        ignorarIds,
      });
      if (conflito.temConflito) {
        return {
          data: null,
          error: { code: 'CONFLITO_HORARIO', message: conflito.mensagem },
          meta: null,
        };
      }
    }

    let { data, error } = await supabase
      .from('agendamentos')
      .update(payloadLimpo)
      .eq('id', id)
      .select(SELECT_AGENDAMENTO_COMPLETO)
      .single();

    let usaFallbackColunas = false;
    if (error && erroColunaInexistente(error)) {
      usaFallbackColunas = true;
      const { servicos: _s, ...semServicos } = payloadLimpo;
      const payloadFallback = {
        ...semServicos,
        ...(servicosLista !== undefined
          ? {
              observacao: anexarTagServicos(
                payloadLimpo.observacao ?? atual.observacao,
                servicosLista
              ),
            }
          : {}),
      };
      const resFallback = await supabase
        .from('agendamentos')
        .update(payloadFallback)
        .eq('id', id)
        .select(SELECT_AGENDAMENTO_COMPLETO)
        .single();
      data = resFallback.data;
      error = resFallback.error;
    }

    if (error) return { data: null, error, meta: null };

    const dataMudou =
      Boolean(payloadLimpo.data_hora) &&
      new Date(payloadLimpo.data_hora).getTime() !== new Date(atual.data_hora).getTime();
    const intervaloAntigo = Number(atual.servicos_base?.intervalo_dias_manutencao ?? 21);
    const intervaloNovo = Number(
      opcoes.intervaloDias ||
        data?.servicos_base?.intervalo_dias_manutencao ||
        servicosLista?.[0]?.intervalo_dias_manutencao ||
        intervaloAntigo
    );
    const intervaloMudou = intervaloNovo !== intervaloAntigo;

    let manutencoesAtualizadas = 0;
    const conflitosManutencoes = [];

    if (
      (dataMudou || (opcoes.atualizarManutencoesVinculadas && intervaloMudou)) &&
      vinculadas.length > 0 &&
      novoStatus !== 'cancelado'
    ) {
      const diasTrabalho = opcoes.diasTrabalho || [1, 2, 3, 4, 5, 6];
      const baseDataHora = payloadLimpo.data_hora || atual.data_hora;
      const novasProjecoes = calcularProximasManutencoes(
        baseDataHora,
        intervaloNovo,
        vinculadas.length,
        diasTrabalho
      );
      const outrosParaConflito = todosAgendamentos.filter((a) => !ignorarIds.includes(a.id));
      const servicoMudou =
        payloadLimpo.servico_id !== undefined || servicosLista !== undefined;

      for (let idx = 0; idx < vinculadas.length; idx++) {
        const v = vinculadas[idx];
        const proj = novasProjecoes[idx];
        if (!proj) continue;

        const checkProj = verificarConflitoHorario(proj.dataISO, outrosParaConflito);
        if (checkProj.temConflito) {
          conflitosManutencoes.push({
            id: v.id,
            dataISO: proj.dataISO,
            mensagem: checkProj.mensagem,
          });
        }

        const updateVinculada = {
          data_hora: proj.dataISO,
          ...(servicoMudou
            ? {
                servico_id: payloadLimpo.servico_id ?? data?.servico_id ?? v.servico_id,
                ...(!usaFallbackColunas && servicosLista !== undefined
                  ? { servicos: servicosLista.length > 0 ? servicosLista : null }
                  : {}),
                ...(usaFallbackColunas && servicosLista !== undefined
                  ? { observacao: anexarTagServicos(v.observacao, servicosLista) }
                  : {}),
              }
            : {}),
        };

        const resUpd = await supabase
          .from('agendamentos')
          .update(updateVinculada)
          .eq('id', v.id);

        if (!resUpd.error) {
          manutencoesAtualizadas += 1;
        }
      }
    }

    return {
      data,
      error: null,
      meta: { manutencoesAtualizadas, conflitosManutencoes },
    };
  },

  /**
   * Atualiza status de um agendamento (pendente, confirmado, concluido, cancelado)
   */
  async atualizarStatus(id, status) {
    if (isDemoSession() || !isSupabaseConfigured) {
      const db = getMockDB();
      const index = db.agendamentos.findIndex((a) => a.id === id);
      if (index !== -1) {
        db.agendamentos[index].status = status;
        saveMockDB(db);
        return { data: db.agendamentos[index], error: null };
      }
      return { data: null, error: 'Agendamento não encontrado' };
    }

    const { data, error } = await supabase
      .from('agendamentos')
      .update({ status })
      .eq('id', id)
      .select()
      .single();

    return { data, error };
  },

  /**
   * Exclui agendamento
   */
  async excluir(id) {
    if (isDemoSession() || !isSupabaseConfigured) {
      const db = getMockDB();
      db.agendamentos = db.agendamentos.filter((a) => a.id !== id);
      saveMockDB(db);
      return { error: null };
    }

    const { error } = await supabase
      .from('agendamentos')
      .delete()
      .eq('id', id);

    return { error };
  },
};

export default agendamentosService;
