import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

const TODAY = "2026-12-22";
const percent = (value: number) => ({ kind: "percent", percent: value });
const priceOf = (shop: Shop, product: Row, extra: object = {}) =>
  shop.call<{ unitPrice: number; amount: number; basis: object }>(
    "pricing.quote",
    { product: product.id, ...extra }
  );
const saleOf = (shop: Shop, product: Row) =>
  shop.call<Row>("catalog.product:get", product.id).sale_price;

describe("a product's price", () => {
  it("is the card's, and a card without one is refused", () => {
    const shop = openShop();
    const milk = shop.product({ sale_price: 42.5 * ONE });
    expect(priceOf(shop, milk, { quantity: 3 * ONE })).toMatchObject({
      unitPrice: 42.5 * ONE,
      amount: 12_750,
      basis: { source: "card", rule: null },
    });
    const bare = shop.product({ sale_price: null });
    expect(shop.refused("pricing.quote", { product: bare.id })).toMatchObject({
      code: "INVALID",
      details: { reason: "priceMissing" },
    });
  });

  it("comes from the product's own rule before its group's, and a passive rule is silent", () => {
    const shop = openShop();
    const food = shop.group("Gıda");
    const dairy = shop.group("Süt", food);
    const milk = shop.product({ group: dairy, sale_price: 42.4 * ONE });
    const rule = shop.save("pricing.rule", {
      code: "GRUP",
      name: "Tam liraya",
      kind: "fixed",
      rounding: 100,
      scopes: [{ type: "group", record: food }],
    });
    expect(priceOf(shop, milk).unitPrice).toBe(42 * ONE);
    const [variant] = shop.read<{ id: string }>(
      "SELECT id FROM product_variant WHERE product_id = ?",
      milk.id
    );
    const own = shop.save("pricing.rule", {
      code: "SUT",
      name: "Yarım liraya",
      kind: "fixed",
      rounding: 50,
      scopes: [{ type: "variant", record: variant?.id }],
    });
    expect(priceOf(shop, milk)).toMatchObject({
      unitPrice: 42.5 * ONE,
      basis: { rule: "SUT" },
    });
    shop.save("pricing.rule", { active: false }, own);
    expect(priceOf(shop, milk).basis).toMatchObject({ rule: "GRUP" });
    expect(
      shop.refused("pricing.rule:save", {
        code: "IKI",
        name: "İkinci",
        kind: "fixed",
        scopes: [{ type: "group", record: food }],
      }).fields
    ).toMatchObject([{ field: "scopes" }]);
    expect(shop.rows("pricing.rule", { filters: { active: true } })).toEqual([
      expect.objectContaining({ code: "GRUP", active: true }),
    ]);
    expect(
      shop.rows("pricing.rule", { filters: { active: false }, search: "yarım" })
    ).toHaveLength(1);
    const [group] = shop.rows("pricing.rule", { search: "tam" });
    shop.save("pricing.rule", { scopes: [] }, group);
    expect(priceOf(shop, milk).basis).toMatchObject({ rule: null });
    shop.call("pricing.rule:remove", {
      id: rule.id,
      version: shop.call<Row>("pricing.rule:get", rule.id).version,
    });
    expect(shop.rows("pricing.rule")).toHaveLength(1);
  });

  it("follows the official list from the day it starts", () => {
    const shop = openShop();
    const drug = shop.product({
      barcode: "8690000000012",
      sale_price: 90 * ONE,
    });
    const [variant] = shop.read<{ id: string }>(
      "SELECT id FROM product_variant WHERE product_id = ?",
      drug.id
    );
    shop.save("pricing.rule", {
      code: "RESMI",
      name: "Resmî fiyat",
      kind: "official_price",
      scopes: [{ type: "variant", record: variant?.id }],
    });
    expect(priceOf(shop, drug).basis).toMatchObject({ source: "card" });
    const list = {
      day: TODAY,
      rows: [
        { code: "8690000000012", price: 120 * ONE },
        { code: "yok", price: ONE },
      ],
    };
    expect(shop.call("pricing.officialList.import", list)).toMatchObject({
      changed: 1,
      same: 0,
      missing: ["yok"],
      missingCount: 1,
    });
    expect(priceOf(shop, drug).unitPrice).toBe(90 * ONE);
    shop.call("pricing.officialList.import", { ...list, dryRun: false });
    expect(priceOf(shop, drug)).toMatchObject({
      unitPrice: 120 * ONE,
      basis: { source: "official", pricedOn: TODAY },
    });
    expect(
      shop.call("pricing.officialList.import", { ...list, dryRun: false })
    ).toMatchObject({ changed: 0, same: 1 });
    expect(priceOf(shop, drug, { day: "2026-12-21" }).unitPrice).toBe(90 * ONE);
    expect(shop.call("pricing.history", { product: drug.id })).toMatchObject([
      { source: "official", after: 120 * ONE },
      { source: "card", after: 90 * ONE },
    ]);
  });
});

