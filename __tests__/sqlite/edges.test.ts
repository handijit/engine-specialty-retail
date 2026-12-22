// What the module tests leave out: records that are not there, empty searches, the services other
// packages ask the engine for, and the paths the counter will use.
import {
  defineRetailProgram,
  MODULE_LIST,
  SERVICE_RECORDS,
} from "@handijitcom/engine-specialty-retail";
import { describe, expect, it } from "vitest";

import { createGoods } from "../../lib/sqlite/goods";
import { sheetLines } from "@handijitcom/engine-specialty-retail";
import { invoiceXml } from "../support/invoice";
import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

const CODE = "8690000000012";
const GS = "\u001D";

const receiveBox = (shop: Shop, serial: string, extra: object = {}) => {
  const receiving = shop.call<Row>("purchase.receiving.start", {
    source: "manual",
    supplier: shop.supplier("Ecza Deposu").id,
  });
  shop.call("purchase.receiving.scan", {
    id: receiving.id,
    code: `]d2010${CODE}21${serial}${GS}1727013110K1`,
  });
  return shop.call<Row>("purchase.receiving.post", {
    id: receiving.id,
    version: receiving.version,
    ...extra,
  });
};

/** Short lists without a search field. */
const UNSEARCHED = new Set(["catalog.barcode-rule", "pricing.margin"]);

describe("every record", () => {
  it("says when a row is not there and lists nothing for an unknown word", () => {
    const shop = openShop();
    for (const { channel } of SERVICE_RECORDS) {
      expect({
        channel,
        code: shop.refusal(
          `${channel as string}:get`,
          "01a29b71-dc29-72c8-b4b5-9d80f02adbec"
        ),
      }).toEqual({ channel, code: "NOT_FOUND" });
      if (!UNSEARCHED.has(channel as string))
        expect({
          channel,
          found: shop.rows(channel as string, { search: "bulunmayan" }),
        }).toEqual({ channel, found: [] });
    }
  });

  it("lists in both directions", () => {
    const shop = openShop();
    for (const definition of SERVICE_RECORDS) {
      const { channel, list } = definition as unknown as {
        channel: string;
        list: { defaultSort: { field: string } };
      };
      for (const direction of ["asc", "desc"])
        expect(
          shop.rows(channel, {
            sort: { field: list.defaultSort.field, direction },
          })
        ).toBeInstanceOf(Array);
    }
  });
});

describe("the search", () => {
  it("finds a count, a receipt, an order, a return list, a piece and a supplier", () => {
    const shop = openShop();
    const supplier = shop.supplier("Yılmaz Toptan");
    shop.save("party.contact", { name: "Yılmaz Can", kind: "customer" });
    const ring = shop.product({ name: "Yüzük", tracking: "serial" });
    shop.save("stock.unit", {
      product: ring.id,
      code: "YZ-1",
      gross: 4 * ONE,
      net: 4 * ONE,
    });
    shop.call("count.session.open", {});
    shop.call("purchase.receiving.start", {
      source: "manual",
      supplier: supplier.id,
    });
    shop.call("replenish.createOrders", {
      rows: [
        {
          product: shop.product({ name: "Çay" }).id,
          supplier: supplier.id,
          quantity: ONE,
        },
      ],
    });
    shop.save("expiry.return-list", { supplier: supplier.id });
    const find = (query: string) =>
      shop
        .call<{ kind: string; title: string }[]>("shell.search", {
          text: query,
        })
        .map(({ kind, title }) => `${kind}: ${title}`);
    expect(find("yılmaz").sort()).toEqual([
      "contact: Yılmaz Can",
      "purchase_order: Taslak sipariş",
      "receiving: Taslak mal kabul",
      "return_list: IL00001",
      "supplier: Yılmaz Toptan",
    ]);
    expect(find("SY000")).toContain("count_session: SY00001");
    expect(find("YZ-1")).toContain("unit: YZ-1");
  });
});

describe("the limits and the modules", () => {
  it("says whether a value goes over its limit", () => {
    const shop = openShop();
    const check = (value: number) =>
      shop.call("core.limit.check", { topic: "count_difference", value });
    expect(check(50_000)).toEqual({ exceeded: false, limit: 50_000 });
    expect(check(50_001)).toMatchObject({ exceeded: true });
  });

  it("opens with only the modules a program has", () => {
    const shop = openShop({
      program: defineRetailProgram({
        id: "small",
        name: "Small",
        glyph: "program-frame",
        modules: MODULE_LIST.filter((module) =>
          ["core", "party", "catalog", "shell"].includes(module)
        ),
      }),
    });
    expect(
      shop.read("SELECT * FROM stock_warehouse WHERE kind = 'store'")
    ).toEqual([]);
    expect(shop.refusal("stock.enter", {})).toBe("ENGINE_MODULE_OFF");
  });
});

