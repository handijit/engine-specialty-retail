// The acceptance scenarios (engine document section 9) that no other test walks from end to end.
import { describe, expect, it } from "vitest";

import { invoiceXml } from "../support/invoice";
import { openJeweller } from "../support/jeweller";
import { ONE, openShop } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter, tl } from "../support/till";
import type { CartView, Done } from "../support/till";

const GS = "\u001D";
/** Twelve digits with their EAN-13 check digit. */
const ean = (digits: string): string => {
  const sum = [...digits].reduce(
    (total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 1 : 3),
    0
  );
  return `${digits}${String((10 - (sum % 10)) % 10)}`;
};

type Counter = ReturnType<typeof openCounter>;
const readInto = (shop: Counter, text: string): CartView =>
  shop.call<CartView>("pos.cart.scan", { cart: shop.cart().id, text });
const detailOf = (shop: Counter, sale: Pick<Done, "id">): CartView =>
  shop.call<{ cart: CartView }>("pos.sale.detail", { sale: sale.id }).cart;

describe("the acceptance scenarios", () => {
  it("S01: a slip of thirty lines, held, called back and paid in three ways", () => {
    const shop = openCounter();
    const codes = Array.from({ length: 28 }, (_, n) =>
      ean(`8690001${String(n).padStart(5, "0")}`)
    );
    for (const [n, barcode] of codes.entries())
      shop.stocked({
        name: `Ürün ${String(n)}`,
        barcode,
        sale_price: 10 * ONE,
      });
    const kilo = { unit: "kg", sale_price: 40 * ONE };
    shop.stocked({ name: "Domates", scale_plu: 7, ...kilo });
    shop.stocked({ name: "Kıyma", scale_plu: 8, ...kilo });
    for (const [prefix, measure] of [
      ["27", "weight"],
      ["28", "price"],
    ])
      shop.save("catalog.barcode-rule", {
        name: prefix,
        prefix,
        measure,
        item_digits: 5,
        value_digits: 5,
        ...(measure === "price" ? { decimals: 2 } : {}),
      });
    for (const code of codes.slice(1)) readInto(shop, code);
    readInto(shop, `3*${codes[0] as string}`);
    readInto(shop, ean("270000701250"));
    const full = readInto(shop, ean("280000802000"));
    expect(full.lines).toHaveLength(30);
    // 27 at 10, three at 10, 1,25 kg at 40 and a label of 20 lira.
    expect(full.total).toBe(tl(370));
    expect(full.lines.slice(-2)).toMatchObject([
      { name: "Domates", quantity: 1.25 * ONE, total: tl(50) },
      { name: "Kıyma", quantity: 0.5 * ONE, total: tl(20) },
    ]);
    const [first] = full.lines;
    const less = shop.call<CartView>("pos.cart.cancelLine", {
      line: first?.id,
      version: first?.version,
    });
    expect(less.total).toBe(tl(360));
    shop.call("pos.cart.hold", { cart: less.id, version: less.version });
    const [held] = shop.call<Row[]>("pos.cart.held");
    shop.call("pos.cart.resume", { cart: held?.id, version: held?.version });
    const sale = shop.complete([
      { method: "card", amount: tl(100) },
      { method: "meal_card", amount: tl(60) },
      cash(250),
    ]);
    expect(sale).toMatchObject({ total: tl(360), change: tl(50) });
    expect(shop.held("Kasa")).toBe(tl(200));
  });

  it("S02: a campaign and a discount of the whole sale go back in proportion", () => {
    const shop = openCounter();
    const pasta = shop.stocked({ name: "Makarna" });
    const oil = shop.stocked({ name: "Yağ" });
    shop.save("promotions.campaign", {
      name: "3 al 2 öde",
      kind: "buy_pay",
      buy: 3,
      pay: 2,
      products: [pasta.id],
      valid_from: "2026-12-01",
    });
    shop.add(pasta, 3);
    const { id, version } = shop.add(oil, 1);
    const cut = shop.call<CartView>("pos.cart.discount", {
      cart: id,
      version,
      discount: { rate: 500 },
    });
    // 300 less one of three, and 5 % off the 300 that are left.
    expect(cut.total).toBe(tl(285));
    const sale = shop.complete([cash(285)]);
    const sold = detailOf(shop, sale);
    expect(sold.lines.reduce((sum, { total }) => sum + total, 0)).toBe(tl(285));
    const back = shop.giveBack(sale, [1]);
    // One of three: a third of the line's 190 lira.
    expect(back.total).toBe(tl(63.33));
    const rest = shop.giveBack(sale, [2, 1]);
    expect(back.total + rest.total).toBe(tl(285));
  });

  it("S05: a jewel on two slips is sold once", () => {
    const shop = openJeweller();
    const bangle = shop.gold("jewel");
    const unit = shop.piece(bangle, 10).id;
    const first = shop.add(bangle, 1, { unit });
    shop.call("pos.cart.hold", { cart: first.id, version: first.version });
    const second = shop.add(bangle, 1, { unit });
    shop.complete([{ method: "cash", amount: second.total }]);
    const [held] = shop.call<Row[]>("pos.cart.held");
    shop.call("pos.cart.resume", { cart: held?.id, version: held?.version });
    const before = shop.held("Kasa");
    expect(
      shop.refusedComplete([{ method: "cash", amount: first.total }]).code
    ).toBe("ALREADY_SOLD");
    expect(shop.held("Kasa")).toBe(before);
    expect(shop.rows("pos.sale")).toHaveLength(1);
  });

  it(
    "S09: five hundred boxes are read against the depot's invoice",
    { timeout: 60_000 },
    () => {
      const shop = openShop();
      const code = "8699500000010";
      const drug = shop.product({
        name: "Parol",
        barcode: code,
        tracking: "box",
        medicine: true,
      });
      const syrup = shop.product({ name: "Şurup" });
      const xml = (number: string) =>
        invoiceXml(
          [
            { name: "PAROL 500", quantity: 500, price: 50, gtin: code },
            { name: "SURUP 150 ML", quantity: 5, price: 30, code: "SR150" },
          ],
          { number }
        );
      shop.save("party.contact", {
        name: "Yıldız Toptan",
        kind: "supplier",
        tax_number: "1234567890",
      });
      const start = (number: string) =>
        shop.call<Row>("purchase.receiving.start", {
          source: "xml",
          xml: xml(number),
        });
      const lines = (id: string) =>
        shop.call<{
          lines: { line: string; product: string | null; state: string }[];
        }>("purchase.receiving.compare", { id }).lines;
      const { id } = start("ABC2026000000001");
      const unknown = lines(id).find(({ product }) => product === null);
      shop.call("purchase.receiving.mapItem", {
        id,
        line: unknown?.line,
        product: syrup.id,
      });
      for (let serial = 0; serial < 500; serial += 1)
        shop.call("purchase.receiving.scan", {
          id,
          code: `]d201${code.padStart(14, "0")}21K${String(serial)}${GS}1727013110P1`,
        });
      expect(lines(id)).toMatchObject([
        { product: drug.id, state: "ok" },
        { product: syrup.id, state: "missing" },
      ]);
      const { version } = shop.call<Row>("purchase.receiving:get", id);
      shop.call("purchase.receiving.post", { id, version, acceptExtras: true });
      expect(shop.onHand(drug.id)).toBe(500 * ONE);
      expect(shop.rows("claims.notice")).toMatchObject([
        { kind: "purchase", box_count: 500, status: "pending" },
      ]);
      // The next invoice knows the product it was told.
      expect(
        lines(start("ABC2026000000002").id).map(({ product }) => product)
      ).toEqual([drug.id, syrup.id]);
    }
  );

  it("S13: fifty products go to whoever is cheapest once free goods and discounts are in", () => {
    const shop = openShop();
    const [gross, free] = [shop.supplier("İskontolu"), shop.supplier("Mallı")];
    const products = Array.from({ length: 50 }, (_, n) =>
      shop.product({
        name: `Ürün ${String(n)}`,
        critical: 10 * ONE,
        order_multiple: 12 * ONE,
      })
    );
    for (const [n, { id: product }] of products.entries()) {
      const list_price = 100 * ONE;
      // 10 % off is 90; two free with ten is 83,33, one free with twenty is 95,24.
      shop.save("replenish.supplier-term", {
        supplier: gross.id,
        product,
        list_price,
        discount: 1_000,
        valid_from: "2026-12-01",
      });
      shop.save("replenish.supplier-term", {
        supplier: free.id,
        product,
        list_price,
        bonus_base: (n % 2 === 0 ? 10 : 20) * ONE,
        bonus: (n % 2 === 0 ? 2 : 1) * ONE,
        valid_from: "2026-12-01",
      });
    }
    const { rows } = shop.call<{
      rows: { product: string; supplier: string; quantity: number }[];
    }>("replenish.suggest", {});
    expect(rows).toHaveLength(50);
    for (const row of rows) {
      const n = products.findIndex(({ id }) => id === row.product);
      expect(row).toMatchObject({
        quantity: 12 * ONE,
        supplier: n % 2 === 0 ? free.id : gross.id,
      });
    }
    const { orders } = shop.call<{ orders: string[] }>(
      "replenish.createOrders",
      {
        rows: rows.map(({ product, quantity, supplier }) => ({
          product,
          quantity,
          supplier,
        })),
      }
    );
    expect(orders).toHaveLength(2);
  });

  it("S22: an old debt, a sale on credit, its invoice and a transfer meet in one account", () => {
    const shop = openCounter();
    const firm = shop.save("party.contact", {
      name: "Yıldız Ltd. Şti.",
      kind: "customer",
      opening_balance: tl(300),
      tax_number: "1234567890",
      tax_office: "Kadıköy",
      address: "Moda Cad. No: 12",
      district: "Kadıköy",
      city: "İstanbul",
      e_invoice: true,
    });
    const tea = shop.stocked({ name: "Çay", sale_price: 450 * ONE });
    shop.add(tea);
    const credit = [cash(150), { method: "account", amount: tl(300) }];
    expect(shop.refusedComplete(credit).code).toBe("INVALID");
    shop.head({ customer: firm.id });
    const sale = shop.complete(credit);
    const slip = shop.call<{ html: string }>("outputs.render", {
      output: "sale-slip",
      record: sale.id,
    }).html;
    for (const amount of ["300,00", "450,00", "150,00"])
      expect(slip).toContain(amount);
    // The old debt is on the statement, never on a sale's own paper.
    expect(slip).not.toContain("600,00");
    const draft = shop.call<Row>("billing.invoice.draft", { sale: sale.id });
    const { number } = shop.call<{ number: string }>("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    expect(number).toMatch(/^EFT/);
    expect(shop.debt(firm)).toBe(tl(600));
    shop.call("billing.collect", {
      contact: firm.id,
      amount: tl(400),
      method: "transfer",
    });
    expect(shop.debt(firm)).toBe(tl(200));
    // The old debt was the oldest: what is left is the sale's.
    expect(shop.rows("pos.sale")).toMatchObject([{ open_debt: tl(200) }]);
  });

  it("S23: a jewel's invoice takes its VAT only on what is over the gold", () => {
    const shop = openJeweller();
    shop.call("pricing.daily.save", {
      day: "2026-12-22",
      rows: [
        { key: "gold.24", buy: 6_900 * ONE, sell: 7_000 * ONE },
        // The bullion's worth goes by the exchange's price.
        { key: "gold.exchange", sell: 7_000 * ONE },
      ],
      accept: ["price_jump"],
    });
    const ayse = shop.save("party.contact", {
      name: "Ayşe Kara",
      kind: "customer",
    });
    // Six grams of fine gold: 42.000 lira of bullion in a price of 50.000 before VAT.
    const ring = shop.gold("jewel", { carat: "18" });
    shop.save("pricing.labour", { carat: "18", sell: 100, least: 50 });
    const { lines } = shop.add(ring, 1, { unit: shop.piece(ring, 8).id });
    shop.call("pos.cart.updateLine", {
      line: lines[0]?.id,
      version: lines[0]?.version,
      unitPrice: 51_600 * ONE,
      reason: "Pazarlık",
    });
    shop.head({ customer: ayse.id });
    const sale = shop.complete([cash(51_600)]);
    const draft = shop.call<Row>("billing.invoice.draft", { sale: sale.id });
    shop.call("billing.invoice.issue", {
      invoice: draft.id,
      version: draft.version,
    });
    const { document } = shop.call<{ document: object }>(
      "billing.invoice.detail",
      { invoice: draft.id }
    );
    expect(document).toMatchObject({
      totals: { payable: tl(51_600), vatTotal: tl(1_600) },
      lines: [{ specialVatBase: tl(8_000), exemptionCode: "805" }],
    });
  });
});