describe("the day's prices", () => {
  it("are typed, copied to the next day and pinned with a reason", () => {
    const shop = openShop();
    expect(
      shop.refused("pricing.daily.copyPrevious", { day: TODAY }).code
    ).toBe("NOT_FOUND");
    expect(shop.call("pricing.rate.current", { key: "HAS" })).toBeNull();
    expect(
      shop.refused("pricing.rate.pin", { key: "HAS", reason: "x" }).code
    ).toBe("NOT_FOUND");
    shop.call("pricing.daily.save", {
      day: "2026-12-20",
      rows: [
        { key: "HAS", buy: 100 * ONE, sell: 110 * ONE },
        { key: "USD", sell: 40 * ONE },
      ],
    });
    shop.call("pricing.daily.save", {
      day: TODAY,
      rows: [{ key: "USD", sell: 41 * ONE }],
    });
    expect(
      shop.call("pricing.daily.copyPrevious", { day: TODAY })
    ).toMatchObject([
      { key: "HAS", sell: 110 * ONE, source: "kopya 2026-12-20" },
      { key: "USD", sell: 41 * ONE },
    ]);
    expect(
      shop.refused("pricing.rate.pin", { key: "HAS" }).fields
    ).toMatchObject([{ field: "reason" }]);
    shop.call("pricing.rate.pin", {
      key: "HAS",
      sell: 115 * ONE,
      reason: "Piyasa kapalı",
    });
    expect(shop.call("pricing.rate.current", { key: "HAS" })).toMatchObject({
      sell: 115 * ONE,
      buy: 100 * ONE,
      pinned: true,
      reason: "Piyasa kapalı",
    });
    shop.call("pricing.rate.pin", { key: "HAS", pinned: false });
    expect(shop.call("pricing.rate.current", { key: "HAS" })).toMatchObject({
      sell: 115 * ONE,
      pinned: false,
    });
    shop.call("pricing.rate.pin", { key: "EUR", sell: ONE, reason: "İlk" });
    expect(shop.call("pricing.daily.list", { day: TODAY })).toHaveLength(3);
    shop.call("core.undo");
    expect(shop.call("pricing.daily.list", { day: TODAY })).toHaveLength(2);
  });
});

