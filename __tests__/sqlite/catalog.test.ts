import { ean13CheckDigit } from "@handijitcom/domain-product";
import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row } from "../support/shop";

const GS = "\u001D";
const ean = (body: string) => `${body}${String(ean13CheckDigit(body))}`;

describe("a product", () => {
  it("keeps every field of its card, the shop's policy among them", () => {
    const shop = openShop();
    const saved = shop.product({
      name: "Peynir",
      code: "P1",
      barcode: "8690000000005",
      unit: "kg",
      tracking: "lot",
      vat_rate: 100,
      purchase_price: 80 * ONE,
      brand: "Yayla",
      origin: "Bolu",
      scale_plu: 42,
      net_weight: 500,
      alcohol: false,
      tobacco: true,
      critical: 5 * ONE,
      order_multiple: 12 * ONE,
      shelf: "A-1",
      equivalent_group: "PEYNIR",
    });
    expect(saved).toMatchObject({
      code: "P1",
      tracking: "lot",
      origin: "Bolu",
      scale_plu: 42,
      net_weight: 500,
      alcohol: false,
      tobacco: true,
      critical: 5 * ONE,
      order_multiple: 12 * ONE,
      shelf: "A-1",
      equivalent_group: "PEYNIR",
      is_critical: true,
      on_hand: 0,
    });
    const changed = shop.save(
      "catalog.product",
      { origin: "", shelf: "", equivalent_group: "", tracking: "box" },
      saved
    );
    expect(changed).toMatchObject({
      origin: null,
      shelf: null,
      equivalent_group: null,
      tracking: "box",
      critical: 5 * ONE,
      brand: "Yayla",
    });
  });

  it("takes its first count only while it is new, at the card's cost without VAT", () => {
    const shop = openShop();
    const saved = shop.product({
      purchase_price: 101 * ONE,
      vat_rate: 100,
      opening_stock: 4 * ONE,
    });
    expect(saved).toMatchObject({ on_hand: 4 * ONE, opening_stock: null });
    expect(shop.call("stock.item.view", { product: saved.id })).toMatchObject({
      averageCost: 100 * ONE,
    });
    expect(
      shop.refused("catalog.product:save", {
        id: saved.id,
        version: saved.version,
        opening_stock: ONE,
      })
    ).toMatchObject({
      code: "WRONG_STATUS",
      fields: [{ field: "opening_stock" }],
    });
  });

  it("is found by the engine's own filters, together and alone", () => {
    const shop = openShop();
    const low = shop.product({ critical: ONE });
    shop.product({ critical: ONE, tracking: "lot" });
    shop.product();
    const box = shop.product({ tracking: "box" });
    const piece = shop.product({ tracking: "serial" });
    const ids = (filters: object) =>
      shop.rows("catalog.product", { filters }).map(({ id }) => id);
    expect(ids({ critical: true })).toHaveLength(2);
    expect(ids({ critical: true, tracking: ["none"] })).toEqual([low.id]);
    expect(ids({ tracking: ["box"] })).toEqual([box.id]);
    expect(ids({ tracking: ["serial"] })).toEqual([piece.id]);
    expect(ids({ critical: false })).toHaveLength(5);
  });

  it("comes from a spreadsheet with its stock, and the import is taken back", () => {
    const shop = openShop();
    shop.group("İçecek");
    const input = {
      fileName: "urunler.xlsx",
      rows: [["Ayran", "İçecek", "24"]],
      mapping: { name: 0, group: 1, opening_stock: 2 },
    };
    const { batchId } = shop.answer<{ batchId: number }>(
      "catalog.product:import-commit",
      input
    );
    const [row] = shop.rows("catalog.product");
    expect(row).toMatchObject({ name: "Ayran", on_hand: 24 * ONE });
    expect(shop.answer("catalog.product:import-undo", batchId)).toMatchObject({
      done: 1,
      skipped: [],
    });
    expect(shop.rows("catalog.product")).toEqual([]);
  });
});

