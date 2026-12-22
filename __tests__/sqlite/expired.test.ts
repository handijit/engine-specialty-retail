import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter } from "../support/till";

const CODE = "8690000000012";
const DAY = 86_400_000;
const START = Date.parse("2026-12-01T09:00:00Z");

/** A counter whose day moves, with one dated product and its batches. */
const dated = (kind: "use_by" | "best_before") => {
  let day = 0;
  const shop = openCounter(openShop({ now: () => START + day * DAY }));
  const product = shop.product({
    name: "Yoğurt",
    barcode: CODE,
    tracking: "lot",
    expiry_kind: kind,
  });
  const enter = (lot: string, expires_on: string) => {
    shop.call("stock.enter", {
      product: product.id,
      quantity: 5 * ONE,
      lot,
      expires_on,
    });
    return shop.read<{ id: string }>(
      "SELECT id FROM stock_lot WHERE lot_no = ?",
      lot
    )[0]!.id;
  };
  const add = (more: object = {}) => ({
    cart: shop.cart().id,
    product: product.id,
    ...more,
  });
  const scan = (text = CODE) =>
    shop.refused("pos.cart.scan", { cart: shop.cart().id, text });
  return { shop, product, enter, add, scan, at: (to: number) => (day = to) };
};

describe("goods past the day they may be eaten", () => {
  it("are sold to nobody, however they are chosen", () => {
    const { add, at, enter, scan, shop } = dated("use_by");
    const lot = enter("A", "2026-12-05");
    at(4);
    // The day itself is still a day to sell on.
    expect(shop.call("pos.cart.add", add())).toBeDefined();
    at(5);
    const said = {
      code: "RESTRICTED",
      message:
        "Yoğurt: son tüketim tarihi geçti, satılamaz. Fire yazın ya da tedarikçiye iade edin.",
    };
    expect(scan()).toMatchObject(said);
    expect(shop.refused("pos.cart.add", add({ lot }))).toMatchObject(said);
    // What waited in the basket over the night is not paid either.
    expect(shop.refusedComplete([cash(100)])).toMatchObject(said);
    expect(
      shop.refused("expiry.discount", { lots: [lot], percent: 5_000 })
    ).toMatchObject(said);
  });

  it("stay on the shelf while a fresh batch is sold", () => {
    const { at, enter, product, shop } = dated("use_by");
    const old = enter("A", "2026-12-05");
    const fresh = enter("B", "2026-12-30");
    at(10);
    shop.sale(product, 2, [cash(200)]);
    const left = shop.read<{ lot_key: string; quantity: number }>(
      "SELECT lot_key, quantity FROM stock_balance"
    );
    expect(new Map(left.map((row) => [row.lot_key, row.quantity]))).toEqual(
      new Map([
        [old, 5 * ONE],
        [fresh, 3 * ONE],
      ])
    );
  });

  it("are not lent, but are scrapped", () => {
    const { at, enter, product, shop } = dated("use_by");
    const lot = enter("A", "2026-12-05");
    at(10);
    const lent = {
      contact: shop.save("party.contact", { name: "Ayşe", kind: "customer" })
        .id,
      product: product.id,
      quantity: ONE,
      kind: "short_given",
    };
    expect(shop.refused("stock.item-debt:save", lent).code).toBe("RESTRICTED");
    shop.call("expiry.scrap", { rows: [{ lot, quantity: 5 * ONE }] });
    expect(shop.onHand(product.id)).toBe(0);
  });
});

describe("goods past their recommended day", () => {
  it("are sold, and the cashier is told", () => {
    const { add, at, enter, shop } = dated("best_before");
    enter("A", "2026-12-05");
    const notices = () =>
      shop.call<{ notices: string[] }>("pos.cart.add", add()).notices;
    expect(notices()).toEqual([]);
    at(10);
    expect(notices()).toEqual([
      "Yoğurt: tavsiye edilen tüketim tarihi geçti. Satmadan önce ürüne bakın ve müşteriye söyleyin.",
    ]);
    expect(shop.complete([cash(200)])).toBeDefined();
  });
});

describe("the kind of the day", () => {
  it("is asked of a product followed by its lots, and of no other", () => {
    const shop = openShop();
    const card = (values: object): Row & { expiry_kind: string | null } =>
      shop.product(values) as never;
    const refused = shop.refused("catalog.product:save", {
      name: "Süt",
      tracking: "lot",
    });
    expect(refused.code).toBe("INVALID");
    expect(refused.fields.map(({ field }) => field)).toEqual(["expiry_kind"]);
    expect(card({}).expiry_kind).toBeNull();
    expect(card({ tracking: "box" }).expiry_kind).toBeNull();
    expect(
      card({ tracking: "lot", expiry_kind: "best_before" }).expiry_kind
    ).toBe("best_before");
  });
});
