import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

type LotRow = {
  lot: string;
  name: string;
  daysLeft: number;
  discounted: number | null;
  price: number | null;
  quantity: number;
};
const CODE = "8690000000012";
const GS = "\u001D";

const enter = (
  shop: Shop,
  product: Row,
  lot: string,
  day: string,
  quantity = 5
) =>
  shop.call("stock.enter", {
    product: product.id,
    quantity: quantity * ONE,
    lot,
    expires_on: day,
  });
const list = (shop: Shop, input: object = {}) =>
  shop.call<{ days: number; rows: LotRow[] }>("expiry.list", input);
const boxes = (shop: Shop, product: Row, ...serials: string[]) => {
  const receiving = shop.call<Row>("purchase.receiving.start", {
    source: "manual",
    supplier: shop.supplier("Ecza Deposu").id,
  });
  for (const serial of serials)
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      code: `]d2010${CODE}21${serial}${GS}1727013110K1`,
    });
  shop.call("purchase.receiving.post", {
    id: receiving.id,
    version: receiving.version,
  });
  expect(product.id).toBeDefined();
};

describe("what expires soon", () => {
  it("is listed by its day, reduced with a label of its own and sold at that price", () => {
    const shop = openShop();
    const dairy = shop.group("Süt");
    const milk = shop.product({ name: "Süt", group: dairy, tracking: "lot" });
    const jam = shop.product({ name: "Reçel", tracking: "lot" });
    enter(shop, milk, "A", "2026-12-25");
    enter(shop, milk, "B", "2027-12-25");
    enter(shop, jam, "C", "2027-01-05");
    expect(list(shop)).toMatchObject({
      days: 90,
      rows: [
        { name: "Süt", daysLeft: 3, quantity: 5 * ONE, discounted: null },
        { name: "Reçel", daysLeft: 14 },
      ],
    });
    expect(list(shop, { days: 5 }).rows).toHaveLength(1);
    expect(list(shop, { groups: [dairy], days: 3_650 }).rows).toHaveLength(2);
    const lot = list(shop).rows[0]!.lot;
    shop.call("labels.clear");
    expect(
      shop.call<{ rows: LotRow[] }>("expiry.discount", {
        lots: [lot],
        percent: 3_000,
      }).rows
    ).toMatchObject([{ price: 100 * ONE, discounted: 70 * ONE }]);
    expect(
      shop.rows("labels.queue", { filters: { printed: false } })
    ).toMatchObject([
      {
        kind: "discount",
        reason: "expiry_discount",
        copies: 5,
        old_price: 100 * ONE,
      },
    ]);
    const { sheets } = shop.call<{ sheets: { html: string }[] }>(
      "labels.print",
      {}
    );
    for (const said of [
      "70,00 TL",
      "Önceki: 100,00 TL",
      "Son tarih: 25.12.2026",
      "D000001",
    ])
      expect(sheets[0]?.html).toContain(said);
    // The label's own code finds the batch and its price.
    expect(
      shop.call("catalog.scan.resolve", { code: "D000001" })
    ).toMatchObject({
      kind: "discount",
      lotId: lot,
    });
    const quote = (chosen: string | null) =>
      shop.call("pricing.quote", { product: milk.id, lot: chosen });
    expect(quote(lot)).toMatchObject({
      unitPrice: 70 * ONE,
      basis: { source: "discount", lotId: lot, listPrice: 100 * ONE },
    });
    expect(quote(null)).toMatchObject({ unitPrice: 100 * ONE });
    shop.call("expiry.discount", { lots: [lot], price: 50 * ONE });
    expect(quote(lot)).toMatchObject({ unitPrice: 50 * ONE });
    expect(shop.call("expiry.discount.end", { lots: [lot] })).toEqual({
      ended: 1,
    });
    expect(shop.call("expiry.discount.end", { lots: [lot] })).toEqual({
      ended: 0,
    });
    expect(quote(lot)).toMatchObject({ unitPrice: 100 * ONE });
    shop.call("core.undo");
    expect(quote(lot)).toMatchObject({ unitPrice: 50 * ONE });
    expect(
      shop.call<object[]>("pricing.history", { product: milk.id })
    ).toMatchObject([{ source: "discount", lot: "A" }, { source: "card" }]);
  });

  it("keeps a batch's label from day to day and ends on another day", () => {
    let now = Date.parse("2026-12-22T09:00:00.000Z");
    const shop = openShop({ now: () => (now += 1) });
    const milk = shop.product({ tracking: "lot" });
    enter(shop, milk, "A", "2026-12-30");
    const { lot } = list(shop).rows[0]!;
    shop.call("expiry.discount", { lots: [lot], percent: 1_000 });
    now += 86_400_000;
    shop.call("expiry.discount", { lots: [lot], percent: 2_000 });
    now += 86_400_000;
    shop.call("expiry.discount.end", { lots: [lot] });
    expect(
      shop.read(
        "SELECT code, sell_price FROM retail_daily_price ORDER BY priced_on"
      )
    ).toMatchObject([
      { code: "D000001", sell_price: 90 * ONE },
      { code: "D000001", sell_price: 80 * ONE },
      { code: "D000001", sell_price: null },
    ]);
  });

  it("refuses a discount that is none", () => {
    const shop = openShop();
    const milk = shop.product({ tracking: "lot" });
    const bare = shop.product({ tracking: "lot", sale_price: null });
    enter(shop, milk, "A", "2026-12-25");
    enter(shop, bare, "B", "2026-12-26");
    const [first, second] = list(shop).rows;
    const field = (input: object) =>
      shop.refused("expiry.discount", input).fields[0]?.field;
    expect(field({ lots: [first!.lot] })).toBe("percent");
    expect(field({ lots: [first!.lot], price: 100 * ONE })).toBe("price");
    expect(second).toMatchObject({ price: null, discounted: null });
    expect(field({ lots: [second!.lot], percent: 1_000 })).toBe("lots");
    expect(field({ lots: ["yok"], percent: 1_000 })).toBe("lots");
  });
});

