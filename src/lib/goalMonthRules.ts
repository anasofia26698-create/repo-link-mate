import { allocateBudgetCents, FLOW_MONTHS } from "./purchaseValidation";

export const GOAL_MONTHS = FLOW_MONTHS;
export const NOVEMBER_BUDGET_CENTS = 189146900;
export const DECEMBER_SALES_CENTS = 329061333;
export const DECEMBER_BUDGET_CENTS = 197436800;
export const DECEMBER_BUYER_CENTS = [80171070, 64239510, 53026220] as const;
export const DEFAULT_GOAL_SHARES = [40.61, 32.54, 26.86] as const;

export function isGoalMonthEnabled(month: string, budgetCents: number, savedSalesCents: number) {
  return FLOW_MONTHS.some((item) => item === month) && budgetCents > 0 && (month < "2027-01" || savedSalesCents > 0);
}

/**
 * Orçamento do Fluxo: se o Cadastro de Metas já gerou dotação para os compradores
 * (mesma fonte do Dashboard de Compras), o mês aparece. Sem dotação de compradores,
 * vale a regra de venda salva.
 */
export function isMonthBudgetEnabled(month: string, budgetCents: number, savedSalesCents: number, hasBuyerBudgets: boolean) {
  if (hasBuyerBudgets) return FLOW_MONTHS.some((item) => item === month) && budgetCents > 0;
  return isGoalMonthEnabled(month, budgetCents, savedSalesCents);
}

export function goalMonthAmounts(month: string, salesCents: number, shares: readonly number[]) {
  const budgetCents = month === "2026-11" ? NOVEMBER_BUDGET_CENTS : month === "2026-12" ? DECEMBER_BUDGET_CENTS : Math.round(salesCents * 0.6);
  return { budgetCents, allocations: month === "2026-12" ? [...DECEMBER_BUYER_CENTS] : allocateBudgetCents(budgetCents, shares) };
}

export function previousGoalMonths(month: string) {
  return GOAL_MONTHS.filter((item) => item < month).slice().reverse();
}