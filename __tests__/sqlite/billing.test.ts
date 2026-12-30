import { describe, expect, it } from "vitest";

import { openJeweller } from "../support/jeweller";
import { writeAddress } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";
import type { CartView, Done } from "../support/till";

type Counter = ReturnType<typeof openCounter>;
type Draft = { id: string; version: number };
type Invoice = {
  document: {
    number: string | null;
    type: string;
    totals: { payable: number; vatTotal: number };
    lines: { specialVatBase: number | null; exemptionCode: string | null }[];
  };
  sale: { number: string };
  related: { number: string }[];
};

const person = (shop: Counter, values: object = {}): Row =>
  shop.save("party.contact", {
    name: "Ayşe Kara",
    kind: "customer",
    ...values,
  });
/** Every name the paper carries beside its letterhead. */
const headingOf = (html: string): string[] =>
  [...html.matchAll(/class="hd-letterhead__title"[^>]*>([^<]*)</g)].map(
    ([, name]) => name as string
  );
const issue = (shop: Counter, { id, version }: Draft) =>
  shop.call<{ id: string; number: string }>("billing.invoice.issue", {
    invoice: id,
    version,
  });
const draftOf = (shop: Counter, sale: Pick<Done, "id">, op = "draft") =>
  shop.call<Draft>(`billing.invoice.${op}`, { sale: sale.id });
const invoiceOf = (shop: Counter, { id }: Pick<Draft, "id">) =>
  shop.call<Invoice>("billing.invoice.detail", { invoice: id });
/** Why a finished slip is not voided. */
const kept = (shop: Counter, { id }: Pick<Done, "id">): string =>
  shop.refused("pos.cart.void", {
    cart: id,
    version: shop.call<{ cart: CartView }>("pos.sale.detail", { sale: id }).cart
      .version,
    reason: "Yanlış",
  }).message;
const vatOf = (shop: Counter, sale: Pick<Done, "id">) =>
  shop.call<{ cart: CartView }>("pos.sale.detail", { sale: sale.id }).cart
    .totals.vat;

describe("a debt collected", () => {
  it("is less by what comes back, down to nothing, and no return fails on it", () => {
    const shop = openCounter();
    const ayse = person(shop);
    const sale = shop.sale(
      shop.stocked({ name: "Çay" }),
      3,
      [{ method: "account", amount: tl(100) }, cash(200)],
      { customer: ayse.id }
    );
    shop.giveBack(sale, [1]);
    expect(shop.debt(ayse)).toBe(0);
    const last = shop.giveBack(sale, [1]);
    expect(last.total).toBe(tl(100));
    expect(shop.held("Kasa")).toBe(tl(100));
  });

  it("closes the oldest first, gives a receipt and goes back", () => {
    const shop = openCounter();
    const ayse = person(shop);
    const tea = shop.stocked({ name: "Çay" });
    shop.sale(tea, 1, [cash(100)]);
    const owe = [{ method: "account", amount: tl(100) }];
    shop.sale(tea, 1, owe, { customer: ayse.id });
    shop.sale(tea, 1, owe, { customer: ayse.id });
    const paid = shop.call<{ id: string; number: string }>("billing.collect", {
      contact: ayse.id,
      amount: tl(120),
      method: "card",
    });
    expect(shop.debt(ayse)).toBe(tl(80));
    expect(
      shop
        .rows("pos.sale")
        .map(({ open_debt }) => open_debt)
        .toSorted()
    ).toEqual([0, 0, tl(80)]);
    expect(
      shop.call<{ html: string }>("outputs.render", {
        output: "receipt",
        record: paid.id,
      }).html
    ).toContain(paid.number);
    shop.call("billing.collect.reverse", {
      movement: paid.id,
      reason: "Yanlış kişi",
    });
    expect(shop.debt(ayse)).toBe(tl(200));
    const [move] = shop.call<{ rows: { id: string }[] }>("treasury.movements", {
      limit: 1,
    }).rows;
    const spent = shop.call<string>("treasury.expense", {
      account: shop.rows("treasury.account").find(({ name }) => name === "Kasa")
        ?.id,
      amount: tl(5),
      description: "Kırtasiye",
    });
    expect(move).toBeDefined();
    expect(
      shop.refused("billing.collect.reverse", { movement: spent, reason: "x" })
        .code
    ).toBe("WRONG_STATUS");
    expect(
      shop.refused("billing.collect", {
        contact: ayse.id,
        amount: 100,
        method: "usd",
      })
    ).toMatchObject({ details: { reason: "rateMissing" } });
  });

  it("prints and exports the person's statement", () => {
    const shop = openCounter();
    const ayse = person(shop);
    const asked = { output: "account-statement", record: ayse.id };
    expect(
      shop.refused("outputs.render", { ...asked, params: { currency: "USD" } })
        .code
    ).toBe("NOT_FOUND");
    const tea = shop.stocked({ name: "Çay" });
    const sale = shop.sale(tea, 1, [{ method: "account", amount: tl(100) }], {
      customer: ayse.id,
    });
    const { html } = shop.call<{ html: string }>("outputs.render", {
      ...asked,
      params: { currency: "TRY", from: "2026-12-01", to: "2026-12-31" },
    });
    expect(html).toMatch(
      new RegExp(`>Satış</td>[^]*?${String(sale.number)}`, "u")
    );
    expect(headingOf(html)).toEqual(["Hesap dökümü"]);
    expect(
      shop.call<{ tables: object[] }>("outputs.excel", asked).tables
    ).toHaveLength(1);
    const letter = { output: "reconciliation", record: ayse.id };
    const whole = shop.call<{ html: string }>("outputs.render", {
      ...letter,
      params: { from: "2026-12-01", to: "2026-12-31" },
    });
    expect(headingOf(whole.html)).toEqual(["Mutabakat mektubu"]);
    expect(whole.html).toContain("Mutabık değilseniz");
    expect(whole.html).toContain(ayse.name);
  });
});

