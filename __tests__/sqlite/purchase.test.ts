import { describe, expect, it } from "vitest";

import { invoiceXml } from "../support/invoice";
import { openJeweller } from "../support/jeweller";
import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

type Line = {
  line: string;
  product: string | null;
  expected: number;
  received: number;
  state: string;
  unitPrice: number;
};
type Compared = {
  lines: Line[];
  extras: object[];
  unmapped: number;
  differences: number;
  totals: { payable: number; subtotal: number; vat: number };
  draft: {
    lines: { id?: string; item: { id: string } | null; vatRate: number }[];
  };
  cardRates: Record<string, number>;
};
/** What the page sends when the VAT at the end is changed. */
const sayVat = (
  shop: Shop,
  { id }: Row,
  change: (line: { vatRate: number }, index: number) => object,
  difference?: { rate: number; difference: number; base: number }
) =>
  shop.call<Compared>("purchase.receiving.vat", {
    id,
    lines: compare(shop, { id } as Row).draft.lines.map((line, index) => ({
      line: line.id ?? line.item?.id,
      vatRate: line.vatRate,
      ...change(line, index),
    })),
    vatCorrections: difference === undefined ? [] : [difference],
  });
const MILK = "8690000000012";
const CARTON = "18690000000002";
const GS = "\u001D";
const box = (serial: string, lot = "L1") =>
  `]d2010869000000001221${serial}${GS}17280131` + `10${lot}`;

const start = (shop: Shop, input: object) =>
  shop.call<Row>("purchase.receiving.start", input);
const compare = (shop: Shop, { id }: Row) =>
  shop.call<Compared>("purchase.receiving.compare", { id });
const scan = (shop: Shop, { id }: Row, code: string, extra: object = {}) =>
  shop.call<{ scan: string; total: number }>("purchase.receiving.scan", {
    id,
    code,
    ...extra,
  });
const post = (shop: Shop, { id }: Row, extra: object = {}) =>
  shop.call<Row>("purchase.receiving.post", {
    id,
    version: shop.call<Row>("purchase.receiving:get", id).version,
    ...extra,
  });
const owed = (shop: Shop, supplier: string) =>
  shop.read<{ total: number | null }>(
    `SELECT SUM(CASE m.side WHEN 'credit' THEN m.amount ELSE -m.amount END) AS total FROM party_movement m
      JOIN party_account a ON a.id = m.account_id WHERE a.contact_id = ?`,
    supplier
  )[0]?.total ?? 0;
const cost = (shop: Shop, product: Row) =>
  shop.call<{ averageCost: number }>("stock.item.view", { product: product.id })
    .averageCost;

