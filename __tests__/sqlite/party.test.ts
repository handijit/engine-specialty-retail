import { describe, expect, it } from "vitest";

import { openJeweller } from "../support/jeweller";
import { openShop } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";

type State = {
  currency: string;
  balance: number;
  overdue: number;
  debts: { movement: string; label: string; open: number; dueOn: string }[];
}[];

describe("a person's card", () => {
  it("keeps what stood in every currency before the program, and a note", () => {
    const shop = openJeweller();
    const openings = {
      opening_balance: tl(100),
      opening_balance_has_g: 5_000,
      opening_balance_usd: 20_000,
      opening_payable_eur: 0,
    };
    const card = shop.save("party.contact", {
      name: "Ayşe",
      kind: "customer",
      notes: "Akşam aranır",
      ...openings,
    });
    expect(shop.call<Row>("party.contact:get", card.id)).toMatchObject({
      notes: "Akşam aranır",
      opening_balance: tl(100),
      opening_balance_has_g: 5_000,
      opening_balance_usd: 20_000,
      balance_usd: 20_000,
    });
  });
});

describe("a person's account", () => {
  it("names its debts, takes a payment day and lists the late ones", () => {
    let now = "2026-12-22T09:00:00.000Z";
    const shop = openCounter(openShop({ now: () => Date.parse(now) }));
    const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
    const tea = shop.stocked({ name: "Çay" });
    const sale = shop.sale(tea, 1, [{ method: "account", amount: tl(100) }], {
      customer: ayse.id,
    });
    const state = () =>
      shop.call<State>("party.account.state", { contact: ayse.id });
    const [lira] = state();
    expect(lira).toMatchObject({
      balance: tl(100),
      overdue: 0,
      debts: [{ label: `Satış ${sale.number}`, open: tl(100), dueOn: null }],
    });
    const { movement } = lira!.debts[0]!;
    expect(
      shop.refused("party.account.due", { movement, dueOn: "2026-12-01" }).code
    ).toBe("INVALID");
    shop.call("party.account.due", { movement, dueOn: "2026-12-23" });
    expect(shop.call("party.debtors", { overdue: true })).toMatchObject({
      total: 0,
    });
    now = "2026-12-25T09:00:00.000Z";
    expect(state()).toMatchObject([{ overdue: tl(100) }]);
    expect(shop.rows("pos.sale")).toMatchObject([{ status: "overdue" }]);
    expect(shop.call("party.debtors", { search: "ayşe" })).toMatchObject({
      total: 1,
      rows: [{ id: ayse.id, phone: "" }],
    });
    expect(
      shop.call<{ rows: object[] }>("party.sales", { contact: ayse.id }).rows
    ).toMatchObject([{ number: sale.number, total: tl(100) }]);
    expect(
      shop.call("party.creditLimit.check", { contact: ayse.id, amount: 1 })
    ).toMatchObject({ ok: true, over: 0 });
    shop.save("party.contact", { credit_limit: tl(120) }, ayse);
    expect(
      shop.call("party.creditLimit.check", { contact: ayse.id, amount: tl(50) })
    ).toMatchObject({ ok: false, over: tl(30) });
  });

  it("says a sale's invoice and a supplier's in its statement", () => {
    const shop = openCounter();
    const ayse = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
    const tea = shop.stocked({
      name: "Çay",
      barcode: "8690000000012",
    });
    const sale = shop.sale(tea, 1, [cash(100)], { customer: ayse.id });
    const draft = shop.call<Row>("billing.invoice.draft", { sale: sale.id });
    const { number } = shop.call<{ number: string }>("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    const labels = (contact: string) =>
      shop
        .call<{ rows: { label: string }[] }>("party.account.statement", {
          contact,
          from: "2026-01-01",
          to: "2026-12-31",
        })
        .rows.map(({ label }) => label);
    expect(labels(ayse.id)).toEqual([`Fatura ${number}`]);
    // One on the account is named on the sale's own line, and has none of its own.
    const owed = shop.sale(tea, 1, [{ method: "account", amount: tl(100) }], {
      customer: ayse.id,
    });
    const second = shop.call<Row>("billing.invoice.draft", { sale: owed.id });
    const issued = shop.call<{ number: string }>("billing.invoice.issue", {
      invoice: second.id,
      version: second.version,
    });
    expect(labels(ayse.id)).toHaveLength(2);
    expect(labels(ayse.id)[1]).toMatch(
      new RegExp(`^Satış \\S+ · Fatura ${issued.number}$`, "u")
    );
    expect(
      shop.call("party.account.statement", {
        contact: ayse.id,
        currency: "EUR",
      })
    ).toBeNull();
    const firm = shop.save("party.contact", {
      name: "Yıldız Toptan A.Ş.",
      kind: "supplier",
      tax_number: "1234567890",
    });
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: firm.id,
      number: "AAA2026000000001",
    });
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      code: "8690000000012",
    });
    shop.call("purchase.receiving.post", {
      id: receiving.id,
      version: shop.call<Row>("purchase.receiving:get", receiving.id).version,
    });
    expect(labels(firm.id)).toEqual(["Alış faturası AAA2026000000001"]);
  });

  it("in fine gold is written by hand and taken back", () => {
    const shop = openJeweller();
    const maker = shop.save("party.contact", {
      name: "Usta Atölye",
      kind: "supplier",
    });
    const post = (kind: string, amount: number, more: object = {}) =>
      shop.call<{ movement: string }>("party.movement.post", {
        contact: maker.id,
        kind,
        amount,
        ...more,
      }).movement;
    const debt = post("gold_debt", 9_160);
    post("labour", tl(500), { currency: "TRY", note: "Bilezik işçiliği" });
    const state = shop.call<State>("party.account.state", {
      contact: maker.id,
    });
    expect(
      Object.fromEntries(
        state.map(({ balance, currency }) => [currency, balance])
      )
    ).toMatchObject({ "HAS-G": -9_160, TRY: tl(-500) });
    // Named in the shop's words, and taken back from the line itself.
    expect(
      shop.call<{ rows: object[] }>("party.account.statement", {
        contact: maker.id,
        currency: "HAS-G",
      }).rows
    ).toMatchObject([{ label: "Has borç", document: "movement", id: debt }]);
    shop.call("party.movement.reverse", { movement: debt, reason: "Mükerrer" });
    expect(
      shop.refused("party.movement.reverse", { movement: "yok", reason: "x" })
        .code
    ).toBe("NOT_FOUND");
    expect(
      shop.refused("party.movement.post", {
        contact: maker.id,
        kind: "wastage",
        currency: "EUR",
        amount: 1,
      })
    ).toMatchObject({ details: { reason: "rateMissing" } });
    shop.add(shop.gold("coin"), 1);
    shop.head({ customer: maker.id });
    shop.complete([{ method: "account", amount: tl(10_400) }]);
    const [owed] = shop
      .call<State>("party.account.state", { contact: maker.id })
      .flatMap(({ debts }) => debts);
    expect(
      shop.refused("party.movement.reverse", {
        movement: owed?.movement,
        reason: "x",
      }).code
    ).toBe("WRONG_STATUS");
  });

  it("is found and joined when a person was written twice", () => {
    const shop = openCounter();
    const person = (name: string) =>
      shop.save("party.contact", {
        name,
        kind: "customer",
        phone: name === "Ayşe Kara" ? "0532 111 22 33" : "0532 111 22 34",
      });
    const [ayse, twin] = [person("Ayşe Kara"), person("Ayşe Karaa")];
    const tea = shop.stocked({ name: "Çay" });
    shop.sale(tea, 1, [{ method: "account", amount: tl(100) }], {
      customer: twin.id,
    });
    expect(
      shop
        .call<Row[]>("party.duplicates.find", {
          name: "Ayşe Kara",
          phone: "0532 111 22 34",
          taxNumber: "",
          exclude: ayse.id,
        })
        .map(({ id }) => id)
    ).toEqual([twin.id]);
    const merge = { keep: ayse.id, merge: twin.id, version: twin.version };
    expect(
      shop.refused("party.duplicates.merge", { ...merge, merge: ayse.id }).code
    ).toBe("INVALID");
    // The window says what goes over before it is asked.
    const weigh = (contact: string) =>
      shop.call("party.duplicates.weigh", { contact });
    expect(weigh(twin.id)).toEqual({
      id: twin.id,
      name: "Ayşe Karaa",
      sales: 1,
      movements: 1,
      papers: 0,
      balances: [{ currency: "TRY", balance: tl(100) }],
    });
    expect(weigh(ayse.id)).toMatchObject({ movements: 0, balances: [] });
    shop.call("party.duplicates.merge", merge);
    expect(weigh(ayse.id)).toMatchObject({ sales: 1, movements: 1 });
    expect(shop.debt(ayse)).toBe(tl(100));
    expect(shop.call("party.sales", { contact: ayse.id })).toMatchObject({
      total: 1,
    });
    // Taken back, each has what was theirs.
    const merged = () =>
      shop.call("party.duplicates.merged", { contact: ayse.id });
    expect(merged()).toMatchObject({ id: twin.id, name: "Ayşe Karaa" });
    expect(
      shop.call("party.duplicates.unmerge", { merge: twin.id })
    ).toMatchObject({ id: twin.id, name: "Ayşe Karaa" });
    expect(merged()).toBeNull();
    expect(weigh(twin.id)).toMatchObject({ sales: 1, movements: 1 });
    expect(shop.debt(twin)).toBe(tl(100));
    expect(shop.debt(ayse)).toBe(0);
    // Not once something was written for the card that stayed.
    const { version } = shop.call<Row>("party.contact:get", twin.id);
    shop.call("party.duplicates.merge", { ...merge, version });
    shop.sale(tea, 1, [{ method: "account", amount: tl(100) }], {
      customer: ayse.id,
    });
    expect(
      shop.refused("party.duplicates.unmerge", { merge: twin.id }).code
    ).toBe("BLOCKED");
  });
});

