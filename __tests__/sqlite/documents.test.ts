import {
  OUTPUT,
  OUTPUT_NAMES,
  REPORTS,
} from "@handijitcom/engine-specialty-retail";
import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

const CODE = "8690000000012";
const TODAY = "2026-12-22";

type Printed = { html: string; title: string };
const print = (shop: Shop, output: string, { id }: { id: string }): Printed =>
  shop.call<Printed>("outputs.render", { output, record: id });
/** The words of a page, without its tags. */
const words = ({ html }: Printed): string =>
  html
    .slice(html.indexOf("<body"))
    .replaceAll(/<style[\s\S]*?<\/style>/g, " ")
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll(/\s+/g, " ");

const receive = (
  shop: Shop,
  product: Row,
  quantity: number,
  { supplier = shop.supplier(), price = 50 * ONE, extra = {} } = {}
) => {
  const receiving = shop.call<Row>("purchase.receiving.start", {
    source: "manual",
    supplier: supplier.id,
    number: `F${String(quantity)}`,
  });
  shop.call("purchase.receiving.line", {
    id: receiving.id,
    product: product.id,
    quantity: quantity * ONE,
    unitPrice: price,
  });
  shop.call("purchase.receiving.scan", {
    id: receiving.id,
    product: product.id,
    quantity: quantity * ONE,
    ...extra,
  });
  return receiving;
};
const post = (shop: Shop, { id }: Row) =>
  shop.call<Row>("purchase.receiving.post", {
    id,
    version: shop.call<Row>("purchase.receiving:get", id).version,
  });