describe("the settings' lists of the catalogue", () => {
  it("nests groups and keeps one that has products", () => {
    const shop = openShop();
    const food = shop.group("Gıda");
    const milk = shop.group("Süt", food);
    shop.product({ group: milk });
    expect(shop.rows("catalog.group", { search: "süt" })).toMatchObject([
      { name: "Süt", parent: food, product_count: 1 },
    ]);
    const [row] = shop.rows("catalog.group", { search: "gıda" });
    expect(shop.save("catalog.group", { name: "Yiyecek" }, row)).toMatchObject({
      name: "Yiyecek",
    });
    expect(
      shop.refusal("catalog.group:remove", { id: milk, version: 1 })
    ).toBeDefined();
    const empty = shop.save("catalog.group", { name: "Boş" });
    shop.call("catalog.group:remove", { id: empty.id, version: 1 });
    expect(shop.refusal("catalog.group:get", empty.id)).toBe("NOT_FOUND");
  });

  it("reads a scale's label by its rule: grams, or the amount at today's price", () => {
    const shop = openShop();
    const rule = (values: object) =>
      shop.save("catalog.barcode-rule", {
        item_digits: 5,
        value_digits: 5,
        ...values,
      });
    const weight = rule({ name: "Manav", prefix: "27", measure: "weight" });
    rule({ name: "Kasap", prefix: "28", measure: "price", decimals: 2 });
    expect(shop.rows("catalog.barcode-rule")).toHaveLength(2);
    const priced = shop.product({
      unit: "kg",
      scale_plu: 7,
      sale_price: 40 * ONE,
    });
    // 27 00007 01250 c: 1,250 kg; 28 00007 02000 c: 20,00 TL, half a kilogram at 40 lira.
    expect(
      shop.call("catalog.scan.resolve", { code: ean("270000701250") })
    ).toMatchObject({
      kind: "scale_label",
      variant: { productId: priced.id },
      quantity: 12_500,
      amount: null,
    });
    expect(
      shop.call("catalog.scan.resolve", { code: ean("280000702000") })
    ).toMatchObject({ kind: "scale_label", quantity: 5_000, amount: 2_000 });
    shop.save("catalog.product", { sale_price: null }, priced);
    expect(
      shop.call("catalog.scan.resolve", { code: ean("280000702000") })
    ).toMatchObject({ quantity: 0, amount: 2_000 });
    expect(
      shop.save("catalog.barcode-rule", { name: "Sebze" }, weight)
    ).toMatchObject({ name: "Sebze", prefix: "27" });
    shop.call("catalog.barcode-rule:remove", { id: weight.id, version: 2 });
    expect(shop.refusal("catalog.barcode-rule:get", weight.id)).toBe(
      "NOT_FOUND"
    );
  });

  it("puts a product on a quick key, one on each place", () => {
    const shop = openShop();
    const bread = shop.product({ name: "Ekmek" });
    const key = shop.save("catalog.quick-key", {
      page: 1,
      position: 3,
      product: bread.id,
    });
    expect(key).toMatchObject({ product_name: "Ekmek", label: null });
    expect(
      shop.refused("catalog.quick-key:save", {
        page: 1,
        position: 3,
        product: bread.id,
      })
    ).toMatchObject({ code: "CONFLICT", fields: [{ field: "position" }] });
    expect(
      shop.save("catalog.quick-key", { label: "EKMEK" }, key)
    ).toMatchObject({ label: "EKMEK", position: 3 });
    expect(shop.rows("catalog.quick-key", { search: "ekm" })).toHaveLength(1);
    shop.call("catalog.quick-key:remove", { id: key.id, version: 2 });
    expect(shop.refusal("catalog.quick-key:get", key.id)).toBe("NOT_FOUND");
  });
});

describe("a product without a group", () => {
  it("goes to Diğer, the same one for all of them", () => {
    const shop = openShop();
    const groups = ["Simit", "Poğaça"].map(
      (name) => shop.save("catalog.product", { name, sale_price: ONE }).group
    );
    expect(groups[0]).toBe(groups[1]);
    expect(shop.rows("catalog.group")).toMatchObject([
      { name: "Diğer", product_count: 2 },
    ]);
  });
});

