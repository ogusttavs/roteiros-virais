/**
 * A aba vai mostrar vídeos de verdade, então as duas frases que aparecem fora do exemplo não falam mais em "versão de exemplo". As frases que só o exemplo usa (o aviso de vídeos de mentira) continuam.
 */
import { describe, expect, it } from "vitest";

import { fraseDeRecusa, frasesDeIndisponivel, textosEdicaoAba } from "./edicao-aba";

describe("as frases que valem também para vídeo de verdade", () => {
  it("o que ainda não está ligado diz só que não funciona nesta versão, no botão apagado e na recusa", () => {
    expect(frasesDeIndisponivel["ainda-nao-ligado"]).toBe("Esta parte ainda não funciona nesta versão.");
    expect(fraseDeRecusa("ainda-nao-ligado")).toBe("Esta parte ainda não funciona nesta versão.");
  });

  it("sem arquivo para tocar, o reprodutor diz só que não há vídeo agora", () => {
    expect(textosEdicaoAba.entrega.player.semArquivo).toBe("Não há vídeo para tocar agora.");
  });
});
