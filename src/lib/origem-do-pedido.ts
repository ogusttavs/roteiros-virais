/**
 * O pedido que grava tem de vir do nosso próprio site (a mesma conferência que o Next faz nas Server Actions): o `Origin` precisa ser o do endereço que a pessoa está usando (`Host`, ou
 * `X-Forwarded-Host` atrás do proxy) e, quando o navegador conta de onde o pedido vem (`Sec-Fetch-Site`), ele tem de dizer "same-origin". Sem `Origin` é recusado: todo navegador manda num PUT.
 * Comparar com o `Host`, e não com uma variável de ambiente, evita que um endereço configurado diferente derrube todos os envios.
 */
export function pedidoDaPropriaPagina(request: Request): boolean {
  const deOnde = request.headers.get("sec-fetch-site");
  if (deOnde !== null && deOnde !== "same-origin") return false;
  const origem = request.headers.get("origin");
  const anfitriao = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))?.split(",")[0]?.trim().toLowerCase();
  if (!origem || !anfitriao) return false;
  try {
    return new URL(origem).host === anfitriao;
  } catch {
    return false;
  }
}