describe("a scanned code", () => {
  it("is a barcode, a carton with its pieces, or nothing", () => {
    const shop = openShop();
    const { id } = shop.product({ barcode: "8690000000005" });
    const add = (input: object) =>
      shop.call("catalog.product.addBarcode", { product: id, ...input });
    expect(
      add({ code: "18690000000002", unit: "koli", factor: 24 * ONE })
    ).toEqual([
      { code: "8690000000005", unit: null, factor: ONE, productUnit: null },
      {
        code: "18690000000002",
        unit: "Koli",
        factor: 24 * ONE,
        productUnit: expect.any(String) as string,
      },
    ]);
    add({ code: "28690000000009", unit: "koli", factor: 24 * ONE });
    add({ code: "8690000000012" });
    const resolve = (code: string) =>
      shop.call("catalog.scan.resolve", { code });
    expect(resolve("8690000000005")).toMatchObject({
      kind: "barcode",
      quantity: ONE,
      salePrice: 100 * ONE,
      onHand: 0,
    });
    expect(resolve("18690000000002")).toMatchObject({
      kind: "carton",
      quantity: 24 * ONE,
    });
    expect(resolve("9999")).toBeNull();
    expect(resolve("  ")).toBeNull();
    expect(
      shop.refused("catalog.product.addBarcode", {
        product: id,
        code: "1",
        unit: "koli",
        factor: 6 * ONE,
      })
    ).toMatchObject({ code: "CONFLICT", fields: [{ field: "factor" }] });
    expect(
      shop.refusal("catalog.product.addBarcode", {
        product: id,
        code: "1",
        unit: "paket",
        factor: ONE,
      })
    ).toBe("INVALID");
    expect(
      shop.call("catalog.product.removeBarcode", {
        product: id,
        code: "8690000000012",
      })
    ).toHaveLength(3);
    expect(shop.call("catalog.product.barcodes", { product: id })).toHaveLength(
      3
    );
    expect(shop.refusal("catalog.product.barcodes", { product: "none" })).toBe(
      "NOT_FOUND"
    );
  });

  it("is a data matrix with its box, batch and day, by a GTIN of any length", () => {
    const shop = openShop();
    const { id } = shop.product({ barcode: "8690000000005", tracking: "lot" });
    const code = `010869000000000521K1${GS}1727063010L7`;
    expect(shop.call("catalog.scan.resolve", { code })).toMatchObject({
      kind: "gs1",
      gtin: "08690000000005",
      serialNo: "K1",
      lotNo: "L7",
      lotId: null,
      expiresOn: "2027-06-30",
    });
    shop.call("stock.enter", {
      product: id,
      quantity: ONE,
      lot: "L7",
      expires_on: "2027-06-30",
    });
    expect(shop.call("catalog.scan.resolve", { code })["lotId"]).toBeTypeOf(
      "string"
    );
    expect(
      shop.call("catalog.scan.resolve", { code: "0108690000000005" })
    ).toMatchObject({ kind: "gs1", lotNo: null });
    // An unknown GTIN with a batch is a box nobody registered, not a shorter barcode.
    expect(
      shop.call("catalog.scan.resolve", { code: "010869000000099910L7" })
    ).toBeNull();
  });

  it("opens its product from anywhere, and a piece by its own code", () => {
    const shop = openShop();
    const { id } = shop.product({
      name: "Su",
      code: "SU",
      barcode: "8690000000005",
    });
    const ring = shop.product({ name: "Yüzük", tracking: "serial" });
    const unit = shop.save("stock.unit", {
      product: ring.id,
      gross: 32_000,
      net: 30_000,
    });
    const route = (code: string) => shop.call("shell.scan.route", { code });
    expect(route("8690000000005")).toMatchObject({ kind: "product", id });
    expect(route(unit["code"] as string)).toMatchObject({
      kind: "unit",
      id: unit.id,
    });
    expect(route("yok")).toBeNull();
  });
});

