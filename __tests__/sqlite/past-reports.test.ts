// A report opened on a past day says what was so that day, whatever was written since.
import { REPORTS } from "@handijitcom/engine-specialty-retail";
import { expect, it } from "vitest";

import { openJeweller } from "../support/jeweller";
import { changedSince, reportsOn, SHOWS_NOW } from "../support/past";
import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { cash, openCounter, request, tl } from "../support/till";

const FIRST = "2026-12-01";
const LATER = "2026-12-22";
/** A clock that stands on `FIRST` until it is moved. */
const clock = () => {
  let day = FIRST;
  return {
    now: () => Date.parse(`${day}T09:00:00.000Z`),
    moveTo: (to: string): void => {
      day = to;
    },
  };
};

/** What a customer's statement up to a day comes to. */
const stood = (shop: Pick<Shop, "call">, contact: Row, to: string): number =>
  shop
    .call<{ rows: { debit: number; credit: number }[] }>(
      "party.account.statement",
      { contact: contact.id, to }
    )
    .rows.reduce((sum, { credit, debit }) => sum + debit - credit, 0);

it("the debtors are today's, and a past day's statement stays as it was", () => {
  const { moveTo, now } = clock();
  const shop = openCounter(openShop({ now }));
  const [ayse, ali] = ["Ayşe", "Ali"].map((name) =>
    shop.save("party.contact", { name, kind: "customer" })
  ) as [Row, Row];
  const tea = shop.stocked({ name: "Çay" });
  const owe = (contact: Row, amount: number) =>
    shop.sale(tea, 1, [{ method: "account", amount: tl(amount) }], {
      customer: contact.id,
    });
  const debtors = () =>
    shop
      .call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        {
          id: "party.debtors",
          request: { filters: {}, limit: 50, grouping: null },
        }
      )
      .rows.map(({ values: { age, amount, days, name } }) => ({
        age,
        amount,
        days,
        name,
      }));
  owe(ayse, 100);
  expect(debtors()).toEqual([
    { name: "Ayşe", amount: tl(100), days: 0, age: "0–30 gün" },
  ]);

  moveTo(LATER);
  shop.call("billing.collect", {
    contact: ayse.id,
    amount: tl(70),
    method: "cash",
  });
  owe(ali, 100);
  expect(stood(shop, ayse, FIRST)).toBe(tl(100));
  expect(debtors()).toEqual([
    { name: "Ayşe", amount: tl(30), days: 21, age: "0–30 gün" },
    { name: "Ali", amount: tl(100), days: 0, age: "0–30 gün" },
  ]);
});

it("a return takes off its own day's debt: the rest is as old as the sale", () => {
  const { moveTo, now } = clock();
  const shop = openCounter(openShop({ now }));
  const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
  const sale = shop.sale(
    shop.stocked({ name: "Çay" }),
    3,
    [{ method: "account", amount: tl(300) }],
    { customer: ayse.id }
  );
  const owed = () =>
    shop
      .call<{ rows: { values: { amount: number; days: number } }[] }>(
        "dashboard.report.page",
        {
          id: "party.debtors",
          request: { filters: {}, limit: 50, grouping: null },
        }
      )
      .rows.map(({ values: { amount, days } }) => [amount, days]);
  moveTo(LATER);
  const back = shop.giveBack(sale, [1]);
  expect(stood(shop, ayse, FIRST)).toBe(tl(300));
  expect(owed()).toEqual([[tl(200), 21]]);
  const { rows } = shop.call<{ rows: { label: string }[] }>(
    "party.account.statement",
    { contact: ayse.id }
  );
  expect(rows.map(({ label }) => label)).toEqual([
    `Satış ${sale.number}`,
    `İade ${back.number}`,
  ]);
  // The return is taken back the same day: all of it is owed again.
  const { cart } = shop.call<{ cart: { id: string; version: number } }>(
    "pos.sale.detail",
    { sale: back.id }
  );
  shop.call("pos.cart.void", {
    cart: cart.id,
    version: cart.version,
    reason: "Yanlış",
  });
  expect(owed()).toEqual([[tl(300), 21]]);
  expect(shop.debt(ayse)).toBe(tl(300));
  // It comes back again; what is taken off is never more than what is still owed.
  shop.giveBack(sale, [1]);
  expect(owed()).toEqual([[tl(200), 21]]);
  shop.call("billing.collect", {
    contact: ayse.id,
    amount: tl(150),
    method: "cash",
  });
  shop.giveBack(sale, [1]);
  expect(owed()).toEqual([]);
  expect(shop.debt(ayse)).toBe(0);
  expect(stood(shop, ayse, FIRST)).toBe(tl(300));
});