describe("an invoice from its file", () => {
  it("finds its supplier and products, remembers a mapped one and posts stock and debt", () => {
    const shop = openShop();
    const supplier = shop.save("party.contact", {
      name: "Yıldız Toptan A.Ş.",
      kind: "supplier",
      tax_number: "1234567890",
    });
    const milk = shop.product({ name: "Süt", barcode: MILK });
    shop.call("catalog.product.addBarcode", {
      product: milk.id,
      code: CARTON,
      unit: "koli",
      factor: 12 * ONE,
    });
    const tea = shop.product({ name: "Çay", vat_rate: 2_000 });
    const xml = (number: string) =>
      invoiceXml(
        [
          {
            name: "SÜT 1 LT KOLİ",
            quantity: 2,
            price: 240,
            gtin: CARTON,
            discount: 48,
          },
          { name: "CAY 500 GR", quantity: 10, price: 50, code: "CAY500" },
        ],
        { number }
      );
    const first = start(shop, { source: "xml", xml: xml("ABC2026000000001") });
    expect(first).toMatchObject({
      number: "ABC2026000000001",
      supplier: supplier.id,
      status: "scanning",
      payable: 111_840,
    });
    const before = compare(shop, first);
    expect(before).toMatchObject({
      unmapped: 1,
      lines: [
        { product: milk.id, expected: 24 * ONE, received: 0, state: "missing" },
        { product: null, state: "unmapped" },
      ],
    });
    scan(shop, first, CARTON, { quantity: 2 * ONE });
    expect(
      shop.refused("purchase.receiving.post", {
        id: first.id,
        version: first.version,
      })
    ).toMatchObject({ details: { reason: "unmapped" } });
    const line = before.lines[1]!.line;
    shop.call("purchase.receiving.mapItem", {
      id: first.id,
      line,
      product: tea.id,
    });
    expect(
      shop.refused("purchase.receiving.mapItem", {
        id: first.id,
        line: "yok",
        product: tea.id,
      }).code
    ).toBe("NOT_FOUND");
    expect(shop.call("purchase.receiving.fill", { id: first.id })).toEqual({
      filled: 1,
      waiting: 0,
    });
    expect(compare(shop, first).differences).toBe(0);
    shop.call("labels.clear");
    const done = post(shop, first, { shelfLabels: true });
    expect(done).toMatchObject({ status: "posted" });
    expect(shop.onHand(milk.id)).toBe(24 * ONE);
    expect(shop.onHand(tea.id)).toBe(10 * ONE);
    expect(cost(shop, milk)).toBe(18 * ONE);
    expect(owed(shop, supplier.id)).toBe(111_840);
    expect(shop.call<Row>("catalog.product:get", tea.id).purchase_price).toBe(
      60 * ONE
    );
    expect(
      shop.rows("labels.queue", { filters: { printed: false } })
    ).toHaveLength(2);
    expect(
      shop.refused("purchase.receiving.start", {
        source: "xml",
        xml: xml("ABC2026000000001"),
      })
    ).toMatchObject({ code: "CONFLICT", fields: [{ field: "number" }] });
    const second = start(shop, { source: "xml", xml: xml("ABC2026000000002") });
    expect(compare(shop, second)).toMatchObject({
      unmapped: 0,
      lines: [{}, { product: tea.id }],
    });
    // Taking it back leaves neither stock nor debt.
    const posted = shop.call<Row>("purchase.receiving:get", first.id);
    shop.call("purchase.receiving.cancel", {
      id: first.id,
      version: posted.version,
      reason: "Yanlış fatura",
    });
    expect(shop.onHand(milk.id)).toBe(0);
    expect(owed(shop, supplier.id)).toBe(0);
    expect(
      shop.refused("purchase.receiving.cancel", {
        id: first.id,
        version: posted.version + 1,
        reason: "x",
      }).code
    ).toBe("WRONG_STATUS");
    expect(
      shop.refused("purchase.receiving.scan", { id: first.id, code: MILK }).code
    ).toBe("WRONG_STATUS");
  });

  it("offers to add a supplier nobody knows and refuses what it cannot read", () => {
    const shop = openShop();
    const xml = invoiceXml(
      [{ name: "Kitap", quantity: 1, price: 10, vat: 0 }],
      {
        supplier: "Yeni Dağıtım",
      }
    );
    expect(
      shop.refused("purchase.receiving.start", { source: "xml", xml })
    ).toMatchObject({
      code: "NOT_FOUND",
      fields: [{ field: "supplier" }],
      details: { name: "Yeni Dağıtım", taxNumber: "1234567890" },
    });
    const receiving = start(shop, { source: "xml", xml, createSupplier: true });
    expect(receiving.supplier_name).toBe("Yeni Dağıtım");
    const refused = (text: string) =>
      shop.refused("purchase.receiving.start", { source: "xml", xml: text })
        .fields;
    expect(refused("<x/>")).toMatchObject([{ field: "file" }]);
    expect(
      refused(
        invoiceXml([{ name: "A", quantity: 1, price: 1 }], { currency: "USD" })
      )
    ).toMatchObject([{ field: "file" }]);
    // The same name without a tax number is the same supplier.
    expect(
      start(shop, {
        source: "xml",
        xml: invoiceXml([{ name: "A", quantity: 1, price: 1 }], {
          supplier: "YENİ DAĞITIM",
          taxNumber: "",
          number: "DEF2026000000001",
        }),
      }).supplier
    ).toBe(receiving.supplier);
  });

  it("keeps the ÖTV of the supplier's invoice, names it and takes it into the cost", () => {
    const shop = openShop();
    const heater = shop.product({ name: "Isıtıcı", vat_rate: 2_000 });
    const receiving = start(shop, {
      source: "xml",
      createSupplier: true,
      xml: invoiceXml([{ name: "Isıtıcı", quantity: 2, price: 1000, otv: 20 }]),
    });
    const { lines, totals } = compare(shop, receiving);
    expect(totals).toEqual({
      subtotal: 200_000,
      vat: 48_000,
      otherTaxes: [{ name: "ÖTV", amount: 40_000 }],
      withholding: 0,
      payable: 288_000,
    });
    shop.call("purchase.receiving.mapItem", {
      id: receiving.id,
      line: lines[0]!.line,
      product: heater.id,
    });
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      product: heater.id,
      quantity: 2 * ONE,
    });
    post(shop, receiving);
    // 1.000,00 and its 200,00 of ÖTV, with VAT.
    expect(shop.call<Row>("catalog.product:get", heater.id)).toMatchObject({
      purchase_price: 1440 * ONE,
    });
  });

  it("takes the free goods into the cost and asks about goods the invoice does not have", () => {
    const shop = openShop();
    const milk = shop.product({ barcode: MILK });
    const gift = shop.product({
      name: "Bardak",
      purchase_price: 6 * ONE,
      vat_rate: 2_000,
    });
    const receiving = start(shop, {
      source: "xml",
      createSupplier: true,
      xml: invoiceXml([{ name: "Süt", quantity: 10, price: 11, gtin: MILK }]),
    });
    scan(shop, receiving, MILK, { quantity: 11 * ONE });
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      product: gift.id,
      quantity: 2 * ONE,
    });
    expect(compare(shop, receiving)).toMatchObject({
      lines: [{ state: "surplus" }],
      extras: [{ name: "Bardak", received: 2 * ONE, unitPrice: 5 * ONE }],
      differences: 2,
    });
    expect(
      shop.refused("purchase.receiving.post", {
        id: receiving.id,
        version: receiving.version,
      })
    ).toMatchObject({ details: { reason: "extras" } });
    post(shop, receiving, { acceptExtras: true });
    expect(cost(shop, milk)).toBe(10 * ONE);
    expect(cost(shop, gift)).toBe(0);
    expect(shop.onHand(gift.id)).toBe(2 * ONE);
  });
});

