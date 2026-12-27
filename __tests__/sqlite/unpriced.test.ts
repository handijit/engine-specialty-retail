// Goods nobody has given a price for are not goods that cost nothing: a price written as 0 is.
import { OUTPUT } from "@handijitcom/engine-specialty-retail";
import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

type Line = {
  line: string;
  product: string;
  quantity: number;
  unitPrice: number | null;
  amount: number | null;
};
const printed = (shop: Shop, output: string, record: string): string =>
  shop
    .call<{ html: string }>("outputs.render", { output, record })
    .html.replaceAll(/<style[\s\S]*?<\/style>/gu, "")
    .replaceAll(/<[^>]*>/gu, " ")
    .replaceAll(/\s+/gu, " ");

/** A shop with goods of 20 lira, goods without a price and goods given free. */
const openOrders = () => {
  const shop = openShop();
  const supplier = shop.supplier();
  const priced = shop.product({ purchase_price: 24 * ONE, vat_rate: 2_000 });
  const unpriced = shop.product();
  const free = shop.product();
  const order = (rows: object[]): string =>
    shop.call<{ orders: [string] }>("replenish.createOrders", {
      rows: rows.map((row) => ({
        supplier: supplier.id,
        quantity: ONE,
        ...row,
      })),
    }).orders[0];
  const lines = (id: string): Line[] =>
    shop.call<Line[]>("replenish.order.lines", { id });
  const saveLines = (id: string, rows: object[]): void => {
    const { version } = shop.call<Row>("replenish.order:get", id);
    shop.call("replenish.order.saveLines", { id, version, rows });
  };
  return { shop, supplier, priced, unpriced, free, order, lines, saveLines };
};
type Orders = ReturnType<typeof openOrders>;
const mixed = ({ free, order, priced, unpriced }: Orders): string =>
  order([
    { product: priced.id },
    { product: unpriced.id },
    { product: free.id, unitPrice: 0 },
  ]);

