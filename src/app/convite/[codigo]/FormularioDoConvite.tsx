"use client";

import { Check, CircleAlert, Eye, EyeOff, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { CabecaDoCartao, CartaoDeConta, TelaDeConta } from "@/app/cadastro/pecas";
import styles from "@/app/cadastro/pecas.module.css";
import type { textosConviteDeGrupo } from "@/textos/convite-de-grupo";
import { Botao } from "@/ui/componentes/Botao";
import { Campo } from "@/ui/componentes/Campo";
import campo from "@/ui/componentes/Campo.module.css";
import { useTratarFalha } from "@/ui/ConexaoContext";

import { aceitarConviteAction } from "./acoes";
import convite from "./convite.module.css";

type Textos = {
  pagina: typeof textosConviteDeGrupo.pagina;
  erros: typeof textosConviteDeGrupo.erros;
  vazios: typeof textosConviteDeGrupo.vazios;
  empresaInvalida: string;
};
type Campos = "nome" | "negocio" | "email" | "senha" | "aceite";
type Erros = Partial<Record<Campos, string>>;
type Props = {
  codigo: string;
  /** O nome e o e-mail que o convite já traz (`null`: o link sem dados, e a pessoa escreve tudo). O servidor confere de novo: o que vale é o que está no convite. */
  convidado: { nome: string; email: string } | null;
  /** Quantas empresas o convite deixa criar, contando a primeira. */
  empresasMax: number;
  textos: Textos;
};

/**
 * O formulário do convite de grupo, em uma coluna. Sem `required` do navegador: quem valida é o servidor.
 *
 * Dois jeitos (30/11/2026). Convite com o convidado: o nome e o e-mail aparecem prontos em "Seus dados", e a pessoa escreve só o nome da empresa e a senha; "Corrigir" abre o nome, e
 * o e-mail fica travado (é o do convite). Convite sem dados: seu nome, e-mail, nome da empresa e senha.
 */
export function FormularioDoConvite({ codigo, convidado, empresasMax, textos }: Props) {
  const t = textos.pagina;
  const router = useRouter();
  const tratarFalha = useTratarFalha();
  const idSenha = useId();
  const idSenhaAjuda = useId();
  const idEmailTravado = useId();
  const idEmailAjuda = useId();
  const idAceite = useId();
  const idAceiteErro = useId();
  const [nome, setNome] = useState(convidado?.nome ?? "");
  const [negocio, setNegocio] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [aceite, setAceite] = useState(false);
  const [mostrar, setMostrar] = useState(false);
  const [corrigindo, setCorrigindo] = useState(false);
  const [erros, setErros] = useState<Erros>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (enviando) return;
    setErros({});
    setErroGeral(null);
    setEnviando(true);
    try {
      const r = await aceitarConviteAction(codigo, { nome, negocio, email: convidado ? convidado.email : email, senha, aceite });
      if (r.ok) {
        router.replace("/comecar");
        return;
      }
      if (r.invalido) {
        router.refresh();
        return;
      }
      if (r.erros) {
        // O servidor só diz "inválido" para o campo vazio; a tela diz a frase de quem esqueceu de escrever, e o nome da empresa tem a frase própria.
        const novos: Erros = { ...r.erros };
        if (novos.nome && nome.trim() === "") novos.nome = textos.vazios.nome;
        if (novos.negocio) novos.negocio = negocio.trim() === "" ? textos.vazios.empresa : textos.empresaInvalida;
        if (novos.email && email.trim() === "") novos.email = textos.vazios.email;
        if (novos.senha && senha === "") novos.senha = textos.vazios.senha;
        if (convidado) {
          // O e-mail do convite não tem campo na tela: um problema com ele vira o aviso geral. O nome só tem campo com "Corrigir" aberto.
          if (novos.email) {
            setErroGeral(novos.email);
            delete novos.email;
          }
          if (novos.nome) setCorrigindo(true);
        }
        setErros(novos);
      } else setErroGeral(r.erro ?? textos.erros.generico);
    } catch (falha) {
      setErroGeral(tratarFalha(falha, textos.erros.generico, textos.erros.semConexao));
    } finally {
      setEnviando(false);
    }
  }

  const quantos = Object.keys(erros).length;
  const titulo = convidado ? t.comDados.titulo.replace("{nome}", convidado.nome.split(" ")[0]) : t.titulo;

  const campoDaEmpresa = (
    <Campo rotulo={t.empresa.rotulo} name="negocio" autoComplete="organization" maxLength={80} value={negocio} onChange={(e) => setNegocio(e.target.value)} erro={erros.negocio} />
  );

  // A ajuda da senha fica embaixo do campo, e não entre o rótulo e ele: é o campo que alinha com os outros.
  const campoDaSenha = (
    <div className={campo.grupo}>
      <label className={campo.rotulo} htmlFor={idSenha}>
        {convidado ? t.comDados.senha : t.senha.rotulo}
      </label>
      <div className={styles.campoSenha}>
        <input
          id={idSenha}
          className={[campo.entrada, erros.senha ? campo.comErro : ""].filter(Boolean).join(" ")}
          type={mostrar ? "text" : "password"}
          name="senha"
          autoComplete="new-password"
          maxLength={128}
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          aria-invalid={Boolean(erros.senha)}
          aria-describedby={idSenhaAjuda}
        />
        <button type="button" className={styles.mostrar} aria-label={mostrar ? t.senha.esconder : t.senha.mostrar} aria-pressed={mostrar} onClick={() => setMostrar(!mostrar)}>
          {mostrar ? <EyeOff aria-hidden="true" strokeWidth={1.5} /> : <Eye aria-hidden="true" strokeWidth={1.5} />}
        </button>
      </div>
      <span className={campo.ajuda} id={idSenhaAjuda}>
        {t.senha.ajuda}
      </span>
      {erros.senha ? (
        <span className={campo.erro} role="alert">
          <CircleAlert size={16} strokeWidth={1.5} aria-hidden="true" />
          {erros.senha}
        </span>
      ) : null}
    </div>
  );

  return (
    <TelaDeConta>
      <CartaoDeConta logoCompacto>
        <CabecaDoCartao titulo={titulo} subtitulo={convidado ? t.comDados.subtitulo : t.subtitulo} />
        <form className={styles.formulario} onSubmit={enviar} noValidate aria-label={titulo}>
          {convidado ? (
            <>
              <section className={[convite.dados, corrigindo ? convite.dadosAbertos : ""].filter(Boolean).join(" ")} aria-label={t.comDados.seusDados}>
                <div className={convite.dadosTopo}>
                  <span className={convite.dadosRotulo}>{t.comDados.seusDados}</span>
                  <button type="button" className={[styles.linkTexto, convite.corrigir].join(" ")} aria-expanded={corrigindo} onClick={() => setCorrigindo(!corrigindo)}>
                    {corrigindo ? t.comDados.pronto : t.comDados.corrigir}
                  </button>
                </div>
                {corrigindo ? (
                  <div className={convite.dadosCampos}>
                    <Campo rotulo={t.nome.rotulo} name="nome" autoComplete="name" placeholder={t.nome.marcador} maxLength={80} value={nome} onChange={(e) => setNome(e.target.value)} erro={erros.nome} />
                    <div className={campo.grupo}>
                      <label className={campo.rotulo} htmlFor={idEmailTravado}>
                        {t.email.rotulo}
                      </label>
                      <div className={convite.campoTravado}>
                        <input id={idEmailTravado} className={campo.entrada} type="email" name="email" value={convidado.email} disabled readOnly aria-describedby={idEmailAjuda} />
                        <Lock aria-hidden="true" strokeWidth={1.5} />
                      </div>
                      <span className={campo.ajuda} id={idEmailAjuda}>
                        {t.comDados.emailFixo}
                      </span>
                    </div>
                  </div>
                ) : (
                  <dl className={convite.dadosLista}>
                    <div className={convite.dadosLinha}>
                      <dt>{t.comDados.nome}</dt>
                      <dd>{nome.trim() || convidado.nome}</dd>
                    </div>
                    <div className={convite.dadosLinha}>
                      <dt>{t.comDados.email}</dt>
                      <dd>{convidado.email}</dd>
                    </div>
                  </dl>
                )}
              </section>
              <div className={styles.campos}>
                {campoDaEmpresa}
                {campoDaSenha}
              </div>
            </>
          ) : (
            <div className={styles.campos}>
              <Campo rotulo={t.nome.rotulo} name="nome" autoComplete="name" placeholder={t.nome.marcador} maxLength={80} value={nome} onChange={(e) => setNome(e.target.value)} erro={erros.nome} />
              <Campo
                rotulo={t.email.rotulo}
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder={t.email.marcador}
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                erro={erros.email}
              />
              {campoDaEmpresa}
              {campoDaSenha}
            </div>
          )}

          <div className={[convite.aceite, erros.aceite ? convite.aceiteComErro : ""].filter(Boolean).join(" ")}>
            <label className={convite.aceiteLinha} htmlFor={idAceite}>
              <span className={convite.caixa}>
                <input
                  id={idAceite}
                  type="checkbox"
                  name="aceite"
                  checked={aceite}
                  onChange={(e) => setAceite(e.target.checked)}
                  aria-invalid={Boolean(erros.aceite)}
                  aria-describedby={erros.aceite ? idAceiteErro : undefined}
                />
                <Check aria-hidden="true" strokeWidth={2.5} />
              </span>
              <span>
                {t.aceite.antes}{" "}
                <Link href="/termos" className={convite.linkNaFrase} target="_blank">
                  {t.aceite.termos}
                </Link>{" "}
                {t.aceite.meio}{" "}
                <Link href="/privacidade" className={convite.linkNaFrase} target="_blank">
                  {t.aceite.privacidade}
                </Link>
                {t.aceite.fim}
              </span>
            </label>
            {erros.aceite ? (
              <span className={convite.erroAceite} id={idAceiteErro} role="alert">
                <CircleAlert aria-hidden="true" strokeWidth={1.5} />
                {erros.aceite}
              </span>
            ) : null}
          </div>

          {quantos > 0 ? (
            <p className={styles.erroGeral} role="alert">
              <CircleAlert aria-hidden="true" strokeWidth={1.5} />
              {quantos === 1 ? t.confiraUm : t.confiraVarios.replace("{n}", String(quantos))}
            </p>
          ) : null}
          {erroGeral ? (
            <p className={styles.erroGeral} role="alert">
              <CircleAlert aria-hidden="true" strokeWidth={1.5} />
              {erroGeral}
            </p>
          ) : null}

          <div className={styles.botaoELinha}>
            <Botao type="submit" tamanho="lg" carregando={enviando} precisaDeRede>
              {enviando ? t.enviando : t.botao}
            </Botao>
            {convidado && empresasMax > 1 ? <p className={convite.depois}>{t.depois.replace("{n}", String(empresasMax))}</p> : null}
          </div>
        </form>
      </CartaoDeConta>
      <p className={styles.rodape}>
        {t.jaTemConta}{" "}
        <Link href="/entrar" className={styles.linkTexto}>
          {t.entrar}
        </Link>
      </p>
    </TelaDeConta>
  );
}