describe("the printed documents", () => {
  it("names every output it can print", () => {
    expect(Object.keys(OUTPUT_NAMES).sort()).toEqual(
      Object.values(OUTPUT).sort()
    );
  });

  it("prints a receipt of goods as a draft, then keeps the final one and stamps its cancellation", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt", barcode: CODE });
    const tea = shop.product({ name: "Çay" });
    const receiving = receive(shop, milk, 4);
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      product: tea.id,
      quantity: ONE,
    });
    const draft = words(print(shop, OUTPUT.receivingSlip, receiving));
    expect(draft).toContain("Yıldız Toptan");
    expect(draft).toContain("Çay (belgede yok) 0 adet 1 adet");
    post(shop, receiving);
    const final = print(shop, OUTPUT.receivingSlip, receiving);
    expect(final.title).toBe("Mal kabul fişi · F4");
    expect(words(final)).toContain("Süt 4 adet 4 adet 200,00 TL");
    shop.call("purchase.receiving.cancel", {
      id: receiving.id,
      version: shop.call<Row>("purchase.receiving:get", receiving.id).version,
      reason: "Yanlış belge",
    });
    expect(words(print(shop, OUTPUT.receivingSlip, receiving))).toContain(
      "F4 · İPTAL"
    );
  });

  it("prints an unnumbered receipt as a draft", () => {
    const shop = openShop();
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: shop.supplier().id,
    });
    expect(print(shop, OUTPUT.receivingSlip, receiving).title).toBe(
      "Mal kabul fişi · TASLAK"
    );
  });

  it("prints a supplier's order, before and after it is given and cancelled", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt" });
    const supplier = shop.supplier();
    const [id] = shop.call<{ orders: string[] }>("replenish.createOrders", {
      deliveryDate: "2026-12-24",
      rows: [
        {
          product: milk.id,
          supplier: supplier.id,
          quantity: 24 * ONE,
          unitPrice: 30 * ONE,
        },
      ],
    }).orders as [string];
    const order = shop.call<Row>("replenish.order:get", id);
    expect(print(shop, OUTPUT.purchaseOrder, order).title).toBe(
      "Tedarikçi sipariş listesi · TASLAK"
    );
    const given = shop.call<Row>("replenish.order.finalize", {
      id,
      version: order.version,
    });
    const paper = words(print(shop, OUTPUT.purchaseOrder, given));
    expect(paper).toContain("24.12.2026");
    expect(paper).toContain("Süt 24 adet 30,00 TL 720,00 TL");
    shop.call("replenish.order.cancel", { id, reason: "Vazgeçildi" });
    expect(words(print(shop, OUTPUT.purchaseOrder, given))).toContain("İPTAL");
  });

  it("prints a return list with its batches", () => {
    const shop = openShop();
    const milk = shop.product({
      name: "Süt",
      tracking: "lot",
      purchase_price: 40.4 * ONE,
    });
    const tea = shop.product({ name: "Çay" });
    shop.call("stock.enter", {
      product: milk.id,
      quantity: 3 * ONE,
      lot: "A1",
      expires_on: "2026-12-25",
    });
    shop.call("stock.enter", { product: tea.id, quantity: ONE });
    const list = shop.save("expiry.return-list", {
      supplier: shop.supplier().id,
      note: "Kargo ile",
    });
    const { lot } = shop.call<{ rows: { lot: string }[] }>("expiry.list", {})
      .rows[0] as { lot: string };
    shop.call("expiry.returnList.add", {
      list: list.id,
      rows: [
        { lot, quantity: 3 * ONE },
        { product: tea.id, quantity: ONE },
      ],
    });
    const paper = words(print(shop, OUTPUT.returnList, list));
    expect(paper).toContain("Süt A1 25.12.2026 3 adet");
    expect(paper).toContain("Kargo ile");
    expect(paper).toContain("Yıldız Toptan");
  });

  it("prints what a count found, the same after the stock has moved on", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt", purchase_price: 101 * ONE });
    const jam = shop.product({ name: "Reçel", tracking: "lot" });
    const tea = shop.product({ name: "Çay" });
    post(shop, receive(shop, milk, 10));
    shop.call("stock.enter", {
      product: jam.id,
      quantity: 2 * ONE,
      lot: "R1",
      expires_on: "2027-12-25",
    });
    shop.call("stock.enter", { product: tea.id, quantity: ONE });
    const session = shop.call<Row>("count.session.open", {});
    const set = (product: Row, total: number) =>
      shop.call("count.entry.set", {
        session: session.id,
        product: product.id,
        total: total * ONE,
      });
    set(milk, 7);
    set(jam, 1);
    set(tea, 1);
    const before = words(print(shop, OUTPUT.countDifference, session));
    expect(before).toContain("Süt 10 adet 7 adet -3 adet");
    shop.call("count.session.approve", {
      id: session.id,
      version: session.version,
      reason: "Kırılan ürünler",
    });
    shop.call("stock.enter", { product: milk.id, quantity: 5 * ONE });
    const result = shop.call<{ lines: object[]; missing: object[] }>(
      "count.session.diff",
      { session: session.id }
    );
    expect(result.missing).toEqual([]);
    expect(result.lines).toEqual([
      expect.objectContaining({
        name: "Süt",
        expected: 10 * ONE,
        counted: 7 * ONE,
        difference: -3 * ONE,
        value: -15_000,
      }),
      expect.objectContaining({ name: "Reçel", lotNo: "R1", counted: ONE }),
    ]);
    const paper = words(print(shop, OUTPUT.countDifference, session));
    expect(paper).toContain("Gerekçe: Kırılan ürünler");
    expect(paper).toContain("Reçel · R1 2 adet 1 adet -1 adet");
    expect(paper).toContain("NET FARK -150,00 TL");
  });
});

