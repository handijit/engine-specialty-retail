import { describe, expect, it } from "vitest";

import { movementLabel } from "@handijitcom/engine-specialty-retail";

import { openJeweller } from "../support/jeweller";
import { ONE } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, request, tl } from "../support/till";
import type { CartView, Done } from "../support/till";

const slipOf = (
  shop: ReturnType<typeof openJeweller>,
  output: string,
  { id }: Pick<Done, "id">
): string =>
  shop.call<{ html: string }>("outputs.render", { output, record: id }).html;

describe("a jewel", () => {
  it("says its karat once on the slip, whether or not its name does", () => {
    const shop = openJeweller();
    const lineOf = (name: string): string => {
      const jewel = shop.gold("jewel", { name });
      shop.add(jewel, 1, { unit: shop.piece(jewel, 10).id });
      return slipOf(shop, "sale-slip", shop.complete([cash(58_560)]));
    };
    expect(lineOf("Bilezik")).toContain("Bilezik · 22 ayar · 10 g · has");
    expect(lineOf("Bilezik, 22 ayar")).toContain("Bilezik, 22 ayar · 10 g");
  });

  it("is priced by its gold and labour, its VAT on what is over the bullion", () => {
    const shop = openJeweller();
    const bangle = shop.gold("jewel");
    const piece = shop.piece(bangle, 10);
    // 10 g x (916 + 60) milyem x 6.000; the bullion 9,16 g x 5.950.
    const { lines, total, totals } = shop.add(bangle, 1, { unit: piece.id });
    expect(total).toBe(tl(58_560));
    expect(lines).toMatchObject([
      {
        specialVatBase: tl(3_381.67),
        detail:
          "22 ayar · 10 g · has 9,16 g · işçilik 60 milyem · has altından hesaplandı",
      },
    ]);
    expect(totals.vat).toBe(tl(676.33));
    const sale = shop.complete([cash(58_560)]);
    expect(slipOf(shop, "sale-slip", sale)).toContain("has 9,16 g");
    // The piece is gone: it cannot be sold twice.
    expect(
      shop.refused("pos.cart.add", {
        cart: shop.cart().id,
        product: bangle.id,
        unit: piece.id,
      }).code
    ).toBe("ALREADY_SOLD");
    const back = shop.giveBack(sale, [1]);
    expect(back.total).toBe(tl(58_560));
    expect(shop.add(bangle, 1, { unit: piece.id }).total).toBe(tl(58_560));
  });

  it("of 22 carats goes by the table's own line, and by the fine gold when that is empty or old", () => {
    const shop = openJeweller();
    const scrap = shop.gold("scrap");
    const worth = () => {
      const bangle = shop.gold("jewel");
      const { lines } = shop.add(bangle, 1, {
        unit: shop.piece(bangle, 10).id,
      });
      const { total } = shop.cart().lines.at(-1) as unknown as {
        total: number;
      };
      expect(lines.length).toBeGreaterThan(0);
      return total;
    };
    const taken = () =>
      shop.call<{ value: number }>("pos.goods.value", {
        product: scrap.id,
        gross: 10 * ONE,
        loss: 0,
      }).value;
    const write = (day: string, rows: object[]) =>
      shop.call("pricing.daily.save", { day, rows });
    write("2026-12-21", [
      { key: "gold.22", buy: 5_000 * ONE, sell: 5_100 * ONE },
    ]);
    // Yesterday's line is behind today's fine gold.
    expect([worth(), taken()]).toEqual([tl(58_560), tl(54_044)]);
    write("2026-12-22", [
      { key: "gold.22", buy: 5_004 * ONE, sell: 5_038 * ONE },
    ]);
    expect([worth(), taken()]).toEqual([tl(53_680), tl(50_040)]);
    // The screen says which it was; the slip never does.
    expect(
      (shop.cart().lines as readonly { detail?: string }[]).map(
        ({ detail }) => detail
      )
    ).toEqual([
      expect.stringContaining("has altından hesaplandı"),
      expect.not.stringContaining("has altından"),
    ]);
  });

  it("sold under its gold asks for the VAT base, under its least labour for a reason", () => {
    const shop = openJeweller();
    const bangle = shop.gold("jewel");
    const piece = shop.piece(bangle, 10);
    const { lines } = shop.add(bangle, 1, { unit: piece.id });
    const line = lines[0]!;
    const change = (values: object) => ({
      line: line.id,
      version: shop.cart().lines[0]!.version,
      ...values,
    });
    const cheap = { unitPrice: 50_000 * ONE };
    expect(
      shop.refused("pos.cart.updateLine", change(cheap)).message
    ).toContain("en düşük milyemin altında");
    const cart = shop.call<CartView>(
      "pos.cart.updateLine",
      change({ ...cheap, reason: "Eski müşteri" })
    );
    expect(cart.vatBaseLines).toEqual([line.id]);
    expect(shop.refusedComplete([cash(50_000)])).toMatchObject({
      code: "INVALID",
      fields: [{ field: "vatBase" }],
      details: { reason: "vatBaseMissing", line: line.id },
    });
    expect(
      shop.refusedComplete([cash(50_000)], {
        vatBases: [{ line: "yok", base: 1 }],
      }).fields
    ).toMatchObject([{ field: "vatBase" }]);
    // A refused payment keeps nothing of what was written with it.
    expect(shop.cart().vatBaseLines).toEqual([line.id]);
    const asked = {
      requestId: "01900000-0000-7000-8000-0000000000aa",
      vatBases: [{ line: line.id, base: tl(500) }],
    };
    const { id: cartId, version } = shop.cart();
    const sold = shop.complete([cash(50_000)], asked);
    expect(sold.total).toBe(tl(50_000));
    expect(shop.call("pos.sale.detail", { sale: sold.id })).toMatchObject({
      cart: { totals: { vat: tl(100) } },
    });
    // The same payment sent again is the same sale.
    expect(
      shop.complete([cash(50_000)], { ...asked, cart: cartId, version })
    ).toMatchObject({ id: sold.id });
  });

  it("shares a discount of the whole sale over its lines", () => {
    const shop = openJeweller();
    const bangle = shop.gold("jewel");
    shop.add(bangle, 1, { unit: shop.piece(bangle, 10).id });
    const { id, version } = shop.add(shop.gold("coin"), 2);
    const cart = shop.call<CartView>("pos.cart.discount", {
      cart: id,
      version,
      discount: { amount: tl(1_000), reason: "Pazarlık" },
    });
    expect(cart.total).toBe(tl(58_560 + 20_800 - 1_000));
    expect(cart.lines.every(({ total }) => total < tl(58_560))).toBe(true);
    const cleared = shop.call<CartView>("pos.cart.discount", {
      cart: id,
      version: cart.version,
      discount: null,
    });
    expect(cleared.total).toBe(tl(79_360));
  });
});