describe("what expired", () => {
  it("is scrapped by the batch, boxes all together", () => {
    const shop = openShop();
    const milk = shop.product({ tracking: "lot" });
    const drug = shop.product({ tracking: "box", barcode: CODE });
    enter(shop, milk, "A", "2026-12-20");
    boxes(shop, drug, "S1", "S2");
    const rows = list(shop).rows;
    expect(rows.map(({ quantity }) => quantity)).toEqual([5 * ONE, 2 * ONE]);
    const [first, second] = rows;
    const refused = (lot: string, quantity: number) =>
      shop.refused("expiry.scrap", {
        rows: [{ lot, quantity: quantity * ONE }],
      });
    expect(refused(first!.lot, 6)).toMatchObject({
      details: { onHand: 5 * ONE },
    });
    expect(refused(second!.lot, 1).message).toContain("kutu kutu");
    const { source } = shop.call<{ source: string }>("expiry.scrap", {
      rows: [
        { lot: first!.lot, quantity: 5 * ONE },
        { lot: second!.lot, quantity: 2 * ONE },
      ],
    });
    expect(list(shop).rows).toEqual([]);
    expect(
      shop.read<{ name: string }>(
        `SELECT DISTINCT r.name AS name FROM stock_movement m JOIN stock_reason r ON r.id = m.reason_id
          WHERE m.source_id = ? AND m.kind = 'scrap'`,
        source
      )
    ).toEqual([{ name: "Son kullanma tarihi geçti" }]);
    shop.call("stock.movement.reverse", { source });
    expect(list(shop).rows).toHaveLength(2);
  });
});

