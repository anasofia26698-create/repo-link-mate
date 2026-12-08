export type PaymentDate = { date: string; raw: string };

export const WEEKDAY_AVERAGE_SALES = [87000, 124000, 124000, 124000, 123000, 127000, 133000] as const;
export const WEEKDAY_NAMES = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"] as const;
export const CRITICAL_PAYMENT_DAYS = [5, 10, 15, 20, 25] as const;
/** Configuração fixa de gestão: não é derivada nem alterada por importações. */
export const PURCHASE_RATIO = 0.60;
export const REDUCED_FLOW_START_DATE = "2026-09-01";
export const REDUCED_FLOW_END_DATE = "2026-10-31";
export const FROZEN_FLOW_START_DATE = "2026-09-01";
export const FROZEN_FLOW_END_DATE = "2026-09-30";
export const OCTOBER_TIGHTENING_FACTOR = 0.1184;
export const OCTOBER_TIGHTENING_THRESHOLD = 10000;
export const OCTOBER_BASE_BUDGET_CENTS = 198260300;
export const MONTHLY_PURCHASE_BUDGETS_CENTS: Readonly<Record<string, number>> = {
  "2026-09": 190684100,
  "2026-10": 198260300,
  "2026-11": 189146900,
  "2026-12": 197436800,
  "2027-02": 175261300,
};