describe("goods that were sold", () => {
  it("are not sold twice, counted or taken off the books", () => {
    const shop = openShop();
    const drug = shop.product({ name: "İlaç", barcode: CODE, tracking: "box" });
    receiveBox(shop, "S1");
    const { engine } = shop;
    const serial = engine.stock.serials.find(
      engine.variantOf(drug.id).variantId,
      "S1"
    ) as { id: string };
    const goods = createGoods(engine);
    const leave = (no: string, kind: string) =>
      goods.leave({ type: "test.sale", id: no }, [
        {
          head: engine.variantOf(drug.id),
          warehouse: engine.shop(),
          quantity: ONE,
          serialId: serial.id,
          kind,
        } as never,
      ]);
    leave("1", "issue");
    expect(() => leave("2", "issue")).toThrow(
      expect.objectContaining({ code: "ALREADY_SOLD" }) as Error
    );
    const session = shop.call<Row>("count.session.open", {});
    expect(
      shop.refused("count.entry.add", {
        session: session.id,
        code: `]d2010${CODE}21S1${GS}1727013110K1`,
      }).message
    ).toBe("S1 satılmış görünüyor.");
    expect(
      shop.refused("count.entry.add", {
        session: session.id,
        code: `]d2010${CODE}21S9${GS}1727013110K1`,
      }).message
    ).toMatch(/bu kutu kayıtlı değil/);
  });
});

describe("the parties of the documents", () => {
  it("print a supplier's card and move with a merged account", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt" });
    const [first, second] = ["A Toptan", "B Toptan"].map((name) =>
      shop.save("party.contact", {
        name,
        kind: "supplier",
        tax_number: name.startsWith("A") ? "1234567890" : null,
        tax_office: "Kadıköy",
        phone: "0532 000 00 00",
      })
    ) as [Row, Row];
    const order = (supplier: Row) =>
      (
        shop.call<{ orders: string[] }>("replenish.createOrders", {
          rows: [{ product: milk.id, supplier: supplier.id, quantity: ONE }],
        }).orders as [string]
      )[0];
    const id = order(second);
    const terms = (supplier: Row, days: readonly string[]) => {
      for (const day of days)
        shop.save("replenish.supplier-term", {
          supplier: supplier.id,
          product: milk.id,
          list_price: ONE,
          valid_from: day,
        });
    };
    terms(first, ["2026-01-01"]);
    terms(second, ["2026-01-01", "2026-02-01"]);
    const list = shop.save("expiry.return-list", { supplier: second.id });
    const { engine } = shop;
    engine.party.contacts.merge({
      keepId: first.id,
      mergeId: second.id,
      mergeVersion: second.version,
    } as never);
    expect(engine.documents.get(id)?.accountId).toBe(
      engine.accountOf(first.id)
    );
    expect(shop.call("expiry.return-list:get", list.id)).toMatchObject({
      supplier: first.id,
    });
    expect(
      shop.rows("replenish.supplier-term").map((row) => row.supplier)
    ).toEqual([first.id, first.id]);
  });
});

