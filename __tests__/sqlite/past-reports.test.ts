// A report opened on a past day says what was so that day, whatever was written since.
import { REPORTS } from "@handijitcom/engine-specialty-retail";
import { expect, it } from "vitest";

import { openJeweller } from "../support/jeweller";
import { changedSince, reportsOn, SHOWS_NOW } from "../support/past";
import { ONE, openShop } from "../support/shop";
import type { Row } from "../support/shop";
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

it("a past day's debtors owe what they owed then", () => {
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
  const debtors = (day: string) =>
    shop
      .call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        {
          id: "party.debtors",
          request: { filters: { as_of: day }, limit: 50, grouping: null },
        }
      )
      .rows.map(({ values: { age, amount, days, name } }) => ({
        age,
        amount,
        days,
        name,
      }));
  owe(ayse, 100);
  const then = [{ name: "Ayşe", amount: tl(100), days: 0, age: "0–30 gün" }];
  expect(debtors(FIRST)).toEqual(then);

  moveTo(LATER);
  shop.call("billing.collect", {
    contact: ayse.id,
    amount: tl(70),
    method: "cash",
  });
  owe(ali, 100);
  expect(debtors(FIRST)).toEqual(then);
  expect(debtors(LATER)).toEqual([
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
  const owed = (day: string) =>
    shop
      .call<{ rows: { values: { amount: number; days: number } }[] }>(
        "dashboard.report.page",
        {
          id: "party.debtors",
          request: { filters: { as_of: day }, limit: 50, grouping: null },
        }
      )
      .rows.map(({ values: { amount, days } }) => [amount, days]);
  moveTo(LATER);
  const back = shop.giveBack(sale, [1]);
  expect(owed(FIRST)).toEqual([[tl(300), 0]]);
  expect(owed(LATER)).toEqual([[tl(200), 21]]);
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
  expect(owed(LATER)).toEqual([[tl(300), 21]]);
  expect(shop.debt(ayse)).toBe(tl(300));
  // It comes back again; what is taken off is never more than what is still owed.
  shop.giveBack(sale, [1]);
  expect(owed(LATER)).toEqual([[tl(200), 21]]);
  shop.call("billing.collect", {
    contact: ayse.id,
    amount: tl(150),
    method: "cash",
  });
  shop.giveBack(sale, [1]);
  expect(owed(LATER)).toEqual([]);
  expect(shop.debt(ayse)).toBe(0);
  expect(owed(FIRST)).toEqual([[tl(300), 0]]);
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