export function getMonthlyPurchaseBudgetCents(month: string): number {
  const configured = MONTHLY_PURCHASE_BUDGETS_CENTS[month];
  if (configured !== undefined) return configured;
  const [yearText = "0", monthText = "0"] = month.split("-");
  const daysInMonth = new Date(Date.UTC(Number(yearText), Number(monthText), 0)).getUTCDate();
  return Array.from({ length: daysInMonth }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, "0")}`;
    return Math.round(getPurchaseLimitForDate(date).limit * 100);
  }).reduce((total, value) => total + value, 0);
}

export type MonthlyPurchaseDay = {
  date: string;
  debitCents: number;
  goalCents: number;
  freeCents: number;
  limitCents: number;
  totalDebitCents: number;
  budgetCents: number;
  remainingBudgetCents: number;
  goalFreeCents: number;
  monthBlocked: boolean;
  budgetConfigured: boolean;
  frozen: boolean;
};

export function getMonthlyPurchaseDay(date: string, debitByDateCents: ReadonlyMap<string, number>, configuredBudgets?: ReadonlyMap<string, number>): MonthlyPurchaseDay {
  const month = date.slice(0, 7);
  const budgetConfigured = configuredBudgets ? (configuredBudgets.get(month) ?? 0) > 0 : true;
  const budgetCents = configuredBudgets ? configuredBudgets.get(month) ?? 0 : getMonthlyPurchaseBudgetCents(month);
  const [yearText = "0", monthText = "0"] = month.split("-");
  const daysInMonth = new Date(Date.UTC(Number(yearText), Number(monthText), 0)).getUTCDate();
  let totalDebitCents = 0;
  let goalFreeCents = 0;
  const goals = new Map<string, number>();
  const targetFreeByDate = new Map<string, number>();
  for (let day = 1; day <= daysInMonth; day += 1) {
    const currentDate = `${month}-${String(day).padStart(2, "0")}`;
    const goalCents = Math.round(getPurchaseLimitForDate(currentDate).limit * 100);
    const debitCents = debitByDateCents.get(currentDate) ?? 0;
    goals.set(currentDate, goalCents);
    totalDebitCents += debitCents;
    const targetFreeCents = Math.max(0, goalCents - debitCents);
    targetFreeByDate.set(currentDate, targetFreeCents);
    goalFreeCents += targetFreeCents;
  }
  const remainingBudgetCents = Math.max(0, budgetCents - totalDebitCents);
  const scale = goalFreeCents > 0 ? Math.min(1, remainingBudgetCents / goalFreeCents) : 0;
  const targetDateGoalCents = goals.get(date) ?? Math.round(getPurchaseLimitForDate(date).limit * 100);
  const targetDebitCents = debitByDateCents.get(date) ?? 0;
  // Sem orçamento cadastrado: sem redistribuição, limite = folga bruta (meta − já lançado).
  const rawSlackOnly = !budgetConfigured && month !== "2026-09";
  const monthBlocked = month === "2026-09" || (month === "2026-10" && totalDebitCents > budgetCents);
  const allocationTargetCents = monthBlocked || rawSlackOnly ? 0 : Math.min(remainingBudgetCents, goalFreeCents);
  const allocatedFreeByDate = new Map<string, number>();
  let allocatedCents = 0;
  const fractionalDays: { date: string; fraction: number }[] = [];
  for (const [currentDate, targetFreeCents] of targetFreeByDate) {
    const exact = monthBlocked ? 0 : targetFreeCents * scale;
    const floored = Math.min(targetFreeCents, Math.floor(exact));
    allocatedFreeByDate.set(currentDate, floored);
    allocatedCents += floored;
    fractionalDays.push({ date: currentDate, fraction: exact - Math.floor(exact) });
  }
  let remainderCents = allocationTargetCents - allocatedCents;
  fractionalDays.sort((a, b) => b.fraction - a.fraction);
  for (const item of fractionalDays) {
    if (remainderCents <= 0) break;
    const current = allocatedFreeByDate.get(item.date) ?? 0;
    const cap = targetFreeByDate.get(item.date) ?? 0;
    if (current < cap) {
      allocatedFreeByDate.set(item.date, current + 1);
      remainderCents -= 1;
    }
  }
  const freeCents = rawSlackOnly ? targetFreeByDate.get(date) ?? 0 : allocatedFreeByDate.get(date) ?? 0;
  return {
    date,
    debitCents: targetDebitCents,
    goalCents: targetDateGoalCents,
    freeCents,
    limitCents: targetDebitCents + freeCents,
    totalDebitCents,
    budgetCents,
    remainingBudgetCents,
    goalFreeCents,
    monthBlocked,
    budgetConfigured,
    frozen: isFrozenFlowDate(date),
  };
}

export function getOctoberBudgetExceededCents(debitByDateCents: ReadonlyMap<string, number>): number {
  const totalDebitCents = Array.from(debitByDateCents.entries())
    .reduce((total, [date, debitCents]) => total + (date.startsWith("2026-10") ? debitCents : 0), 0);
  return Math.max(0, totalDebitCents - OCTOBER_BASE_BUDGET_CENTS);
}

export function isFrozenFlowDate(date: string): boolean {
  return date >= FROZEN_FLOW_START_DATE && date <= FROZEN_FLOW_END_DATE;
}

export function getPurchaseRatioForDate(date: string): number {
  // Setembro/outubro permanecem na configuração reduzida mesmo após novas planilhas.
  return PURCHASE_RATIO;
}

let registeredDailySalesCents: ReadonlyMap<string, number> = new Map();
/** Vendas do dia registradas no fluxo (centavos) substituem a venda média do dia da semana. */
export function setRegisteredDailySales(sales: ReadonlyMap<string, number>) {
  registeredDailySalesCents = sales;
}

export function getPurchaseLimitForDate(date: string) {
  const parsed = new Date(`${date}T12:00:00`);
  const weekday = parsed.getDay();
  const registered = registeredDailySalesCents.get(date);
  const averageSales = registered !== undefined ? registered / 100 : WEEKDAY_AVERAGE_SALES[weekday] ?? 0;
  const weekdayLimit = averageSales * getPurchaseRatioForDate(date);
  const isCritical = CRITICAL_PAYMENT_DAYS.includes(parsed.getDate() as typeof CRITICAL_PAYMENT_DAYS[number]);
  return {
    weekday: WEEKDAY_NAMES[weekday] ?? "",
    averageSales,
    weekdayLimit,
    isCritical,
    isFrozen: isFrozenFlowDate(date),
    limit: isCritical ? Math.min(50000, weekdayLimit) : weekdayLimit,
  };
}

export function canPurchaseOnDate(date: string, existingDebits: number, purchaseValue: number): boolean {
  return !isFrozenFlowDate(date) && existingDebits + purchaseValue <= getPurchaseLimitForDate(date).limit;
}

export type DailyRecovery = {
  limit: number;
  applied: boolean;
  pct: number;
  totalExceededCents: number;
  budgetCents: number;
};

export type RecoveryDay = { date: string; goalCents: number; debitCents: number };

/**
 * Redistribuição da meta diária (a partir de novembro/2026).
 * O excesso dos dias que passaram da meta sai inteiro das metas dos demais dias,
 * proporcionalmente à meta de cada um. Dias críticos participam como doadores e como recebedores.
 * Nenhum dia fica com meta abaixo do que já foi comprado nele.
 * Devolve a meta ajustada de cada dia e o excesso que não coube em nenhum dia.
 */
export function redistributeDailyGoals(days: readonly RecoveryDay[]): { limitsCents: Map<string, number>; unrecoveredCents: number } {
  const capacity = new Map<string, number>();
  let remaining = 0;
  for (const day of days) {
    if (day.debitCents > day.goalCents) remaining += day.debitCents - day.goalCents;
    else capacity.set(day.date, day.goalCents - day.debitCents);
  }
  const taken = new Map<string, number>();
  const freeOf = (date: string) => (capacity.get(date) ?? 0) - (taken.get(date) ?? 0);
  for (let round = 0; remaining > 0 && round < 100; round += 1) {
    const active = days.filter((day) => freeOf(day.date) > 0);
    if (!active.length) break;
    const weightTotal = active.reduce((sum, day) => sum + day.goalCents, 0);
    let given = 0;
    for (const day of active) {
      const share = Math.min(freeOf(day.date), Math.floor((remaining * day.goalCents) / weightTotal));
      if (share > 0) {
        taken.set(day.date, (taken.get(day.date) ?? 0) + share);
        given += share;
      }
    }
    if (given === 0) {
      for (const day of active) {
        if (remaining - given <= 0) break;
        taken.set(day.date, (taken.get(day.date) ?? 0) + 1);
        given += 1;
      }
    }
    remaining -= given;
  }
  const limitsCents = new Map<string, number>();
  for (const day of days) limitsCents.set(day.date, day.goalCents - (taken.get(day.date) ?? 0));
  return { limitsCents, unrecoveredCents: remaining };
}

function monthRecoveryDays(month: string, debitByDateCents: ReadonlyMap<string, number>): RecoveryDay[] {
  const [yearText = "0", monthText = "0"] = month.split("-");
  const daysInMonth = new Date(Date.UTC(Number(yearText), Number(monthText), 0)).getUTCDate();
  return Array.from({ length: daysInMonth }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, "0")}`;
    return { date, goalCents: Math.round(getPurchaseLimitForDate(date).limit * 100), debitCents: debitByDateCents.get(date) ?? 0 };
  });
}