describe("a receipt of goods", () => {
  it("tells the notice lists which boxes came", () => {
    const shop = openShop();
    shop.product({ name: "İlaç", barcode: CODE, tracking: "box" });
    const heard: object[] = [];
    shop.engine.registry.receivedListeners.push((received) =>
      heard.push(...received.boxes)
    );
    receiveBox(shop, "S1");
    expect(heard).toEqual([
      expect.objectContaining({ serialNo: "S1", expiresOn: "2027-01-31" }),
    ]);
  });

  it("asks for shelf labels only where the shelf was empty, leaves followed goods to be read", () => {
    const shop = openShop();
    const supplier = shop.supplier();
    const milk = shop.product({ name: "Süt" });
    const jam = shop.product({ name: "Reçel", tracking: "lot" });
    shop.call("stock.enter", { product: milk.id, quantity: ONE });
    shop.call("labels.clear");
    const order = shop.call<{ orders: [string] }>("replenish.createOrders", {
      rows: [milk, jam].map(({ id }) => ({
        product: id,
        supplier: supplier.id,
        quantity: 2 * ONE,
      })),
    }).orders[0];
    const { version } = shop.call<Row>("replenish.order:get", order);
    shop.call("replenish.order.finalize", { id: order, version });
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: supplier.id,
      order,
    });
    expect(shop.call("purchase.receiving.fill", { id: receiving.id })).toEqual({
      filled: 1,
      waiting: 1,
    });
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      product: jam.id,
      quantity: 2 * ONE,
      lot: "R",
      expiresOn: "2027-05-01",
    });
    shop.call("purchase.receiving.post", {
      id: receiving.id,
      version: shop.call<Row>("purchase.receiving:get", receiving.id).version,
      shelfLabels: true,
    });
    expect(shop.rows("labels.queue").map((row) => row.product_name)).toEqual([
      "Reçel",
    ]);
    expect(
      shop
        .call<{ waiting: number }[]>("replenish.order.lines", { id: order })
        .map(({ waiting }) => waiting)
    ).toEqual([0, 0]);
  });

  it("maps an unknown line by name alone and refuses a unit the product has not", () => {
    const shop = openShop();
    const supplier = shop.supplier();
    const milk = shop.product({ name: "Süt" });
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "xml",
      xml: invoiceXml([{ name: "SUT", quantity: 1, price: 10 }]),
      supplier: supplier.id,
    });
    const { line } = shop.call<{ lines: [{ line: string }] }>(
      "purchase.receiving.compare",
      { id: receiving.id }
    ).lines[0];
    const map = { id: receiving.id, line, product: milk.id };
    expect(
      shop.refused("purchase.receiving.mapItem", { ...map, productUnit: "yok" })
        .fields[0]?.field
    ).toBe("productUnit");
    expect(
      shop.call("outputs.render", {
        output: "receiving-slip",
        record: receiving.id,
      })
    ).toMatchObject({ title: "Mal kabul fişi · ABC2026000000001" });
    expect(shop.call("purchase.receiving.mapItem", map)).toMatchObject({
      unmapped: 0,
    });
  });
});

describe("small choices", () => {
  it("keeps what was not said: a rule's scopes, a pinned price, a card's shelf", () => {
    const shop = openShop();
    const group = shop.group("Genel");
    const rule = shop.save("pricing.rule", {
      code: "R1",
      name: "Sabit",
      scopes: [{ type: "group", record: group }],
    });
    const renamed = shop.save("pricing.rule", { name: "Sabit fiyat" }, rule);
    expect(renamed.scopes).toHaveLength(1);
    expect(
      shop.save("pricing.rule", { scopes: renamed.scopes }, renamed).scopes
    ).toHaveLength(1);
    expect(shop.save("pricing.rule", { scopes: null }, renamed).scopes).toEqual(
      []
    );
    expect(
      shop.call("pricing.rate.pin", {
        key: "HAS",
        sell: 4_000 * ONE,
        reason: "Piyasa kapalı",
      })
    ).toEqual({});
    expect(shop.call("pricing.rate.current", { key: "HAS" })).toMatchObject({
      buy: null,
      sell: 4_000 * ONE,
      pinned: true,
    });
    const milk = shop.product({ shelf: "A1" });
    const cleared = shop.save("catalog.product", { critical: ONE }, milk);
    expect(cleared).toMatchObject({ critical: ONE, shelf: "A1" });
    expect(
      shop.save(
        "catalog.product",
        { critical: null, order_multiple: null },
        cleared
      )
    ).toMatchObject({ critical: null, order_multiple: null });
  });

  it("leaves a price that a change does not move", () => {
    const shop = openShop();
    const milk = shop.product();
    expect(
      shop.call("pricing.bulkChange.preview", {
        products: [milk.id],
        change: { kind: "percent", percent: 1 },
        step: 100,
      })
    ).toMatchObject({ total: 0, isEmpty: true });
  });

  it("says the units of a card's barcodes", () => {
    const shop = openShop();
    const milk = shop.product({ barcode: CODE });
    shop.call("catalog.product.addBarcode", {
      product: milk.id,
      code: "18690000000002",
      unit: "koli",
      factor: 12 * ONE,
    });
    expect(
      shop.call<{ unit: string | null; factor: number }[]>(
        "catalog.product.barcodes",
        { product: milk.id }
      )
    ).toEqual([
      expect.objectContaining({ unit: null, factor: ONE }),
      expect.objectContaining({ unit: "Koli", factor: 12 * ONE }),
    ]);
  });
});