describe("a coin", () => {
  it("holds the gold it is minted of, whatever its card says", () => {
    const shop = openJeweller();
    shop.add(shop.gold("coin"), 1);
    const { lines } = shop.add(
      shop.gold("coin", { name: "Gram", price_key: "coin.gram" }),
      1
    );
    expect(lines).toMatchObject([
      { gold: { carat: "22", fineness: 916, fine: 1_607 } },
      { gold: { carat: "24", fineness: 995, fine: 995 } },
    ]);
  });
});

describe("gold as money", () => {
  it("is chosen from the cards of its own kind", () => {
    const shop = openJeweller();
    const [scrap, coin] = [shop.gold("scrap"), shop.gold("coin")];
    shop.gold("jewel");
    const ids = (gold: string[]) =>
      shop.rows("catalog.product", { filters: { gold } }).map(({ id }) => id);
    expect(ids(["scrap"])).toEqual([scrap.id]);
    expect(ids(["scrap", "coin"])).toHaveLength(2);
    expect(ids(["scrap", "coin"])).toContain(coin.id);
  });

  it("pays a sale: scrap goes to its own store, coins to the shop", () => {
    const shop = openJeweller();
    const bangle = shop.gold("jewel");
    const [scrap, quarter] = [shop.gold("scrap"), shop.gold("coin")];
    shop.add(bangle, 1, { unit: shop.piece(bangle, 10).id });
    const goods = { product: scrap.id, gross: 5 * ONE, loss: 100 };
    // 5 g less 1 %: 4,95 g x 916 = 4,534 g of fine gold at 5.900.
    expect(shop.call("pos.goods.value", goods)).toMatchObject({
      net: 49_500,
      fine: 45_340,
      value: tl(26_750.6),
      unit: "g",
    });
    const sale = shop.complete([
      { method: "scrap", amount: tl(26_750.6), goods },
      {
        method: "coin",
        amount: tl(20_000),
        goods: { product: quarter.id, gross: 2 * ONE },
      },
      cash(58_560 - 26_750.6 - 20_000),
    ]);
    expect(
      shop.read(
        `SELECT w.code AS store, b.quantity AS quantity FROM stock_balance b
          JOIN stock_warehouse w ON w.id = b.warehouse_id WHERE b.quantity > 0 ORDER BY w.code`
      )
    ).toEqual([
      { store: "HURDA", quantity: 5 * ONE },
      { store: "MAĞAZA", quantity: 2 * ONE },
    ]);
    expect(slipOf(shop, "sale-slip", sale)).toContain("Hurda 22 5 g");
    // The coins say whose sale they came in, and count by their gold in the report.
    const [moved] = shop.call<{ rows: { kind: string; document: Document }[] }>(
      "stock.item.movements",
      { product: quarter.id }
    ).rows;
    type Document = { view: string; label: string };
    expect(moved?.document).toMatchObject({ view: "sale", id: sale.id });
    expect(movementLabel(moved?.kind ?? "", moved?.document ?? null)).toBe(
      "Müşteriden alım"
    );
    expect(movementLabel("scrap", null)).toBe("Fire");
    // Two quarters: 3,508 g x 916.
    expect(
      shop
        .call<{ rows: { values: { name: string; fine: number } }[] }>(
          "dashboard.report.page",
          {
            id: "idcheck.scrap",
            request: {
              filters: { period: { from: "2026-12-01", to: "2026-12-31" } },
              limit: 10,
            },
          }
        )
        .rows.find(({ values }) => values.name === "Çeyrek")?.values.fine
    ).toBe(32_133);
    expect(movementLabel("yeni", null)).toBe("yeni");
    const [row] = shop.rows("pos.sale");
    shop.call("pos.cart.void", {
      cart: sale.id,
      version: row?.version,
      reason: "Vazgeçti",
    });
    expect([shop.onHand(scrap.id), shop.onHand(quarter.id)]).toEqual([0, 0]);
  });

  it("is not taken for more than it weighs without a reason, nor unweighed", () => {
    const shop = openJeweller();
    const scrap = shop.gold("scrap");
    shop.add(shop.gold("coin"), 1);
    const goods = { product: scrap.id, gross: ONE };
    const paid = (extra: object) => [
      { method: "scrap", amount: tl(10_400), ...extra },
    ];
    expect(shop.refusedComplete(paid({ goods })).message).toContain(
      "tartılan değerinden fazlası"
    );
    expect(shop.refusedComplete(paid({ reason: "Bilinen usta" })).code).toBe(
      "INVALID"
    );
    shop.complete(paid({ goods, reason: "Bilinen usta" }));
    expect(shop.onHand(scrap.id)).toBe(ONE);
  });

  it("is bought over the counter: weighed, paid, in stock and signed for", () => {
    const shop = openJeweller();
    const scrap = shop.gold("scrap");
    const ali = shop.save("party.contact", {
      name: "Ali Er",
      kind: "customer",
    });
    shop.funds(60_000);
    const asked = {
      requestId: request(),
      contact: ali.id,
      items: [{ product: scrap.id, gross: 10 * ONE }],
      payments: [cash(54_044)],
    };
    const bought = shop.call<Done>("pos.buyback", asked);
    expect(shop.call<Done>("pos.buyback", asked).id).toBe(bought.id);
    expect(shop.onHand(scrap.id)).toBe(10 * ONE);
    expect(shop.held("Kasa")).toBe(tl(60_000 - 54_044));
    expect(slipOf(shop, "buyback-slip", bought)).toContain("Satan: Ali Er");
    expect(slipOf(shop, "buyback-slip", bought)).toMatch(
      />Hurda alım fişi<\/div>/
    );
    // What was sold to a person is not what they sold to us.
    expect(slipOf(shop, "buyback-slip", bought)).not.toMatch(
      /Önceki borcunuz|KDV/
    );
    expect(slipOf(shop, "buyback-slip", bought)).toContain(
      "Mali değeri yoktur, bilgi amaçlıdır."
    );
    expect(slipOf(shop, "buyback-slip", bought)).toContain(
      "gider pusulası yerine geçmez"
    );

    // A sale has no such paper, by the number of its slip or by any other.
    expect(
      shop.refused("outputs.render", {
        output: "buyback-slip",
        record: shop.sale(shop.gold("coin"), 1, [cash(10_400)]).id,
      }).code
    ).toBe("WRONG_STATUS");

    // Taken off what the person owes instead of paid.
    shop.add(shop.gold("coin"), 1);
    shop.head({ customer: ali.id });
    shop.complete([{ method: "account", amount: tl(10_400) }]);
    shop.call("pos.buyback", {
      ...asked,
      requestId: request(),
      items: [{ product: scrap.id, gross: ONE, amount: tl(5_000) }],
      payments: [{ method: "account", amount: tl(5_000) }],
    });
    expect(shop.debt(ali)).toBe(tl(5_400));
    const [last] = shop.rows("pos.sale", { filters: { status: ["purchase"] } });
    shop.call("pos.cart.void", {
      cart: last?.id,
      version: last?.version,
      reason: "Vazgeçti",
    });
    expect(shop.debt(ali)).toBe(tl(10_400));
    // The slip says what the scale said, to its last digit.
    const fine = shop.call<Done>("pos.buyback", {
      ...asked,
      requestId: request(),
      items: [{ product: scrap.id, gross: 12_345, amount: tl(5_000) }],
      payments: [cash(5_000)],
    });
    expect(slipOf(shop, "buyback-slip", fine)).toContain("1,2345");
  });

  it("keeps the identity of a large one", () => {
    const shop = openJeweller();
    const scrap = shop.gold("scrap");
    shop.funds(60_000);
    const [rule] = shop.rows("idcheck.rule");
    shop.save("idcheck.rule", { threshold: tl(50_000) }, rule as Row);
    expect(
      shop.call("idcheck.required", {
        operation: "purchase",
        amount: tl(54_044),
      })
    ).toMatchObject({ required: true, image: true });
    const asked = (identity?: object) => ({
      requestId: request(),
      items: [{ product: scrap.id, gross: 10 * ONE }],
      payments: [cash(54_044)],
      identity,
    });
    expect(shop.refused("pos.buyback", asked()).fields).toMatchObject([
      { field: "identity" },
    ]);
    const person = { fullName: "Ali Er" };
    expect(shop.refused("pos.buyback", asked(person)).fields).toMatchObject([
      { field: "identity.nationalId" },
    ]);
    const known = { ...person, nationalId: "10000000146" };
    expect(shop.refused("pos.buyback", asked(known)).fields).toMatchObject([
      { field: "identity.attachment" },
    ]);
    const own = shop.rows("idcheck.rule")[0] as Row;
    shop.save("idcheck.rule", { image: false }, own);
    const bought = shop.call<Done>("pos.buyback", asked(known));
    expect(shop.call("pos.sale.detail", { sale: bought.id })).toMatchObject({
      identity: { fullName: "Ali Er" },
    });
    expect(slipOf(shop, "buyback-slip", bought)).toContain("10000000146");
  });

  it("takes money of another currency at the day's rate", () => {
    const shop = openJeweller();
    shop.add(shop.gold("coin", { name: "Gram", price_key: "coin.gram" }), 1);
    // 100 dolar x 40 = 4.000 lira.
    shop.complete([{ method: "usd", amount: 10_000 }, cash(2_100)]);
    expect(shop.held("Dolar kasası")).toBe(10_000);
    expect(shop.held("Kasa")).toBe(tl(2_100));
    shop.add(shop.gold("coin", { name: "Gram 2", price_key: "coin.gram" }), 1);
    expect(
      shop.refusedComplete([{ method: "eur", amount: 100 }])
    ).toMatchObject({ details: { reason: "rateMissing" } });
  });
});

