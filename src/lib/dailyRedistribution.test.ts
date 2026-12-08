import { describe, expect, it } from "vitest";
import { redistributeDailyGoals, type RecoveryDay } from "./simulationRules";

const day = (date: string, goalCents: number, debitCents = 0): RecoveryDay => ({ date, goalCents, debitCents });

describe("redistributeDailyGoals", () => {
  it("keeps every goal when no day exceeds its goal", () => {
    const result = redistributeDailyGoals([day("2026-12-01", 1000), day("2026-12-02", 3000, 500)]);
    expect(result.limitsCents.get("2026-12-01")).toBe(1000);
    expect(result.limitsCents.get("2026-12-02")).toBe(3000);
    expect(result.unrecoveredCents).toBe(0);
  });

  it("takes the whole excess from the free days, proportionally to their goals", () => {
    // Dia 1 passou 100 da meta (500 comprados contra meta de 400). Os dias livres são 1000 e 3000.
    const result = redistributeDailyGoals([
      day("2026-12-01", 400, 500),
      day("2026-12-02", 1000),
      day("2026-12-03", 3000),
    ]);
    expect(result.limitsCents.get("2026-12-01")).toBe(400);
    expect(result.limitsCents.get("2026-12-02")).toBe(975);
    expect(result.limitsCents.get("2026-12-03")).toBe(2925);
    expect(result.unrecoveredCents).toBe(0);
  });

  it("never lowers a goal below what was already bought that day", () => {
    // Dia 2 tem só 50 livres: recebe no máximo 50, e o resto vai para o dia 3.
    const result = redistributeDailyGoals([
      day("2026-12-01", 400, 600),
      day("2026-12-02", 1000, 950),
      day("2026-12-03", 1000),
    ]);
    expect(result.limitsCents.get("2026-12-02")).toBe(950);
    expect(result.limitsCents.get("2026-12-03")).toBe(850);
    expect(result.unrecoveredCents).toBe(0);
  });

  it("reports the excess that no day can absorb", () => {
    const result = redistributeDailyGoals([day("2026-12-01", 400, 700), day("2026-12-02", 1000, 1000)]);
    expect(result.unrecoveredCents).toBe(300);
    expect(result.limitsCents.get("2026-12-02")).toBe(1000);
  });

  it("lets critical days give and receive like any other day", () => {
    // Dia 10 é crítico e também pode receber a redução.
    const result = redistributeDailyGoals([day("2026-12-01", 400, 500), day("2026-12-10", 2000)]);
    expect(result.limitsCents.get("2026-12-10")).toBe(1900);
    expect(result.unrecoveredCents).toBe(0);
  });
});
