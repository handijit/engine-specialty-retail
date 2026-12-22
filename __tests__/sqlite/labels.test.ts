import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

type Sheets = {
  printed: number;
  sheets: { title: string; html: string; widthMm: number }[];
};
const waiting = (shop: Shop) =>
  shop.rows("labels.queue", { filters: { printed: false } });
const price = (shop: Shop, row: Row, lira: number | null) =>
  shop.save(
    "catalog.product",
    { sale_price: lira === null ? null : lira * ONE },
    shop.call<Row>("catalog.product:get", row.id)
  );

describe("the label queue", () => {
  it("takes a new product and a changed price, and forgets a price that came back", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt" });
    const bare = shop.product({ name: "Fiyatsız", sale_price: null });
    expect(waiting(shop)).toMatchObject([
      { product_name: "Süt", reason: "new_product", new_price: 100 * ONE },
    ]);
    price(shop, milk, 110);
    expect(waiting(shop)).toMatchObject([
      { reason: "new_product", new_price: 110 * ONE },
    ]);
    expect(shop.call<Sheets>("labels.print", {}).printed).toBe(1);
    expect(waiting(shop)).toEqual([]);
    price(shop, milk, 120);
    price(shop, milk, 125);
    expect(waiting(shop)).toMatchObject([
      { reason: "price_change", old_price: 110 * ONE, new_price: 125 * ONE },
    ]);
    price(shop, milk, 110);
    expect(waiting(shop)).toEqual([]);
    price(shop, milk, null);
    price(shop, bare, 5);
    price(shop, bare, null);
    expect(waiting(shop)).toEqual([]);
    expect(shop.refused("labels.print", {}).code).toBe("NOT_FOUND");
    expect(
      shop.rows("labels.queue", {
        filters: { printed: true, kind: ["shelf"] },
        search: "süt",
        sort: { field: "changed_on", direction: "asc" },
      })
    ).toMatchObject([{ is_printed: true }]);
  });

  it("follows a bulk change and its undo", () => {
    const shop = openShop();
    const milk = shop.product();
    shop.call("labels.clear");
    const { id } = shop.call<{ id: string }>("pricing.bulkChange", {
      products: [milk.id],
      change: { kind: "percent", percent: 1_000 },
    });
    expect(waiting(shop)).toHaveLength(1);
    shop.call("pricing.bulkChange.undo", { id });
    expect(waiting(shop)).toEqual([]);
  });

  it("keeps one label when a print is taken back after the prices moved again", () => {
    const shop = openShop();
    const raise = (product: Row, percent: number) =>
      shop.call("pricing.bulkChange", {
        products: [product.id],
        change: { kind: "percent", percent },
        step: 100,
      });
    const milk = shop.product({ sale_price: 100 * ONE });
    const tea = shop.product({ sale_price: 100 * ONE });
    const soap = shop.product({ sale_price: 100 * ONE });
    shop.call("labels.clear");
    for (const product of [milk, tea]) raise(product, 1_000);
    shop.call("labels.enqueue", { products: [soap.id] });
    shop.call("labels.print", {});
    raise(milk, 1_000);
    raise(tea, -909);
    expect(waiting(shop)).toHaveLength(2);
    shop.call("core.undo");
    // The shelf still says 100 TL for both: the tea's price came back to it.
    const names = waiting(shop).map(({ new_price, old_price, reason }) => ({
      new_price,
      old_price,
      reason,
    }));
    expect(names).toHaveLength(2);
    expect(names).toContainEqual({
      reason: "price_change",
      old_price: 100 * ONE,
      new_price: 121 * ONE,
    });
    expect(names).toContainEqual(expect.objectContaining({ reason: "manual" }));
  });

  it("follows the official list of a product", () => {
    const shop = openShop();
    shop.product({ barcode: "8690000000012" });
    shop.call("labels.clear");
    const list = (lira: number) =>
      shop.call("pricing.officialList.import", {
        day: "2026-12-22",
        dryRun: false,
        rows: [{ code: "8690000000012", price: lira * ONE }],
      });
    list(120);
    list(130);
    expect(waiting(shop)).toMatchObject([
      { reason: "price_change", new_price: 130 * ONE },
    ]);
  });

  it("lets some labels go and prints again what was not wanted yet", () => {
    const shop = openShop();
    const [milk] = [shop.product({ name: "Süt" }), shop.product()];
    const [first, second] = waiting(shop);
    shop.call("labels.print", { ids: [first!.id] });
    expect(waiting(shop)).toMatchObject([{ id: second!.id }]);
    shop.call("core.undo");
    expect(waiting(shop)).toHaveLength(2);
    expect(shop.call("labels.discard", { ids: [second!.id] })).toEqual({
      removed: 1,
    });
    expect(waiting(shop)).toMatchObject([{ id: first!.id }]);
    expect(milk?.id).toBeDefined();
    shop.call("core.undo");
    expect(waiting(shop)).toHaveLength(2);
  });

  it("takes what is picked by hand, its copies and its removal", () => {
    const shop = openShop();
    const milk = shop.product();
    const ring = shop.product({ name: "Yüzük", tracking: "serial" });
    const piece = shop.save("stock.unit", {
      product: ring.id,
      gross: 3.25 * ONE,
      net: 3 * ONE,
    });
    shop.call("labels.clear");
    expect(
      shop.call("labels.enqueue", {
        products: [milk.id],
        units: [piece.id],
        copies: 3,
      })
    ).toMatchObject({ added: 2 });
    expect(shop.refused("labels.enqueue", {}).code).toBe("INVALID");
    const [first] = shop.rows("labels.queue", { filters: { kind: ["unit"] } });
    expect(first).toMatchObject({ product_code: "T000001", copies: 3 });
    const one = shop.save("labels.queue", { copies: 1 }, first);
    expect(one.copies).toBe(1);
    expect(shop.save("labels.queue", {}, one).copies).toBe(1);
    const { sheets } = shop.call<Sheets>("labels.print", { ids: [one.id] });
    expect(sheets).toHaveLength(1);
    expect(sheets[0]).toMatchObject({ title: "Takı etiketi", widthMm: 72 });
    expect(sheets[0]?.html).toContain("3,25 g");
    const [last] = waiting(shop);
    shop.call("labels.queue:remove", { id: last!.id, version: last!.version });
    expect(waiting(shop)).toEqual([]);
    expect(shop.refused("labels.queue:save", { copies: 2 }).code).toBe(
      "INVALID"
    );
    expect(shop.answer("labels.queue:get", "yok")).toMatchObject({ ok: false });
  });
});

