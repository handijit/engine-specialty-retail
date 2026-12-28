// What a user who mistyped puts right: a part of a piece, an approved count, a wrong stock entry,
// a held sale, a sale that is not cancelled any more.
import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { cash, openCounter, request, tl } from "../support/till";
import type { CartView } from "../support/till";

const CODE = "8690000000012";
const PIECES = "Yağ adetle satılır, tam sayı yazın.";
const losses = (shop: Shop): number =>
  shop.read<{ n: number }>(
    "SELECT COUNT(*) AS n FROM stock_movement WHERE kind IN ('scrap', 'count_shortage')"
  )[0]?.n ?? 0;
const kilo = (shop: Shop): string =>
  (
    shop.read<{ id: string }>(
      "SELECT id FROM product_unit WHERE decimals > 0 AND symbol = 'kg'"
    )[0] as { id: string }
  ).id;

describe("goods sold by the piece", () => {
  it("are not sold, changed or counted in part; weighed goods are", () => {
    const shop = openCounter();
    const oil = shop.stocked({ name: "Yağ" });
    expect(
      shop.refused("pos.cart.add", {
        cart: shop.cart().id,
        product: oil.id,
        quantity: 3.5 * ONE,
      })
    ).toMatchObject({ message: PIECES });
    const [line] = shop.add(oil, 3).lines;
    expect(
      shop.refused("pos.cart.updateLine", {
        line: line?.id,
        version: line?.version,
        quantity: 3.5 * ONE,
      })
    ).toMatchObject({
      message: PIECES,
      fields: [{ field: "quantity", message: PIECES }],
    });
    expect(shop.cart().lines).toMatchObject([{ quantity: 3 * ONE }]);
    const session = shop.call<Row>("count.session.open", {});
    expect(
      shop.refused("count.entry.set", {
        session: session.id,
        product: oil.id,
        total: 2.5 * ONE,
      }).message
    ).toBe(PIECES);
    const cheese = shop.stocked({ name: "Peynir", unit: "kg" });
    expect(kilo(shop)).toBeTruthy();
    expect(shop.add(cheese, 0.35).lines).toHaveLength(2);
  });

  it("come back whole, also from a sale an older version made in part", () => {
    const shop = openCounter();
    const oil = shop.stocked({ name: "Yağ" });
    const done = shop.sale(oil, 3, [cash(300)]);
    const [line] = shop.call<{ cart: CartView }>("pos.sale.detail", {
      sale: done.id,
    }).cart.lines;
    expect(
      shop.refused("pos.return.create", {
        requestId: request(),
        sale: done.id,
        lines: [{ line: line?.id, quantity: 1.5 * ONE }],
      }).message
    ).toBe(PIECES);
    shop.engine.data.db
      .prepare("UPDATE pos_cart_line SET quantity = 35000 WHERE id = ?")
      .run(line?.id as string);
    expect(shop.giveBack(done, [3.5]).total).toBeGreaterThan(0);
  });
});

describe("an approved count", () => {
  it("says what the uncounted are worth, and is taken back whole", () => {
    let now = Date.parse("2026-12-22T09:00:00Z");
    const shop = openCounter(openShop({ now: () => (now += 1) }));
    const milk = shop.stocked({ name: "Süt", barcode: CODE }, 10);
    const tea = shop.stocked({ name: "Çay" }, 100);
    const session = shop.call<Row>("count.session.open", {});
    shop.call("count.entry.add", {
      session: session.id,
      code: CODE,
      quantity: 8 * ONE,
    });
    const diff = shop.call<{
      totals: Record<string, number>;
      needsReason: boolean;
      needsReasonForMissing: boolean;
    }>("count.session.diff", { session: session.id });
    expect(diff.totals.missing).toBeLessThan(diff.totals.shortage as number);
    expect(diff).toMatchObject({
      needsReason: false,
      needsReasonForMissing: true,
    });
    const paper = (): string =>
      shop.call<{ html: string }>("outputs.render", {
        output: "count-diff",
        record: session.id,
      }).html;
    const approve = (of: Row, extra: object = {}): Row =>
      shop.call<Row>("count.session.approve", {
        id: of.id,
        version: of.version,
        ...extra,
      });
    const approved = approve(session, { zeroMissing: true, reason: "asd" });
    expect(shop.onHand(tea.id)).toBe(0);
    expect(paper()).toContain("Çay");

    const reopened = shop.call<Row>("count.session.reopen", {
      id: approved.id,
      version: approved.version,
    });
    expect(reopened).toMatchObject({ status: "reviewing", approved_at: null });
    expect(shop.onHand(tea.id)).toBe(100 * ONE);
    expect(shop.onHand(milk.id)).toBe(10 * ONE);
    // Given again without the uncounted: its paper says this approval, not the first.
    const second = approve(reopened);
    expect(shop.onHand(tea.id)).toBe(100 * ONE);
    expect(shop.onHand(milk.id)).toBe(8 * ONE);
    expect(paper()).toContain("Süt");
    expect(paper()).not.toContain("Çay");
    expect(
      shop.call<{ lines: unknown[] }>("count.session.diff", {
        session: session.id,
      }).lines
    ).toHaveLength(1);

    // Only the last one goes back: a later count was made on what this one left.
    const later = shop.call<Row>("count.session.open", {});
    shop.call("count.entry.add", { session: later.id, code: CODE });
    approve(later);
    expect(
      shop.refused("count.session.reopen", {
        id: second.id,
        version: second.version,
      }).message
    ).toContain("SY00002");
    expect(
      shop.refused("count.session.reopen", {
        id: later.id,
        version: 99,
      }).code
    ).toBe("VERSION_CONFLICT");
  });
});

