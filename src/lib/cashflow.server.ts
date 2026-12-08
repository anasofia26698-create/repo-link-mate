import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isCriticalDate } from "./buyerRules";
import { listBuyerGoalConfigs } from "./buyer.server";
import { isMonthBudgetEnabled } from "./goalMonthRules";
import { FLOW_MONTHS, missingBudgetMessage, purchaseRejection } from "./purchaseValidation";
import { setRegisteredDailySales, getAutomaticRecoveryForDate, getAutomaticRecoverySummary, getPurchaseLimitForDate, OCTOBER_BASE_BUDGET_CENTS, OCTOBER_TIGHTENING_FACTOR, OCTOBER_TIGHTENING_THRESHOLD } from "./simulationRules";
export type SharedEntry = {
  id: number;
  date: string;
  debitCents: number;
  source: "imported" | "manual";
  createdAt: string;
};

export type ImportMeta = {
  fileName?: string | undefined;
  mappedColumns: Record<string, string>;
  periodStart: string;
  periodEnd: string;
  totalDebitCents: number;
};

export type Actor = {
  actorName?: string | undefined;
  ipAddress?: string | undefined;
  userAgent?: string | undefined;
  route?: string | undefined;
};

export async function listSharedEntries(): Promise<SharedEntry[]> {
  const { data, error } = await supabaseAdmin
    .from("cash_flow_entries")
    .select("id,date,debit_cents,source,created_at")
    .order("date", { ascending: true })
    .limit(20000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: Number(row.id),
    date: row.date as string,
    debitCents: Number(row.debit_cents),
    source: row.source as "imported" | "manual",
    createdAt: row.created_at as string,
  }));
}

