import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";
import type { CartView } from "../support/till";

const campaign = (shop: Shop, values: object): Row =>
  shop.save("promotions.campaign", { name: "Hafta sonu", ...values });
const clear = (shop: ReturnType<typeof openCounter>) => {
  const { id, version } = shop.cart();
  shop.call("pos.cart.cancel", { cart: id, version });
};

describe("a campaign", () => {
  it("of each kind takes its share off the register's lines", () => {
    const shop = openCounter();
    const [tea, milk] = [
      shop.stocked({ name: "Çay" }, 50),
      shop.stocked({ name: "Süt", group: shop.group("Süt ürünleri") }, 50),
    ];
    const priced = (values: object, quantity: number): number => {
      const row = campaign(shop, values);
      shop.add(tea, quantity);
      const { total } = shop.add(milk, 1);
      clear(shop);
      shop.call("promotions.campaign:remove", {
        id: row.id,
        version: row.version,
      });
      return total;
    };
    const products = [tea.id];
    expect(priced({ kind: "price", price: 80 * ONE, products }, 2)).toBe(
      tl(260)
    );
    expect(priced({ kind: "percent", percent: 1_000, products }, 2)).toBe(
      tl(280)
    );
    expect(priced({ kind: "buy_pay", buy: 3, pay: 2, products }, 3)).toBe(
      tl(300)
    );
    expect(priced({ kind: "nth", percent: 5_000, products }, 2)).toBe(tl(250));
    expect(
      priced(
        { kind: "bundle", set_price: tl(150), products: [tea.id, milk.id] },
        1
      )
    ).toBe(tl(150));
    expect(
      priced({ kind: "basket", percent: 500, min_amount: tl(300) }, 2)
    ).toBe(tl(285));
    expect(
      priced(
        {
          kind: "percent",
          percent: 1_000,
          groups: [shop.group("Süt ürünleri")],
        },
        1
      )
    ).toBe(tl(190));
  });

  it("says what it gave, and what it will not take", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    const row = campaign(shop, {
      kind: "percent",
      percent: 1_000,
      products: [tea.id],
      valid_from: "2026-12-20",
      valid_to: "2026-12-31",
      days: "12345",
    });
    shop.add(tea, 2);
    expect(shop.cart().offers).toMatchObject([
      { label: "Hafta sonu", amount: tl(20) },
    ]);
    shop.complete([cash(180)]);
    expect(shop.call("promotions.result", { campaign: row.id })).toEqual({
      sales: 1,
      quantity: 2 * ONE,
      turnover: tl(180),
      discount: tl(20),
    });
    const listed = (status: string) =>
      shop
        .rows("promotions.campaign", { filters: { status: [status] } })
        .map(({ name, summary }) => [name, summary]);
    expect(listed("active")).toEqual([["Hafta sonu", "%10"]]);
    campaign(shop, {
      name: "Yılbaşı",
      kind: "basket",
      percent: 500,
      min_amount: tl(100),
      valid_from: "2026-12-31",
    });
    campaign(shop, {
      name: "Eski",
      kind: "nth",
      percent: 500,
      valid_to: "2026-12-01",
    });
    campaign(shop, {
      name: "Kapalı",
      kind: "buy_pay",
      buy: 3,
      pay: 2,
      active: false,
    });
    expect(listed("upcoming")).toEqual([["Yılbaşı", "100,00 TL ve üstüne %5"]]);
    expect(listed("ended")).toEqual([["Eski", "İkinci üründe %5"]]);
    expect(listed("off")).toEqual([["Kapalı", "3 al 2 öde"]]);
    expect(
      shop.refused("promotions.campaign:save", {
        name: "x",
        kind: "bundle",
        set_price: 1,
        products: [tea.id],
      }).fields
    ).toMatchObject([{ field: "products" }]);
    expect(
      shop.refused("promotions.campaign:save", {
        name: "x",
        kind: "buy_pay",
        buy: 2,
        pay: 2,
      }).fields
    ).toMatchObject([{ field: "pay" }]);
  });
});