it("what is undone on a later day stays on its own day and is taken off on that one", () => {
  const NEXT = "2026-12-02";
  const { moveTo, now } = clock();
  const shop = openCounter(openShop({ now }));
  const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
  const tea = shop.stocked({ name: "Çay", sale_price: 100 * ONE });
  const [broken] = shop.call<{ id: string }[]>("stock.reasons", {
    scope: "scrap",
  });
  /** A sale with a discount given by hand, more than half of it on account. */
  const sell = () => {
    const { id, version } = shop.add(tea, 2);
    shop.call("pos.cart.discount", {
      cart: id,
      version,
      discount: { amount: tl(20), reason: "Eski müşteri" },
    });
    shop.head({ customer: ayse.id });
    return shop.complete([
      cash(50),
      { method: "card", amount: tl(30) },
      { method: "account", amount: tl(100) },
    ]);
  };
  const cancel = (sale: string): void => {
    const { cart } = shop.call<{ cart: { id: string; version: number } }>(
      "pos.sale.detail",
      { sale }
    );
    shop.call("pos.cart.void", {
      cart: cart.id,
      version: cart.version,
      reason: "Yanlış",
    });
  };
  const receiving = shop.call<Row>("purchase.receiving.start", {
    source: "manual",
    supplier: shop.supplier().id,
    number: "F1",
  });
  shop.call("purchase.receiving.line", {
    id: receiving.id,
    product: tea.id,
    quantity: 3 * ONE,
    unitPrice: 50 * ONE,
  });
  shop.call("purchase.receiving.scan", {
    id: receiving.id,
    product: tea.id,
    quantity: 3 * ONE,
  });
  const version = () =>
    shop.call<Row>("purchase.receiving:get", receiving.id).version;
  shop.call("purchase.receiving.post", {
    id: receiving.id,
    version: version(),
  });
  const { source } = shop.call<{ source: string }>("stock.scrap", {
    product: tea.id,
    quantity: ONE,
    reason: broken?.id,
  });
  // Voided the same day: in no report but the cashier's count.
  cancel(sell().id);
  const sold = sell();
  const collect = (method: string) =>
    shop.call<{ id: string }>("billing.collect", {
      contact: ayse.id,
      amount: tl(40),
      method,
    }).id;
  const undo = (movement: string): void => {
    shop.call("billing.collect.reverse", { movement, reason: "Yanlış kişi" });
  };
  undo(collect("card"));
  const collected = [collect("card"), collect("cash")];
  const before = reportsOn(shop, FIRST);
  for (const id of ["pos.discounts", "stock.losses", "purchase.products"])
    expect(before[id], id).not.toBe("");

  moveTo(NEXT);
  const rows = (id: string, from: string, to: string) =>
    shop
      .call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        {
          id,
          request: {
            filters: Object.fromEntries(
              (REPORTS.find((report) => report.id === id)?.filters ?? [])
                .filter(({ type }) => type === "dateRange")
                .map(({ key }) => [key, { from, to }])
            ),
            limit: 50,
            grouping: null,
          },
        }
      )
      .rows.map(({ values }) => values);
  const stoodThen = stood(shop, ayse, FIRST);
  expect(stoodThen).toBe(tl(20));
  collected.forEach(undo);
  cancel(sold.id);
  shop.call("stock.movement.reverse", { source });
  shop.call("purchase.receiving.cancel", {
    id: receiving.id,
    version: version(),
    reason: "Yanlış fatura",
  });
  expect(changedSince(shop, FIRST, before)).toEqual([]);
  expect(stood(shop, ayse, FIRST)).toBe(stoodThen);

  const total = (id: string, key: string, from: string, to: string): number =>
    rows(id, from, to).reduce((sum, row) => sum + Number(row[key]), 0);
  // The sales' reports and the payments' agree on each of the days and over both.
  for (const [from, to, amount] of [
    [FIRST, FIRST, tl(180)],
    [NEXT, NEXT, tl(-180)],
    [FIRST, NEXT, 0],
  ] as const) {
    expect(total("pos.turnover", "net", from, to)).toBe(amount);
    expect(total("pos.products", "gross", from, to)).toBe(amount);
    expect(total("treasury.cashiers", "sold", from, to)).toBe(amount);
    expect(total("treasury.payments", "net", from, to)).toBe(amount);
  }
  // What the goods cost comes back with them, at the price they left at.
  expect(total("pos.products", "cost", FIRST, FIRST)).toBeGreaterThan(0);
  expect(total("pos.products", "cost", FIRST, NEXT)).toBe(0);
  expect(total("pos.discounts", "amount", NEXT, NEXT)).toBe(tl(-20));
  expect(total("treasury.cashiers", "sales", FIRST, FIRST)).toBe(1);
  expect(total("treasury.cashiers", "voided", FIRST, FIRST)).toBe(1);
  expect(total("treasury.cashiers", "voided", NEXT, NEXT)).toBe(1);
  // The card's: 30 of the sale and 40 collected, back on the day they were undone.
  for (const [day, came, went] of [
    [FIRST, tl(70), 0],
    [NEXT, 0, tl(70)],
  ] as const)
    expect([
      total("treasury.claims", "came", day, day),
      total("treasury.claims", "went", day, day),
    ]).toEqual([came, went]);
  expect(total("stock.losses", "value", FIRST, NEXT)).toBe(0);
  expect(total("purchase.suppliers", "net", FIRST, NEXT)).toBe(0);
  expect(shop.debt(ayse)).toBe(0);
});