export async function insertAuditEvent(input: {
  eventType: "access" | "import" | "confirmation" | "simulation";
  actor: Actor;
  entryCount?: number;
  details?: unknown;
}) {
  const { data, error } = await supabaseAdmin
    .from("audit_events")
    .insert({
      event_type: input.eventType,
      user_name: input.actor.actorName ?? null,
      user_email: null,
      ip_address: input.actor.ipAddress ?? null,
      user_agent: input.actor.userAgent ?? null,
      route: input.actor.route ?? "/",
      entry_count: input.entryCount ?? 0,
      details: input.details === undefined ? null : JSON.stringify(input.details),
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return Number(data.id);
}

export async function replaceImportedEntries(input: {
  entries: { date: string; debitCents: number }[];
  actor: Actor;
  importMeta?: ImportMeta | undefined;
}): Promise<SharedEntry[]> {
  const auditEventId = await insertAuditEvent({
    eventType: "import",
    actor: input.actor,
    entryCount: input.entries.length,
    details: input.importMeta ?? null,
  });

  const { data: existingImported, error: existingError } = await supabaseAdmin
    .from("cash_flow_entries")
    .select("date,debit_cents")
    .eq("source", "imported");
  if (existingError) throw new Error(existingError.message);

  const incomingDates = new Set(input.entries.map((entry) => entry.date));
  const preservedEntries = (existingImported ?? [])
    .filter((entry) => !incomingDates.has(entry.date as string))
    .map((entry) => ({
      date: entry.date as string,
      debit_cents: Number(entry.debit_cents),
      source: "imported" as const,
      audit_event_id: auditEventId,
    }));
  const entriesToInsert = [
    ...preservedEntries,
    ...input.entries.map((entry) => ({
      date: entry.date,
      debit_cents: entry.debitCents,
      source: "imported" as const,
      audit_event_id: auditEventId,
    })),
  ];

  const { error: deleteError } = await supabaseAdmin
    .from("cash_flow_entries")
    .delete()
    .eq("source", "imported");
  if (deleteError) throw new Error(deleteError.message);

  if (entriesToInsert.length) {
    const { error } = await supabaseAdmin.from("cash_flow_entries").insert(entriesToInsert);
    if (error) throw new Error(error.message);
  }

  const recoveryByDate = new Map<string, number>();
  for (const entry of entriesToInsert) recoveryByDate.set(entry.date, (recoveryByDate.get(entry.date) ?? 0) + entry.debit_cents);
  const automaticRecovery = FLOW_MONTHS.filter((month) => month >= "2026-11")
    .map((month) => ({ month, summary: getAutomaticRecoverySummary(month, recoveryByDate) }))
    .filter((item) => item.summary?.applied)
    .map(({ month, summary }) => ({
      month,
      exceededCents: summary!.totalExceededCents,
      pct: summary!.pct,
      budgetCents: summary!.budgetCents,
    }));
  const previousByDate = new Map<string, number>();
  for (const entry of existingImported ?? []) previousByDate.set(entry.date as string, (previousByDate.get(entry.date as string) ?? 0) + Number(entry.debit_cents));
  const comparisonSummary = input.entries.reduce((rows, entry) => {
    const previousCents = previousByDate.get(entry.date) ?? 0;
    const increaseCents = entry.debitCents - previousCents;
    if (increaseCents > 0) rows.push({ date: entry.date, previousCents, currentCents: entry.debitCents, increaseCents });
    return rows;
  }, [] as { date: string; previousCents: number; currentCents: number; increaseCents: number }[]);
  if (automaticRecovery.length || comparisonSummary.length) {
    const { error: recoveryAuditError } = await supabaseAdmin
      .from("audit_events")
      .update({ details: JSON.stringify({ ...(input.importMeta ?? {}), automaticRecovery, comparisonSummary }) })
      .eq("id", auditEventId);
    if (recoveryAuditError) throw new Error(recoveryAuditError.message);
  }

  if (input.importMeta && input.entries.length) {
    const { data: run, error: runError } = await supabaseAdmin
      .from("cash_flow_import_runs")
      .insert({
        audit_event_id: auditEventId,
        file_name: input.importMeta.fileName ?? null,
        mapped_columns: JSON.stringify(input.importMeta.mappedColumns),
        entry_count: input.entries.length,
        period_start: input.importMeta.periodStart,
        period_end: input.importMeta.periodEnd,
        total_debit_cents: input.importMeta.totalDebitCents,
      })
      .select("id")
      .single();
    if (runError) throw new Error(runError.message);
    const { error: detailError } = await supabaseAdmin
      .from("cash_flow_import_entries")
      .insert(
        input.entries.map((entry) => ({
          import_run_id: run.id,
          date: entry.date,
          debit_cents: entry.debitCents,
        })),
      );
    if (detailError) throw new Error(detailError.message);
  }

  return listSharedEntries();
}

export async function confirmPurchaseEntries(input: {
  entries: { date: string; debitCents: number; termDays?: number | undefined }[];
  buyer: string;
  actor: Actor;
}): Promise<SharedEntry[]> {
  const [rows, plans, sales] = await Promise.all([listSharedEntries(), listCashFlowMonthBudgets(), listDailySales()]);
  setRegisteredDailySales(new Map(sales.map((item) => [item.date, item.salesCents])));
  const debits = new Map<string, number>();
  rows.forEach((row) => debits.set(row.date, (debits.get(row.date) ?? 0) + row.debitCents));
  const budgets = new Map(plans.map((plan) => [plan.month, plan.budgetCents]));
  for (const entry of input.entries) {
    const reason = purchaseRejection(entry.date, entry.debitCents, debits, budgets);
    if (reason) throw new Error(reason);
  }
  const { error } = await supabaseAdmin.rpc("confirm_flow_purchase", { p_entries: input.entries, p_buyer: input.buyer, p_actor: input.actor });
  if (error) {
    const month = input.entries.find((entry) => error.message.includes(entry.date.slice(0, 7)))?.date.slice(0, 7);
    throw new Error(month && error.message.startsWith("Orçamento de") ? missingBudgetMessage(month) : error.message);
  }
  return listSharedEntries();
}

export type AuditEventRow = {
  id: number;
  eventType: string;
  userName: string | null;
  userEmail: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  entryCount: number;
  details: string | null;
  createdAt: string;
  knownName: string | null;
};

export async function recentAuditEvents(limit: number): Promise<AuditEventRow[]> {
  const since = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const [eventsResult, knownIps] = await Promise.all([
    supabaseAdmin
      .from("audit_events")
      .select("id,event_type,user_name,user_email,ip_address,user_agent,entry_count,details,created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(limit),
    listKnownIpUsers(),
  ]);
  if (eventsResult.error) throw new Error(eventsResult.error.message);
  const nameByIp = new Map(knownIps.map((item) => [normalizeIp(item.ipAddress), item.userName]));
  return (eventsResult.data ?? []).map((row) => {
    const ipAddress = row.ip_address as string | null;
    return {
      id: Number(row.id),
      eventType: row.event_type as string,
      userName: row.user_name as string | null,
      userEmail: row.user_email as string | null,
      ipAddress,
      userAgent: row.user_agent as string | null,
      entryCount: Number(row.entry_count),
      details: row.details as string | null,
      createdAt: row.created_at as string,
      knownName: ipAddress ? (nameByIp.get(normalizeIp(ipAddress)) ?? null) : null,
    };
  });
}

export type KnownIpUser = {
  id: number;
  ipAddress: string;
  userName: string;
};

const normalizeIp = (ip: string) => ip.trim().toLowerCase();

export async function listKnownIpUsers(): Promise<KnownIpUser[]> {
  const { data, error } = await supabaseAdmin
    .from("known_ip_users")
    .select("id,ip_address,user_name")
    .order("user_name", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: Number(row.id),
    ipAddress: row.ip_address as string,
    userName: row.user_name as string,
  }));
}

export async function saveKnownIpUser(input: { ipAddress: string; userName: string }): Promise<KnownIpUser[]> {
  const { error } = await supabaseAdmin
    .from("known_ip_users")
    .upsert(
      { ip_address: normalizeIp(input.ipAddress), user_name: input.userName.trim(), updated_at: new Date().toISOString() },
      { onConflict: "ip_address" },
    );
  if (error) throw new Error(error.message);
  return listKnownIpUsers();
}

export async function removeKnownIpUser(id: number): Promise<KnownIpUser[]> {
  const { error } = await supabaseAdmin.from("known_ip_users").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return listKnownIpUsers();
}

export type ImportRunRow = {
  id: number;
  fileName: string | null;
  entryCount: number;
  periodStart: string;
  periodEnd: string;
  totalDebitCents: number;
  createdAt: string;
};

export type ImportIncreaseRow = {
  date: string;
  previousDebitCents: number;
  currentDebitCents: number;
  increaseCents: number;
  increasePct: number;
  history: { importedAt: string; valueCents: number }[];
};

export type ImportMonthlyBudget = {
  month: string;
  budgetCents: number;
  totalDebitCents: number;
  availableCents: number;
  exceededCents: number;
  hasImport: boolean;
  blocked: boolean;
  budgetBlocked: boolean;
  budgetExceededCents: number;
};

export type ImportComparison = {
  runs: ImportRunRow[];
  increases: ImportIncreaseRow[];
  monthlyTotals: {
    month: string;
    totalDebitCents: number;
  }[];
  periodTotalCents: number;
  monthlyBudgets: ImportMonthlyBudget[];
  automaticRecovery: {
    month: string;
    totalExceededCents: number;
    pct: number;
    budgetCents: number;
  }[];
};

export const AUDIT_MONTHS: readonly string[] = FLOW_MONTHS.filter((month) => month >= "2026-09" && month <= "2027-07");
export const AUDIT_PURCHASE_BUDGETS: Readonly<Record<string, number>> = {
  "2026-09": 190684100,
  "2026-10": 198260300,
  "2026-11": 189146900,
  "2026-12": 197436800,
};

/** Dotação salva no Cadastro de Metas (banco). Os valores fixos acima só servem como reserva para meses sem cadastro. */
async function savedPurchaseBudgets(): Promise<Record<string, number>> {
  const { data, error } = await supabaseAdmin.from("cash_flow_month_budgets").select("month,budget_cents");
  if (error) throw new Error(error.message);
  const budgets: Record<string, number> = { ...AUDIT_PURCHASE_BUDGETS };
  for (const row of data ?? []) budgets[String(row.month)] = Number(row.budget_cents);
  for (const [month, totalCents] of await buyerTotalsByMonth()) budgets[month] = totalCents;
  return budgets;
}

/** Soma das dotações dos compradores por mês (mesma fonte do Dashboard de Compras), a partir de janeiro/2027. */
async function buyerTotalsByMonth(): Promise<Map<string, number>> {
  const configs = await listBuyerGoalConfigs();
  const totals = new Map<string, number>();
  for (const config of configs) {
    if (config.period < "2027-01") continue;
    totals.set(config.period, (totals.get(config.period) ?? 0) + config.monthlyCents);
  }
  return totals;
}

export async function listAuditPurchaseBudgets() {
  const budgets = await savedPurchaseBudgets();
  return AUDIT_MONTHS
    .filter((month) => budgets[month] !== undefined)
    .map((month) => ({ month, budgetCents: budgets[month]! }));
}

export type CashFlowMonthBudget = { month: string; budgetCents: number; buyerParticipations?: Record<string, number> | undefined };

export async function listCashFlowMonthBudgets(): Promise<CashFlowMonthBudget[]> {
  const { data: sales, error: salesError } = await supabaseAdmin.from("buyer_goal_configs").select("period,sales_cents");
  if (salesError) throw new Error(salesError.message);
  const savedSales = new Map<string, number>();
  for (const row of sales ?? []) savedSales.set(row.period, (savedSales.get(row.period) ?? 0) + Number(row.sales_cents));
  const { data, error } = await supabaseAdmin
    .from("cash_flow_month_budgets")
    .select("month,budget_cents,buyer_participations")
    .order("month", { ascending: true });
  if (error) throw new Error(error.message);
  const buyerTotals = await buyerTotalsByMonth();
  return (data ?? []).map((row) => {
    const month = String(row.month);
    const budgetCents = buyerTotals.get(month) ?? Number(row.budget_cents);
    return { month, budgetCents: isMonthBudgetEnabled(month, budgetCents, savedSales.get(month) ?? 0, buyerTotals.has(month)) ? budgetCents : 0, buyerParticipations: row.buyer_participations as Record<string, number> | undefined };
  });
}

export async function saveCashFlowMonthBudget(month: string, budgetCents: number): Promise<CashFlowMonthBudget> {
  const { data, error } = await supabaseAdmin
    .from("cash_flow_month_budgets")
    .upsert({ month, budget_cents: budgetCents }, { onConflict: "month" })
    .select("month,budget_cents")
    .single();
  if (error) throw new Error(error.message);
  return { month: String(data.month), budgetCents: Number(data.budget_cents) };
}

/** Lê todo o histórico permanente e calcula as diferenças entre as duas últimas importações. */
export async function importComparison(): Promise<ImportComparison> {
  const { data, error } = await supabaseAdmin
    .from("cash_flow_import_runs")
    .select("id,file_name,entry_count,period_start,period_end,total_debit_cents,created_at")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);

  const runs: ImportRunRow[] = (data ?? []).map((row) => ({
    id: Number(row.id),
    fileName: row.file_name as string | null,
    entryCount: Number(row.entry_count),
    periodStart: row.period_start as string,
    periodEnd: row.period_end as string,
    totalDebitCents: Number(row.total_debit_cents),
    createdAt: row.created_at as string,
  }));
  const budgetMonths = AUDIT_MONTHS;
  const purchaseBudgets = await savedPurchaseBudgets();
  const emptyMonthlyBudgets = budgetMonths.map((month) => ({ month, budgetCents: purchaseBudgets[month] ?? 0, totalDebitCents: 0, availableCents: 0, exceededCents: 0, hasImport: false, blocked: month === "2026-09", budgetBlocked: false, budgetExceededCents: 0 }));
  if (!runs.length) {
    return {
      runs,
      increases: [],
      monthlyTotals: AUDIT_MONTHS.map((month) => ({ month, totalDebitCents: 0 })),
      periodTotalCents: 0,
      monthlyBudgets: emptyMonthlyBudgets,
      automaticRecovery: [],
    };
  }

  const runIds = runs.map((run) => run.id);
  const { data: rows, error: rowsError } = await supabaseAdmin
    .from("cash_flow_import_entries")
    .select("import_run_id,date,debit_cents")
    .in("import_run_id", runIds)
    .limit(100000);
  if (rowsError) throw new Error(rowsError.message);

  const byRun = new Map<number, Map<string, number>>();
  for (const run of runs) byRun.set(run.id, new Map());
  for (const row of rows ?? []) {
    const values = byRun.get(Number(row.import_run_id));
    if (!values) continue;
    const date = row.date as string;
    values.set(date, (values.get(date) ?? 0) + Number(row.debit_cents));
  }

  const today = new Date().toISOString().slice(0, 10);
  const dates = new Set<string>();
  for (const values of byRun.values()) for (const date of values.keys()) if (date >= today) dates.add(date);
  const latest = runs[0];
  if (!latest) {
    return {
      runs,
      increases: [],
      monthlyTotals: AUDIT_MONTHS.map((month) => ({ month, totalDebitCents: 0 })),
      periodTotalCents: 0,
      monthlyBudgets: emptyMonthlyBudgets,
      automaticRecovery: [],
    };
  }
  const current = latest;
  const previous = runs[1];
  const currentValues = byRun.get(current.id) ?? new Map();
  const previousValues = previous ? byRun.get(previous.id) ?? new Map() : new Map();
  const { data: currentFlowRows, error: currentFlowError } = await supabaseAdmin
    .from("cash_flow_entries")
    .select("date,debit_cents")
    .eq("source", "imported")
    .limit(20000);
  if (currentFlowError) throw new Error(currentFlowError.message);
  const currentFlowValues = new Map<string, number>();
  for (const row of currentFlowRows ?? []) {
    const date = row.date as string;
    currentFlowValues.set(date, (currentFlowValues.get(date) ?? 0) + Number(row.debit_cents));
  }
  const monthlyTotals = AUDIT_MONTHS.map((month) => ({
    month,
    totalDebitCents: Array.from(currentFlowValues.entries()).reduce(
      (total, [date, debitCents]) => total + (date.startsWith(month) ? debitCents : 0),
      0,
    ),
  }));
  const periodTotalCents = monthlyTotals.reduce((total, item) => total + item.totalDebitCents, 0);
  const automaticRecovery = FLOW_MONTHS.filter((month) => month >= "2026-11")
    .map((month) => ({ month, summary: getAutomaticRecoverySummary(month, currentFlowValues) }))
    .filter((item) => item.summary?.applied)
    .map(({ month, summary }) => ({
      month,
      totalExceededCents: summary!.totalExceededCents,
      pct: summary!.pct,
      budgetCents: summary!.budgetCents,
    }));
  const increases = previous ? Array.from(dates)
    .map((date) => {
      const previousDebitCents = previousValues.get(date) ?? 0;
      const currentDebitCents = currentValues.get(date) ?? 0;
      const increaseCents = currentDebitCents - previousDebitCents;
      const history = runs
        .slice()
        .reverse()
        .map((run) => ({ importedAt: run.createdAt, valueCents: byRun.get(run.id)?.get(date) ?? 0 }));
      return {
        date,
        previousDebitCents,
        currentDebitCents,
        increaseCents,
        increasePct: previousDebitCents > 0 ? increaseCents / previousDebitCents : 0,
        history,
      };
    })
    .filter((row) => row.increaseCents > 0)
    .sort((a, b) => b.increaseCents - a.increaseCents) : [];

  const monthlyBudgets = budgetMonths.map((month) => {
    const budgetCents = purchaseBudgets[month] ?? 0;
    const totalDebitCents = monthlyTotals.find((item) => item.month === month)?.totalDebitCents ?? 0;
    let availableCents = 0;
    let exceededCents = 0;
    const [yearText = "2026", monthText = "01"] = month.split("-");
    const year = Number(yearText);
    const monthNumber = Number(monthText);
    const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${month}-${String(day).padStart(2, "0")}`;
      const originalGoalCents = Math.round(getPurchaseLimitForDate(date).limit * 100);
      const debitCents = currentFlowValues.get(date) ?? 0;
      if (month === "2026-09") continue;
      const recovery = getAutomaticRecoveryForDate(date, currentFlowValues);
      const octoberOverBudget = month === "2026-10" && totalDebitCents > OCTOBER_BASE_BUDGET_CENTS;
      const regularGoalCents = date.startsWith("2026-10") && !isCriticalDate(date) && debitCents <= originalGoalCents
        ? debitCents + (originalGoalCents - debitCents <= OCTOBER_TIGHTENING_THRESHOLD * 100
          ? 0
          : Math.round((originalGoalCents - debitCents) * OCTOBER_TIGHTENING_FACTOR))
        : date >= "2026-11-01" && recovery.applied
          ? Math.round(recovery.limit * 100)
          : originalGoalCents;
      if (octoberOverBudget) {
        if (debitCents > regularGoalCents) exceededCents += debitCents - regularGoalCents;
        continue;
      }
      if (debitCents < regularGoalCents) availableCents += regularGoalCents - debitCents;
      if (debitCents > regularGoalCents) exceededCents += debitCents - regularGoalCents;
    }
    const hasImport = Array.from(currentFlowValues.keys()).some((date) => date.startsWith(month));
    const budgetBlocked = month === "2026-10" && totalDebitCents > OCTOBER_BASE_BUDGET_CENTS;
    return { month, budgetCents, totalDebitCents, availableCents, exceededCents, hasImport, blocked: month === "2026-09", budgetBlocked, budgetExceededCents: budgetBlocked ? totalDebitCents - budgetCents : 0 };
  });
  return { runs, increases, monthlyTotals, periodTotalCents, monthlyBudgets, automaticRecovery };
}

export type DailySale = { date: string; salesCents: number };

export async function listDailySales(): Promise<DailySale[]> {
  const { data, error } = await supabaseAdmin.from("daily_sales").select("date,sales_cents").order("date", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ date: String(row.date), salesCents: Number(row.sales_cents) }));
}

export async function saveDailySale(input: { date: string; salesCents: number; actor: Actor }): Promise<DailySale[]> {
  const { error } = await supabaseAdmin.from("daily_sales").upsert({ date: input.date, sales_cents: input.salesCents, updated_at: new Date().toISOString() }, { onConflict: "date" });
  if (error) throw new Error(error.message);
  await insertAuditEvent({ eventType: "simulation", actor: input.actor, details: { action: "daily-sale", date: input.date, salesCents: input.salesCents } });
  return listDailySales();
}
