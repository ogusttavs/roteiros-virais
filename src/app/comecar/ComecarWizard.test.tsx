// @vitest-environment jsdom
/**
 * Retorno de 14/12, item 9: quem responde com cuidado leva mais de uma hora, então os blocos do briefing dizem, fixo, que dá para fechar e continuar depois.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { textosBriefing } from "@/textos/briefing";

import { ComecarWizard } from "./ComecarWizard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("./acoes", () => ({ avaliarRespostaAction: vi.fn(), salvarDadosFixosAction: vi.fn(), salvarRascunhoAction: vi.fn() }));
vi.mock("@/app/(painel)/(completo)/conta/BotaoSair", () => ({ BotaoSair: () => null }));
vi.mock("@/app/(painel)/_briefing/PerguntaCampo", () => ({ PerguntaCampo: () => null }));
vi.mock("@/ui/componentes/BarraNotaGeral", () => ({ BarraNotaGeral: () => null }));
vi.mock("@/ui/componentes/CartaoDeTipos", () => ({ CartaoDeTipos: () => null }));
vi.mock("./DadosFixosForm", () => ({ DadosFixosForm: () => null }));

afterEach(cleanup);

function montar(dadosFixosCompletos: boolean) {
  return render(
    <ComecarWizard
      marcaAtiva={{ id: 1, nome: "Marca" } as never}
      marcas={[]}
      nomePessoa="Ana"
      dadosFixosCompletos={dadosFixosCompletos}
      dadosFixosIniciais={{} as never}
      respostasIniciais={{}}
      avaliacoesIniciais={{}}
      notaGeralInicial={0}
      blocoInicial={1}
      meta={8}
      tipo="negocio"
      tiposIniciais={[]}
    />,
  );
}

describe("ComecarWizard, o aviso de que dá para parar", () => {
  it("aparece em todos os blocos de perguntas", () => {
    montar(true);
    expect(screen.getByText(textosBriefing.salvaSozinho)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: textosBriefing.navegacaoBlocos.botaoProximoBloco }));
    expect(screen.getByText(textosBriefing.salvaSozinho)).toBeTruthy();
  });

  it("não aparece na introdução, que ainda não tem resposta para salvar", () => {
    montar(false);
    expect(screen.queryByText(textosBriefing.salvaSozinho)).toBeNull();
  });
});