describe("goods without a price", () => {
  it("are suggested without one", () => {
    const shop = openShop();
    shop.product({ critical: ONE });
    const { rows } = shop.call<{ rows: Line[] }>("replenish.suggest", {});
    expect(rows.map(({ unitPrice }) => unitPrice)).toEqual([null]);
  });

  it("stay apart from free ones on an order, its lists and its paper", () => {
    const orders = openOrders();
    const { lines, priced, saveLines, shop, supplier, unpriced } = orders;
    const id = mixed(orders);
    const amounts = () =>
      lines(id).map(({ amount, unitPrice }) => [unitPrice, amount]);
    const kept = [
      [20 * ONE, 2_000],
      [null, null],
      [0, 0],
    ];
    expect(amounts()).toEqual(kept);
    saveLines(id, lines(id));
    expect(amounts()).toEqual(kept);
    const total = { unpriced: 1, payable: 2_400 };
    expect(shop.call("replenish.order:get", id)).toMatchObject(total);
    expect(shop.rows("replenish.order")).toMatchObject([total]);
    expect(
      shop.call<{ rows: Row[] }>("purchase.documents", {
        supplier: supplier.id,
      }).rows
    ).toMatchObject([total]);
    const paper = printed(shop, OUTPUT.purchaseOrder, id);
    expect(paper).toContain("1 ürünün fiyatı yok");
    expect(paper.match(/ 0,00 TL/gu)).toHaveLength(2);

    // Left out, the price is what the goods cost us, its VAT not in it.
    saveLines(id, [{ product: priced.id, quantity: ONE }]);
    expect(amounts()).toEqual([[20 * ONE, 2_000]]);
    expect(shop.call("replenish.order:get", id)).toMatchObject({ unpriced: 0 });
    expect(printed(shop, OUTPUT.purchaseOrder, id)).not.toContain("fiyatı yok");

    saveLines(id, [{ product: unpriced.id, quantity: ONE }]);
    expect(shop.call("replenish.order:get", id)).toMatchObject({
      unpriced: 1,
      payable: null,
    });
    const without = printed(shop, OUTPUT.purchaseOrder, id);
    expect(without).toContain("1 ürünün fiyatı yok");
    expect(without).not.toContain("0,00");
  });

  it("wait for their price at the receipt of their order", () => {
    const orders = openOrders();
    const { shop, supplier } = orders;
    const id = mixed(orders);
    const { version } = shop.call<Row>("replenish.order:get", id);
    shop.call("replenish.order.finalize", { id, version });
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: supplier.id,
      order: id,
      number: "7",
    });
    shop.call("purchase.receiving.fill", { id: receiving.id });
    const compare = () =>
      shop.call<{ lines: Line[]; unpriced: number }>(
        "purchase.receiving.compare",
        { id: receiving.id }
      );
    const { lines, unpriced } = compare();
    expect(unpriced).toBe(1);
    expect(lines.map(({ unitPrice }) => unitPrice)).toEqual([
      20 * ONE,
      null,
      0,
    ]);
    expect(printed(shop, OUTPUT.receivingSlip, receiving.id)).toContain(
      "1 ürünün fiyatı yok"
    );
    const line = lines[1]!.line;
    shop.call("purchase.receiving.line", {
      id: receiving.id,
      line,
      quantity: 2 * ONE,
    });
    expect(compare().unpriced).toBe(1);
    // An order's line keeps what the order says of its price when its product is chosen again.
    shop.call("purchase.receiving.mapItem", {
      id: receiving.id,
      line,
      product: orders.unpriced.id,
    });
    expect(compare().lines[1]).toMatchObject({ unitPrice: null, amount: null });
    shop.call("purchase.receiving.line", {
      id: receiving.id,
      line,
      unitPrice: 0,
    });
    expect(compare().unpriced).toBe(0);
    expect(compare().lines[1]).toMatchObject({ unitPrice: 0, amount: 0 });
  });

  it("read by hand are taken without a price, and listed so", () => {
    const { shop, supplier, unpriced } = openOrders();
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: supplier.id,
      number: "",
    });
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      product: unpriced.id,
      quantity: ONE,
    });
    expect(
      shop.call("purchase.receiving.compare", { id: receiving.id })
    ).toMatchObject({ extras: [{ unitPrice: null }], unpriced: 1 });
    const { version } = shop.call<Row>("purchase.receiving:get", receiving.id);
    shop.call("purchase.receiving.post", { id: receiving.id, version });
    expect(shop.rows("purchase.receiving")).toMatchObject([
      { unpriced: 1, payable: null },
    ]);
  });

  it("of a supplier's list take their card's price with their product", () => {
    const { priced, shop, supplier, unpriced } = openOrders();
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "sheet",
      supplier: supplier.id,
      number: "42",
      sheet: [
        ["Kod", "Ürün adı", "Miktar", "Birim fiyat"],
        ["X1", "Koli", 1, ""],
      ],
    });
    const only = () =>
      shop.call<{ lines: [Line] }>("purchase.receiving.compare", {
        id: receiving.id,
      }).lines[0];
    const map = (product: Row): number | null => {
      shop.call("purchase.receiving.mapItem", {
        id: receiving.id,
        line: only().line,
        product: product.id,
      });
      return only().unitPrice;
    };
    expect(only().unitPrice).toBeNull();
    expect(map(priced)).toBe(20 * ONE);
    expect(map(unpriced)).toBeNull();
    shop.call("purchase.receiving.line", {
      id: receiving.id,
      line: only().line,
      unitPrice: 5 * ONE,
    });
    expect(map(priced)).toBe(5 * ONE);
  });

  it("go back without one", () => {
    const { priced, shop, supplier, unpriced } = openOrders();
    for (const product of [priced, unpriced])
      shop.call("stock.enter", { product: product.id, quantity: 5 * ONE });
    expect(
      shop.call("purchase.return.create", {
        supplier: supplier.id,
        lines: [priced, unpriced].map(({ id }) => ({
          product: id,
          quantity: ONE,
        })),
      })
    ).toMatchObject({ payable: 2_400, unpriced: 1 });
    const list = shop.save("expiry.return-list", {
      supplier: supplier.id,
      kind: "supplier_return",
    });
    for (const product of [priced, unpriced])
      shop.call("expiry.returnList.add", {
        list: list.id,
        rows: [{ product: product.id, quantity: ONE }],
      });
    expect(
      shop
        .call<Line[]>("expiry.returnList.lines", { list: list.id })
        .map(({ amount }) => amount)
    ).toEqual([2_000, null]);
    const paper = printed(shop, OUTPUT.returnList, list.id);
    expect(paper).toContain("20,00 TL 1 ürünün fiyatı yok");
    expect(paper).not.toContain(" 0,00");
  });
});
