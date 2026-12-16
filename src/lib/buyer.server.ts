import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchAllRows } from "./supabasePaging";
import type { Buyer } from "./buyerRules";

export type BuyerIp = { id: number; ipAddress: string; buyer: string };
export type BuyerPayment = { date: string; buyer: string; amountCents: number; source: "imported" | "confirmed" };

export type BuyerGoalConfig = {
  period: string;
  buyer: string;
  salesCents: number;
  monthlyCents: number;
  cmvPercent: number;
  ips: string[];
};

export type LineGoal = { id: number; period: string; lineName: string; salesCents: number };

const validIp = (ip: string) =>
  /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/.test(ip) || /^[0-9a-f:]+$/i.test(ip);

export async function listBuyerGoalConfigs(period?: string): Promise<BuyerGoalConfig[]> {
  let query = supabaseAdmin.from("buyer_goal_configs").select("period,buyer,sales_cents,cmv_percent,ips").order("buyer");
  if (period) query = query.eq("period", period);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const budgets = await listBuyerBudgets();
  return (data ?? []).map((row) => ({
    period: row.period as string,
    buyer: row.buyer as string,
    salesCents: Number(row.sales_cents),
    monthlyCents: budgets.find((budget) => budget.period === row.period && budget.buyer === row.buyer)?.monthlyCents ?? Math.round(Number(row.sales_cents) * 0.6),
    cmvPercent: Number(row.cmv_percent),
    ips: Array.isArray(row.ips) ? row.ips as string[] : [],
  }));
}

export async function saveBuyerGoalConfig(input: BuyerGoalConfig): Promise<BuyerGoalConfig[]> {
  const ips = [...new Set(input.ips.map((ip) => ip.trim().toLowerCase()).filter(Boolean))];
  if (ips.some((ip) => !validIp(ip))) throw new Error("Informe IPs válidos.");
  const { error } = await supabaseAdmin.from("buyer_goal_configs").upsert(
    { period: input.period, buyer: input.buyer, sales_cents: input.salesCents, cmv_percent: input.cmvPercent, ips, updated_at: new Date().toISOString() },
    { onConflict: "period,buyer" },
  );
  if (error) throw new Error(error.message);
  await saveBuyerBudget({ period: input.period, buyer: input.buyer, monthlyCents: input.monthlyCents });
  const existing = await listBuyerIps();
  for (const item of existing.filter((item) => item.buyer === input.buyer && !ips.includes(item.ipAddress))) await removeBuyerIp(item.id);
  for (const ip of ips) await saveBuyerIp({ ipAddress: ip, buyer: input.buyer });
  return listBuyerGoalConfigs(input.period);
}

export async function listLineGoals(period: string): Promise<LineGoal[]> {
  const { data, error } = await supabaseAdmin.from("line_goals").select("id,period,line_name,sales_cents").eq("period", period).order("id");
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ id: Number(row.id), period: row.period as string, lineName: row.line_name as string, salesCents: Number(row.sales_cents) }));
}

export async function replaceLineGoals(input: { period: string; goals: { id?: number | undefined; lineName: string; salesCents: number }[] }): Promise<LineGoal[]> {
  const goals = input.goals.map((goal) => ({ ...goal, lineName: goal.lineName.trim() })).filter((goal) => goal.lineName);
  const { error: deleteError } = await supabaseAdmin.from("line_goals").delete().eq("period", input.period);
  if (deleteError) throw new Error(deleteError.message);
  if (goals.length) {
    const { error } = await supabaseAdmin.from("line_goals").insert(goals.map((goal) => ({ period: input.period, line_name: goal.lineName, sales_cents: goal.salesCents })));
    if (error) throw new Error(error.message);
  }
  return listLineGoals(input.period);
}

export type BuyerBudget = { period: string; buyer: string; monthlyCents: number };

const normalizeIp = (ip: string) => ip.trim().toLowerCase();

export async function listBuyerIps(): Promise<BuyerIp[]> {
  const { data, error } = await supabaseAdmin
    .from("buyer_ips")
    .select("id,ip_address,buyer")
    .order("buyer", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: Number(row.id),
    ipAddress: row.ip_address as string,
    buyer: row.buyer as string,
  }));
}

