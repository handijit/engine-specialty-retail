import { describe, expect, it } from "vitest";

import { ONE } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter, request, tl } from "../support/till";
import type { CartView, Done } from "../support/till";

type Detail = {
  cart: CartView & { receiptNo: string };
  payments: { method: string; amount: number; label: string; change: number }[];
  returns: { id: string; total: number }[];
  returnOf: { number: string } | null;
  voidProblem: string | null;
  canReturn: boolean;
};
const MILK = "8690000000012";

describe("a sale", () => {
  it("takes goods out, puts money in and prints its slip", () => {
    const shop = openCounter();
    const milk = shop.stocked({ name: "Süt", barcode: MILK, vat_rate: 100 });
    const scanned = shop.call<CartView>("pos.cart.scan", {
      cart: shop.cart().id,
      text: `3*${MILK}`,
    });
    expect(scanned.lines).toMatchObject([
      { name: "Süt", quantity: 3 * ONE, total: tl(300) },
    ]);
    const done = shop.complete([cash(500)]);
    expect(done).toMatchObject({
      number: "261222-001",
      total: tl(300),
      change: tl(200),
    });
    expect(shop.onHand(milk.id)).toBe(7 * ONE);
    expect(shop.held("Kasa")).toBe(tl(300));
    const detail = shop.call<Detail>("pos.sale.detail", { sale: done.id });
    expect(detail).toMatchObject({
      voidProblem: null,
      canReturn: true,
      payments: [{ label: "Nakit", change: tl(200) }],
    });
    expect(shop.rows("pos.sale", { search: "261222-001" })).toMatchObject([
      { status: "paid", total: tl(300) },
    ]);
    const slip = shop.call<{ html: string }>("outputs.render", {
      output: "sale-slip",
      record: done.id,
    }).html;
    expect(slip).toContain("Süt");
    expect(slip).toContain("Mali değeri yoktur");
    // An unknown code is told, not refused.
    expect(
      shop.call("pos.cart.scan", { cart: shop.cart().id, text: "123" })
    ).toBeNull();
  });

  it("finds goods by a typed name, a jewel by its pieces", () => {
    const shop = openCounter();
    const milk = shop.stocked({ name: "Süt", barcode: MILK });
    const bare = shop.save("catalog.product", { name: "Sütlaç" });
    const ring = shop.save("catalog.product", {
      name: "Alyans",
      tracking: "serial",
      sale_price: 100 * ONE,
    });
    const find = (text: string) =>
      shop.call<{
        quantity: number;
        rows: { product: string; piece: { id: string } | null }[];
      }>("pos.goods.find", { text });
    expect(find("2*süt")).toMatchObject({
      quantity: 2 * ONE,
      rows: [
        { product: milk.id, piece: null, price: 100 * ONE, onHand: 10 * ONE },
        { product: bare.id, piece: null, price: null, onHand: 0 },
      ],
    });
    // Without a piece in the shop the ring itself is named, and adding it says why not.
    expect(find("alyans").rows).toMatchObject([
      { product: ring.id, piece: null },
    ]);
    for (const gross of [3, 4])
      shop.save("stock.unit", {
        product: ring.id,
        gross: gross * ONE,
        net: gross * ONE,
      });
    const { rows } = find("alyans");
    expect(rows).toMatchObject([
      { piece: { gross: 3 * ONE }, price: 100 * ONE },
      { piece: { gross: 4 * ONE }, price: 100 * ONE },
    ]);
    expect(
      shop.call<CartView>("pos.cart.add", {
        cart: shop.cart().id,
        product: ring.id,
        unit: rows[1]!.piece!.id,
      }).lines
    ).toMatchObject([{ name: "Alyans", quantity: ONE }]);
    expect(find("yok böyle")).toEqual({ quantity: ONE, rows: [] });
  });

  it("splits its payment over cash, a card and a debt with its day", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    const ayse = shop.save("party.contact", {
      name: "Ayşe Kara",
      kind: "customer",
    });
    shop.add(tea, 3);
    expect(
      shop.refusedComplete([cash(100), { method: "account", amount: tl(200) }])
    ).toMatchObject({ code: "INVALID" });
    shop.head({ customer: ayse.id });
    const sale = shop.complete([
      cash(100),
      { method: "card", amount: tl(50) },
      { method: "account", amount: tl(150), dueOn: "2027-01-05" },
    ]);
    expect(shop.debt(ayse)).toBe(tl(150));
    expect(shop.rows("pos.sale")).toMatchObject([
      { status: "credit", open_debt: tl(150), contact_name: "Ayşe Kara" },
    ]);
    const slip = shop.call<{ html: string }>("outputs.render", {
      output: "sale-slip",
      record: sale.id,
    }).html;
    expect(slip).toContain("Toplam borcunuz");
    expect(slip).toContain("150,00");

    // What comes back is taken off the debt first; the rest goes back as it was paid.
    const back = shop.giveBack(sale, [2]);
    expect(shop.debt(ayse)).toBe(0);
    expect(
      shop.call<{ html: string }>("outputs.render", {
        output: "sale-slip",
        record: back.id,
      }).html
    ).toContain("Mali değeri yoktur, bilgi amaçlıdır.");
    expect(
      shop.call<Detail>("pos.sale.detail", { sale: back.id })
    ).toMatchObject({
      returnOf: { number: sale.number },
      canReturn: false,
      voidProblem: null,
    });
    expect(shop.onHand(tea.id)).toBe(9 * ONE);
    expect(shop.rows("pos.sale", { filters: { status: ["return"] } })).toEqual([
      expect.objectContaining({ id: back.id }),
    ]);
    expect(
      shop.call<Detail>("pos.sale.detail", { sale: sale.id })
    ).toMatchObject({
      voidProblem: expect.stringContaining("iade"),
      returns: [{ id: back.id }],
    });
    expect(
      shop.refused("pos.return.create", {
        requestId: request(),
        sale: sale.id,
        reason: "",
        lines: [],
      }).code
    ).toBe("INVALID");
  });

  it("asks for a reason over the credit limit and refuses a day gone by", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    const ali = shop.save("party.contact", {
      name: "Ali",
      kind: "customer",
      credit_limit: tl(100),
    });
    shop.add(tea, 2);
    shop.head({ customer: ali.id });
    const owe = (more: object = {}) => [
      { method: "account", amount: tl(200), ...more },
    ];
    expect(shop.refusedComplete(owe()).message).toContain("limit");
    expect(
      shop.refusedComplete(owe({ dueOn: "2026-12-21" })).fields
    ).toMatchObject([{ field: "dueOn" }]);
    shop.complete(owe({ reason: "Yıllardır müşterimiz" }));
    expect(shop.debt(ali)).toBe(tl(200));
  });

  it("asks for a reason over the discount limit, the cashier's own first", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    const line = shop.add(tea).lines[0]!;
    const discount = (rate: number, reason?: string) => ({
      line: line.id,
      version: shop.cart().lines[0]!.version,
      discount: { rate, ...(reason === undefined ? {} : { reason }) },
    });
    expect(shop.call("pos.cart.updateLine", discount(1_000))).toMatchObject({
      total: tl(90),
    });
    expect(
      shop.refused("pos.cart.updateLine", discount(1_100)).message
    ).toContain("%10");
    expect(
      shop.call("pos.cart.updateLine", discount(1_100, "Kutusu ezik"))
    ).toMatchObject({ total: tl(89) });
    shop.call("pos.cart.updateLine", {
      line: line.id,
      version: shop.cart().lines[0]!.version,
      discount: null,
    });
    const { id, version } = shop.cart();
    expect(
      shop.call("pos.cart.discount", {
        cart: id,
        version,
        discount: { amount: tl(5) },
      })
    ).toMatchObject({ total: tl(95) });
  });

  it("holds a sale, goes back to it and keeps the day open until it is done", () => {
    const shop = openCounter();
    const [tea, milk] = [
      shop.stocked({ name: "Çay" }),
      shop.stocked({ name: "Süt" }),
    ];
    const first = shop.add(tea);
    const next = shop.call<CartView>("pos.cart.hold", {
      cart: first.id,
      version: first.version,
    });
    expect(next.lines).toEqual([]);
    shop.add(milk);
    const [held] = shop.call<Row[]>("pos.cart.held");
    expect(held).toMatchObject({ id: first.id });
    expect(
      shop.call<{ blockers: object[] }>("treasury.session.read").blockers
    ).toMatchObject([{ action: "held" }]);
    const resumed = shop.call<CartView>("pos.cart.resume", {
      cart: held?.id,
      version: held?.version,
    });
    expect(resumed.lines).toMatchObject([{ name: "Çay" }]);
    // The one on the register was put aside in its turn.
    expect(shop.call<Row[]>("pos.cart.held")).toHaveLength(1);
    shop.complete([cash(100)]);
    const [other] = shop.call<Row[]>("pos.cart.held");
    // An empty register is simply left.
    shop.cart();
    const back = shop.call<CartView>("pos.cart.resume", {
      cart: other?.id,
      version: other?.version,
    });
    const line = back.lines[0]!;
    expect(
      shop.call<CartView>("pos.cart.cancelLine", {
        line: line.id,
        version: line.version,
      }).lines
    ).toEqual([]);
    const { id, version } = shop.cart();
    shop.call("pos.cart.cancel", { cart: id, version });
    expect(shop.call<CartView>("pos.cart.open").lines).toEqual([]);
    expect(shop.refused("pos.cart.get", { cart: "yok" }).code).toBe(
      "NOT_FOUND"
    );
    expect(shop.refused("pos.sale.detail", { sale: shop.cart().id }).code).toBe(
      "NOT_FOUND"
    );
  });

  it("is taken back whole on its day and changes in no other way", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    const sale = shop.sale(tea, 2, [cash(200)]);
    const row = shop.rows("pos.sale")[0] as Row;
    expect(
      shop.refused("pos.sale:save", {
        id: row.id,
        version: row.version,
      }).code
    ).toBe("WRONG_STATUS");
    shop.call("pos.cart.void", {
      cart: sale.id,
      version: row.version,
      reason: "Yanlış ürün",
    });
    expect(shop.onHand(tea.id)).toBe(10 * ONE);
    expect(shop.held("Kasa")).toBe(0);
    expect(shop.rows("pos.sale")).toMatchObject([{ status: "voided" }]);
    expect(
      shop.call<{ html: string }>("outputs.render", {
        output: "sale-slip",
        record: sale.id,
      }).html
    ).toContain("İPTAL EDİLDİ");
  });

  it("exchanges goods for others and finds the sale by number or product", () => {
    const shop = openCounter();
    const [tea, milk] = [
      shop.stocked({ name: "Çay", barcode: MILK }),
      shop.stocked({ name: "Süt" }),
    ];
    const sale = shop.sale(tea, 1, [cash(100)]);
    const found = (text: string) =>
      shop.call<Row[]>("pos.return.find", { text }).map(({ id }) => id);
    expect(found(sale.number)).toEqual([sale.id]);
    expect(found(MILK)).toEqual([sale.id]);
    expect(found("bulunmaz")).toEqual([]);
    const [line] = shop.call<{ line: { id: string } }[]>("pos.return.lines", {
      sale: sale.id,
    });
    const back = {
      sale: sale.id,
      lines: [{ line: line?.line.id, quantity: ONE }],
    };
    expect(shop.call("pos.return.preview", back)).toMatchObject({
      total: tl(100),
      due: tl(100),
    });
    shop.add(milk, 2);
    shop.complete([cash(100)], { exchange: back });
    expect([shop.onHand(tea.id), shop.onHand(milk.id)]).toEqual([
      10 * ONE,
      8 * ONE,
    ]);
    expect(shop.held("Kasa")).toBe(tl(200));
  });

  it("answers the same request once", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    const { id, version } = shop.add(tea);
    const asked = {
      cart: id,
      version,
      requestId: request(),
      payments: [cash(100)],
    };
    const first = shop.call<Done>("pos.cart.complete", asked);
    expect(shop.call<Done>("pos.cart.complete", asked)).toEqual(first);
    expect(shop.onHand(tea.id)).toBe(9 * ONE);
  });
});
