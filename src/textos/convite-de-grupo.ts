import { config } from "@/lib/config";

import { envolverEmail, linkEmail } from "./casca-email";

/** O nome da empresa e o do dono vêm de pessoas e entram no HTML dos e-mails. */
function escaparHtml(texto: string): string {
  return texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** "Leandro deu acesso" ou, sem o nome de quem deu, "Você ganhou acesso". */
function quemDeuAcesso(dono: string | null): string {
  return dono ? `${escaparHtml(dono)} deu a você acesso` : "Você ganhou acesso";
}

/**
 * Convite de grupo (27/11/2026): os textos da página do link, das ações do dono (criar outra empresa, dar e tirar acesso) e dos e-mails. A frase de link inválido é UMA só, sem
 * dizer o motivo (usado, vencido ou desativado): quem não tem o link certo não aprende nada sobre os outros.
 */
export const textosConviteDeGrupo = {
  linkInvalido: {
    titulo: "Este link não vale mais",
    subtitulo: "Peça um novo a quem te mandou.",
    entrar: "Já tenho conta, quero entrar",
  },
  pagina: {
    titulo: "Crie o seu acesso",
    subtitulo: "Você cadastra a primeira empresa agora e as outras depois, dentro do aplicativo.",
    /**
     * O convite que já traz quem foi convidado (30/11/2026): o nome e o e-mail vêm prontos, e a pessoa escreve só o nome da empresa e a senha. `{nome}` é o primeiro nome. Texto com
     * marcador, e não função: estes textos atravessam do servidor para o formulário, que roda no navegador.
     */
    comDados: {
      titulo: "{nome}, o seu acesso está quase pronto",
      subtitulo: "Falta o nome da empresa e a sua senha.",
      seusDados: "Seus dados",
      corrigir: "Corrigir",
      pronto: "Pronto",
      nome: "Nome",
      email: "E-mail",
      emailFixo: "O e-mail é o do convite. Para usar outro, peça um convite novo a quem te mandou.",
      senha: "Crie a sua senha",
    },
    nome: { rotulo: "Seu nome", marcador: "Como você se chama" },
    empresa: { rotulo: "Nome da empresa" },
    email: { rotulo: "E-mail", marcador: "voce@suaempresa.com.br" },
    senha: { rotulo: "Senha", ajuda: "Pelo menos 8 caracteres.", mostrar: "Mostrar a senha", esconder: "Esconder a senha" },
    /** O aceite numa frase só, com os dois links dentro dela. */
    aceite: { antes: "Li e aceito os", termos: "termos de uso", meio: "e a", privacidade: "política de privacidade", fim: "." },
    /** Embaixo do botão, no convite com os dados, quando ele deixa criar mais de uma empresa. `{n}` é o máximo do convite. */
    depois: "Depois você cadastra as outras empresas, até {n} neste convite.",
    botao: "Criar o meu acesso",
    enviando: "Criando o seu acesso",
    confiraUm: "Confira o ponto marcado acima.",
    confiraVarios: "Confira os {n} pontos marcados acima.",
    jaTemConta: "Já tem conta?",
    entrar: "Entrar",
  },
  erros: {
    jaTemConta: "Esse e-mail já tem conta. Use outro e-mail para criar o acesso deste convite.",
    /** No convite com os dados a pessoa não troca o e-mail na tela: o caminho é entrar ou pedir outro convite. */
    jaTemContaDoConvite: "Esse e-mail já tem conta. Entre com ele ou peça um convite novo a quem te mandou.",
    limite: "Muitas tentativas em pouco tempo. Espere alguns minutos e tente de novo.",
    generico: "Não deu para criar o acesso agora. Tente de novo em instantes: o que você escreveu continua aqui.",
    semConexao: "Sem conexão agora. Confira o sinal e tente de novo: o que você escreveu continua aqui.",
  },
  /** Campo vazio: o servidor só diz "inválido"; a tela troca pela frase de quem esqueceu de escrever. */
  vazios: {
    nome: "Escreva o seu nome.",
    empresa: "Escreva o nome da empresa.",
    email: "Escreva o seu e-mail.",
    senha: "Escolha uma senha.",
  },
  /** O servidor devolve as frases do cadastro sozinho; aqui o nome da empresa tem a frase própria. */
  empresaInvalida: "Escreva o nome da empresa, com até 80 caracteres.",

  /** O bloco "Suas empresas" da Conta: só aparece para quem criou o acesso por um convite de grupo. */
  empresas: {
    titulo: "Suas empresas",
    atalho: "Suas empresas e a equipe",
    explica: "Cada empresa tem os próprios temas, roteiros e histórico. Para trocar de empresa, use o seletor Suas marcas.",
    contagem: (usadas: number, maximo: number) => `${usadas} de ${maximo}`,
    campo: "Nome da nova empresa",
    marcador: "Por exemplo, Clínica Centro",
    botao: "Criar outra empresa",
    criando: "Criando",
    cheio: "Você chegou ao limite de empresas. Fale com a gente para abrir mais.",
    nomeInvalido: "Escreva o nome da empresa, com até 80 caracteres.",
    erro: "Não deu para criar a empresa agora. Tente de novo em instantes.",
    semPermissao: "Esta conta não pode criar empresas.",
  },

  /** As pessoas da empresa: no lugar do "fale com a gente" da Conta, quando a empresa ativa é do grupo e quem olha é o dono dela. */
  pessoas: {
    campo: "E-mail de quem vai entrar",
    marcador: "pessoa@suaempresa.com.br",
    dar: "Dar acesso",
    dando: "Mandando",
    tirar: "Tirar acesso",
    tirando: "Tirando",
    pronto: (email: string) => `Pronto. Mandamos um e-mail para ${email} com o acesso.`,
    removido: "Acesso retirado.",
    emailInvalido: "Esse e-mail não parece certo. Confira.",
    limite: "Você já deu acesso a muita gente por hoje. Tente de novo amanhã.",
    erro: "Não deu para fazer isso agora. Tente de novo em instantes.",
    semPermissao: "Só quem criou a empresa pode mudar quem entra nela.",
    dono: "dono",
    rodapeMembro: "Quem dá acesso a esta empresa é quem a criou.",
  },

  /** O e-mail de quem ganha acesso a uma empresa que já existe: sem a frase do briefing, que é de quem começa do zero. */
  assuntoAcessoNovo: (empresa: string) => `Você ganhou acesso à empresa ${empresa}`,
  corpoAcessoNovo: (opcoes: { empresa: string; dono: string | null; url: string; entrarUrl: string }) =>
    envolverEmail(
      `<p>${quemDeuAcesso(opcoes.dono)} à empresa ${escaparHtml(opcoes.empresa)} no ${config.appName}, um aplicativo que entrega, todo dia, ideias de vídeo e roteiros prontos para gravar no celular.</p>` +
        `<p>Entre pelo link, escolha a sua senha e aceite os termos de uso.</p>` +
        `<p>${linkEmail(opcoes.url, "Entrar e escolher a senha")}</p>` +
        `<p>Este link vale por 48 horas e só funciona uma vez. Se ele vencer, é só abrir ${linkEmail(opcoes.entrarUrl, "a página de entrar")} e tocar em "esqueci a senha".</p>`,
    ),
  /** Para quem já tinha conta e foi ligado a mais uma empresa: só o aviso e o caminho de entrar. */
  assuntoAcessoNaConta: (empresa: string) => `Você ganhou acesso à empresa ${empresa}`,
  corpoAcessoNaConta: (opcoes: { empresa: string; dono: string | null; entrarUrl: string }) =>
    envolverEmail(
      `<p>${quemDeuAcesso(opcoes.dono)} à empresa ${escaparHtml(opcoes.empresa)} no ${config.appName}.</p><p>${linkEmail(opcoes.entrarUrl, "Entrar")} e escolher a empresa no seletor Suas marcas.</p>`,
    ),

  /** O aviso ao admin quando alguém abre um convite e cria o acesso. */
  assuntoAvisoAoAdmin: (rotulo: string) => `Convite de grupo usado: ${rotulo}`,
  corpoAvisoAoAdmin: (opcoes: { rotulo: string; empresa: string; email: string; adminUrl: string }) =>
    envolverEmail(
      `<p>Um convite de grupo foi usado.</p><p>Convite: ${escaparHtml(opcoes.rotulo)}<br/>Empresa: ${escaparHtml(opcoes.empresa)}<br/>E-mail: ${escaparHtml(opcoes.email)}</p><p>${linkEmail(opcoes.adminUrl, "Abrir o admin")}</p>`,
    ),
};