describe("a shelf label", () => {
  it("says the price now, a kilo's price and where the product is from", () => {
    const shop = openShop();
    const milk = shop.product({
      name: "Peynir",
      net_weight: 250,
      origin: "Türkiye",
      barcode: "8690000000012",
    });
    const plain = shop.product({ name: "Simit", sale_price: 1_234.5 * ONE });
    shop.call("core.settings.save", {
      key: "labels.size.shelf",
      value: "80x40",
    });
    shop.product({ name: "Un", sale_price: 33 * ONE, net_weight: 1_000 });
    const { sheets } = shop.call<Sheets>("labels.print", {});
    const html = sheets[0]?.html ?? "";
    expect(html).not.toContain("1 kg: 33,00 TL");
    expect(sheets[0]?.widthMm).toBe(80);
    expect(milk.id).not.toBe(plain.id);
    for (const said of [
      "Peynir",
      "100,00 TL",
      "1 kg: 400,00 TL",
      "Üretim yeri: Türkiye",
      "1.234,50 TL",
      "22.12.2026",
      "KDV dahil",
    ])
      expect(html).toContain(said);
    price(shop, plain, null);
    shop.call("labels.enqueue", { products: [plain.id] });
    expect(shop.call<Sheets>("labels.print", {}).sheets[0]?.html).not.toContain(
      "NaN"
    );
  });
});

describe("the scale's list", () => {
  it("has the weighed products by their number", () => {
    const shop = openShop();
    expect(shop.refused("labels.scale.export").code).toBe("NOT_FOUND");
    shop.product({
      name: "Domates; salkım",
      scale_plu: 12,
      sale_price: 42.5 * ONE,
    });
    shop.product({ name: "Biber", scale_plu: 7, sale_price: null });
    const { fileName, text } = shop.call<{ fileName: string; text: string }>(
      "labels.scale.export"
    );
    expect(fileName).toBe("terazi-urunleri-2026-12-22.csv");
    const rows = text.split("\r\n");
    expect(rows[1]).toMatch(/^7;Biber;;adet;/);
    expect(rows[2]).toMatch(/^12;"Domates; salkım";42,50;adet;/);
  });

  it.each(["60x40", "40x30", "80x40", "100x50"])(
    "say the whole price at %s",
    (size) => {
      const shop = openShop();
      shop.call("core.settings.save", {
        key: "labels.size.shelf",
        value: size,
      });
      shop.product({ name: "Un", sale_price: 100 * ONE });
      shop.product({ name: "Fırın", sale_price: 12_345.67 * ONE });
      const html = shop.call<Sheets>("labels.print", {}).sheets[0]?.html ?? "";
      expect(html).toContain("100,00 TL");
      expect(html).toContain("12.345,67 TL");
      expect(html).not.toContain("…");
    }
  );

  it("carry the künye and the origin of the latest batch in stock", () => {
    const shop = openShop();
    const apple = shop.product({
      name: "Elma",
      tracking: "lot",
      origin: "Türkiye",
    });
    const sheet = (): string =>
      shop.call<Sheets>("labels.print", {}).sheets[0]?.html ?? "";
    const tagged = (lot: string, day: string, tag: object): Row => {
      shop.call("stock.enter", {
        product: apple.id,
        quantity: 5 * ONE,
        lot,
        expires_on: day,
      });
      const [row] = shop.rows("stock.lot", {
        search: lot,
        filters: { product: [apple.id] },
      });
      return shop.save("stock.lot", tag, row);
    };
    tagged("A", "2026-12-30", { ref_no: "3401" });
    const first = sheet();
    expect(first).toContain("Künye no: 3401");
    expect(first).toContain("Üretim yeri: Türkiye");
    const latest = tagged("B", "2026-12-31", {
      ref_no: "3402",
      origin: "Isparta",
    });
    shop.call("labels.enqueue", { products: [apple.id] });
    const next = sheet();
    expect(next).toContain("Künye no: 3402");
    expect(next).toContain("Üretim yeri: Isparta");
    shop.call("expiry.discount", { lots: [latest.id], price: 50 * ONE });
    expect(sheet()).toContain("Künye no: 3402");
    const other = shop.product({ name: "Armut", tracking: "lot" });
    expect(
      shop.rows("stock.lot", { filters: { product: [other.id] } })
    ).toEqual([]);
  });
});