describe("a return list", () => {
  it("collects batches, boxes and products, is made final and becomes the document", () => {
    const shop = openShop();
    const milk = shop.product({ tracking: "lot", purchase_price: 10.1 * ONE });
    const drug = shop.product({ tracking: "box", barcode: CODE });
    const soap = shop.product();
    enter(shop, milk, "A", "2026-12-25");
    boxes(shop, drug, "S1", "S2");
    shop.call("stock.enter", { product: soap.id, quantity: 3 * ONE });
    const supplier = shop.supplier();
    const made = shop.save("expiry.return-list", { supplier: supplier.id });
    expect(made).toMatchObject({
      no: "IL00001",
      status: "draft",
      kind: "expiry_return",
    });
    const noted = shop.save("expiry.return-list", { note: "Aralık" }, made);
    const status = (row: Row, wanted: string) =>
      shop.call<Row>("expiry.returnList.status", {
        id: row.id,
        version: row.version,
        status: wanted,
      });
    expect(
      shop.refused("expiry.returnList.status", {
        id: noted.id,
        version: noted.version,
        status: "final",
      }).code
    ).toBe("INVALID");
    const [first, second] = list(shop).rows;
    const add = (row: object) => ({ list: made.id, rows: [row] });
    const lines = shop.call<Row[]>("expiry.returnList.add", {
      list: made.id,
      rows: [
        { lot: first!.lot, quantity: 5 * ONE, reason: "Miat" },
        { lot: second!.lot, quantity: 2 * ONE },
        { product: soap.id, quantity: ONE },
      ],
    });
    expect(lines).toMatchObject([
      {
        lotNo: "A",
        expiresOn: "2026-12-25",
        quantity: 5 * ONE,
        reason: "Miat",
        amount: 5_000,
      },
      { serialNo: "S1" },
      { serialNo: "S2" },
      { product: soap.id, lotNo: null },
    ]);
    expect(
      shop.refused(
        "expiry.returnList.add",
        add({ lot: first!.lot, quantity: ONE })
      ).code
    ).toBe("CONFLICT");
    expect(
      shop.refused(
        "expiry.returnList.add",
        add({ product: milk.id, quantity: ONE })
      ).fields
    ).toMatchObject([{ field: "lot" }]);
    expect(
      shop.refused("expiry.returnList.add", add({ quantity: ONE })).code
    ).toBe("INVALID");
    expect(
      shop.call("expiry.returnList.remove", {
        list: made.id,
        line: (lines[3] as unknown as { line: string }).line,
      })
    ).toHaveLength(3);
    expect(
      shop.refused("expiry.returnList.convert", {
        id: made.id,
        version: noted.version,
      }).code
    ).toBe("WRONG_STATUS");
    const final = status(noted, "final");
    expect(
      shop.refused("expiry.return-list:save", {
        id: final.id,
        version: final.version,
        note: "x",
      }).code
    ).toBe("WRONG_STATUS");
    const done = shop.call<Row>("expiry.returnList.convert", {
      id: final.id,
      version: final.version,
    });
    expect(done).toMatchObject({
      status: "converted",
      document: "IAD2026000000001",
    });
    expect(list(shop).rows).toEqual([]);
    expect(
      shop.refused("expiry.returnList.status", {
        id: done.id,
        version: done.version,
        status: "draft",
      }).code
    ).toBe("WRONG_STATUS");
    expect(
      shop.call("expiry.returnList.lines", { list: made.id })
    ).toHaveLength(3);
    expect(
      shop.rows("expiry.return-list", {
        search: "il00001",
        filters: { status: ["converted"], kind: ["expiry_return"] },
        sort: { field: "no", direction: "asc" },
      })
    ).toHaveLength(1);
    const next = shop.save("expiry.return-list", { supplier: supplier.id });
    shop.call("expiry.returnList.add", {
      list: next.id,
      rows: [{ product: soap.id, quantity: ONE }],
    });
    const now = shop.call<Row>("expiry.return-list:get", next.id);
    shop.call("expiry.return-list:remove", {
      id: next.id,
      version: now.version,
    });
    expect(shop.answer("expiry.return-list:get", next.id)).toMatchObject({
      ok: false,
    });
  });
});