export async function saveBuyerIp(input: { ipAddress: string; buyer: string }): Promise<BuyerIp[]> {
  const { error } = await supabaseAdmin
    .from("buyer_ips")
    .upsert(
      { ip_address: normalizeIp(input.ipAddress), buyer: input.buyer, updated_at: new Date().toISOString() },
      { onConflict: "ip_address" },
    );
  if (error) throw new Error(error.message);
  return listBuyerIps();
}

export async function removeBuyerIp(id: number): Promise<BuyerIp[]> {
  const { error } = await supabaseAdmin.from("buyer_ips").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return listBuyerIps();
}

export async function buyerForIp(ipAddress: string | undefined): Promise<string | null> {
  if (!ipAddress) return null;
  const { data, error } = await supabaseAdmin
    .from("buyer_ips")
    .select("buyer")
    .eq("ip_address", normalizeIp(ipAddress))
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.buyer as string | undefined) ?? null;
}

export async function listBuyerPayments(): Promise<BuyerPayment[]> {
  // Lê todas as linhas em páginas: o servidor devolve no máximo 1000 por consulta.
  const data = await fetchAllRows((from, to) =>
    supabaseAdmin
      .from("buyer_payments")
      .select("id,due_date,buyer,amount_cents,source")
      .order("due_date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
  return (data ?? []).map((row) => ({
    date: row.due_date as string,
    buyer: row.buyer as string,
    amountCents: Number(row.amount_cents),
    source: ((row as { source?: string }).source === "confirmed" ? "confirmed" : "imported") as "imported" | "confirmed",
  }));
}

/** Compras confirmadas pelo comprador entram permanentemente no fluxo. */
export async function confirmBuyerPurchase(input: {
  entries: { date: string; buyer: Buyer | string; amountCents: number }[];
}): Promise<BuyerPayment[]> {
  const buyer = input.entries[0]?.buyer;
  if (!buyer || input.entries.some((entry) => entry.buyer !== buyer)) throw new Error("Selecione um comprador responsável");
  const { confirmPurchaseEntries } = await import("./cashflow.server");
  await confirmPurchaseEntries({ buyer, actor: { route: "/" }, entries: input.entries.map((entry) => ({ date: entry.date, debitCents: entry.amountCents })) });
  return listBuyerPayments();
}

/** Substitui apenas os pagamentos importados da planilha (confirmações são preservadas). */
export async function replaceBuyerPayments(input: {
  entries: { date: string; buyer: Buyer | string; amountCents: number }[];
  fileName?: string | undefined;
}): Promise<BuyerPayment[]> {
  const batch = `${Date.now()}-${input.fileName ?? "planilha"}`.slice(0, 120);
  const { error: deleteError } = await supabaseAdmin.from("buyer_payments").delete().eq("source", "imported");
  if (deleteError) throw new Error(deleteError.message);
  if (input.entries.length) {
    const { error } = await supabaseAdmin.from("buyer_payments").insert(
      input.entries.map((entry) => ({
        due_date: entry.date,
        buyer: entry.buyer,
        amount_cents: entry.amountCents,
        import_batch: batch,
        source: "imported",
      })),
    );
    if (error) throw new Error(error.message);
  }
  return listBuyerPayments();
}

export async function listBuyerBudgets(): Promise<BuyerBudget[]> {
  const { data, error } = await supabaseAdmin
    .from("buyer_budgets")
    .select("period,buyer,monthly_cents")
    .order("period", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    period: row.period as string,
    buyer: row.buyer as string,
    monthlyCents: Number(row.monthly_cents),
  }));
}

export async function saveBuyerBudget(input: { period: string; buyer: string; monthlyCents: number }): Promise<BuyerBudget[]> {
  const { error } = await supabaseAdmin
    .from("buyer_budgets")
    .upsert(
      { period: input.period, buyer: input.buyer, monthly_cents: input.monthlyCents, updated_at: new Date().toISOString() },
      { onConflict: "period,buyer" },
    );
  if (error) throw new Error(error.message);
  await syncCashFlowMonthBudget(input.period);
  return listBuyerBudgets();
}

/**
 * Mantém cash_flow_month_budgets igual à soma das dotações dos compradores do mês.
 * Essa tabela é a usada pela auditoria, pelo fluxo de caixa e pela validação de confirmação.
 * Novembro e dezembro de 2026 não são alterados (meses preservados).
 */
