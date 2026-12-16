import { describe, expect, it } from "vitest";
import { fetchAllRows } from "./supabasePaging";

describe("fetchAllRows", () => {
  it("lê todas as páginas, além do limite de 1000 linhas", async () => {
    const base = Array.from({ length: 2543 }, (_, i) => ({ id: i + 1 }));
    const rows = await fetchAllRows((from, to) =>
      Promise.resolve({ data: base.slice(from, Math.min(to + 1, from + 1000)), error: null }),
    );
    expect(rows).toHaveLength(2543);
    expect(rows[2542]).toEqual({ id: 2543 });
  });

  it("devolve lista vazia quando não há linhas", async () => {
    const rows = await fetchAllRows(() => Promise.resolve({ data: [], error: null }));
    expect(rows).toEqual([]);
  });

  it("repassa o erro do banco", async () => {
    await expect(
      fetchAllRows(() => Promise.resolve({ data: null, error: { message: "falhou" } })),
    ).rejects.toThrow("falhou");
  });
});
