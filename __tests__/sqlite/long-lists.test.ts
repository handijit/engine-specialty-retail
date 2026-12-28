import { describe, expect, it } from "vitest";

import { openPharmacy } from "../support/pharmacy";
import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";

type Listed<Each = Row> = { rows: Each[]; total: number };

/** A copy's id: `n.n` is its number. */
const COPY = "printf('0193a3c4-7e21-7a3b-9c4d-%012d', n.n)";

/**
 * Copies one row of a table `count` times as a file of some years has them; `changed` gives a
 * column's SQL, where `n.n` is the copy's number from 1 and `t` the row copied.
 */
const copies = (
  { engine }: Shop,
  table: string,
  id: string,
  count: number,
  changed: Readonly<Record<string, string>> = {}
): void => {
  const { db } = engine.data;
  const columns = (
    db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  ).map(({ name }) => name);
  const values: Readonly<Record<string, string>> = {
    id: COPY,
    ...changed,
  };
  db.prepare(
    `WITH RECURSIVE n (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM n WHERE n < ?)
      INSERT INTO ${table} (${columns.join(", ")})
      SELECT ${columns.map((name) => values[name] ?? `t.${name}`).join(", ")}
      FROM n CROSS JOIN ${table} t WHERE t.id = ?`
  ).run(count, id);
};

