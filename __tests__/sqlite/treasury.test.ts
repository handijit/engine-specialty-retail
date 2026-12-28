import { describe, expect, it } from "vitest";

import { CASH_ACCOUNT } from "@handijitcom/engine-specialty-retail";

import { openJeweller } from "../support/jeweller";
import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";

type Day = {
  day: string;
  blockers: object[];
  items: { product: string; name: string; expected: number }[];
  tills: {
    accountId: string;
    count: string;
    summary: {
      session: { id: string };
      account: { name: string };
      expected: number;
    };
    comparisons: { label: string; expected: number }[];
    label?: string;
    sales: { label: string; amount: number }[];
  }[];
};

const readDay = (shop: Shop) => shop.call<Day>("treasury.session.read");
/** Every till counted as it should be; `more` over the lira till's count. */
const counts = (day: Day, more: object = {}) =>
  day.tills.map(({ comparisons, summary }, n) => ({
    sessionId: summary.session.id,
    counted: summary.expected,
    comparisons: comparisons.map((row) => ({ ...row, reported: row.expected })),
    ...(n === 0 ? more : {}),
  }));

describe("the day's end", () => {
  it("compares the till, the card and the register's Z, and is printed", () => {
    const shop = openCounter();
    const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
    const tea = shop.stocked({ name: "Çay" });
    shop.sale(tea, 1, [cash(100)]);
    shop.sale(
      tea,
      2,
      [
        { method: "card", amount: tl(120) },
        { method: "account", amount: tl(80) },
      ],
      { customer: ayse.id }
    );
    const day = readDay(shop);
    expect(day).toMatchObject({
      day: "2026-12-22",
      blockers: [],
      items: [],
      tills: [
        {
          count: "denominations",
          summary: { expected: tl(100) },
          comparisons: [
            { label: "Kart", expected: tl(120) },
            { label: "Yazarkasa Z raporu", expected: tl(300) },
          ],
          label: "Nakit (TL)",
          // Everything sold is there, by how it was paid.
          sales: [
            { label: "Veresiye", amount: tl(80) },
            { label: "Kart", amount: tl(120) },
            { label: "Nakit", amount: tl(100) },
          ],
        },
      ],
    });
    const short = { counted: tl(90) };
    expect(
      shop.refused("treasury.session.close", { counts: counts(day, short) })
        .code
    ).toBe("INVALID");
    const closed = shop.call<{ id: string; sessions: object[] }>(
      "treasury.session.close",
      { counts: counts(day, { ...short, note: "Para üstü yanlış verildi" }) }
    );
    expect(closed.sessions).toMatchObject([{ difference: tl(-10) }]);
    const { html } = shop.call<{ html: string }>("outputs.render", {
      output: "cash-close",
      record: closed.id,
    });
    for (const text of [
      "22.12.2026",
      "Yazarkasa Z toplamı",
      "Para üstü yanlış verildi",
      "Satış",
      "Eksik 10,00 TL",
    ])
      expect(html).toContain(text);
    // Money is never negative on the day end's paper, nor in its report.
    expect(html).not.toMatch(/[-−]\s?\d+,\d\d/);
    expect(
      shop.call<{ rows: { values: object }[] }>("dashboard.report.page", {
        id: "treasury.day-ends",
        request: { filters: {}, limit: 10, grouping: null },
      }).rows
    ).toMatchObject([{ values: { short: tl(10), over: null } }]);
    expect(shop.call("treasury.day.list", {})).toMatchObject({
      total: 1,
      rows: [
        {
          day: "2026-12-22",
          zTotal: tl(300),
          differences: [{ currency: "TRY", amount: tl(-10) }],
        },
      ],
    });
    // The next sale opens a day of its own; the finished sale of the closed one is given back.
    const row = shop
      .rows("pos.sale")
      .find(({ total }) => total === tl(100)) as Row;
    expect(shop.call("pos.sale.detail", { sale: row.id })).toMatchObject({
      voidProblem:
        "Bu kaydın kasası kapandı, iptal edilemez. Bunun yerine iade alın.",
      canReturn: true,
    });
    // Goods that come back are not on the cash register's Z: a day of returns alone has none.
    // A till closed twice a day counts what came after the first.
    shop.giveBack(shop.sale(tea, 1, [cash(100)]), [1]);
    expect(readDay(shop).tills[0]?.comparisons).toEqual([
      { label: "Yazarkasa Z raporu", expected: tl(100) },
    ]);
  });

  it("counts a till left open overnight with the evening before", () => {
    let at = Date.parse("2026-12-22T18:00:00.000Z");
    const shop = openCounter(openShop({ now: () => at }));
    const tea = shop.stocked({ name: "Çay" });
    shop.sale(tea, 1, [{ method: "card", amount: tl(100) }]);
    at += 15 * 60 * 60_000;
    shop.sale(tea, 2, [{ method: "card", amount: tl(200) }]);
    expect(readDay(shop).tills[0]?.comparisons).toEqual([
      { label: "Kart", expected: tl(300) },
      { label: "Yazarkasa Z raporu", expected: tl(300) },
    ]);
  });

  it("counts goods paid with goods brought back as an exchange", () => {
    const shop = openCounter();
    const [tea, milk] = [
      shop.stocked({ name: "Çay" }),
      shop.stocked({ name: "Süt" }),
    ];
    const sale = shop.sale(tea, 1, [cash(100)]);
    const [line] = shop.call<{ line: { id: string } }[]>("pos.return.lines", {
      sale: sale.id,
    });
    shop.add(milk, 2);
    shop.complete([cash(100)], {
      exchange: {
        sale: sale.id,
        lines: [{ line: line?.line.id, quantity: ONE }],
      },
    });
    const sales = readDay(shop).tills[0]?.sales ?? [];
    expect(sales).toHaveLength(2);
    expect(sales).toEqual(
      expect.arrayContaining([
        { label: "Nakit", amount: tl(200) },
        { label: "Değişim", amount: tl(100) },
      ])
    );
  });

  it("tells two tills of one currency apart by their own names", () => {
    const shop = openCounter();
    expect(readDay(shop).tills).toMatchObject([{ label: "Nakit (TL)" }]);
    shop.save("treasury.account", {
      name: "İkinci kasa",
      kind: "cash",
      currency: "TRY",
    });
    expect(readDay(shop).tills.map(({ label }) => label)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it("waits for the sales put aside", () => {
    const shop = openCounter();
    const { id, version } = shop.add(shop.stocked({ name: "Çay" }));
    shop.call("pos.cart.hold", { cart: id, version });
    const day = readDay(shop);
    expect(
      shop.refused("treasury.session.close", { counts: counts(day) }).message
    ).toContain("1 satış beklemede");
  });

  it("stays as it was counted: nothing writes a closed day, an undo neither", () => {
    const shop = openCounter();
    const { id } = shop.call<{ id: string }>("treasury.session.close", {
      counts: counts(readDay(shop)),
    });
    const { store } = shop.engine;
    const write = (table: "day_end") => {
      const row = store(table).get(id) as Row;
      shop.engine.context.transaction(() =>
        store(table).update(id, row.version, { z_total: 1 })
      );
    };
    expect(() => {
      write("day_end");
    }).toThrow("Bu günün kasası kapandı");
  });

  it("of a jeweller counts every currency, the coins and the scrap", () => {
    const shop = openJeweller();
    const [scrap, quarter] = [shop.gold("scrap"), shop.gold("coin")];
    shop.funds(80_000);
    for (const [product, gross, amount] of [
      [scrap, 10, 54_044],
      [quarter, 2, 20_000],
    ] as const)
      shop.call("pos.buyback", {
        requestId: product.id,
        items: [{ product: product.id, gross: gross * ONE }],
        payments: [cash(amount)],
      });
    shop.add(quarter, 1);
    shop.complete([{ method: "usd", amount: 26_000 }]);
    const day = readDay(shop);
    expect(day.tills.map(({ count }) => count)).toEqual([
      "denominations",
      "denominations",
    ]);
    expect(day.items).toMatchObject([
      { name: "Çeyrek", expected: ONE },
      { name: "Hurda 22", expected: 10 * ONE },
    ]);
    const items = [
      { product: quarter.id, counted: 2 * ONE, note: "Dün sayılmamış" },
      { product: scrap.id, counted: 9.5 * ONE },
    ];
    const close = (given: object[]) => ({ counts: counts(day), items: given });
    expect(
      shop.refused("treasury.session.close", close(items)).message
    ).toContain("Hurda 22: sayım farkının nedenini yazın.");
    expect(
      shop.refused(
        "treasury.session.close",
        close([{ product: "x", counted: 1 }])
      ).code
    ).toBe("NOT_FOUND");
    const { id } = shop.call<{ id: string }>(
      "treasury.session.close",
      close([items[0]!, { ...items[1], note: "Eritmede eksildi" }])
    );
    expect([shop.onHand(quarter.id), shop.onHand(scrap.id)]).toEqual([
      2 * ONE,
      9.5 * ONE,
    ]);
    const { html } = shop.call<{ html: string }>("outputs.render", {
      output: "cash-close",
      record: id,
    });
    expect(html).toContain("Dolar kasası");
    expect(html).toContain("Sarrafiye ve hurda sayımı");
    expect(html).toContain("Eritmede eksildi");
  });

  it("names the till that was short in its own unit when the lira was right", () => {
    const shop = openJeweller();
    for (const [name, currency] of [
      ["Has kasası", "HAS-G"],
      ["Dolar kasası", "USD"],
      ["Dolar kasası 2", "USD"],
    ])
      shop.save("treasury.account", { name, kind: "cash", currency });
    const close = (off: Readonly<Record<string, number>>) => {
      const { id } = shop.call<{ id: string }>("treasury.session.close", {
        counts: readDay(shop).tills.map(({ summary }) => ({
          sessionId: summary.session.id,
          counted: summary.expected + (off[summary.account.name] ?? 0),
          comparisons: [],
          note: "Sayımda çıktı",
        })),
        items: readDay(shop).items.map(({ expected, product }) => ({
          product,
          counted: expected,
        })),
      });
      const [last] = shop.call<{ rows: { differences: object[] }[] }>(
        "treasury.day.list",
        {}
      ).rows;
      const { html } = shop.call<{ html: string }>("outputs.render", {
        output: "cash-close",
        record: id,
      });
      return { html, differences: last?.differences };
    };
    // The money put in is over by the count; the next counts start from it.
    expect(
      close({ "Has kasası": 10_000, "Dolar kasası": 5_000 })
    ).toMatchObject({
      differences: [
        { currency: "HAS-G", amount: 10_000 },
        { currency: "USD", amount: 5_000 },
      ],
    });
    const short = close({ "Has kasası": -2_500 });
    expect(short.differences).toEqual([{ currency: "HAS-G", amount: -2_500 }]);
    expect(short.html).toContain("Eksik 2,500 g has");
    expect(short.html).toContain("Hareket yok.");
    // Lira first; a dollar till's lack is not made good by the other's surplus.
    expect(
      close({ Kasa: 100, "Dolar kasası": -500, "Dolar kasası 2": 500 })
        .differences
    ).toEqual([
      { currency: "TRY", amount: 100 },
      { currency: "USD", amount: -500 },
      { currency: "USD", amount: 500 },
    ]);
    expect(close({}).differences).toEqual([]);
  });

  it("asks for the day's rate before a foreign till is closed", () => {
    const shop = openCounter();
    shop.save("treasury.account", {
      name: "Euro kasası",
      kind: "cash",
      currency: "EUR",
    });
    expect(
      shop.refused("treasury.session.close", { counts: counts(readDay(shop)) })
        .message
    ).toContain("önce günün kurunu");
  });
});

describe("money outside a sale", () => {
  // Guard: a till of fine gold was typed and shown in lira.
  it("keeps an account's amounts in its own currency", () => {
    for (const name of ["opening_balance", "balance"] as const)
      expect(CASH_ACCOUNT.fields[name].currency).toEqual({ field: "currency" });
  });

  it("is spent, moved between accounts and taken back", () => {
    const shop = openCounter();
    shop.funds(1_000);
    const [till] = readDay(shop).tills;
    const bank = shop.save("treasury.account", {
      name: "İş Bankası",
      kind: "bank",
    });
    shop.call("treasury.transfer", {
      from: till?.accountId,
      to: bank.id,
      amount: tl(400),
    });
    expect([shop.held("Kasa"), shop.held("İş Bankası")]).toEqual([
      tl(600),
      tl(400),
    ]);
    const spent = shop.call<string>("treasury.expense", {
      account: bank.id,
      amount: tl(50),
      description: "Elektrik",
    });
    shop.call("treasury.movement.reverse", {
      movement: spent,
      reason: "Mükerrer",
    });
    expect(shop.held("İş Bankası")).toBe(tl(400));
    const tea = shop.stocked({ name: "Çay" });
    const sale = shop.sale(tea, 1, [cash(100)]);
    const { rows } = shop.call<{ rows: Row[] }>("treasury.movements", {
      account: till?.accountId,
      from: "2026-12-22",
      to: "2026-12-22",
    });
    const own = rows.find(({ kind }) => kind === "sale") as Row;
    expect(own).toMatchObject({
      amount: tl(100),
      kindLabel: "Satış",
      isTakenBack: false,
    });
    expect(sale.number).toBeDefined();
    expect(
      shop.refused("treasury.movement.reverse", {
        movement: own.id,
        reason: "x",
      }).message
    ).toContain("kendi satışından");
  });

  it("changes currency on the way at the two rates given", () => {
    const shop = openJeweller();
    const [lira] = readDay(shop).tills;
    const dollar = shop.save("treasury.account", {
      name: "Dolar çekmecesi",
      kind: "cash",
      currency: "USD",
    });
    shop.call("treasury.expense", {
      account: dollar.id,
      amount: 100_00,
      kind: "income",
      rate: 40 * 1_000_000,
      description: "Kasaya konan",
    });
    shop.call("treasury.transfer", {
      from: dollar.id,
      to: lira?.accountId,
      amount: 60_00,
      toAmount: tl(2_400),
      fromRate: 40 * 1_000_000,
      toRate: 1_000_000,
    });
    expect([shop.held("Dolar çekmecesi"), shop.held("Kasa")]).toEqual([
      40_00,
      tl(2_400),
    ]);
  });

  it("owed by the card company and the meal cards is paid out to the bank", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    shop.sale(tea, 2, [{ method: "card", amount: tl(200) }]);
    shop.sale(tea, 1, [{ method: "meal_card", amount: tl(100) }]);
    shop.sale(tea, 1, [{ method: "transfer", amount: tl(100) }]);
    const claims = shop.call<
      { account: string; name: string; balance: number; rows: Row[] }[]
    >("treasury.intermediary.statement");
    const meal = claims.find(({ name }) => name === "Yemek kartı alacağı");
    expect(meal).toMatchObject({ balance: tl(100), rows: [{}] });
    shop.call("treasury.intermediary.settle", {
      account: meal?.account,
      movements: meal?.rows.map(({ movementId }) => movementId),
      commission: tl(6),
    });
    expect(shop.held("Yemek kartı alacağı")).toBe(0);
    const banks = shop
      .rows("treasury.account")
      .filter(({ kind }) => kind === "bank");
    expect(banks).toMatchObject([{ balance: tl(194) }]);
  });
});

describe("a day's end taken back", () => {
  it("goes on from where it was, with the sales made since counted in it", () => {
    let at = Date.parse("2026-12-22T09:00:00.000Z");
    const shop = openCounter(openShop({ now: () => (at += 1_000) }));
    const tea = shop.stocked({ name: "Çay" });
    shop.sale(tea, 1, [cash(100)]);
    const { id } = shop.call<{ id: string }>("treasury.session.close", {
      counts: counts(readDay(shop), { counted: tl(90), note: "Yanlış saydım" }),
    });
    expect(shop.held("Kasa")).toBe(tl(90));
    // A sale of the day that began after it, then the count is seen to be wrong.
    const later = shop.sale(tea, 2, [cash(200)]);
    const [row] = shop.call<{ rows: Row[] }>("treasury.day.list", {}).rows;
    shop.call("treasury.day.reopen", { id, version: row?.version });
    expect(shop.held("Kasa")).toBe(tl(300));
    expect(shop.call("treasury.day.list", {})).toMatchObject({ total: 0 });
    const day = readDay(shop);
    expect(day.tills).toHaveLength(1);
    expect(day.tills[0]).toMatchObject({
      summary: { expected: tl(300) },
      comparisons: [{ label: "Yazarkasa Z raporu", expected: tl(300) }],
      sales: [{ label: "Nakit", amount: tl(300) }],
    });
    // The later sale is still of the running day: it can be cancelled.
    expect(shop.call("pos.sale.detail", { sale: later.id })).toMatchObject({
      voidProblem: null,
    });
    const again = shop.call<{ sessions: object[] }>("treasury.session.close", {
      counts: counts(day),
    });
    expect(again.sessions).toMatchObject([{ difference: 0 }]);
    expect(shop.call("treasury.day.list", {})).toMatchObject({
      total: 1,
      rows: [{ differences: [] }],
    });
    // Taken back once: the same day is not opened twice.
    expect(
      shop.refused("treasury.day.reopen", { id, version: 1 }).message
    ).toContain("zaten yeniden açılmış");
  });

  it("is the last one's alone, and brings the counted gold back", () => {
    let at = Date.parse("2026-12-22T09:00:00.000Z");
    const shop = openJeweller({ now: () => (at += 1_000) });
    shop.gold("coin", { opening_stock: 5 * ONE });
    const close = (more: object = {}) => {
      const day = readDay(shop);
      return shop.call<{ id: string }>("treasury.session.close", {
        counts: counts(day),
        items: day.items.map(({ expected, product }) => ({
          product,
          counted: expected,
          ...more,
        })),
        accept: ["gold_difference"],
      }).id;
    };
    const first = close();
    const before = readDay(shop).items;
    const second = close({ counted: ONE, note: "Fazla çıktı" });
    expect(readDay(shop).items).not.toEqual(before);
    expect(
      shop.refused("treasury.day.reopen", { id: first, version: 1 }).message
    ).toContain("Yalnız son yapılan gün sonu");
    shop.call("treasury.day.reopen", { id: second, version: 1 });
    expect(readDay(shop).items).toEqual(before);
    // The one before it is the last now.
    shop.call("treasury.day.reopen", { id: first, version: 1 });
    expect(shop.call("treasury.day.list", {})).toMatchObject({ total: 0 });
  });
});

describe("unusual money is asked about, never refused for good", () => {
  it("asks before a till goes below nothing", () => {
    const shop = openCounter();
    const input = {
      account: readDay(shop).tills[0]?.accountId,
      amount: tl(50),
      description: "Kargo",
    };
    const asked = shop.refused("treasury.expense", input);
    expect(asked.details).toMatchObject({ accept: "insufficient_balance" });
    expect(asked.message).toContain("Yine de kaydedilsin mi?");
    expect(shop.held("Kasa")).toBe(0);
    shop.call("treasury.expense", {
      ...input,
      accept: ["insufficient_balance"],
    });
    expect(shop.held("Kasa")).toBe(tl(-50));
  });

  it("asks before a return is paid out of an empty till", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    const sale = shop.sale(tea, 1, [{ method: "card", amount: tl(100) }]);
    const back = (more: object = {}) =>
      shop.giveBack(sale, [1], { payments: [cash(100)], ...more });
    expect(() => back()).toThrow("Yine de kaydedilsin mi?");
    back({ accept: ["insufficient_balance"] });
    expect(shop.held("Kasa")).toBe(tl(-100));
  });

  it("asks when more is collected than is owed", () => {
    const shop = openCounter();
    const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
    shop.sale(
      shop.stocked({ name: "Çay" }),
      1,
      [{ method: "account", amount: tl(100) }],
      { customer: ayse.id }
    );
    const input = { contact: ayse.id, amount: tl(1_000), method: "cash" };
    expect(shop.refused("billing.collect", input).details).toMatchObject({
      accept: "over_debt",
    });
    expect(shop.debt(ayse)).toBe(tl(100));
    shop.call("billing.collect", { ...input, accept: ["over_debt"] });
    expect(shop.debt(ayse)).toBe(tl(-900));
  });

  it("asks when the count is far off, and takes no day that has not come", () => {
    const shop = openCounter();
    shop.funds(5_000);
    const input = {
      counts: counts(readDay(shop), { counted: tl(500), note: "Eksik" }),
    };
    expect(shop.refused("treasury.session.close", input).details).toMatchObject(
      { accept: "large_difference" }
    );
    expect(
      shop.refused("treasury.expense", {
        account: readDay(shop).tills[0]?.accountId,
        amount: tl(5),
        date: "2027-12-22",
        description: "Kira",
      }).fields
    ).toMatchObject([{ field: "date" }]);
    shop.call("treasury.session.close", {
      ...input,
      accept: ["large_difference"],
    });
  });
});
