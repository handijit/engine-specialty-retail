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

it("refuses a day that has not come and a debt that was never written", () => {
  const { ayse, shop } = open();
  expect(
    shop.refused("party.charge", {
      contact: ayse.id,
      amount: tl(10),
      date: "2027-06-01",
    }).fields
  ).toMatchObject([{ field: "date" }]);
  const debt = "01a2c15d-e7be-75d0-815c-da18bff0b85b";
  expect(
    shop.refused("party.charge.change", { debt, amount: tl(10) }).code
  ).toBe("NOT_FOUND");
  expect(shop.refused("party.charge.reverse", { debt }).code).toBe("NOT_FOUND");
});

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

it("tells each row of the statement apart, and the receipt says what the money closed", () => {
  const { ayse, charge, shop } = open();
  shop.save(
    "party.contact",
    { phone: "0532 111 22 33" },
    shop.call("party.contact:get", ayse.id)
  );
  const milk = shop.stocked({ name: "Süt" });
  shop.sale(milk, 2, [{ method: "account", amount: tl(200) }], {
    customer: ayse.id,
  });
  charge(50, { description: "Emanet" });
  const { id } = shop.call<{ id: string }>("billing.collect", {
    contact: ayse.id,
    amount: tl(250),
    method: "cash",
  });
  const { rows } = shop.call<{ rows: object[] }>("party.account.statement", {
    contact: ayse.id,
  });
  expect(rows).toMatchObject([
    { type: "Satış", description: "Süt", debit: tl(200) },
    { type: "Borç", no: "", description: "Emanet", balance: tl(250) },
    { type: "Tahsilat", credit: tl(250), balance: 0 },
  ]);
  const { html } = shop.call<{ html: string }>("outputs.render", {
    output: "receipt",
    record: id,
  });
  expect(html).toMatch(/Satış \S+, Emanet/u);
  expect(html).toContain("0532 111 22 33");
});

it("opens a corrected debt from its lines, and a deleted one from none", () => {
  const { ayse, charge, shop } = open();
  const debt = charge(250, { date: "2026-06-01", description: "Eski defter" });
  const opens = () =>
    shop
      .call<{ rows: { document: string; documentId: string }[] }>(
        "party.account.statement",
        { contact: ayse.id }
      )
      .rows.map(({ document, documentId }) => [document, documentId === debt]);
  shop.call("party.charge.change", { debt, amount: tl(200) });
  expect(opens()).toEqual([
    ["charge", true],
    ["charge", true],
  ]);
  shop.call("party.charge.reverse", { debt });
  const after = opens();
  expect(after.length).toBeGreaterThan(0);
  expect(new Set(after.map(String))).toEqual(new Set(["deleted-charge,true"]));
});