describe("a supplier's statement", () => {
  it("never calls what they billed us paid", () => {
    const shop = openCounter();
    const supplier = shop.save("party.contact", {
      name: "Anadolu Gıda",
      kind: "supplier",
    });
    const columnsOf = (record: string): readonly string[] =>
      [
        ...shop
          .call<{ html: string }>("outputs.render", {
            output: "account-statement",
            record,
          })
          .html.matchAll(/<th[^>]*>([^<]*)<\/th>/gu),
      ].map(([, word]) => word ?? "");
    expect(columnsOf(supplier.id)).toEqual([
      "Tarih",
      "Tür",
      "No",
      "Ödenen",
      "Alacak",
      "Kalan",
    ]);
    expect(columnsOf(person(shop).id)).toEqual([
      "Tarih",
      "Tür",
      "No",
      "Tutar",
      "Ödenen",
      "Bakiye",
    ]);
    const file = shop.call<object>("outputs.excel", {
      output: "account-statement",
      record: supplier.id,
    });
    expect(JSON.stringify(file)).toContain("Alacak");
    expect(JSON.stringify(file)).not.toContain("Bakiye");
  });
});

describe("an invoice", () => {
  it.each(["kutu", "paket", "koli"])(
    "is issued for goods counted by the %s, which GİB's list has no code for",
    (unit) => {
      const shop = openCounter();
      const ayse = person(shop);
      const sale = shop.sale(
        shop.stocked({ name: "Pil", unit }),
        1,
        [cash(100)],
        { customer: ayse.id }
      );
      expect(issue(shop, draftOf(shop, sale)).number).toMatch(/^SFT/);
    }
  );

  it("of goods sold without VAT gives the card's reason, and never supposes one", () => {
    const shop = openCounter();
    writeAddress(shop, {
      legal_name: "Demir Ticaret Ltd. Şti.",
      tax_number: "1234567890",
      tax_office: "Kadıköy",
      district: "Kadıköy",
      city: "İstanbul",
    });
    const bullion = shop.stocked({ name: "Külçe altın", vat_rate: 0 });
    const buyer = person(shop, {
      tax_number: "10000000146",
      address: "Moda Cad. No: 12",
      district: "Kadıköy",
      city: "İstanbul",
    });
    const sale = shop.sale(bullion, 1, [cash(100)], { customer: buyer.id });
    expect(
      shop.refused("billing.invoice.draft", { sale: sale.id }).message
    ).toBe(
      "“Külçe altın” KDV'siz satılıyor. Fatura için ürünün sayfasında “KDV'siz satış nedeni”ni seçin."
    );
    // The reason written after the sale answers for it.
    shop.save("catalog.product", { exemption: "230" }, bullion);
    const { id } = issue(shop, draftOf(shop, sale));
    expect(invoiceOf(shop, { id }).document.lines).toMatchObject([
      { exemptionCode: "230" },
    ]);
    const { html } = shop.call<{ html: string }>("outputs.render", {
      output: "invoice",
      record: id,
    });
    expect(html).toContain("KDV %0");
    expect(html).not.toContain("istisna");
    const file = JSON.stringify(
      shop.call("billing.invoice.eInvoice", { invoice: id })
    );
    expect(file).toContain("<cbc:TaxExemptionReasonCode>230<");
    expect(file).not.toContain("351");
  });

  it("is the sale's to the kuruş, and posts no second debt", () => {
    const shop = openCounter();
    const tea = shop.stocked({ name: "Çay", sale_price: 333_300 });
    const sale = shop.sale(tea, 3, [cash(99.99)]);
    expect(
      shop.refused("billing.invoice.draft", { sale: sale.id }).message
    ).toContain("kimse seçilmemiş");
    const ayse = person(shop);
    const known = shop.sale(tea, 3, [cash(99.99)], { customer: ayse.id });
    const draft = draftOf(shop, known);
    expect(shop.refused("billing.invoice.draft", { sale: known.id }).code).toBe(
      "CONFLICT"
    );
    const { number } = issue(shop, draft);
    expect(number).toMatch(/^SFT/);
    const { document, sale: from } = invoiceOf(shop, draft);
    expect(from.number).toBe(known.number);
    expect(document.totals).toMatchObject({
      payable: known.total,
      vatTotal: vatOf(shop, known),
    });
    expect(shop.debt(ayse)).toBe(0);
    expect(shop.call("billing.invoice.of", { sale: known.id })).toMatchObject({
      number,
      isDraft: false,
    });
    expect(shop.call("billing.invoice.of", { sale: sale.id })).toBeNull();
    expect(shop.call("billing.invoice.of", { sale: "yok" })).toBeNull();
    expect(
      shop.rows("billing.invoice", { filters: { "no-e-document": true } })
    ).toMatchObject([{ number, sale: known.id, contact: ayse.id }]);
    const ofPerson = (contact: string): readonly Row[] =>
      shop.rows("billing.invoice", { filters: { contact: [contact] } });
    expect(ofPerson(ayse.id)).toMatchObject([{ number }]);
    // Somebody never invoiced has none, not everybody's; nor has somebody who is not here.
    expect(
      ofPerson(shop.save("party.contact", { name: "Can", kind: "customer" }).id)
    ).toEqual([]);
    expect(ofPerson("00000000-0000-7000-8000-000000000000")).toEqual([]);
    const row = shop.rows("pos.sale").find(({ id }) => id === known.id) as Row;
    expect(
      shop.refused("pos.cart.void", {
        cart: known.id,
        version: row.version,
        reason: "x",
      }).message
    ).toContain("faturası var");
    expect(
      shop.call<{ html: string }>("outputs.render", {
        output: "invoice",
        record: draft.id,
      }).html
    ).toContain(number);
  });

  it("is numbered under the letters the shop chose", () => {
    const shop = openCounter();
    const ayse = person(shop);
    shop.save("billing.series", {
      prefix: "DMR",
      name: "Dükkân",
      document_type: "sales_invoice",
      is_default: true,
    });
    expect(
      shop
        .rows("billing.series")
        .filter(({ document_type }) => document_type === "sales_invoice")
        .filter(({ is_default }) => is_default)
        .map(({ prefix }) => prefix)
    ).toEqual(["DMR"]);
    shop.add(shop.stocked({ name: "Çay" }), 1);
    shop.head({ customer: ayse.id });
    const sale = shop.complete([cash(100)]);
    expect(issue(shop, draftOf(shop, sale)).number).toMatch(/^DMR/);
  });

  it("of a partial return says the slip's VAT, to the kuruş, every time", () => {
    const shop = openCounter();
    const ayse = person(shop);
    const [tea, cheese] = [
      shop.stocked({ name: "Çay", sale_price: 333_300, vat_rate: 2_000 }),
      shop.stocked({ name: "Peynir", sale_price: 4_567_800, unit: "kg" }),
    ];
    shop.add(tea, 3);
    shop.add(cheese, 0.777);
    const { id, version, total } = shop.head({ customer: ayse.id });
    const cut = shop.call<CartView>("pos.cart.discount", {
      cart: id,
      version,
      discount: { amount: 777 },
    });
    expect(cut.total).toBe(total - 777);
    expect(
      shop.refused("pos.cart.discount", {
        cart: id,
        version: cut.version,
        discount: { amount: total + 1 },
      })
    ).toMatchObject({ message: "İskonto satışın tutarını aşamaz." });
    const sale = shop.complete([{ method: "cash", amount: cut.total }]);
    expect(shop.refused("billing.invoice.return", { sale: sale.id }).code).toBe(
      "NOT_FOUND"
    );
    const invoice = draftOf(shop, sale);
    issue(shop, invoice);
    for (const back of [
      [1, 0.123],
      [1, 0.3],
      [1, 0.354],
    ]) {
      const given = shop.giveBack(sale, back);
      const draft = draftOf(shop, given, "return");
      const { number } = issue(shop, draft);
      expect(
        shop.call("outputs.render", { output: "invoice", record: draft.id })
      ).toMatchObject({ fileName: { document: "İade faturası" } });
      const { document, related } = invoiceOf(shop, draft);
      expect(document).toMatchObject({
        type: "sales_return",
        number,
        totals: { payable: given.total, vatTotal: vatOf(shop, given) },
      });
      expect(related).toHaveLength(1);
      expect(
        shop.call<{ html: string }>("outputs.render", {
          output: "invoice",
          record: draft.id,
        }).html
      ).toContain(number);
      expect(kept(shop, given)).toContain("Bu iadenin faturası var");
    }
    expect(invoiceOf(shop, invoice).related).toHaveLength(3);
  });

  it("of a sale partly given back says what is left; one given back whole has none", () => {
    const shop = openCounter();
    const ayse = person(shop);
    const tea = shop.stocked({ name: "Çay", sale_price: 333_300 });
    const sale = shop.sale(tea, 3, [cash(99.99)], { customer: ayse.id });
    const back = shop.giveBack(sale, [1]);
    const stale = draftOf(shop, sale);
    expect(invoiceOf(shop, stale).document.totals.payable).toBe(
      sale.total - back.total
    );
    shop.giveBack(sale, [1]);
    expect(
      shop.refused("billing.invoice.issue", {
        invoice: stale.id,
        version: stale.version,
      }).message
    ).toContain("yeniden hazırlayın");
    shop.call("billing.invoice:remove", {
      id: stale.id,
      version: stale.version,
    });
    issue(shop, draftOf(shop, sale));
    expect(
      shop.refused("billing.invoice.return", { sale: back.id }).message
    ).toContain("faturadan önce");
    expect(kept(shop, back)).toContain("bu iadeden sonra kesildi");
    const other = shop.sale(tea, 1, [cash(33.33)], { customer: ayse.id });
    const whole = shop.giveBack(other, [1]);
    expect(shop.refused("billing.invoice.draft", { sale: other.id }).code).toBe(
      "WRONG_STATUS"
    );
    expect(
      shop.refused("billing.invoice.return", { sale: whole.id }).message
    ).toContain("kesilmiş faturası yok");
  });

  it("of a jewel has the special VAT base and GİB's code, its return too", () => {
    const shop = openJeweller();
    const ayse = person(shop);
    const bangle = shop.gold("jewel");
    shop.add(bangle, 1, { unit: shop.piece(bangle, 10).id });
    shop.head({ customer: ayse.id });
    const sale = shop.complete([cash(58_560)]);
    const draft = draftOf(shop, sale);
    issue(shop, draft);
    const special = {
      totals: { payable: tl(58_560), vatTotal: tl(676.33) },
      lines: [{ specialVatBase: tl(3_381.67), exemptionCode: "805" }],
    };
    expect(invoiceOf(shop, draft).document).toMatchObject(special);
    const back = draftOf(shop, shop.giveBack(sale, [1]), "return");
    issue(shop, back);
    expect(invoiceOf(shop, back).document).toMatchObject(special);
  });

  it("cancelled leaves the sale, its debt and its goods as they are, and is issued anew to the right one", () => {
    const shop = openCounter();
    const ayse = person(shop);
    const firm = person(shop, { name: "Kara Ltd." });
    const tea = shop.stocked({ name: "Çay" });
    const sale = shop.sale(tea, 1, [{ method: "account", amount: tl(100) }], {
      customer: ayse.id,
    });
    const draft = draftOf(shop, sale);
    const cancel = { invoice: draft.id };
    expect(shop.refused("billing.invoice.cancel", cancel).message).toContain(
      "taslak"
    );
    const wrong = issue(shop, draft);
    expect(kept(shop, sale)).toContain("önce faturayı iptal edin");
    const htmlOf = (record: string): string =>
      shop.call<{ html: string }>("outputs.render", {
        output: "invoice",
        record,
      }).html;
    // The paper tells its own money only; older debts are on the statement.
    expect(htmlOf(wrong.id)).toMatch(/Kalan[\s\S]*100,00 TL/u);
    expect(htmlOf(wrong.id)).not.toContain("borcunuz");
    const before = {
      sale: shop.rows("pos.sale"),
      stock: shop.onHand(tea.id),
      till: shop.held("Kasa"),
    };
    shop.call("billing.invoice.cancel", cancel);
    expect(shop.refused("billing.invoice.cancel", cancel).message).toContain(
      "zaten iptal"
    );
    expect(shop.debt(ayse)).toBe(tl(100));
    expect({
      sale: shop.rows("pos.sale"),
      stock: shop.onHand(tea.id),
      till: shop.held("Kasa"),
    }).toEqual(before);
    // It stays in the list, asks for no e-document, and is on the statement no more.
    expect(shop.rows("billing.invoice")).toMatchObject([
      { id: wrong.id, status: "cancelled", lacks_e_document: false },
    ]);
    expect(shop.call("billing.invoice.of", { sale: sale.id })).toBeNull();
    const again = shop.call<Draft>("billing.invoice.draft", {
      sale: sale.id,
      contact: firm.id,
    });
    const right = issue(shop, again);
    expect(right.number).not.toBe(wrong.number);
    expect(
      shop.rows("billing.invoice", { filters: { contact: [firm.id] } })
    ).toMatchObject([{ id: right.id }]);
    // What is owed stays with who bought: the firm's paper says nothing of it.
    expect(shop.debt(firm)).toBe(0);
    expect(shop.debt(ayse)).toBe(tl(100));
    expect(htmlOf(right.id)).not.toContain("borçlu");
  });

  it("of a passer-by asks for a name; its return is made out to the same one", () => {
    const shop = openCounter();
    const firm = person(shop, { name: "Kara Ltd." });
    const sale = shop.sale(shop.stocked({ name: "Çay" }), 2, [cash(200)]);
    const invoice = shop.call<Draft>("billing.invoice.draft", {
      sale: sale.id,
      contact: firm.id,
    });
    issue(shop, invoice);
    const back = shop.giveBack(sale, [1], { reason: undefined });
    const returned = draftOf(shop, back, "return");
    expect(
      shop.rows("billing.invoice", { filters: { contact: [firm.id] } })
    ).toHaveLength(2);
    expect(
      shop.refused("billing.invoice.cancel", { invoice: invoice.id }).message
    ).toContain("iade faturası var");
    issue(shop, returned);
    expect(kept(shop, back)).toContain("Önce iade faturasını iptal edin");
    shop.call("billing.invoice.cancel", { invoice: returned.id });
    shop.call("billing.invoice.cancel", { invoice: invoice.id });
    // Issued anew it is what stayed sold.
    expect(
      invoiceOf(
        shop,
        shop.call<Draft>("billing.invoice.draft", {
          sale: sale.id,
          contact: firm.id,
        })
      ).document.totals.payable
    ).toBe(tl(100));
  });

  it("goes to a registered user from the e-Fatura series, with GİB's file", () => {
    const shop = openCounter();
    const firm = person(shop, {
      name: "Yıldız Ltd. Şti.",
      tax_number: "1234567890",
      e_invoice: true,
      city: "Kocaeli",
      district: "İzmit",
    });
    const tea = shop.stocked({ name: "Çay" });
    const sale = shop.sale(tea, 1, [cash(100)], { customer: firm.id });
    const draft = draftOf(shop, sale);
    expect(issue(shop, draft).number).toMatch(/^EFT/);
    const asked = { invoice: draft.id };
    const { issues } = shop.call<{ issues: object[] }>(
      "billing.invoice.eInvoice.check",
      asked
    );
    expect(issues.length).toBeGreaterThan(0);
    expect(shop.refused("billing.invoice.eInvoice", asked).code).toBeDefined();
    expect(shop.call("billing.invoice.eArchive.portal", asked)).toBeDefined();
    const record = { ...asked, number: "EFT2026000000001", uuid: "" };
    shop.call("billing.invoice.eDocument", record);
    shop.call("billing.invoice.eDocument", { ...record, number: "" });
    expect(
      shop.refused("billing.invoice.detail", { invoice: "yok" }).code
    ).toBe("NOT_FOUND");
  });
});