describe("a restriction", () => {
  it("closes alcohol at night, tells the age and keeps campaigns off", () => {
    let now = "2026-12-22T09:00:00.000Z";
    const shop = openCounter(openShop({ now: () => Date.parse(now) }));
    const beer = shop.stocked({ name: "Bira", alcohol: true });
    campaign(shop, { kind: "percent", percent: 1_000 });
    const cart = shop.add(beer);
    expect(cart.total).toBe(tl(100));
    expect(cart.notices.join()).toContain("18");
    // 22.30 in Türkiye.
    now = "2026-12-22T19:30:00.000Z";
    expect(shop.refusedComplete([cash(100)])).toMatchObject({
      code: "RESTRICTED",
      details: { line: cart.lines[0]?.id },
    });
    expect(
      shop.refused("pos.cart.add", { cart: cart.id, product: beer.id }).code
    ).toBe("RESTRICTED");
    expect(
      shop.call("promotions.restriction.check", { product: beer.id })
    ).toMatchObject({ reason: expect.any(String) });
  });

  it("asks for the customer and a note of what is under control", () => {
    const shop = openCounter();
    const drug = shop.stocked({ name: "Kontrollü", controlled: true });
    const ali = shop.save("party.contact", { name: "Ali", kind: "customer" });
    expect(shop.add(drug).requiredFields.toSorted()).toEqual([
      "customer",
      "note",
    ]);
    expect(shop.refusedComplete([cash(100)]).fields).toMatchObject([
      { field: "customer" },
    ]);
    shop.head({ customer: ali.id });
    expect(shop.refusedComplete([cash(100)]).fields).toMatchObject([
      { field: "note" },
    ]);
    shop.head({ note: "Reçete 123" });
    shop.complete([cash(100)]);
  });

  it("is written for a flag, a group or one product, by day and hour", () => {
    const shop = openCounter();
    const group = shop.group("Kırtasiye");
    const [pen, book] = [
      shop.stocked({ name: "Kalem", group }),
      shop.stocked({ name: "Kitap" }),
    ];
    const rule = (values: object) =>
      shop.save("promotions.restriction", {
        name: "Kural",
        kind: "blocked",
        message: "Bugün satılmaz.",
        ...values,
      });
    const allowed = (product: Row) =>
      shop.call<{ reason: string | null }>("promotions.restriction.check", {
        product: product.id,
      }).reason === null;
    const first = rule({ code: "G", scope: "group", group });
    rule({ code: "P", scope: "variant", product: book.id, days: "1" });
    expect([allowed(pen), allowed(book)]).toEqual([false, true]);
    shop.save("promotions.restriction", { active: false }, first);
    expect(allowed(pen)).toBe(true);
    // 12.00 on a Tuesday.
    const hours = rule({
      code: "S",
      kind: "time_window",
      scope: "variant",
      product: book.id,
      time_from: "11:00",
      time_to: "13:00",
    });
    expect(allowed(book)).toBe(false);
    expect(shop.call("promotions.restriction:get", hours.id)).toMatchObject({
      product: book.id,
    });
    shop.call("promotions.restriction:remove", {
      id: hours.id,
      version: hours.version,
    });
    expect(allowed(book)).toBe(true);
    expect(
      shop.rows("promotions.restriction", { search: "kural" })
    ).toHaveLength(2);
  });
});

describe("a night's rule", () => {
  it("belongs to the day it starts on", () => {
    // Saturday 01.00 in Türkiye.
    const shop = openCounter(
      openShop({ now: () => Date.parse("2026-12-25T22:00:00.000Z") })
    );
    const beer = shop.product({ name: "Bira" });
    const rule = (days: string): boolean => {
      const row = shop.save("promotions.restriction", {
        code: "GECE",
        name: "Gece",
        kind: "time_window",
        scope: "variant",
        product: beer.id,
        days,
        time_from: "22:00",
        time_to: "06:00",
        message: "Satılmaz.",
      });
      const { reason } = shop.call<{ reason: string | null }>(
        "promotions.restriction.check",
        { product: beer.id }
      );
      shop.call("promotions.restriction:remove", {
        id: row.id,
        version: row.version,
      });
      return reason === null;
    };
    expect([rule("5"), rule("6")]).toEqual([false, true]);
  });
});
