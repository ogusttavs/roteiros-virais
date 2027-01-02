/**
 * O ffmpeg e o ffprobe leem arquivo de quem está do outro lado (a fala gravada, o vídeo enviado): recebem só o que precisam para rodar, nunca as chaves que o aplicativo tem no ambiente.
 * Vão o caminho dos executáveis, a pasta temporária, a do usuário e as do fontconfig (é onde o libass guarda o cache das fontes da legenda) e, no Windows, as do sistema.
 */
const VARIAVEIS_DO_FFMPEG = ["PATH", "HOME", "TMPDIR", "TEMP", "TMP", "XDG_CACHE_HOME", "FONTCONFIG_PATH", "FONTCONFIG_FILE", "SystemRoot", "windir", "USERPROFILE", "LOCALAPPDATA"] as const;

export function ambienteDoFfmpeg(): NodeJS.ProcessEnv {
  const ambiente: Record<string, string> = {};
  for (const nome of VARIAVEIS_DO_FFMPEG) {
    const valor = process.env[nome];
    if (valor !== undefined) ambiente[nome] = valor;
  }
  // O tipo do Next exige `NODE_ENV`, que o ffmpeg não usa.
  return ambiente as unknown as NodeJS.ProcessEnv;
}