describe("a list from a spreadsheet", () => {
  it("is read by its headings, with the prices people write", () => {
    const shop = openShop();
    const supplier = shop.supplier();
    const milk = shop.product({
      barcode: MILK,
      purchase_price: 24 * ONE,
      vat_rate: 2_000,
    });
    const input = {
      source: "sheet",
      supplier: supplier.id,
      number: "42",
      sheet: [
        ["Yıldız Toptan", null],
        ["Barkod", "Ürün Adı", "Miktar", "Birim Fiyat", "İskonto (%)", "KDV %"],
        [MILK, "Süt", 10, "1.250,50 TL", "10", 1],
        ["", "Bilinmeyen", "3", "", null, ""],
        ["", "", 5, 1, null, null],
        [MILK, "Sıfır", 0, 1, null, null],
      ],
    };
    const receiving = start(shop, input);
    expect(compare(shop, receiving).lines).toMatchObject([
      {
        product: milk.id,
        unitPrice: 1_250.5 * ONE,
        discountRate: 1_000,
        vatRate: 100,
        expected: 10 * ONE,
      },
      { product: null, name: "Bilinmeyen", vatRate: 2_000, unitPrice: null },
    ]);
    const refused = (sheet: unknown[][]) =>
      shop.refused("purchase.receiving.start", { ...input, number: "", sheet })
        .fields;
    expect(refused([["a", "b"]])).toMatchObject([{ field: "file" }]);
    expect(refused([["Kod", "Miktar"]])).toMatchObject([{ field: "file" }]);
    const plain = start(shop, {
      ...input,
      number: "",
      date: "2026-12-01",
      sheet: [
        ["Kod", "Adet"],
        [MILK, "x"],
        [MILK, 2],
        ["999", 1],
      ],
    });
    expect(plain.date).toBe("2026-12-01");
    expect(compare(shop, plain).lines).toMatchObject([
      { product: milk.id, unitPrice: 20 * ONE },
      { name: "999" },
    ]);
  });
});

