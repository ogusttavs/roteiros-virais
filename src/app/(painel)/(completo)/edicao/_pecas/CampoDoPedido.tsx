import { AreaTexto } from "@/ui/componentes/AreaTexto";
import { CampoComFala } from "@/ui/componentes/CampoComFala";

type Props = {
  /** Falso na versão de exemplo: o áudio iria para a transcrição de verdade, e o exemplo não envia nada. */
  comFala: boolean;
  rotulo: string;
  placeholder: string;
  value: string;
  onChange: (valor: string) => void;
  maxLength: number;
  contador: string;
  /** O nome do arquivo de áudio mandado para a transcrição. */
  nomeArquivo: string;
};

/** O campo em que a pessoa diz o que quer do vídeo: escrito, e também falado quando a fala está ligada. */
export function CampoDoPedido({ comFala, onChange, nomeArquivo, ...campo }: Props) {
  if (comFala) return <CampoComFala {...campo} onChange={onChange} nomeArquivo={nomeArquivo} />;
  return <AreaTexto {...campo} onChange={(evento) => onChange(evento.target.value)} />;
}
