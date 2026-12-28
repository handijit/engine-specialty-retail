import { expect, it } from "vitest";

import { openShop } from "../support/shop";
import { openCounter, tl } from "../support/till";

type Line = { label: string; document: string; balance: number };

const open = () => {
  const shop = openCounter(openShop());
  const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
  const lines = () =>
    shop.call<{ rows: Line[] }>("party.account.statement", {
      contact: ayse.id,
    }).rows;
  const balance = () => lines().at(-1)?.balance ?? 0;
  const charge = (amount: number, more: object = {}) =>
    shop.call<{ id: string }>("party.charge", {
      contact: ayse.id,
      amount: tl(amount),
      ...more,
    }).id;
  return { ayse, balance, charge, lines, shop };
};

it("writes, corrects and takes back a debt written by hand", () => {
  const { balance, charge, lines, shop } = open();
  const debt = charge(250, { description: "Eski defterden" });
  expect(lines()).toMatchObject([
    { document: "charge", label: "Borç · Eski defterden", balance: tl(250) },
  ]);
  shop.call("party.charge.change", { debt, amount: tl(200) });
  expect(lines()).toMatchObject([{ label: "Borç", balance: tl(200) }]);
  const was = shop.call<object>("party.charge.reverse", { debt });
  expect(was).toMatchObject({ amount: tl(200) });
  expect(balance()).toBe(0);
  // "Geri al" of the removal.
  shop.call("party.charge.change", { debt, amount: tl(200) });
  expect(balance()).toBe(tl(200));
});

it("moves neither the till nor a sale, and is among the debtors", () => {
  const { ayse, charge, shop } = open();
  const sales = () => shop.call<{ total: number }>("pos.sale:list", {}).total;
  const before = sales();
  charge(250);
  expect(sales()).toBe(before);
  expect(shop.call("party.debtors", {})).toMatchObject({
    rows: [{ id: ayse.id, balance: tl(250) }],
  });
});

it("asks in one word before what was collected goes elsewhere", () => {
  const { ayse, balance, charge, shop } = open();
  const debt = charge(250);
  shop.call("billing.collect", {
    contact: ayse.id,
    amount: tl(150),
    method: "cash",
  });
  expect(
    shop.refused("party.charge.reverse", { debt }).details?.["accept"]
  ).toBe("collected");
  shop.call("party.charge.reverse", { debt, accept: ["collected"] });
  expect(balance()).toBe(-tl(150));
});