describe("a list longer than one page", () => {
  it("finds a closed day of two years ago by its date, and reaches the first one", () => {
    const shop = openShop();
    const store = shop.engine.store("day_end");
    const { id } = store.insert({
      day: "2026-12-22",
      status: "closed",
      session_ids_json: "[]",
      item_counts_json: "[]",
      closed_at: "2026-12-22T18:00:00.000Z",
    });
    copies(shop, "retail_day_end", id, 700, {
      day: "date('2026-12-22', '-' || n.n || ' days')",
      closed_at:
        "date('2026-12-22', '-' || n.n || ' days') || 'T18:00:00.000Z'",
    });
    const list = (input: object) =>
      shop.call<Listed<{ day: string }>>("treasury.day.list", input);
    expect(list({})).toMatchObject({ total: 701, rows: { length: 100 } });
    expect(list({ search: "23.12.2025" })).toMatchObject({
      total: 1,
      rows: [{ day: "2025-12-23" }],
    });
    expect(list({ offset: 700 }).rows).toMatchObject([{ day: "2025-01-21" }]);
  });

  it("counts every sale of a customer and every paper of a supplier", () => {
    const shop = openCounter();
    const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
    const tea = shop.stocked({ name: "Çay" });
    const sale = shop.sale(tea, 1, [cash(100)], { customer: ayse.id });
    copies(shop, "pos_cart", sale.id, 600, { request_id: "NULL" });
    const supplier = shop.supplier("Depo");
    const { orders } = shop.call<{ orders: string[] }>(
      "replenish.createOrders",
      { rows: [{ product: tea.id, supplier: supplier.id, quantity: ONE }] }
    );
    copies(shop, "commercialdocument_document", orders[0]!, 600);
    for (const [channel, input] of [
      ["party.sales", { contact: ayse.id }],
      ["purchase.documents", { supplier: supplier.id }],
    ] as const) {
      const last = shop.call<Listed>(channel, { ...input, offset: 600 });
      expect(last).toMatchObject({ total: 601, rows: { length: 1 } });
    }
  });

  it("gives every batch past its day, also after the five thousandth", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt", tracking: "lot" });
    shop.call("stock.enter", {
      product: milk.id,
      quantity: ONE,
      lot: "L1",
      expires_on: "2026-12-23",
    });
    const [lot] = shop.rows("stock.lot") as [Row];
    const { db } = shop.engine.data;
    const balance = db
      .prepare("SELECT rowid AS at, * FROM stock_balance WHERE lot_key = ?")
      .get(lot.id) as Record<string, unknown>;
    copies(shop, "stock_lot", lot.id, 5_000, {
      lot_no: "'K' || n.n",
      lot_key: "'k' || n.n",
    });
    const columns = Object.keys(balance).filter((name) => name !== "at");
    db.prepare(
      `INSERT INTO stock_balance (${columns.join(", ")})
        SELECT ${columns
          .map((name) =>
            name === "lot_key" || name === "lot_id" ? "l.id" : `b.${name}`
          )
          .join(", ")}
        FROM stock_lot l CROSS JOIN stock_balance b WHERE b.rowid = ? AND l.id LIKE '0193a3c4-7e21-7a3b-9c4d-%'`
    ).run(balance.at as number);
    expect(shop.call<Listed>("expiry.list", {}).rows).toHaveLength(5_001);
  });

  it("lists every campaign", () => {
    const shop = openShop();
    const tea = shop.product({ name: "Çay" });
    const campaign = shop.save("promotions.campaign", {
      name: "Çayda indirim",
      kind: "percent",
      percent: 1_000,
      products: [tea.id],
      active: true,
    });
    copies(shop, "promotion_rule", campaign.id, 600, {
      code: "NULL",
      code_key: "NULL",
    });
    expect(
      shop.call<Listed>("promotions.campaign:list", { limit: 1 }).total
    ).toBe(601);
  });

  it("gives a small list page by page, and finds a row past the first page", () => {
    const shop = openShop();
    const group = shop.group("Gıda");
    const { id: product } = shop.product({ name: "Çay" });
    const rule = shop.save("pricing.rule", {
      code: "R",
      name: "Kural",
      scopes: [{ type: "group", record: group }],
    });
    const key = shop.save("catalog.quick-key", {
      page: 1,
      position: 1,
      product,
      label: "Çay",
    });
    copies(shop, "product_group", group, 230, { name: "'Grup ' || n.n" });
    copies(shop, "retail_price_rule", rule.id, 230, {
      code: "'R' || n.n",
      code_key: "'r' || n.n",
      name: "'Kural ' || n.n",
      search: "'kural ' || n.n",
    });
    copies(shop, "retail_quick_key", key.id, 230, {
      page: "2 + n.n / 64",
      position: "1 + n.n % 64",
      label: "'Çay ' || n.n",
    });
    for (const [channel, search] of [
      ["catalog.group", "Grup 229"],
      ["pricing.rule", "Kural 229"],
      ["catalog.quick-key", "çay"],
    ] as const) {
      const list = (input: object) =>
        shop.call<Listed & { nextCursor?: string | null }>(`${channel}:list`, {
          limit: 200,
          ...input,
        });
      const first = list({});
      const rest = list(
        first.nextCursor === undefined
          ? { offset: 200 }
          : { cursor: first.nextCursor }
      );
      const ids = [...first.rows, ...rest.rows].map(({ id }) => id);
      expect(first.total).toBeGreaterThan(230);
      expect([channel, new Set(ids).size]).toEqual([channel, first.total]);
      expect([channel, list({ search }).total]).toEqual([
        channel,
        channel === "catalog.quick-key" ? 231 : 1,
      ]);
    }
  });
});

