import { formatDataBR, formatHoraBR } from './formatters.js';
import { formatarNomesServicos } from './agendamentoHelpers.js';
import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';

/**
 * Higieniza o número de telefone e adiciona código do Brasil (55) se necessário
 * @param {string} telefone 
 * @returns {string}
 */
export function normalizarTelefoneWhatsApp(telefone) {
  if (!telefone) return '';
  const digits = telefone.replace(/\D/g, '');
  
  // Se já tiver 55 no início e tiver 12 ou 13 dígitos
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return digits;
  }

  // Se for celular brasileiro sem DDI (10 ou 11 dígitos)
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }

  return digits;
}

/**
 * Cria a mensagem de confirmação D-1 para o WhatsApp.
 * Se houver uma mensagem personalizada configurada no perfil, substitui os marcadores ({cliente}, {estudio}, etc.).
 * Caso contrário, utiliza o modelo padrão.
 * @param {Object} dados
 * @param {string} dados.nomeCliente
 * @param {string} dados.nomeEstudio
 * @param {string|Date} dados.dataHora
 * @param {string} dados.nomeServico
 * @param {string} [dados.mensagemPersonalizada]
 * @returns {string}
 */
export function criarMensagemConfirmacao({
  nomeCliente,
  nomeEstudio = 'Studio iNails',
  dataHora,
  nomeServico = 'atendimento',
  mensagemPersonalizada = '',
}) {
  const primeiroNome = nomeCliente ? nomeCliente.split(' ')[0] : 'Cliente';
  const data = formatDataBR(dataHora);
  const hora = formatHoraBR(dataHora);

  if (mensagemPersonalizada && mensagemPersonalizada.trim()) {
    return mensagemPersonalizada
      .replaceAll('{cliente}', primeiroNome)
      .replaceAll('{estudio}', nomeEstudio)
      .replaceAll('{servico}', nomeServico)
      .replaceAll('{data}', data)
      .replaceAll('{hora}', hora);
  }

  return `Olá, ${primeiroNome}! ✨ Aqui é do *${nomeEstudio}*.\n\nPassando para confirmar seu agendamento de *${nomeServico}* marcado para amanhã (*${data}*) às *${hora}*.\n\nPodemos confirmar seu horário? Responda com:\n1️⃣ *Confirmar*\n2️⃣ *Preciso Reagendar*`;
}

/**
 * Cria mensagem com todos os próximos horários / manutenções de uma cliente de uma vez.
 * @param {Object} dados
 * @param {string} dados.nomeCliente
 * @param {string} [dados.nomeEstudio]
 * @param {Array} dados.agendamentos
 * @returns {string}
 */
export function criarMensagemProximosHorarios({
  nomeCliente,
  nomeEstudio = 'Studio iNails',
  agendamentos = [],
}) {
  const primeiroNome = nomeCliente ? nomeCliente.split(' ')[0] : 'Cliente';
  const linhas = agendamentos.map((a, idx) => {
    let dataFmt = formatDataBR(a.data_hora);
    try {
      const str = format(parseISO(a.data_hora), "EEEE, dd/MM/yyyy", { locale: ptBR });
      dataFmt = str.charAt(0).toUpperCase() + str.slice(1);
    } catch {
      // mantém formatDataBR
    }
    const hora = formatHoraBR(a.data_hora);
    const servico = formatarNomesServicos(a);
    return `${idx + 1}. *${dataFmt}* às *${hora}* — ${servico}`;
  });

  return `Olá, ${primeiroNome}! ✨ Aqui é do *${nomeEstudio}*.\n\nSeguem seus próximos horários agendados:\n\n${linhas.join('\n')}\n\nSe precisar alterar alguma data ou horário, é só me avisar com antecedência! 💅`;
}

/**
 * Gera o link wa.me pronto para clique
 * @param {string} telefone 
 * @param {string} mensagem 
 * @returns {string}
 */
export function gerarLinkWhatsApp(telefone, mensagem) {
  const phone = normalizarTelefoneWhatsApp(telefone);
  const text = encodeURIComponent(mensagem);
  return `https://wa.me/${phone}?text=${text}`;
}
