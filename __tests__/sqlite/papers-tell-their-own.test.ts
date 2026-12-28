// A paper tells its own job: what the customer owed before it is on the account statement only.
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { asKeptBefore } from "../support/kept-print";
import { openShop } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";

/** Every record of each paper a customer is given. */
const PAPERS: Readonly<Record<string, string>> = {
  "sale-slip":
    "SELECT id FROM pos_cart WHERE kind IN ('sale', 'return') AND status = 'completed'",
  "buyback-slip":
    "SELECT id FROM pos_cart WHERE kind = 'purchase' AND status = 'completed'",
  receipt:
    "SELECT id FROM treasury_movement WHERE kind = 'collection' AND number IS NOT NULL",
  invoice:
    "SELECT id FROM commercialdocument_document WHERE type LIKE 'sales_%'",
  "repair-slip": "SELECT id FROM retail_job WHERE deleted_at IS NULL",
};
/** The old debt, or a sum it is in: an amount no sample comes near. */
const OLD = 77_777;
const TOLD = /7[78]\.\d{3},\d\d/u;

const textOf = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/gu, "")
    .replace(/<[^>]+>/gu, " ")
    .replace(/\s+/gu, " ");

describe("a customer with an old debt", () => {
  it("finds it on no paper of another job", () => {
    const shop = openCounter(openShop({ sector: { sample: SAMPLE } }));
    shop.call("sample.load");
    const tea = shop.stocked({ name: "Eski iş", sale_price: OLD * 10_000 });
    const customers = shop.rows("party.contact", {
      filters: { kind: ["customer"] },
    });
    const old = new Set(
      customers.map(
        ({ id }) =>
          shop.sale(tea, 1, [{ method: "account", amount: tl(OLD) }], {
            customer: id,
          }).id
      )
    );
    // One more sale and one more collection after it.
    const [first] = customers;
    const sale = shop.sale(shop.stocked({ name: "Çay" }), 1, [cash(100)], {
      customer: first?.id,
    });
    const draft = shop.call<{ id: string; version: number }>(
      "billing.invoice.draft",
      { sale: sale.id }
    );
    shop.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    shop.call("billing.collect", {
      contact: first?.id,
      amount: tl(50),
      method: "cash",
    });
    const print = (output: string, record: string): string =>
      textOf(
        shop.call<{ html: string }>("outputs.render", { output, record }).html
      );
    const told: string[] = [];
    let printed = 0;
    for (const [output, sql] of Object.entries(PAPERS))
      for (const { id } of shop.read<{ id: string }>(sql)) {
        if (old.has(id)) continue;
        const text = print(output, id);
        printed += 1;
        if (TOLD.test(text)) told.push(`${output} ${id}: ${text}`);
      }
    expect(printed).toBeGreaterThan(5);
    expect(told).toEqual([]);
    // The statement is where it is told.
    expect(print("account-statement", first?.id as string)).toMatch(TOLD);
  });

  it("is on a paper an earlier version printed with it, printed again as it was", () => {
    const shop = openCounter();
    const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
    const { id } = shop.sale(shop.stocked({ name: "Çay" }), 1, [cash(100)], {
      customer: ayse.id,
    });
    const print = (): string =>
      textOf(
        shop.call<{ html: string }>("outputs.render", {
          output: "sale-slip",
          record: id,
        }).html
      );
    expect(print()).not.toContain("Önceki borcunuz");
    asKeptBefore(shop.engine.data.db, "sale-slip", id);
    expect(print()).toContain("Önceki borcunuz 1.250,00");
    expect(print()).toContain("Toplam borcunuz 1.550,00");
  });

  it("is told of a movement three years old when no period was chosen", () => {
    let at = Date.parse("2023-12-22T09:00:00.000Z");
    const shop = openCounter(openShop({ now: () => at }));
    const ayse = shop.save("party.contact", {
      name: "Ayşe",
      kind: "customer",
      opening_balance: tl(300),
    });
    at = Date.parse("2026-12-22T09:00:00.000Z");
    const read = (range: object = {}) =>
      shop.call<{ opening: number; rows: object[] }>(
        "party.account.statement",
        { contact: ayse.id, currency: "TRY", ...range }
      );
    expect(read()).toMatchObject({ opening: 0, rows: [{ balance: tl(300) }] });
    // With a period chosen it is what is carried in.
    expect(read({ from: "2026-01-01" })).toMatchObject({
      opening: tl(300),
      rows: [],
    });
  });
});
