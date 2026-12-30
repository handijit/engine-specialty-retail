import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

type Line = {
  name: string;
  counted: number;
  expected: number;
  difference: number;
  value: number;
};
type Diff = {
  lines: Line[];
  missing: Line[];
  totals: Record<string, number>;
  needsReason: boolean;
};
const CODE = "8690000000012";

const enter = (shop: Shop, product: Row, quantity: number, extra = {}) =>
  shop.call("stock.enter", {
    product: product.id,
    quantity: quantity * ONE,
    ...extra,
  });
const open = (shop: Shop, input: object = {}) =>
  shop.call<Row>("count.session.open", input);
const diff = (shop: Shop, session: Row) =>
  shop.call<Diff>("count.session.diff", { session: session.id });
const approve = (shop: Shop, session: Row, extra: object = {}) =>
  shop.call<Row>("count.session.approve", {
    id: session.id,
    version: session.version,
    ...extra,
  });

describe("a count", () => {
  it("reads codes and totals, leaves out what is sold meanwhile and posts the difference", () => {
    const shop = openShop();
    const milk = shop.product({
      name: "Süt",
      barcode: CODE,
      purchase_price: 40 * ONE,
    });
    const bread = shop.product({ name: "Ekmek" });
    const tea = shop.product({ name: "Çay" });
    enter(shop, milk, 10);
    enter(shop, bread, 5);
    enter(shop, tea, 3);
    const session = open(shop);
    expect(session).toMatchObject({
      no: "SY00001",
      scope_name: "Bütün ürünler",
      status: "open",
      counted: 0,
    });
    const add = (quantity: number) =>
      shop.call<{ entry: string; total: number }>("count.entry.add", {
        session: session.id,
        code: CODE,
        quantity: quantity * ONE,
      });
    add(4);
    expect(() => add(1.5)).toThrow("adetle sayılır");
    const wrong = add(7);
    expect(wrong.total).toBe(11 * ONE);
    shop.call("count.entry.remove", {
      session: session.id,
      entry: wrong.entry,
    });
    expect(
      shop.refused("count.entry.remove", { session: session.id, entry: "yok" })
        .code
    ).toBe("NOT_FOUND");
    expect(
      shop.refused("count.entry.remove", {
        session: session.id,
        entry: wrong.entry,
      }).code
    ).toBe("WRONG_STATUS");
    add(4);
    // Two leave after the count: they are no difference.
    shop.call("stock.scrap", {
      product: milk.id,
      quantity: 2 * ONE,
      reason: shop.call<Row[]>("stock.reasons", { scope: "scrap" })[0]!.id,
    });
    shop.call("count.entry.set", {
      session: session.id,
      product: bread.id,
      total: 6 * ONE,
    });
    const result = diff(shop, session);
    expect(result.lines).toMatchObject([
      {
        name: "Süt",
        counted: 8 * ONE,
        expected: 10 * ONE,
        difference: -2 * ONE,
      },
      { name: "Ekmek", counted: 6 * ONE, expected: 5 * ONE, difference: ONE },
    ]);
    expect(result.missing).toMatchObject([{ name: "Çay", expected: 3 * ONE }]);
    expect(
      shop.call<Row[]>("count.entry.last", { session: session.id })
    ).toHaveLength(4);
    expect(approve(shop, session)).toMatchObject({
      status: "approved",
      counted: 2,
    });
    expect(shop.onHand(milk.id)).toBe(6 * ONE);
    expect(shop.onHand(bread.id)).toBe(6 * ONE);
    expect(shop.onHand(tea.id)).toBe(3 * ONE);
    expect(
      shop.refused("count.entry.add", { session: session.id, code: CODE }).code
    ).toBe("WRONG_STATUS");
    const paperOf = ({ id }: Row): string =>
      shop.call<{ html: string }>("outputs.render", {
        output: "count-diff",
        record: id,
      }).html;
    expect(paperOf(session)).not.toContain("Fark yok.");
    const clean = open(shop);
    shop.call("count.entry.add", {
      session: clean.id,
      code: CODE,
      quantity: 6 * ONE,
    });
    expect(paperOf(clean)).toContain("Fark yok.");
    const closed = shop.call<Row>("count.session:get", session.id);
    expect(
      shop.refused("count.session.approve", {
        id: closed.id,
        version: closed.version,
      }).code
    ).toBe("WRONG_STATUS");
    expect(
      shop.refused("count.session.status", {
        id: closed.id,
        version: closed.version,
        status: "open",
      }).code
    ).toBe("WRONG_STATUS");
  });

  it("asks why when a difference is over the limit, and can take the rest as gone", () => {
    const shop = openShop();
    const oil = shop.product({ name: "Yağ" });
    const salt = shop.product({ name: "Tuz" });
    shop.call("stock.enter", { product: salt.id, quantity: ONE });
    const supplier = shop.supplier();
    expect(supplier.id).toBeDefined();
    enter(shop, oil, 10);
    const session = open(shop);
    expect(
      shop.refused("count.session.approve", {
        id: session.id,
        version: session.version,
      }).code
    ).toBe("INVALID");
    shop.call("core.settings.save", { key: "limit.countDifference", value: 0 });
    const reviewing = shop.call<Row>("count.session.status", {
      id: session.id,
      version: session.version,
      status: "reviewing",
    });
    expect(
      shop.refused("count.entry.add", { session: session.id, code: "x" })
        .message
    ).toContain("onay bekliyor");
    expect(
      approve(shop, reviewing, { zeroMissing: true, reason: "Fire" })
    ).toMatchObject({ status: "approved", reason: "Fire" });
    expect(shop.onHand(oil.id)).toBe(0);
    const again = open(shop);
    shop.call("count.session.status", {
      id: again.id,
      version: again.version,
      status: "cancelled",
    });
    expect(
      shop.rows("count.session", {
        filters: { status: ["cancelled"] },
        search: "sy00002",
        sort: { field: "opened_at", direction: "asc" },
      })
    ).toHaveLength(1);
    expect(shop.answer("count.session:get", "yok")).toMatchObject({
      ok: false,
    });
    expect(shop.refused("count.session:save", {}).code).toBe("INVALID");
    expect(
      shop.refused("count.session:remove", { id: again.id, version: 2 }).code
    ).toBe("WRONG_STATUS");
  });

  it("looks at one group, one shelf or some products", () => {
    const shop = openShop();
    const food = shop.group("Gıda");
    const milk = shop.product({
      name: "Süt",
      group: shop.group("Süt", food),
      barcode: CODE,
    });
    const soap = shop.product({ name: "Sabun" });
    const ids = [milk, soap, shop.product(), shop.product()].map(
      ({ id }) => id
    );
    enter(shop, milk, 4, { shelf: "A1" });
    enter(shop, milk, 3, { shelf: "B1" });
    enter(shop, soap, 2, { shelf: "A1" });
    const group = open(shop, { scope: "group", ids: [food] });
    expect(group.scope_name).toBe("Gıda");
    expect(
      shop.refused("count.entry.set", {
        session: group.id,
        product: soap.id,
        total: ONE,
      }).message
    ).toContain("kapsamında değil");
    expect(diff(shop, group).missing).toMatchObject([
      { name: "Süt", expected: 7 * ONE },
    ]);
    expect(open(shop, { scope: "list", ids }).scope_name).toBe("4 ürün");
    expect(open(shop, { scope: "list", ids: [soap.id] }).scope_name).toBe(
      "Sabun"
    );
    expect(shop.refused("count.session.open", { scope: "list" }).code).toBe(
      "INVALID"
    );
    const [shelf] = shop.read<{ id: string }>(
      "SELECT id FROM stock_location WHERE code = 'A1'"
    );
    expect(shop.call("count.shelves")).toEqual(
      expect.arrayContaining([{ id: shelf!.id, name: "A1" }])
    );
    const session = open(shop, { scope: "location", ids: [shelf!.id] });
    expect(session.scope_name).toBe("Raf A1");
    shop.call("count.entry.add", {
      session: session.id,
      code: CODE,
      quantity: 3 * ONE,
    });
    shop.call("count.entry.set", {
      session: session.id,
      product: soap.id,
      total: 3 * ONE,
    });
    expect(diff(shop, session)).toMatchObject({
      lines: [
        { name: "Sabun", difference: ONE },
        { name: "Süt", expected: 4 * ONE, difference: -ONE },
      ],
      missing: [],
    });
    approve(shop, session);
    expect(shop.onHand(milk.id)).toBe(6 * ONE);
    expect(shop.onHand(soap.id)).toBe(3 * ONE);
  });

  it("compares batches one by one when the batch is said, as a whole when it is not", () => {
    const shop = openShop();
    const milk = shop.product({ tracking: "lot", barcode: CODE });
    enter(shop, milk, 5, { lot: "A", expires_on: "2027-01-01" });
    enter(shop, milk, 5, { lot: "B", expires_on: "2027-02-01" });
    const [first] = shop.rows("stock.lot");
    const byLot = open(shop);
    shop.call("count.entry.set", {
      session: byLot.id,
      product: milk.id,
      lot: first!.id,
      total: 4 * ONE,
    });
    expect(diff(shop, byLot)).toMatchObject({
      lines: [{ lotNo: "A", difference: -ONE }],
      missing: [{ lotNo: "B" }],
    });
    const whole = open(shop);
    shop.call("count.entry.add", {
      session: whole.id,
      code: CODE,
      quantity: 11 * ONE,
    });
    expect(diff(shop, whole).lines).toMatchObject([
      { expected: 10 * ONE, difference: ONE },
    ]);
    expect(
      shop.refused("count.session.approve", {
        id: whole.id,
        version: whole.version,
      }).message
    ).toContain("lotu belli değil");
    approve(shop, byLot);
    expect(shop.onHand(milk.id)).toBe(9 * ONE);
  });

  it("counts pieces one by one and brings the file of a hand terminal in", () => {
    const shop = openShop();
    const ring = shop.product({ name: "Yüzük", tracking: "serial" });
    const milk = shop.product({ name: "Süt", barcode: CODE });
    const pieces = [1, 2, 3].map(() =>
      shop.save("stock.unit", {
        product: ring.id,
        gross: ONE,
        net: ONE,
        unit_cost: 900 * ONE,
      })
    );
    const session = open(shop, { mode: "presence" });
    const file = shop.call<{ added: number; refused: { message: string }[] }>(
      "count.entry.import",
      {
        session: session.id,
        rows: [
          { code: pieces[0]!.code },
          { code: pieces[0]!.code },
          { code: CODE },
          { code: "yok" },
          { code: ring.code },
        ],
      }
    );
    expect(file.added).toBe(1);
    expect(file.refused.map(({ message }) => message)).toEqual([
      "Yüzük: bu parça sayıldı.",
      "Süt bu sayımın kapsamında değil.",
      "Bu barkod kayıtlı değil.",
      "Yüzük tek tek sayılır: parçanın kendi kodunu okutun.",
    ]);
    expect(milk.id).toBeDefined();
    expect(
      shop.refused("count.entry.set", {
        session: session.id,
        product: ring.id,
        total: ONE,
      }).fields
    ).toMatchObject([{ field: "product" }]);
    const result = diff(shop, session);
    expect(result.lines).toMatchObject([{ difference: 0 }]);
    expect(result.missing).toMatchObject([
      { serialNo: "T000002" },
      { serialNo: "T000003" },
    ]);
    expect(
      shop.refused("count.session.approve", {
        id: session.id,
        version: session.version,
        zeroMissing: true,
      }).fields
    ).toMatchObject([{ field: "reason" }]);
    approve(shop, session, { zeroMissing: true, reason: "Bulunamadı" });
    expect(shop.onHand(ring.id)).toBe(ONE);
    // A piece found again comes back with the next count.
    const next = open(shop, { mode: "presence" });
    shop.call("count.entry.add", { session: next.id, code: pieces[1]!.code });
    approve(shop, next, { reason: "Kasada çıktı" });
    expect(shop.onHand(ring.id)).toBe(2 * ONE);
  });
});

describe("the price check", () => {
  it("says what a code is, its price and its stock", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt", barcode: CODE });
    enter(shop, milk, 4);
    expect(shop.call("count.priceCheck", { code: CODE })).toMatchObject({
      name: "Süt",
      price: 100 * ONE,
      onHand: 4 * ONE,
    });
    expect(shop.refused("count.priceCheck", { code: "yok" }).code).toBe(
      "NOT_FOUND"
    );
  });
});