describe("a wrong stock entry", () => {
  it("is written over with what is really there, and is no loss", () => {
    const shop = openCounter();
    const rice = shop.stocked({ name: "Pirinç" }, 100);
    const correct = (total: number, more: object = {}) =>
      shop.call<{ source: string | null }>("stock.correct", {
        product: rice.id,
        total: total * ONE,
        ...more,
      });
    const { source } = correct(10);
    expect(shop.onHand(rice.id)).toBe(10 * ONE);
    expect(losses(shop)).toBe(0);
    expect(correct(10).source).toBeNull();
    shop.call("stock.movement.reverse", { source });
    expect(shop.onHand(rice.id)).toBe(100 * ONE);
    correct(112);
    expect(shop.onHand(rice.id)).toBe(112 * ONE);
    expect(
      shop.refused("stock.correct", { product: rice.id, total: 2.5 * ONE })
        .message
    ).toContain("tam sayı");
  });

  it("asks which batch, and leaves pieces to their own page", () => {
    const shop = openCounter();
    const yoghurt = shop.product({
      name: "Yoğurt",
      tracking: "lot",
      expiry_kind: "use_by",
    });
    for (const lot of ["A", "B"])
      shop.call("stock.enter", {
        product: yoghurt.id,
        quantity: 5 * ONE,
        lot,
        expires_on: "2027-06-01",
      });
    expect(
      shop.refused("stock.correct", { product: yoghurt.id, total: ONE }).message
    ).toBe("Lotu seçin.");
    const [first] = shop.rows("stock.lot", {
      filters: { product: [yoghurt.id] },
    }) as [Row];
    shop.call("stock.correct", {
      product: yoghurt.id,
      lot: first.id,
      total: 2 * ONE,
    });
    expect(shop.onHand(yoghurt.id)).toBe(7 * ONE);
    const ring = shop.product({ name: "Yüzük", tracking: "serial" });
    expect(
      shop.refused("stock.correct", { product: ring.id, total: 0 }).message
    ).toContain("parçalarından");
  });
});

describe("a finished sale", () => {
  it("is cancelled without a word, and says why when it is too late", () => {
    const shop = openCounter();
    const milk = shop.stocked({ name: "Süt" });
    const problem = (sale: string): string | null =>
      shop.call<{ voidProblem: string | null }>("pos.sale.detail", { sale })
        .voidProblem;
    const versionOf = (sale: string): number =>
      shop.call<{ cart: { version: number } }>("pos.sale.detail", { sale }).cart
        .version;
    const first = shop.sale(milk, 1, [cash(100)]);
    expect(problem(first.id)).toBeNull();
    shop.call("pos.cart.void", {
      cart: first.id,
      version: versionOf(first.id),
    });
    expect(shop.call("pos.sale.detail", { sale: first.id })).toMatchObject({
      cart: { voidReason: "" },
      sale: { status: "voided" },
    });
    expect(shop.held("Kasa")).toBe(0);
    const second = shop.sale(milk, 2, [cash(200)]);
    const back = shop.giveBack(second, [1]);
    expect(problem(second.id)).toBe(
      "Bu satıştan iade alındı, bütünü iptal edilemez. Bunun yerine iade alın."
    );
    expect(problem(back.id)).toBeNull();
  });
});

describe("money handed back from a till that holds less", () => {
  const emptied = () => {
    const shop = openCounter();
    const milk = shop.stocked({ name: "Süt" });
    const person = shop.save("party.contact", {
      name: "Ayşe Yılmaz",
      kind: "customer",
    });
    const sale = shop.sale(milk, 1, [cash(100)], { customer: person.id });
    const [till] = shop.call<{ tills: { accountId: string }[] }>(
      "treasury.session.read"
    ).tills;
    shop.call("treasury.expense", {
      account: till?.accountId,
      amount: tl(70),
      description: "Kargo",
    });
    const { cart } = shop.call<{ cart: { version: number } }>(
      "pos.sale.detail",
      { sale: sale.id }
    );
    const input = { cart: sale.id, version: cart.version };
    return { ...shop, input, person };
  };

  it("is asked about before a sale is cancelled, and written on a yes", () => {
    const { call, held, input, refused } = emptied();
    const asked = refused("pos.cart.void", input);
    expect(asked.details).toMatchObject({ accept: "insufficient_balance" });
    expect(asked.message).toContain("30,00");
    expect(asked.message).toContain("Yine de kaydedilsin mi?");
    // Nothing of it was written.
    expect(held("Kasa")).toBe(tl(30));
    expect(call("pos.sale.detail", { sale: input.cart })).toMatchObject({
      sale: { status: "completed" },
    });
    call("pos.cart.void", { ...input, accept: ["insufficient_balance"] });
    expect(held("Kasa")).toBe(tl(-70));
  });

  it("is not asked about when the customer leaves the money", () => {
    const { call, debt, held, input, person } = emptied();
    call("pos.cart.void", { ...input, keepMoney: true });
    expect(held("Kasa")).toBe(tl(30));
    expect(debt(person)).toBe(tl(-100));
  });
});

it("takes a wrong collection back without a reason", () => {
  const shop = openCounter();
  const milk = shop.stocked({ name: "Süt" });
  const person = shop.save("party.contact", {
    name: "Ayşe Yılmaz",
    kind: "customer",
  });
  shop.sale(milk, 2, [{ method: "account", amount: tl(200) }], {
    customer: person.id,
  });
  const { id } = shop.call<{ id: string }>("billing.collect", {
    contact: person.id,
    amount: tl(150),
    method: "cash",
  });
  expect(shop.debt(person)).toBe(tl(50));
  shop.call("billing.collect.reverse", { movement: id });
  expect(shop.debt(person)).toBe(tl(200));
  expect(shop.held("Kasa")).toBe(0);
});