describe("the reports", () => {
  type Values = Record<string, unknown>;
  const page = (shop: Shop, id: string, filters: object = {}) => {
    const { rows, total } = shop.call<{
      rows: { values: Values }[];
      total: number;
    }>("dashboard.report.page", { id, request: { filters, limit: 50 } });
    return { rows: rows.map(({ values }) => values), total };
  };

  it("opens every report on an empty shop", () => {
    const shop = openShop();
    const period = { from: "2026-12-01", to: TODAY };
    for (const { filters = [], id } of REPORTS) {
      const asked = Object.fromEntries(
        filters
          .filter((filter) => filter.required)
          .map((filter) => [
            filter.key,
            filter.type === "choice"
              ? filter.default
              : filter.type === "dateRange"
                ? period
                : filter.type === "date"
                  ? TODAY
                  : 60,
          ])
      );
      expect({ id, total: page(shop, id, asked).total }).toEqual({
        id,
        total: 0,
      });
    }
  });

  it("says what the stock is worth, what stands still, what was lost and bought", () => {
    const shop = openShop();
    const dairy = shop.group("Süt ürünleri");
    const milk = shop.product({
      name: "Süt",
      group: dairy,
      critical: 20 * ONE,
      tracking: "lot",
    });
    const tea = shop.product({ name: "Çay" });
    const supplier = shop.supplier();
    post(
      shop,
      receive(shop, milk, 10, {
        supplier,
        extra: { lot: "A", expiresOn: "2027-01-10" },
      })
    );
    post(shop, receive(shop, tea, 6, { supplier, price: 20 * ONE }));
    const { lot } = shop.call<{ rows: { lot: string }[] }>("expiry.list", {})
      .rows[0] as { lot: string };
    shop.call("expiry.scrap", { rows: [{ lot, quantity: 2 * ONE }] });
    const period = { period: { from: "2026-12-01", to: TODAY } };

    const value = page(shop, "stock.value");
    expect(value.rows.map(({ name, value: worth }) => [name, worth])).toEqual([
      ["Süt", 40_000],
      ["Çay", 12_000],
    ]);
    expect(page(shop, "stock.value", { product: "cay" }).total).toBe(1);
    expect(page(shop, "stock.idle", { days: 1 }).total).toBe(0);
    expect(page(shop, "stock.losses", period).rows).toEqual([
      expect.objectContaining({
        name: "Süt",
        kind_name: "Zayi",
        quantity: -2 * ONE,
        value: -10_000,
      }),
    ]);
    expect(page(shop, "purchase.suppliers", period).rows).toEqual([
      expect.objectContaining({ documents: 2, bought: 62_000, returned: 0 }),
    ]);
    expect(page(shop, "purchase.products", period).rows).toEqual([
      expect.objectContaining({ name: "Süt", cost: 5_000, value: 50_000 }),
      expect.objectContaining({ name: "Çay", cost: 2_000, value: 12_000 }),
    ]);
    expect(page(shop, "expiry.soon").rows).toEqual([
      expect.objectContaining({ lot_no: "A", quantity: 8 * ONE }),
    ]);
    expect(page(shop, "replenish.critical").rows).toEqual([
      expect.objectContaining({ name: "Süt", missing: 12 * ONE }),
    ]);
  });

  it("gathers what waits for Bugün", () => {
    const shop = openShop();
    const milk = shop.product({
      name: "Süt",
      tracking: "lot",
      critical: 9 * ONE,
    });
    shop.call("stock.enter", {
      product: milk.id,
      quantity: 2 * ONE,
      lot: "A",
      expires_on: "2026-12-21",
    });
    shop.call("stock.enter", {
      product: milk.id,
      quantity: 2 * ONE,
      lot: "B",
      expires_on: TODAY,
    });
    shop.save("replenish.shortage", { product: milk.id, quantity: ONE });
    shop.save("expiry.return-list", { supplier: shop.supplier().id });
    shop.call("purchase.receiving.start", {
      source: "manual",
      supplier: shop.supplier("Bereket Gıda").id,
      number: "B1",
    });
    shop.call("count.session.open", {});
    expect(shop.call("dashboard.today")).toMatchObject({
      products: 1,
      critical: 1,
      labels: 1,
      expiring: 2,
      expired: 1,
      expiryDays: 90,
      shortages: 1,
      receivings: [{ supplier: "Bereket Gıda", number: "B1" }],
      counts: [{ no: "SY00001", status: "open" }],
      returnLists: [{ no: "IL00001", supplier: "Yıldız Toptan" }],
    });
  });
});