describe("a receipt by hand", () => {
  it("makes its document from what was read and what the lines were given", () => {
    const shop = openShop();
    const supplier = shop.supplier();
    const milk = shop.product({
      barcode: MILK,
      purchase_price: 12 * ONE,
      vat_rate: 2_000,
    });
    const tea = shop.product();
    const receiving = start(shop, { source: "manual", supplier: supplier.id });
    expect(
      shop.refused("purchase.receiving.post", {
        id: receiving.id,
        version: receiving.version,
      })
    ).toMatchObject({ details: { reason: "nothingRead" } });
    scan(shop, receiving, MILK, { quantity: 5 * ONE });
    const extra = scan(shop, receiving, MILK);
    expect(extra.total).toBe(6 * ONE);
    shop.call("purchase.receiving.unscan", {
      id: receiving.id,
      scan: extra.scan,
    });
    expect(
      shop.refused("purchase.receiving.unscan", {
        id: receiving.id,
        scan: extra.scan,
      }).code
    ).toBe("WRONG_STATUS");
    expect(
      shop.refused("purchase.receiving.unscan", {
        id: receiving.id,
        scan: "yok",
      }).code
    ).toBe("NOT_FOUND");
    expect(
      shop.call<object[]>("purchase.receiving.scans", { id: receiving.id })
    ).toHaveLength(2);
    const line = (input: object) =>
      shop.call<Compared>("purchase.receiving.line", {
        id: receiving.id,
        ...input,
      });
    const [kept] = line({ product: milk.id }).lines;
    expect(kept).toMatchObject({ expected: 5 * ONE, unitPrice: 10 * ONE });
    const priced = line({
      line: kept!.line,
      unitPrice: 9 * ONE,
      discountRate: 1_000,
      quantity: 5 * ONE,
    });
    expect(priced.totals).toMatchObject({ subtotal: 4_050, payable: 4_860 });
    const added = line({
      product: tea.id,
      quantity: ONE,
      unitPrice: ONE,
      discountRate: 0,
    });
    expect(added.lines).toHaveLength(2);
    expect(
      shop.refused("purchase.receiving.line", { id: receiving.id, line: "yok" })
        .code
    ).toBe("NOT_FOUND");
    line({ line: added.lines[1]!.line, remove: true });
    line({ product: shop.product().id });
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      product: tea.id,
      quantity: 2 * ONE,
    });
    const checked = shop.call<Row>("purchase.receiving.check", {
      id: receiving.id,
      version: receiving.version,
    });
    expect(checked.status).toBe("checked");
    expect(
      shop.refused("purchase.receiving.post", {
        id: receiving.id,
        version: receiving.version,
      }).code
    ).toBe("CONFLICT");
    const done = post(shop, receiving);
    expect(done).toMatchObject({
      status: "posted",
      number: "ALS2026000000001",
    });
    expect(compare(shop, receiving).lines).toHaveLength(2);
    expect(shop.onHand(milk.id)).toBe(5 * ONE);
    expect(shop.onHand(tea.id)).toBe(2 * ONE);
    expect(owed(shop, supplier.id)).toBe(4_860);
    expect(
      shop.rows("purchase.receiving", {
        search: "als2026",
        filters: { status: ["posted"] },
        sort: { field: "date", direction: "asc" },
      })
    ).toHaveLength(1);
    expect(
      shop.call<{ hits?: object[] }>("shell.search", { text: "Yıldız" })
    ).toBeDefined();
    expect(shop.refused("purchase.receiving:save", {}).code).toBe("INVALID");
    expect(
      shop.refused("purchase.receiving:remove", {
        id: receiving.id,
        version: 9,
      }).code
    ).toBe("WRONG_STATUS");
    expect(shop.answer("purchase.receiving:get", "yok")).toMatchObject({
      ok: false,
    });
  });

  it("asks for a batch and its day, and reads boxes one by one", () => {
    const shop = openShop();
    const supplier = shop.supplier();
    const cheese = shop.product({ name: "Peynir", tracking: "lot" });
    const drug = shop.product({ name: "İlaç", tracking: "box", barcode: MILK });
    const ring = shop.product({ name: "Yüzük", tracking: "serial" });
    const receiving = start(shop, {
      source: "manual",
      supplier: supplier.id,
      number: "7",
    });
    const read = (input: object) => ({ id: receiving.id, ...input });
    const field = (input: object) =>
      shop.refused("purchase.receiving.scan", read(input)).fields[0]?.field;
    expect(field({ product: cheese.id })).toBe("lot");
    expect(field({ product: cheese.id, lot: "P1" })).toBe("expiresOn");
    expect(field({ product: ring.id })).toBe("code");
    expect(field({ product: drug.id })).toBe("code");
    expect(field({ code: "yok" })).toBe("code");
    expect(field({})).toBe("code");
    shop.call(
      "purchase.receiving.scan",
      read({
        product: cheese.id,
        lot: "P1",
        expiresOn: "2027-03-01",
        quantity: 4 * ONE,
      })
    );
    scan(shop, receiving, box("S1"));
    scan(shop, receiving, box("S2"));
    expect(field({ code: box("S1") })).toBe("code");
    post(shop, receiving);
    expect(shop.onHand(drug.id)).toBe(2 * ONE);
    expect(shop.rows("stock.lot")).toMatchObject([
      { lot_no: "P1", quantity: 4 * ONE },
      { lot_no: "L1", quantity: 2 * ONE, expires_on: "2028-01-31" },
    ]);
    const next = start(shop, { source: "manual", supplier: supplier.id });
    expect(
      shop.refused("purchase.receiving.scan", { id: next.id, code: box("S1") })
        .code
    ).toBe("CONFLICT");
    const cancelled = shop.call<Row>("purchase.receiving.cancel", {
      id: next.id,
      version: next.version,
      reason: "Vazgeçildi",
    });
    expect(cancelled.status).toBe("cancelled");
    // The boxes and the batch go back to their supplier.
    const [batch] = shop.rows("stock.lot");
    const back = shop.call<{
      document: string;
      number: string;
      payable: number;
    }>("purchase.return.create", {
      supplier: supplier.id,
      date: "2026-12-22",
      note: "Hasarlı",
      lines: [
        {
          product: cheese.id,
          quantity: ONE,
          lot: batch!.id,
          unitPrice: 10 * ONE,
        },
        { product: drug.id, quantity: ONE, code: box("S1") },
      ],
    });
    expect(back.number).toBe("IAD2026000000001");
    expect(shop.onHand(drug.id)).toBe(ONE);
    expect(shop.onHand(cheese.id)).toBe(3 * ONE);
    expect(owed(shop, supplier.id)).toBe(-back.payable);
    const papers = () =>
      shop
        .call<{
          rows: { type: string; status: string; receiving: string | null }[];
        }>("purchase.documents", { supplier: supplier.id })
        .rows.map(({ status, type }) => `${type} ${status}`)
        .sort();
    expect(papers()).toEqual([
      "purchase_invoice cancelled",
      "purchase_invoice final",
      "purchase_return final",
    ]);
    shop.call("purchase.return.cancel", {
      document: back.document,
      reason: "Vazgeçildi",
    });
    expect(shop.onHand(drug.id)).toBe(2 * ONE);
    expect(owed(shop, supplier.id)).toBe(0);
    expect(papers()).toContain("purchase_return cancelled");
    expect(
      shop.refused("purchase.return.cancel", { document: "yok", reason: "x" })
        .code
    ).toBe("NOT_FOUND");
    expect(
      shop.refused("purchase.return.create", {
        supplier: supplier.id,
        lines: [{ product: drug.id, quantity: ONE, code: "bilinmeyen" }],
      }).code
    ).toBe("INVALID");
  });
});