export async function syncCashFlowMonthBudget(period: string): Promise<void> {
  if (period < "2027-01") return;
  const configs = await listBuyerGoalConfigs(period);
  if (!configs.length) return;
  const totalCents = configs.reduce((sum, config) => sum + config.monthlyCents, 0);
  const { error } = await supabaseAdmin.from("cash_flow_month_budgets").upsert({ month: period, budget_cents: totalCents, updated_at: new Date().toISOString() }, { onConflict: "month" });
  if (error) throw new Error(error.message);
}

export async function applyProportionalBudgetReduction(input: { period: string; reductionCents: number }): Promise<BuyerBudget[]> {
  const reductionCents = Math.max(0, Math.round(input.reductionCents));
  const existingEvents = await supabaseAdmin.from("audit_events").select("details").eq("event_type", "simulation").limit(500);
  if (existingEvents.error) throw new Error(existingEvents.error.message);
  const alreadyApplied = (existingEvents.data ?? []).some((row) => {
    try {
      const details = (typeof row.details === "string" ? JSON.parse(row.details) : row.details) as { budgetAdjustment?: { period?: string; reductionCents?: number } } | null;
      return details?.budgetAdjustment?.period === input.period && details.budgetAdjustment.reductionCents === reductionCents;
    } catch {
      return false;
    }
  });
  const allBudgets = await listBuyerBudgets();
  const budgets = allBudgets.filter((budget) => budget.period === input.period);
  if (alreadyApplied || budgets.length === 0 || reductionCents === 0) return allBudgets;
  const totalCents = budgets.reduce((sum, budget) => sum + budget.monthlyCents, 0);
  const effectiveReduction = Math.min(reductionCents, Math.max(0, totalCents - budgets.length));
  if (effectiveReduction === 0) return allBudgets;
  const shares = budgets.map((budget) => ({
    ...budget,
    exactReduction: budget.monthlyCents * effectiveReduction / totalCents,
    reductionCents: Math.floor(budget.monthlyCents * effectiveReduction / totalCents),
  }));
  let remainder = effectiveReduction - shares.reduce((sum, share) => sum + share.reductionCents, 0);
  shares.sort((a, b) => (b.exactReduction - Math.floor(b.exactReduction)) - (a.exactReduction - Math.floor(a.exactReduction)));
  for (const share of shares) {
    if (remainder <= 0) break;
    if (share.reductionCents < share.monthlyCents - 1) {
      share.reductionCents += 1;
      remainder -= 1;
    }
  }
  const updated = shares.map((share) => ({ period: share.period, buyer: share.buyer, monthlyCents: share.monthlyCents - share.reductionCents }));
  for (const budget of updated) await saveBuyerBudget(budget);
  const periodLabel = input.period === "2026-11" ? "novembro/2026" : input.period;
  const { error: auditError } = await supabaseAdmin.from("audit_events").insert({
    event_type: "simulation",
    route: "/dashboard-compras",
    entry_count: 0,
    details: JSON.stringify({
      budgetAdjustment: {
        period: input.period,
        reductionCents: effectiveReduction,
        message: `Redução de orçamento ${periodLabel}: −R$ ${(effectiveReduction / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })} (proporcional entre compradores — apenas Dashboard de Compras)`,
        buyers: updated.map((budget) => ({ buyer: budget.buyer, monthlyCents: budget.monthlyCents })),
      },
    }),
  });
  if (auditError) throw new Error(auditError.message);
  return listBuyerBudgets();
}

export async function repairNovemberDashboardBudgets(): Promise<BuyerBudget[]> {
  const target = [
    { period: "2026-11", buyer: "Marcelo", monthlyCents: 72_333_333 },
    { period: "2026-11", buyer: "Maurício", monthlyCents: 56_833_333 },
    { period: "2026-11", buyer: "Suellen", monthlyCents: 56_833_334 },
  ];
  const current = (await listBuyerBudgets()).filter((budget) => budget.period === "2026-11");
  if (target.some((expected) => current.find((actual) => actual.buyer === expected.buyer)?.monthlyCents !== expected.monthlyCents)) {
    for (const budget of target) await saveBuyerBudget(budget);
  }
  return listBuyerBudgets();
}