describe("a product that goes", () => {
  const remove = (shop: Shop, { id }: Row) => {
    const { version } = shop.call<Row>("catalog.product:get", id);
    return { id, version };
  };

  it("takes its waiting labels, quick key and terms with it", () => {
    const shop = openShop();
    const milk = shop.product();
    shop.save("replenish.supplier-term", {
      supplier: shop.supplier().id,
      product: milk.id,
      list_price: ONE,
      valid_from: "2026-01-01",
    });
    expect(shop.rows("labels.queue")).toHaveLength(1);
    const printed = shop.product();
    const old = shop.rows("labels.queue", { search: printed.name })[0] as Row;
    shop.call("labels.print", { ids: [old.id] });
    shop.call("catalog.product:remove", remove(shop, printed));
    expect(shop.refused("labels.print", { ids: [old.id] }).message).toBe(
      "Ürün bulunamadı."
    );
    shop.call("catalog.product:remove", remove(shop, milk));
    expect(shop.rows("labels.queue", { filters: { printed: false } })).toEqual(
      []
    );
    expect(shop.rows("replenish.supplier-term")).toEqual([]);
    const ring = shop.product({ tracking: "serial" });
    const piece = shop.save("stock.unit", {
      product: ring.id,
      gross: ONE,
      net: ONE,
    });
    shop.call("labels.clear");
    shop.call("labels.enqueue", { units: [piece.id] });
    shop.call("stock.unit:remove", { id: piece.id, version: piece.version });
    expect(shop.rows("labels.queue", { filters: { printed: false } })).toEqual(
      []
    );
  });

  it("stays while a paper lists it", () => {
    const shop = openShop();
    const milk = shop.product();
    shop.call("replenish.createOrders", {
      rows: [{ product: milk.id, supplier: shop.supplier().id, quantity: ONE }],
    });
    const tea = shop.product();
    const session = shop.call<Row>("count.session.open", {});
    shop.call("count.entry.set", {
      session: session.id,
      product: tea.id,
      total: ONE,
    });
    expect(
      shop.refused("catalog.product:remove", remove(shop, milk)).message
    ).toMatch(/sipariş ya da fatura/);
    expect(
      shop.refused("catalog.product:remove", remove(shop, tea)).message
    ).toMatch(/sayım/);
  });
});