describe("the catalogue's operations", () => {
  it("adds a product at the counter, and Geri al takes it back", () => {
    const shop = openShop();
    const input = {
      barcode: "8690000000005",
      name: "Gofret",
      sale_price: 15 * ONE,
    };
    expect(shop.call("core.undo.peek")).toBeNull();
    const made = shop.call("catalog.product.quickCreate", input);
    expect(made).toMatchObject({ name: "Gofret", barcode: "8690000000005" });
    expect(shop.rows("catalog.group", { search: "diğer" })).toHaveLength(1);
    const { label, step } = shop.call<{ label: string; step: number }>(
      "core.undo.peek"
    );
    expect(label).toBe("Yeni ürün");
    // A message offers its own write: after another one it takes nothing back.
    expect(shop.refusal("core.undo", { step: step - 1 })).toBe("WRONG_STATUS");
    expect(shop.call("core.undo", { step })).toEqual({ label });
    expect(shop.rows("catalog.product")).toEqual([]);
    expect(shop.refusal("core.undo")).toBe("NOT_FOUND");
    const kept = shop.save("catalog.group", { name: "Diğer" });
    shop.call("catalog.product.quickCreate", input);
    expect(shop.rows("catalog.product")).toMatchObject([{ group: kept.id }]);
    shop.call("catalog.product.quickCreate", {
      ...input,
      barcode: "2",
      group: shop.group("Bisküvi"),
    });
  });

  it("offers the equivalents with their stock and price", () => {
    const shop = openShop();
    const first = shop.product({ equivalent_group: "PARA500" });
    const other = shop.product({
      equivalent_group: "PARA500",
      opening_stock: 2 * ONE,
    });
    expect(
      shop.call("catalog.equivalents", { product: first.id })
    ).toMatchObject([
      { productId: other.id, onHand: 2 * ONE, salePrice: 100 * ONE },
    ]);
    expect(
      shop.call("catalog.equivalents", { product: shop.product().id })
    ).toEqual([]);
  });

  it("finds products, suppliers and pieces from Ctrl+K", () => {
    const shop = openShop();
    shop.product({ name: "Yıldız makarna" });
    shop.supplier("Yıldız Toptan");
    shop.save("party.contact", { name: "Yıldız Ak", kind: "customer" });
    const ring = shop.product({ name: "Alyans", tracking: "serial" });
    shop.save("stock.unit", { product: ring.id, gross: ONE, net: ONE });
    const kinds = (text: string) =>
      shop
        .call<{ kind: string }[]>("shell.search", { text })
        .map(({ kind }) => kind);
    expect(kinds("yıldız").sort()).toEqual(["contact", "product", "supplier"]);
    expect(kinds("T000001")).toEqual(["unit"]);
  });

  it("sold without VAT takes its reason from its group until its card says another", () => {
    const shop = openShop();
    const group = shop.save("catalog.group", {
      name: "Külçe",
      vat_rate: 0,
      exemption: "230",
    });
    expect(group).toMatchObject({ vat_rate: 0, exemption: "230" });
    const inside = shop.save("catalog.group", {
      name: "Gram",
      parent: group.id,
    });
    const card = shop.product({
      name: "Külçe 10 g",
      group: inside.id,
      vat_rate: null,
    });
    const taken = (row: Row) =>
      (row["vat"] as { sale: { rate: number; exemptionCode: string } }).sale;
    expect(taken(card)).toMatchObject({ rate: 0, exemptionCode: "230" });
    const own = shop.save(
      "catalog.product",
      { vat_rate: 0, exemption: "351" },
      card
    );
    expect(taken(own)).toMatchObject({ source: "card", exemptionCode: "351" });
    // With VAT there is no reason to give.
    const taxed = shop.save("catalog.product", { vat_rate: 2_000 }, own);
    expect(taken(taxed)).toMatchObject({ rate: 2_000, exemptionCode: null });
    expect(
      shop.save("catalog.group", { vat_rate: 2_000 }, group)
    ).toMatchObject({ vat_rate: 2_000, exemption: null });
    expect(shop.product({ name: "Defter", vat_rate: 0 })).toMatchObject({
      exemption: null,
    });
    expect(
      shop.save("catalog.group", { name: "Kitap", vat_rate: 0 })
    ).toMatchObject({ vat_rate: 0, exemption: null });
  });
});
