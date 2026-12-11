import { passwordMatches } from "./accessRules";

/**
 * Verificação de acesso feita somente no servidor.
 * A senha vem da variável de ambiente ACCESS_PASSWORD e nunca vai para o código do navegador.
 * Sem a variável configurada, o acesso é negado.
 */
export function isAccessGranted(password: string): boolean {
  const expected = process.env["ACCESS_PASSWORD"];
  if (!expected) throw new Error("Senha de acesso não configurada no servidor (ACCESS_PASSWORD).");
  return passwordMatches(password, expected);
}
