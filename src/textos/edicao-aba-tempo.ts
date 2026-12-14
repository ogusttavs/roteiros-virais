/**
 * Como a aba Edição escreve tempo: a duração de um vídeo ("1 min 20 s"), o relógio do reprodutor ("1:20"), "há 5 minutos" e a data curta ("16 de dez").
 * Tudo no fuso de São Paulo e com a hora do SERVIDOR (`agora` vem nas respostas das ações): a tela do servidor e a do navegador escrevem a mesma coisa, e um
 * relógio errado no aparelho não muda o que a pessoa lê (mesma razão de `lib/formatarNumero.ts`).
 */
const FUSO = "America/Sao_Paulo";
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;

const PARTES_DO_DIA = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "numeric", timeZone: FUSO });
const HORA = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: FUSO });
const DIA_INTEIRO = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: FUSO });

const MINUTO_MS = 60 * 1000;
const HORA_MS = 60 * MINUTO_MS;

function inteiro(segundos: number): number {
  return Number.isFinite(segundos) && segundos > 0 ? Math.round(segundos) : 0;
}

/** "45 s", "1 min 20 s", "2 min". */
export function duracaoCurta(segundos: number): string {
  const total = inteiro(segundos);
  const minutos = Math.floor(total / 60);
  const resto = total % 60;
  if (minutos === 0) return `${resto} s`;
  return resto === 0 ? `${minutos} min` : `${minutos} min ${resto} s`;
}

/** Para o leitor de tela: "1 minuto e 20 segundos", "45 segundos", "2 minutos". */
export function duracaoFalada(segundos: number): string {
  const total = inteiro(segundos);
  const minutos = Math.floor(total / 60);
  const resto = total % 60;
  const m = `${minutos} ${minutos === 1 ? "minuto" : "minutos"}`;
  const s = `${resto} ${resto === 1 ? "segundo" : "segundos"}`;
  if (minutos === 0) return s;
  return resto === 0 ? m : `${m} e ${s}`;
}

/** O relógio do reprodutor: "0:05", "1:20". */
export function relogio(segundos: number): string {
  const total = inteiro(segundos);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** "16 de dez". Vazio se a data não existir. */
export function dataCurta(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return "";
  const partes = PARTES_DO_DIA.formatToParts(data);
  const dia = Number(partes.find((p) => p.type === "day")?.value);
  const mes = Number(partes.find((p) => p.type === "month")?.value);
  if (!Number.isInteger(dia) || dia < 1 || !Number.isInteger(mes) || mes < 1 || mes > 12) return "";
  return `${dia} de ${MESES[mes - 1]}`;
}

/** "09:14". Vazio se a data não existir. */
export function horaCurta(iso: string): string {
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? "" : HORA.format(data);
}

/** Quantos dias de calendário (em São Paulo) separam as duas datas. */
function diasDeCalendario(de: Date, ate: Date): number {
  const a = Date.parse(`${DIA_INTEIRO.format(de)}T00:00:00Z`);
  const b = Date.parse(`${DIA_INTEIRO.format(ate)}T00:00:00Z`);
  return Math.round((b - a) / (24 * HORA_MS));
}

/**
 * "agora há pouco", "há 5 minutos", "há 2 horas", "ontem", "há 3 dias" e, de uma semana em diante, "em 3 de dez".
 * Uma data no futuro (relógio do servidor atrasado) vira "agora há pouco": nunca "daqui a".
 */
export function quandoFoi(iso: string, agora: string): string {
  const quando = new Date(iso);
  const hoje = new Date(agora);
  if (Number.isNaN(quando.getTime()) || Number.isNaN(hoje.getTime())) return "";
  const diferenca = hoje.getTime() - quando.getTime();
  if (diferenca < MINUTO_MS) return "agora há pouco";
  if (diferenca < HORA_MS) {
    const minutos = Math.floor(diferenca / MINUTO_MS);
    return `há ${minutos} ${minutos === 1 ? "minuto" : "minutos"}`;
  }
  const dias = diasDeCalendario(quando, hoje);
  if (dias <= 0) {
    const horas = Math.floor(diferenca / HORA_MS);
    return `há ${horas} ${horas === 1 ? "hora" : "horas"}`;
  }
  if (dias === 1) return "ontem";
  if (dias < 7) return `há ${dias} dias`;
  return `em ${dataCurta(iso)}`;
}