describe("a receipt for an order", () => {
  it("owes what came, leaves the rest on the order and takes more than was ordered too", () => {
    const shop = openShop();
    const supplier = shop.supplier();
    const [milk, jam, tea] = ["Süt", "Reçel", "Çay"].map((name) =>
      shop.product({ name, purchase_price: 12 * ONE, vat_rate: 2_000 })
    ) as [Row, Row, Row];
    const { orders } = shop.call<{ orders: [string] }>(
      "replenish.createOrders",
      {
        rows: [milk, jam].map(({ id }) => ({
          product: id,
          supplier: supplier.id,
          quantity: 10 * ONE,
        })),
      }
    );
    const id = orders[0];
    const { version } = shop.call<Row>("replenish.order:get", id);
    shop.call("replenish.order.finalize", { id, version });
    const waiting = () =>
      shop
        .call<{ waiting: number }[]>("replenish.order.lines", { id })
        .map((line) => line.waiting);
    const receive = (came: readonly (readonly [Row, number])[]) => {
      const receiving = start(shop, {
        source: "manual",
        supplier: supplier.id,
        order: id,
      });
      for (const [product, quantity] of came)
        shop.call("purchase.receiving.scan", {
          id: receiving.id,
          product: product.id,
          quantity: quantity * ONE,
        });
      return receiving;
    };

    const first = receive([
      [milk, 6],
      [tea, 1],
    ]);
    const open = compare(shop, first);
    // 6 milk and the tea nobody ordered, at 10 TL and 20 % VAT.
    expect(open).toMatchObject({
      differences: 3,
      totals: { subtotal: 7_000, payable: 8_400 },
      lines: [
        { expected: 10 * ONE, received: 6 * ONE, amount: 6_000 },
        { expected: 10 * ONE, received: 0, amount: 0 },
      ],
    });
    post(shop, first);
    expect(owed(shop, supplier.id)).toBe(8_400);
    expect(shop.onHand(milk.id)).toBe(6 * ONE);
    expect(waiting()).toEqual([4 * ONE, 10 * ONE]);

    // The rest comes with two more than were ordered: they are owed as well.
    const second = receive([
      [milk, 6],
      [jam, 10],
    ]);
    post(shop, second);
    expect(owed(shop, supplier.id)).toBe(8_400 + 19_200);
    expect(shop.onHand(milk.id)).toBe(12 * ONE);
    expect(waiting()).toEqual([0, 0]);
  });

  it("waits for what another open receipt of the order left, and shows the rest as more", () => {
    const shop = openShop();
    const supplier = shop.supplier();
    const milk = shop.product({ name: "Süt", purchase_price: 12 * ONE });
    const {
      orders: [id],
    } = shop.call<{ orders: string[] }>("replenish.createOrders", {
      rows: [
        {
          product: milk.id,
          supplier: supplier.id,
          quantity: 10 * ONE,
          unitPrice: 50 * ONE,
        },
      ],
    });
    const { version } = shop.call<Row>("replenish.order:get", id);
    shop.call("replenish.order.finalize", { id, version });
    const [first, second, third] = [1, 2, 3].map(() =>
      start(shop, { source: "manual", supplier: supplier.id, order: id })
    ) as [Row, Row, Row];
    const read = ({ id: receiving }: Row, quantity: number) =>
      shop.call("purchase.receiving.scan", {
        id: receiving,
        product: milk.id,
        quantity: quantity * ONE,
      });
    read(first, 6);
    read(second, 12);
    expect(compare(shop, second)).toMatchObject({
      lines: [{ expected: 10 * ONE, received: 12 * ONE, state: "surplus" }],
      totals: { subtotal: 60_000 },
    });
    post(shop, first);
    // Seen before it is made final; what came is owed whole, at the order's price.
    expect(compare(shop, second)).toMatchObject({
      lines: [
        {
          expected: 4 * ONE,
          received: 12 * ONE,
          state: "surplus",
          amount: 60_000,
        },
      ],
      differences: 1,
      totals: { subtotal: 60_000 },
    });
    const before = owed(shop, supplier.id);
    post(shop, second);
    expect(compare(shop, second).lines).toMatchObject([
      { quantity: 4 * ONE, amount: 20_000 },
      { quantity: 8 * ONE, amount: 40_000 },
    ]);
    expect(owed(shop, supplier.id) - before).toBe(before * 2);
    expect(shop.onHand(milk.id)).toBe(18 * ONE);
    expect(shop.call<Row>("replenish.order:get", id).status).toBe("completed");

    // "Hepsi geldi" adds nothing the order does not wait for, and what is read is a line of its own.
    expect(
      shop.call("purchase.receiving.fill", { id: third.id })
    ).toMatchObject({ filled: 0 });
    read(third, 1);
    post(shop, third);
    expect(compare(shop, third).lines).toMatchObject([{ quantity: ONE }]);

    // A receipt whose order was cancelled meanwhile still opens; it is not made final.
    const {
      orders: [gone],
    } = shop.call<{ orders: string[] }>("replenish.createOrders", {
      rows: [{ product: milk.id, supplier: supplier.id, quantity: ONE }],
    });
    shop.call("replenish.order.finalize", {
      id: gone,
      version: shop.call<Row>("replenish.order:get", gone).version,
    });
    const late = start(shop, {
      source: "manual",
      supplier: supplier.id,
      order: gone,
    });
    read(late, 1);
    shop.call("replenish.order.cancel", { id: gone, reason: "Vazgeçildi" });
    expect(compare(shop, late)).toMatchObject({ lines: [{ expected: ONE }] });
    expect(
      shop.refused("purchase.receiving.post", {
        id: late.id,
        version: late.version,
      }).message
    ).not.toBe("");
  });
});