describe("the rest of the paths", () => {
  it("keeps a supplier an order was given to", () => {
    const shop = openShop();
    const supplier = shop.supplier();
    const { orders } = shop.call<{ orders: [string] }>(
      "replenish.createOrders",
      {
        rows: [
          { product: shop.product().id, supplier: supplier.id, quantity: ONE },
        ],
      }
    );
    const answer = shop.answer("party.contact:remove", {
      id: supplier.id,
      version: supplier.version,
    });
    expect(answer).toMatchObject({ ok: false });
    expect(shop.engine.documents.get(orders[0])).not.toBeNull();
    const unused = shop.supplier("Başka Toptan");
    shop.call("party.contact:remove", {
      id: unused.id,
      version: unused.version,
    });
    expect(shop.rows("party.contact")).toHaveLength(1);
  });

  it("prints a discount label again after the discount ended", () => {
    const shop = openShop();
    const milk = shop.product({ tracking: "lot" });
    const enter = () =>
      shop.call("stock.enter", {
        product: milk.id,
        quantity: ONE,
        lot: "A",
        expires_on: "2026-12-25",
      });
    enter();
    const { lot } = shop.call<{ rows: [{ lot: string }] }>("expiry.list", {})
      .rows[0];
    shop.call("labels.clear");
    shop.call("expiry.discount", { lots: [lot], percent: 3_000 });
    const [label] = shop.rows("labels.queue") as [Row];
    shop.call("labels.print", {});
    shop.call("expiry.discount.end", { lots: [lot] });
    const { sheets } = shop.call<{ sheets: [{ html: string }] }>(
      "labels.print",
      { ids: [label.id] }
    );
    expect(sheets[0].html).toContain("70,00 TL");
    shop.call("expiry.discount", { lots: [lot], percent: 2_000 });
    shop.call("expiry.discount.end", { lots: [lot] });
    expect(shop.rows("labels.queue", { filters: { printed: false } })).toEqual(
      []
    );
  });

  it("counts a picked list, and says when the product is unknown", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt" });
    const tea = shop.product({ name: "Çay" });
    for (const { id } of [milk, tea])
      shop.call("stock.enter", { product: id, quantity: ONE });
    const session = shop.call<Row>("count.session.open", {
      scope: "list",
      ids: [tea.id],
    });
    expect(
      shop
        .call<{ missing: { name: string }[] }>("count.session.diff", {
          session: session.id,
        })
        .missing.map(({ name }) => name)
    ).toEqual(["Çay"]);
    expect(
      shop.refused("count.entry.set", {
        session: session.id,
        product: session.id,
        total: ONE,
      }).code
    ).toBe("NOT_FOUND");
  });

  it("knows nothing of a GS1 code of an unknown product", () => {
    const shop = openShop();
    expect(
      shop.call("catalog.scan.resolve", { code: "]d20108690000000999" })
    ).toBeNull();
  });

  it("reads a sheet of names and quantities, skipping empty rows", () => {
    expect(
      sheetLines([
        ["Ürün", "Miktar"],
        ["Süt", 2],
        ["", 3],
      ])
    ).toMatchObject([{ code: "", name: "Süt", quantity: 2 * ONE }]);
    expect(
      sheetLines([
        ["Barkod", "Miktar"],
        ["8690", 2],
        [null, 3],
      ])
    ).toMatchObject([{ code: "8690", name: "" }]);
  });

  it("reads a price list: the consumer's price, or the only one it has", () => {
    const priced = (...sheet: (string | number)[][]) =>
      sheetLines(sheet, "price")?.map(({ code, price }) => [code, price]);
    expect(
      priced(
        ["Barkod", "Birim fiyat", "Satış fiyatı"],
        ["8690", 10, "1.012,50 TL"],
        ["8691", 7, ""],
        ["8692", "", ""]
      )
    ).toEqual([
      ["8690", 1_012.5 * ONE],
      ["8691", 7 * ONE],
    ]);
    expect(priced(["Barkod", "Miktar"], ["8690", 1])).toBeUndefined();
  });

  it("takes the cheaper of two suppliers and what is on the way", () => {
    const shop = openShop();
    const milk = shop.product({ critical: 5 * ONE });
    const [cheap, dear] = ["Ucuz", "Pahalı"].map((name) =>
      shop.supplier(name)
    ) as [Row, Row];
    [cheap, dear].forEach((supplier, at) =>
      shop.save("replenish.supplier-term", {
        supplier: supplier.id,
        product: milk.id,
        list_price: (10 + at) * ONE,
        due_days: at === 0 ? 30 : 0,
        valid_from: "2026-01-01",
      })
    );
    const { orders } = shop.call<{ orders: [string] }>(
      "replenish.createOrders",
      { rows: [{ product: milk.id, supplier: cheap.id, quantity: ONE }] }
    );
    const { version } = shop.call<Row>("replenish.order:get", orders[0]);
    shop.call("replenish.order.finalize", { id: orders[0], version });
    expect(
      shop.call<{ rows: object[] }>("replenish.suggest", {}).rows
    ).toMatchObject([{ supplierName: "Ucuz", onOrder: ONE }]);
    expect(
      shop.call<{ text: string }>("replenish.export", { id: orders[0] }).text
    ).toContain("\r\n;");
  });

  it("sends a list back on a given day, keeps a piece's shelf", () => {
    const shop = openShop();
    const supplier = shop.supplier();
    const milk = shop.product({ tracking: "lot" });
    shop.call("stock.enter", {
      product: milk.id,
      quantity: ONE,
      lot: "A",
      expires_on: "2026-12-25",
    });
    const { lot } = shop.call<{ rows: [{ lot: string }] }>("expiry.list", {})
      .rows[0];
    const list = shop.save("expiry.return-list", { supplier: supplier.id });
    shop.call("expiry.returnList.add", {
      list: list.id,
      rows: [{ lot, quantity: ONE }],
    });
    const final = shop.call<Row>("expiry.returnList.status", {
      id: list.id,
      version: shop.call<Row>("expiry.return-list:get", list.id).version,
      status: "final",
    });
    expect(
      shop.call("expiry.returnList.convert", {
        id: list.id,
        version: final.version,
        date: "2026-12-21",
      })
    ).toMatchObject({ status: "converted" });
    const ring = shop.product({ tracking: "serial" });
    const piece = shop.save("stock.unit", {
      product: ring.id,
      gross: ONE,
      net: ONE,
      shelf: "V1",
    });
    expect(
      shop.save("stock.unit", { note: "Tamirden geldi" }, piece)
    ).toMatchObject({ shelf: "V1", note: "Tamirden geldi" });
  });

  it("names the supplier a product's policy says", () => {
    const shop = openShop();
    const supplier = shop.supplier("Süt Evi");
    const milk = shop.product();
    const { engine } = shop;
    engine.stock.policies.save({
      variantId: engine.variantOf(milk.id).variantId,
      warehouseId: engine.shop(),
      supplierId: engine.accountOf(supplier.id),
    } as never);
    expect(
      JSON.stringify(shop.call("stock.item.view", { product: milk.id }))
    ).toContain("Süt Evi");
  });
});
