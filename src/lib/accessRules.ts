/**
 * Compara a senha digitada com a senha de acesso. Não guarda senha nenhuma:
 * o valor esperado chega de fora (variável de ambiente do servidor).
 */
export function passwordMatches(input: string, expected: string | undefined): boolean {
  if (!expected) return false;
  return input.trim() === expected;
}