describe("the net cost", () => {
  it("spreads the free goods and the discount over what comes", () => {
    const shop = openShop();
    const net = (input: object) => shop.call("purchase.netCost", input);
    expect(net({ listPrice: 100 * ONE })).toEqual({ netCost: 100 * ONE });
    expect(
      net({
        listPrice: 110 * ONE,
        discount: 1_000,
        bonusBase: 10 * ONE,
        bonus: ONE,
      })
    ).toEqual({ netCost: 90 * ONE });
  });
});

describe("gold bought for the counter", () => {
  it("takes no VAT on the bullion: by hand none, from a file on what the supplier says", () => {
    const shop = openJeweller();
    const supplier = shop.save("party.contact", {
      name: "Kapalıçarşı Zincir",
      kind: "wholesaler",
      tax_number: "1234567890",
    });
    const quarter = shop.gold("coin");
    const written = start(shop, { source: "manual", supplier: supplier.id });
    shop.call("purchase.receiving.line", {
      id: written.id,
      product: quarter.id,
      quantity: 2 * ONE,
      unitPrice: 9_500 * ONE,
    });
    shop.call("purchase.receiving.fill", { id: written.id });
    post(shop, written);
    expect(owed(shop, supplier.id)).toBe(1_900_000);
    expect(cost(shop, quarter)).toBe(9_500 * ONE);
    expect(shop.call("catalog.product:get", quarter.id)).toMatchObject({
      purchase_price: 9_500 * ONE,
    });

    // Three coins of 10.000 lira, 600 of them the labour VAT is on.
    const xml = invoiceXml([
      { name: "Çeyrek", quantity: 3, price: 10_000, special: 600 },
    ]);
    const filed = start(shop, { source: "xml", xml });
    const { line } = compare(shop, filed).lines[0]!;
    shop.call("purchase.receiving.mapItem", {
      id: filed.id,
      line,
      product: quarter.id,
    });
    const said = (values: object) =>
      shop.call("purchase.receiving.line", { id: filed.id, line, ...values });
    expect(said({ discountRate: 0 })).toMatchObject({
      totals: { vat: 12_000 },
    });
    // One coin did not come: its share of the base goes with it.
    expect(said({ quantity: 2 * ONE })).toMatchObject({
      totals: { vat: 8_000 },
    });
    // The base is the supplier's own statement: no choice at the end moves it.
    expect(
      sayVat(shop, filed, () => ({ vatRate: 0, exemptionCode: "351" }))
    ).toMatchObject({ totals: { vat: 8_000 } });
  });
});