describe("what the shop owes its maker", () => {
  const owing = () => {
    const shop = openJeweller();
    const maker = shop.save("party.contact", {
      name: "Usta Atölye",
      kind: "supplier",
    });
    const scrap = shop.gold("scrap");
    const [rule] = shop.rows("idcheck.rule");
    shop.save("idcheck.rule", { threshold: tl(500_000) }, rule as Row);
    shop.funds(200_000);
    shop.call("pos.buyback", {
      requestId: request(),
      items: [{ product: scrap.id, gross: 20 * ONE }],
      payments: [cash(108_088)],
    });
    shop.call("party.movement.post", {
      contact: maker.id,
      kind: "gold_debt",
      amount: 18_320,
    });
    const owed = () =>
      shop
        .call<{ balance: number; currency: string }[]>("party.account.state", {
          contact: maker.id,
        })
        .find(({ currency }) => currency === "HAS-G")?.balance;
    return { shop, maker, scrap, owed };
  };

  it("is paid with scrap by its fine gold, and both come back together", () => {
    const { maker, owed, scrap, shop } = owing();
    const given = { contact: maker.id, product: scrap.id, gross: 10 * ONE };
    const paid = shop.call<{ movement: string; fine: number }>(
      "billing.pay.scrap",
      given
    );
    expect(paid.fine).toBe(91_600);
    expect(owed()).toBe(-9_160);
    expect(shop.onHand(scrap.id)).toBe(10 * ONE);

    const { rows } = shop.call<{ rows: Row[] }>("party.account.statement", {
      contact: maker.id,
      currency: "HAS-G",
    });
    expect(rows.at(-1)).toMatchObject({
      id: paid.movement,
      document: "scrap",
      label: "Hurda teslimi",
    });
    shop.call("party.movement.reverse", {
      movement: paid.movement,
      reason: "Vazgeçildi",
    });
    expect([owed(), shop.onHand(scrap.id)]).toEqual([-18_320, 20 * ONE]);
    expect(
      shop.refused("billing.pay.scrap", {
        ...given,
        product: shop.gold("coin").id,
      }).fields
    ).toMatchObject([{ field: "product", message: "Hurda ürününü seçin." }]);
  });

  it("is paid in lira and in the maker's own currency at the day's rate", () => {
    const { maker, shop } = owing();
    shop.call("party.movement.post", {
      contact: maker.id,
      kind: "labour",
      currency: "TRY",
      amount: tl(500),
      note: "İşçilik",
    });
    const before = shop.held("Kasa");
    const paid = shop.call<{ id: string; number: string }>("billing.pay", {
      contact: maker.id,
      amount: tl(300),
      method: "cash",
      note: "Ara ödeme",
    });
    expect(paid.number).toBeTruthy();
    expect(shop.debt(maker)).toBe(tl(-200));
    expect(shop.held("Kasa")).toBe(before - tl(300));
    const slip = slipOf(shop, "receipt", paid);
    expect(slip).toContain(`Ödeme makbuzu ${paid.number}`);
    expect(slip).toContain("Usta Atölye");
    expect(
      shop.refused("billing.pay", {
        contact: maker.id,
        amount: 100,
        method: "eur",
      }).details
    ).toEqual({ reason: "rateMissing" });
    shop.call("billing.collect.reverse", {
      movement: paid.id,
      reason: "Mükerrer",
    });
    expect(shop.debt(maker)).toBe(tl(-500));
    shop.call("billing.pay", {
      contact: maker.id,
      amount: tl(100),
      method: "cash",
    });
    expect(shop.debt(maker)).toBe(tl(-400));
  });
});

describe("Has stok", () => {
  it("weighs the jewels, the coins and the scrap in the shop", () => {
    const shop = openJeweller();
    shop.piece(shop.gold("jewel"), 10);
    for (const [name, price_key, count] of [
      ["Çeyrek", "coin.quarter", 4],
      ["Gram", "coin.gram", 2],
    ] as const)
      shop.gold("coin", { name, price_key, opening_stock: count * ONE });
    shop.gold("scrap", { opening_stock: 5 * ONE });
    const { rows } = shop.call<{ rows: { values: Row }[] }>(
      "dashboard.report.page",
      {
        id: "idcheck.gold-stock",
        request: {
          filters: {},
          limit: 10,
          grouping: null,
        },
      }
    );
    expect(
      rows.map(({ values }) => [
        values.name,
        values.carat,
        values.pieces,
        values.gross,
        values.fine,
      ])
    ).toEqual([
      ["Bilezik", "22 ayar", 1, 10 * ONE, 91_600],
      ["Çeyrek", "22 ayar", 4, 70_160, 64_267],
      ["Hurda 22", "22 ayar", 0, 5 * ONE, 45_800],
      ["Gram", "24 ayar", 2, 2 * ONE, 19_900],
    ]);
  });
});
