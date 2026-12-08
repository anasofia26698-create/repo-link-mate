import { describe, expect, it } from "vitest";
import { parseLegacyGoals, sectorGoalBudgetCents } from "./sectorGoalRules";
import { passwordMatches } from "./accessRules";

describe("persisted sector goals", () => {
  it("preserves every legacy field", () => {
    const goal = { sector: "Ético", period: "2027-01", sales: 100000, cmv: 60, initialStock: 20000, finalStock: 25000, coverage: 30, turnover: 2 };
    expect(parseLegacyGoals(JSON.stringify([goal]))).toEqual([goal]);
    expect(sectorGoalBudgetCents([goal])).toBe(6500000);
  });
  it("rejects malformed legacy records instead of losing local data", () => {
    expect(() => parseLegacyGoals('[{"sector":"Ético"}]')).toThrow();
  });
  it("accepts only the configured access password", () => {
    expect(passwordMatches("segredo-teste", "segredo-teste")).toBe(true);
    expect(passwordMatches("  segredo-teste ", "segredo-teste")).toBe(true);
    expect(passwordMatches("errada", "segredo-teste")).toBe(false);
    expect(passwordMatches("", "segredo-teste")).toBe(false);
    expect(passwordMatches("qualquer", undefined)).toBe(false);
  });
});