it("a jeweller's past day keeps its gold, its debts in gold and its money", () => {
  const { moveTo, now } = clock();
  const shop = openJeweller({ now });
  const save = () => {
    const day = new Date(now()).toISOString().slice(0, 10);
    shop.call("pricing.daily.save", {
      day,
      rows: [
        { key: "gold.24", buy: 5_900 * ONE, sell: 6_000 * ONE },
        { key: "coin.quarter", buy: 10_000 * ONE, sell: 10_400 * ONE },
      ],
    });
  };
  save();
  const smith = shop.supplier("Usta Atölye");
  const ali = shop.save("party.contact", { name: "Ali Er", kind: "customer" });
  const scrap = shop.gold("scrap");
  const coin = shop.gold("coin");
  shop.call("stock.enter", { product: coin.id, quantity: 5 * ONE });
  const trade = (): void => {
    shop.funds(200_000);
    shop.call("pos.buyback", {
      requestId: request(),
      contact: ali.id,
      items: [{ product: scrap.id, gross: 10 * ONE, amount: tl(50_000) }],
      payments: [cash(50_000)],
    });
    for (const contact of [smith, ali])
      shop.call("party.movement.post", {
        contact: contact.id,
        kind: "gold_debt",
        amount: 5_000,
      });
    shop.sale(coin, 1, [cash(10_400)]);
  };
  trade();
  const before = reportsOn(shop, FIRST);
  expect(before["idcheck.scrap"]).toContain("Ali Er");
  moveTo(LATER);
  save();
  trade();
  shop.call("billing.pay.scrap", {
    contact: smith.id,
    product: scrap.id,
    gross: 2 * ONE,
  });
  expect(changedSince(shop, FIRST, before)).toEqual([]);
});

it("names only reports there are among those that show today", () => {
  const ids = new Set(REPORTS.map(({ id }) => id));
  expect(Object.keys(SHOWS_NOW).filter((id) => !ids.has(id))).toEqual([]);
});
