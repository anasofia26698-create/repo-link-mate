import { describe, expect, it } from "vitest";
import { GOAL_MONTHS, goalMonthAmounts, previousGoalMonths, isGoalMonthEnabled, isMonthBudgetEnabled } from "./goalMonthRules";

describe("orçamento do Fluxo por mês", () => {
  it("shows January when buyer budgets exist, even if the sales row sums to zero", () => {
    expect(isMonthBudgetEnabled("2027-01", 134599980, 0, true)).toBe(true);
  });
  it("keeps January hidden with no buyer budget and no saved sales", () => {
    expect(isMonthBudgetEnabled("2027-01", 60000000, 0, false)).toBe(false);
  });
  it("does not show a month outside the goal window even with buyer budgets", () => {
    expect(isMonthBudgetEnabled("2028-01", 60000000, 0, true)).toBe(false);
  });
});

describe("monthly buyer goals", () => {
  const shares = [40.61, 32.54, 26.86];
  it("keeps January unavailable until monthly sales are saved", () => expect(isGoalMonthEnabled("2027-01", 60000000, 0)).toBe(false));
  it("enables January after saving monthly sales and its budget", () => expect(isGoalMonthEnabled("2027-01", 60000000, 100000000)).toBe(true));
  it.each(["2027-03", "2027-04", "2027-05", "2027-06", "2027-07", "2027-08", "2027-09", "2027-10", "2027-11", "2027-12"])("releases %s only with saved sales and a positive budget", (month) => {
    expect(isGoalMonthEnabled(month, 60000000, 100000000)).toBe(true);
    expect(isGoalMonthEnabled(month, 60000000, 0)).toBe(false);
    expect(isGoalMonthEnabled(month, 0, 100000000)).toBe(false);
  });
  it("does not release January 2028 even with saved sales", () => expect(isGoalMonthEnabled("2028-01", 60000000, 100000000)).toBe(false));
  it("offers November 2026 through December 2027 in order", () => {
    expect(GOAL_MONTHS).toEqual(["2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06", "2027-07", "2027-08", "2027-09", "2027-10", "2027-11", "2027-12"]);
  });
  it("preserves November's R$ 1.891.469,00 budget", () => expect(goalMonthAmounts("2026-11", 0, shares).budgetCents).toBe(189146900));
  it("preserves December at R$ 1.974.368,00 when saved", () => {
    expect(goalMonthAmounts("2026-12", 329061333, shares).budgetCents).toBe(197436800);
    expect(goalMonthAmounts("2026-12", 329061333, shares).allocations).toEqual([80171070, 64239510, 53026220]);
  });
  it("keeps months without sales at zero", () => {
    expect(goalMonthAmounts("2027-06", 0, shares)).toEqual({ budgetCents: 0, allocations: [0, 0, 0] });
  });
  it("closes the three allocations to the 60% total", () => {
    const result = goalMonthAmounts("2027-02", 300000000, shares);
    expect(result.budgetCents).toBe(180000000);
    expect(result.allocations.reduce((a, b) => a + b, 0)).toBe(180000000);
  });
  it("inherits from the closest earlier month, never a later month", () => {
    expect(previousGoalMonths("2027-03")).toEqual(["2027-02", "2027-01", "2026-12", "2026-11"]);
  });
  it("calculating another month cannot change December", () => {
    const december = goalMonthAmounts("2026-12", 329061333, shares);
    goalMonthAmounts("2027-06", 400000000, shares);
    expect(december.budgetCents).toBe(197436800);
    expect(december.allocations.reduce((a, b) => a + b, 0)).toBe(197436800);
  });
});