describe("a bulk change", () => {
  it("raises a group with its subgroups to the step and is taken back at once", () => {
    const shop = openShop();
    const food = shop.group("Gıda");
    const milk = shop.product({
      group: shop.group("Süt", food),
      sale_price: 40 * ONE,
    });
    const bread = shop.product({ group: food, sale_price: 11.25 * ONE });
    const soap = shop.product({ group: shop.group("Temizlik") });
    shop.product({ group: food, sale_price: null });
    const input = { groups: [food], change: percent(1_000), step: 25 };
    expect(shop.call("pricing.bulkChange.preview", input)).toMatchObject({
      total: 2,
      unpriced: 1,
      isEmpty: false,
    });
    expect(saleOf(shop, milk)).toBe(40 * ONE);
    const run = shop.call<{ id: string }>("pricing.bulkChange", input);
    expect(run).toMatchObject({ done: 2, total: 2, isFinished: true });
    expect(saleOf(shop, milk)).toBe(44 * ONE);
    expect(saleOf(shop, bread)).toBe(12.5 * ONE);
    expect(saleOf(shop, soap)).toBe(100 * ONE);
    const undone = { id: run.id };
    expect(shop.call("pricing.bulkChange.undo", undone)).toMatchObject({
      isUndo: true,
      isFinished: true,
    });
    expect(shop.refused("pricing.bulkChange.undo", undone).code).toBe(
      "NOT_FOUND"
    );
    expect(saleOf(shop, milk)).toBe(40 * ONE);
    expect(saleOf(shop, bread)).toBe(11.25 * ONE);
    // A change of the card beside its price is no price change.
    shop.save(
      "catalog.product",
      { purchase_price: 30 * ONE },
      shop.call("catalog.product:get", milk.id)
    );
    expect(shop.call("pricing.history", { product: milk.id })).toHaveLength(3);
  });

  it(
    "goes slice by slice, keeps a price changed by hand and is taken back the same way",
    { timeout: 30_000 },
    () => {
      const shop = openShop();
      const goods = Array.from({ length: 251 }, () =>
        shop.product({ brand: "Pınar", sale_price: 5 * ONE })
      );
      const input = { brand: "pınar", change: { kind: "amount", amount: 200 } };
      const run = shop.call<{ id: string }>("pricing.bulkChange", input);
      expect(run).toMatchObject({ done: 250, total: 251, isFinished: false });
      expect(shop.call("pricing.bulkChange.current")).toEqual(run);
      const undo = { id: run.id };
      expect(shop.refused("pricing.bulkChange", input).code).toBe("CONFLICT");
      expect(shop.refused("pricing.bulkChange.undo", undo).code).toBe(
        "CONFLICT"
      );
      // The last one waits for its turn; its price is written by hand meanwhile.
      const last = goods.find((row) => saleOf(shop, row) === 5 * ONE) as Row;
      shop.call("pricing.setPrices", {
        rows: [{ product: last.id, price: 9 * ONE }],
      });
      shop.call("pricing.bulkChange.continue");
      expect(shop.call("pricing.bulkChange.current")).toBeNull();
      expect(shop.refused("pricing.bulkChange.continue").code).toBe(
        "NOT_FOUND"
      );
      expect(saleOf(shop, last)).toBe(9 * ONE);
      shop.call("pricing.bulkChange.undo", undo);
      shop.call("pricing.bulkChange.continue");
      const prices = goods.map((row) => saleOf(shop, row));
      expect(prices.filter((price) => price === 5 * ONE)).toHaveLength(250);
      expect(saleOf(shop, last)).toBe(9 * ONE);
    }
  );

  it("picks by brand or by hand and refuses what it cannot do", () => {
    const shop = openShop();
    const milk = shop.product({ brand: "Pınar", sale_price: 5 * ONE });
    const tea = shop.product({ brand: "Çaykur", sale_price: 5 * ONE });
    const change = { kind: "amount", amount: 200 };
    shop.call("pricing.bulkChange", { brand: "pınar", change });
    shop.call("pricing.bulkChange", { products: [tea.id], change });
    expect([saleOf(shop, milk), saleOf(shop, tea)]).toEqual([7 * ONE, 7 * ONE]);
    const refused = (input: object) =>
      shop
        .refused("pricing.bulkChange", input)
        .fields.map(({ field }) => field);
    expect(refused({ change })).toEqual(["groups"]);
    expect(
      refused({ brand: "Pınar", change: { kind: "amount", amount: -900 } })
    ).toEqual(["change"]);
    expect(
      shop.refused("pricing.bulkChange", { brand: "yok", change }).code
    ).toBe("INVALID");
  });

  it("writes the prices a list gives", () => {
    const shop = openShop();
    const milk = shop.product();
    expect(
      shop.call("pricing.setPrices", {
        rows: [{ product: milk.id, price: 12 * ONE }],
      })
    ).toEqual({ changed: 1 });
    expect(saleOf(shop, milk)).toBe(12 * ONE);
  });
});

describe("the price a target asks for", () => {
  it("adds the group's margin to the cost and ends the way the shop writes prices", () => {
    const shop = openShop();
    const food = shop.group("Gıda");
    const dairy = shop.group("Süt", food);
    const target = (values: object, row?: Row) =>
      shop.save("pricing.margin", values, row);
    const every = target({ target: 2_000, rounding: "none" });
    const milk = shop.product({ group: dairy, purchase_price: 10 * ONE });
    shop.product({ purchase_price: null });
    const suggested = () =>
      shop.call<{ rows: { after: number }[] }>("pricing.suggest", {
        products: [milk.id],
      }).rows[0]?.after;
    expect(suggested()).toBe(12 * ONE);
    const own = target({ group: food, target: 2_500, rounding: "x90" });
    expect(suggested()).toBe(12.9 * ONE);
    for (const [rounding, price] of [
      ["x99", 12.99],
      ["x0", 13],
      ["x50", 12.5],
    ] as const) {
      const [, row] = shop.rows("pricing.margin");
      target({ rounding }, row);
      expect(suggested()).toBe(price * ONE);
    }
    shop.call("pricing.setPrices", {
      rows: [{ product: milk.id, price: 12.5 * ONE }],
    });
    expect(suggested()).toBeUndefined();
    expect(
      shop.refused("pricing.margin:save", {
        group: food,
        target: 1,
        rounding: "none",
      }).fields
    ).toMatchObject([{ field: "group" }]);
    expect(
      shop.refused("pricing.margin:save", {
        target: 1,
        rounding: "none",
      }).code
    ).toBe("CONFLICT");
    const last = shop.call<Row>("pricing.margin:get", own.id);
    shop.call("pricing.margin:remove", {
      id: last.id,
      version: last.version,
    });
    shop.call("pricing.margin:remove", {
      id: every.id,
      version: every.version,
    });
    expect(shop.call("pricing.suggest", {})).toEqual({ total: 0, rows: [] });
  });
});
