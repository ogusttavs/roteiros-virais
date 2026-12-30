import { textosEdicaoAba } from "@/textos/edicao-aba";
import { Botao } from "@/ui/componentes/Botao";
import { Skeleton } from "@/ui/componentes/Skeleton";

import { Camada } from "./Camada";
import styles from "./LinhaDoTempoTela.module.css";

/** O esqueleto da linha do tempo: o topo já é o de verdade (com o Concluir apagado) e o resto são blocos no lugar da prévia, das faixas e das ferramentas. */
export default function CarregandoALinhaDoTempo() {
  const t = textosEdicaoAba.linha;
  return (
    <Camada voltar={{ href: "/edicao" }} acaoPrincipal={<Botao variante="primario" disabled>{t.concluir}</Botao>} carregando>
      <div className={styles.corpo} role="status">
        <span className={styles.soLeitor}>{t.carregando}</span>
        <div className={styles.esqueleto} aria-hidden="true">
          <Skeleton variante="video" largura="6.2rem" className={styles.esqueletoPrevia} />
          <Skeleton variante="titulo" />
          <Skeleton variante="video" />
          <Skeleton variante="corpo" largura="70%" />
        </div>
      </div>
    </Camada>
  );
}