describe("the VAT at the end of a receipt", () => {
  it("is the cards', also of what was read and not priced yet", () => {
    const shop = openShop();
    const milk = shop.product({
      barcode: MILK,
      purchase_price: 12 * ONE,
      vat_rate: 2_000,
    });
    const receiving = start(shop, {
      source: "manual",
      supplier: shop.supplier().id,
    });
    scan(shop, receiving, MILK, { quantity: 10 * ONE });
    const open = compare(shop, receiving);
    expect(open.totals).toMatchObject({ subtotal: 10_000, vat: 2_000 });
    expect(Object.values(open.cardRates)).toEqual([2_000]);

    // The supplier has it at 10 %, a kuruş more than it comes to.
    const said = sayVat(shop, receiving, () => ({ vatRate: 1_000 }), {
      rate: 1_000,
      difference: 1,
      base: 10_000,
    });
    expect(said.totals).toMatchObject({ vat: 1_001, payable: 11_001 });
    expect(said.extras).toEqual([]);
    post(shop, receiving);
    expect(compare(shop, receiving).totals).toMatchObject({
      subtotal: 10_000,
      vat: 1_001,
      payable: 11_001,
    });
    const { id } = shop
      .rows("party.contact")
      .find(({ kind }) => kind === "supplier")!;
    expect(owed(shop, id)).toBe(11_001);
    // What the goods cost has no VAT in it, and the card keeps its own rate.
    expect(cost(shop, milk)).toBe(10 * ONE);
    expect(shop.call("catalog.product:get", milk.id)).toMatchObject({
      vat: { sale: { rate: 2_000 } },
      purchase_price: 12 * ONE,
    });
  });

  it("takes one rate for the lines without a card, until each has its product", () => {
    const shop = openShop();
    const milk = shop.product({ vat_rate: 100 });
    shop.call("core.settings.save", {
      key: "company.vat_rate",
      value: 1_000,
    });
    const receiving = start(shop, {
      source: "sheet",
      supplier: shop.supplier().id,
      number: "A1",
      sheet: [
        ["Kod", "Ürün adı", "Adet", "Birim fiyat"],
        ["X1", "Süt koli", 1, 100],
        ["X2", "Nakliye", 1, 50],
      ],
    });
    const { lines, totals } = compare(shop, receiving);
    // The company's own rate until the paper says another.
    expect(totals.vat).toBe(1_500);
    expect(sayVat(shop, receiving, () => ({ vatRate: 2_000 })).totals.vat).toBe(
      3_000
    );
    sayVat(shop, receiving, () => ({ vatRate: 1_000 }));
    shop.call("purchase.receiving.mapItem", {
      id: receiving.id,
      line: lines[0]!.line,
      product: milk.id,
    });
    expect(
      compare(shop, receiving).draft.lines.map(({ vatRate }) => vatRate)
    ).toEqual([100, 1_000]);
    // Without VAT a line is kept with its reason, and a withheld part is the buyer's.
    sayVat(shop, receiving, (_line, index) =>
      index === 0 ? { vatRate: 0 } : { withholding: { code: "624" } }
    );
    expect(compare(shop, receiving).draft.lines).toMatchObject([
      { vatRate: 0, exemptionCode: "351" },
      { vatRate: 1_000, withholding: { code: "624" } },
    ]);
  });
});