describe("what is added up", () => {
  it("counts every open order as on the way", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt", critical: 2_000 * ONE });
    const supplier = shop.supplier("Depo");
    const { orders } = shop.call<{ orders: string[] }>(
      "replenish.createOrders",
      { rows: [{ product: milk.id, supplier: supplier.id, quantity: ONE }] }
    );
    const id = orders[0]!;
    const { id: line } = shop.engine.data.db
      .prepare("SELECT id FROM commercialdocument_line WHERE document_id = ?")
      .get(id) as { id: string };
    copies(shop, "commercialdocument_document", id, 1_100);
    copies(shop, "commercialdocument_line", line, 1_100, {
      document_id: COPY,
    });
    expect(
      shop.call<Listed<{ onOrder: number }>>("replenish.suggest", {}).rows
    ).toMatchObject([{ onOrder: 1_101 * ONE }]);
  });

  it("puts every invoice of a sale on the customer's statement", () => {
    const shop = openCounter();
    const ayse = shop.save("party.contact", {
      name: "Ayşe Yılmaz",
      kind: "customer",
      tax_number: "10000000146",
    });
    const sale = shop.sale(shop.stocked({ name: "Çay" }), 1, [cash(100)], {
      customer: ayse.id,
    });
    const draft = shop.call<Row>("billing.invoice.draft", { sale: sale.id });
    const invoice = shop.call<Row>("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    copies(shop, "commercialdocument_document", invoice.id, 1_100, {
      number: "t.number || n.n",
      number_key: "t.number_key || n.n",
      number_seq: "t.number_seq + n.n",
    });
    // An issued invoice has a line.
    const [line] = shop.engine.data.db
      .prepare("SELECT id FROM commercialdocument_line WHERE document_id = ?")
      .all(invoice.id) as [{ id: string }];
    copies(shop, "commercialdocument_line", line.id, 1_100, {
      document_id: COPY,
    });
    const { rows } = shop.call<{ rows: { document: string }[] }>(
      "party.account.statement",
      { contact: ayse.id }
    );
    expect(rows.filter(({ document }) => document === "invoice")).toHaveLength(
      1_101
    );
  });

  it("says how many counted products differ, whatever the page draws", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt", barcode: "8690000000012" });
    const session = shop.call<Row>("count.session.open", {});
    shop.call("count.entry.add", {
      session: session.id,
      code: "8690000000012",
    });
    const { db } = shop.engine.data;
    const only = (sql: string, ...params: string[]): string =>
      (db.prepare(sql).get(...params) as { id: string }).id;
    const variant = only(
      "SELECT id FROM product_variant WHERE product_id = ?",
      milk.id
    );
    copies(shop, "product_product", milk.id, 2_100, {
      code: "'K' || n.n",
      code_key: "'k' || n.n",
    });
    copies(shop, "product_variant", variant, 2_100, {
      product_id: COPY,
      sku: "'K' || n.n",
      sku_key: "'k' || n.n",
    });
    copies(
      shop,
      "retail_count_entry",
      only("SELECT id FROM retail_count_entry"),
      2_100,
      { variant_id: COPY }
    );
    expect(
      shop.call("count.session.diff", { session: session.id })
    ).toMatchObject({
      lineCount: 2_101,
      differing: 2_101,
      lines: { length: 2_000 },
    });
  });
});

describe("a pharmacy's lists", () => {
  it("name every reminder that waits, and the reports in force before the ended ones", () => {
    const shop = openPharmacy();
    const report = (report_no: string, ends_on: string) =>
      shop.save("claims.report", {
        patient: shop.patient.id,
        report_no,
        ends_on,
      });
    report("Yakın", "2026-12-25");
    shop.call("messaging.reminders.scan");
    report("Eski", "2025-01-01");
    report("Dün", "2026-12-21");
    report("Uzak", "2027-12-01");
    expect(
      shop.rows("claims.report").map(({ report_no }) => report_no)
    ).toEqual(["Yakın", "Uzak", "Dün", "Eski"]);
    const waiting = () => shop.call<Row[]>("messaging.reminders.list", {});
    const before = waiting();
    copies(shop, "reminder_followup", before[0]!.id, 600, {
      variant: "'v' || n.n",
    });
    expect(waiting()).toHaveLength(before.length + 600);
  });
});

describe("a second till in lira", () => {
  it("whose name sorts first takes none of the first one's money, and the day end counts both", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    shop.sale(tea, 1, [cash(100)]);
    shop.save("treasury.account", {
      name: "Arka kasa",
      kind: "cash",
      currency: "TRY",
    });
    shop.sale(tea, 1, [cash(100)]);
    expect(shop.held("Kasa")).toBe(tl(200));
    expect(shop.held("Arka kasa")).toBe(0);
    const { tills } = shop.call<{
      tills: {
        summary: { account: { name: string }; expected: number };
        comparisons: { expected: number }[];
      }[];
    }>("treasury.session.read");
    expect(
      tills.map(({ comparisons, summary }) => [
        summary.account.name,
        summary.expected,
        comparisons.length,
      ])
    ).toEqual([
      ["Kasa", tl(200), 1],
      ["Arka kasa", 0, 0],
    ]);
  });
});