describe("who works in the shop", () => {
  it("has a discount limit of their own and stays while a sale names them", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay" });
    const elif = shop.save("staff.employee", {
      name: "Elif",
      discount_limit: 2_000,
    });
    const other = shop.save("staff.employee", { name: "Can" });
    shop.add(tea);
    const cart = shop.head({ staff: elif.id });
    const line = cart.lines[0]!;
    shop.call("pos.cart.updateLine", {
      line: line.id,
      version: line.version,
      discount: { rate: 2_000 },
    });
    shop.complete([cash(80)]);
    expect(
      shop.refused("staff.employee:remove", {
        id: elif.id,
        version: elif.version,
      }).message
    ).toContain("Satışta adı geçen");
    shop.call("staff.employee:remove", {
      id: other.id,
      version: other.version,
    });
    const own = shop.rows("staff.employee")[0] as Row;
    expect(own).toMatchObject({ name: "Elif", discount_limit: 2_000 });
    shop.save("staff.employee", { discount_limit: null }, own);
    shop.save(
      "staff.employee",
      { title: "Kasiyer" },
      shop.rows("staff.employee")[0]
    );
    expect(shop.rows("staff.employee")[0]).toMatchObject({
      discount_limit: null,
      title: "Kasiyer",
    });
  });
});

it("asks before a second card is opened under the same name and number", () => {
  const shop = openShop();
  const kind = "customer";
  shop.save("party.contact", {
    name: "Hasan Yıldız",
    phone: "0533 111 22 33",
    kind,
  });
  const again = { name: "HASAN YILDIZ", phone: "05331112233", kind };
  expect(() => shop.call("party.contact:save", again)).toThrow("zaten kayıtlı");
  shop.call("party.contact:save", { ...again, accept: ["same_person"] });
  expect(shop.rows("party.contact", { search: "hasan" })).toHaveLength(2);
});