/** A partir de novembro, o excesso dos dias que passaram da meta é redistribuído nas metas dos demais dias. */
export function getAutomaticRecoveryForDate(date: string, debitByDateCents: ReadonlyMap<string, number>): DailyRecovery {
  const baseLimit = getPurchaseLimitForDate(date).limit;
  if (date < "2026-11-01") {
    return { limit: baseLimit, applied: false, pct: 0, totalExceededCents: 0, budgetCents: 0 };
  }
  const days = monthRecoveryDays(date.slice(0, 7), debitByDateCents);
  const budgetCents = days.reduce((sum, day) => sum + day.goalCents, 0);
  const totalExceededCents = days.reduce((sum, day) => sum + Math.max(0, day.debitCents - day.goalCents), 0);
  if (!totalExceededCents || !budgetCents) {
    return { limit: baseLimit, applied: false, pct: 0, totalExceededCents, budgetCents };
  }
  const { limitsCents } = redistributeDailyGoals(days);
  const baseLimitCents = Math.round(baseLimit * 100);
  const limitCents = limitsCents.get(date) ?? baseLimitCents;
  return {
    limit: limitCents / 100,
    applied: limitCents < baseLimitCents,
    pct: totalExceededCents / budgetCents,
    totalExceededCents,
    budgetCents,
  };
}

export function getAutomaticRecoverySummary(month: string, debitByDateCents: ReadonlyMap<string, number>) {
  const [yearText, monthText] = month.split("-");
  const year = Number(yearText);
  const monthNumber = Number(monthText);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${yearText}-${monthText}-${String(day).padStart(2, "0")}`;
    const result = getAutomaticRecoveryForDate(date, debitByDateCents);
    if (result.totalExceededCents > 0) return result;
  }
  return null;
}

export function parsePaymentDates(value: string): PaymentDate[] {
  return value
    .split(/[;,]+/)
    .map(raw => raw.trim())
    .filter(Boolean)
    .map(raw => {
      const match = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (!match) return null;
      const [, day, month, year] = match;
      if (!day || !month || !year) return null;
      const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
      const parsed = new Date(`${date}T12:00:00`);
      const validCalendarDate = parsed.getFullYear() === Number(year)
        && parsed.getMonth() + 1 === Number(month)
        && parsed.getDate() === Number(day);
      return validCalendarDate ? { date, raw } : null;
    })
    .filter((item): item is PaymentDate => Boolean(item));
}

export function calculateDaysFromReference(reference: string, date: string): number {
  return Math.max(0, Math.round((new Date(`${date}T12:00:00`).getTime() - new Date(`${reference}T12:00:00`).getTime()) / 86400000));
}

export function splitPurchase(total: number, installmentCount: number): number {
  return installmentCount > 0 ? total / installmentCount : 0;
}

export function buildManualPaymentScenarios(reference: string, dates: string[], total: number) {
  const installment = splitPurchase(total, dates.length);
  return dates.map(date => ({ date, term: calculateDaysFromReference(reference, date), installment }));
}

export function buildTermPaymentScenarios(reference: string, terms: number[], total: number) {
  const installment = splitPurchase(total, terms.length);
  return terms.map(term => {
    const date = new Date(`${reference}T12:00:00`);
    date.setDate(date.getDate() + term);
    return { date: date.toISOString().slice(0, 10), term, installment };
  });
}

export type { PaymentDate as ParsedPaymentDate };
