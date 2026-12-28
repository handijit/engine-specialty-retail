// Ayarlar › Belge seçenekleri: the shop switches the logo, the phone, the signature boxes and a note
// on what it issues from then on. A paper issued stays as it was, and a look at one keeps nothing.
import { OUTPUT } from "@handijitcom/engine-specialty-retail";
import { expect, it } from "vitest";

import { DOCUMENT_RULES } from "../../lib/sqlite/document-rules";
import { ONE, openShop } from "../support/shop";
import type { Row } from "../support/shop";

const NOTE = "Bizi tercih ettiğiniz için teşekkürler";
const PHONE = /262\D*111\D*22\D*33/u;
/** What a page prints of the choices. */
const partsOf = (html: string) => ({
  isSigned: !/<body[^>]*hd-without-signs/u.test(html),
  hasNote: html.includes(NOTE),
  hasPhone: PHONE.test(html),
});
const WHOLE = { isSigned: true, hasNote: false, hasPhone: true };
const BARE = { isSigned: false, hasNote: true, hasPhone: false };

const open = () => {
  const shop = openShop();
  const { version } = shop.call<Row>("core.company.get");
  shop.call("core.company.save", {
    version,
    name: "Demir Ticaret",
    phone: "0262 111 22 33",
    address: "Çarşı Cad. 4",
  });
  const page = (output: string, record: string): string =>
    shop.call<{ html: string }>("outputs.render", { output, record }).html;
  const kept = (): number =>
    shop.engine.read.one<{ n: number }>(
      "SELECT COUNT(*) AS n FROM doctemplate_print"
    )?.n as number;
  const read = () =>
    shop.call<{ choices: object; offered: string[] }>(
      "core.document.choices",
      null
    );
  const choose = (chosen: object): void => {
    shop.call("core.document.choices.save", { ...read().choices, ...chosen });
  };
  const person = shop.save("party.contact", {
    name: "Elif Kara",
    kind: "customer",
  });
  const supplier = shop.supplier();
  const milk = shop.product({ name: "Süt" });
  const collected = (): string =>
    shop.call<Row>("billing.collect", {
      contact: person.id,
      amount: 10_000,
      method: "cash",
      accept: ["over_debt"],
    }).id;
  const ordered = (): string =>
    shop.call<{ orders: string[] }>("replenish.createOrders", {
      deliveryDate: "2026-12-24",
      rows: [
        {
          product: milk.id,
          supplier: supplier.id,
          quantity: ONE,
          unitPrice: ONE,
        },
      ],
    }).orders[0] as string;
  const approve = (id: string): void => {
    const { version } = shop.call<Row>("replenish.order:get", id);
    shop.call("replenish.order.finalize", { id, version });
  };
  return {
    shop,
    page,
    kept,
    read,
    choose,
    person,
    milk,
    collected,
    ordered,
    approve,
  };
};

it("leaves an issued paper as it was and prints the next one as chosen", () => {
  const { approve, choose, collected, ordered, page, read } = open();
  expect(read().offered).toEqual(["logo", "phone", "signs", "note"]);
  const order = ordered();
  approve(order);
  const issued = [
    [OUTPUT.receipt, collected()],
    [OUTPUT.purchaseOrder, order],
  ] as const;
  const before = issued.map(([output, id]) => page(output, id));
  expect(before.map(partsOf)).toEqual([WHOLE, WHOLE]);
  choose({ phone: false, signs: false, note: NOTE });
  expect(issued.map(([output, id]) => page(output, id))).toEqual(before);
  expect(partsOf(page(OUTPUT.receipt, collected()))).toEqual(BARE);
});

it("never leaves the signature and the phone off what a person signs", () => {
  const { choose, milk, page, person, shop } = open();
  choose({ phone: false, signs: false, note: NOTE });
  const held = shop.save("stock.item-debt", {
    contact: person.id,
    product: milk.id,
    quantity: ONE,
    kind: "held_for_customer",
  });
  const { id: job } = shop.call<Row>("repairs.intake", {
    contact: person.id,
    piece: "Bilezik",
    quantity: 124_000,
  });
  for (const [output, id] of [
    [OUTPUT.depositSlip, held.id],
    [OUTPUT.repairSlip, job],
    [OUTPUT.privacyNotice, person.id],
  ] as const)
    expect(partsOf(page(output, id)), output).toEqual(WHOLE);
});

it("keeps nothing for a look: a draft follows its record and the choices", () => {
  const { approve, choose, kept, ordered, page } = open();
  const id = ordered();
  const before = kept();
  expect(partsOf(page(OUTPUT.purchaseOrder, id))).toEqual(WHOLE);
  choose({ phone: false, note: NOTE });
  expect(partsOf(page(OUTPUT.purchaseOrder, id))).toMatchObject({
    hasNote: true,
    hasPhone: false,
  });
  expect(kept()).toBe(before);
  approve(id);
  expect(kept()).toBe(before + 1);
  page(OUTPUT.purchaseOrder, id);
  expect(kept()).toBe(before + 1);
});

it("prints a slip anew when what it says was changed, else as it was given", () => {
  const { choose, kept, page, person, shop } = open();
  const { id } = shop.call<Row>("repairs.intake", {
    contact: person.id,
    piece: "Bilezik",
    quantity: 124_000,
  });
  const given = page(OUTPUT.repairSlip, id);
  choose({ logo: false });
  expect(page(OUTPUT.repairSlip, id)).toBe(given);
  const before = kept();
  const job = shop.call<Row>("repairs.job:get", id);
  shop.save("repairs.job", { piece: "Kolye" }, job);
  expect(kept()).toBe(before + 1);
  expect(page(OUTPUT.repairSlip, id)).toContain("Kolye");
  shop.call("repairs.cancel", {
    job: id,
    version: shop.call<Row>("repairs.job:get", id).version,
    reason: "Vazgeçti",
  });
  expect(page(OUTPUT.repairSlip, id)).toContain("İPTAL EDİLDİ");
  expect(kept()).toBe(before + 1);
});

it("names only documents the engine prints, each with its own rule", () => {
  expect(Object.values(OUTPUT)).toEqual(
    expect.arrayContaining(Object.keys(DOCUMENT_RULES))
  );
});
