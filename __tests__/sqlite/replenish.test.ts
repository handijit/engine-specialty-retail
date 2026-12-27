import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

type Suggested = {
  product: string;
  quantity: number;
  supplier: string | null;
  supplierName: string | null;
  unitPrice: number;
  onOrder: number;
  sold: number;
};
const suggest = (shop: Shop, input: object = {}) =>
  shop.call<{ total: number; rows: Suggested[] }>("replenish.suggest", input)
    .rows;
const term = (
  shop: Shop,
  supplier: Row,
  product: Row,
  values: object,
  row?: Row
) =>
  shop.save(
    "replenish.supplier-term",
    {
      supplier: supplier.id,
      product: product.id,
      list_price: 10 * ONE,
      valid_from: "2026-01-01",
      ...values,
    },
    row
  );

describe("a supplier's terms", () => {
  it("say the net cost and start once a day", () => {
    const shop = openShop();
    const milk = shop.product();
    const depot = shop.supplier();
    const row = term(shop, depot, milk, {
      list_price: 110 * ONE,
      discount: 1_000,
      bonus_base: 10 * ONE,
      bonus: ONE,
    });
    expect(row).toMatchObject({
      net_cost: 90 * ONE,
      supplier_name: "Yıldız Toptan",
    });
    const field = (values: object) =>
      shop.refused("replenish.supplier-term:save", {
        supplier: depot.id,
        product: milk.id,
        list_price: ONE,
        valid_from: "2026-02-01",
        ...values,
      }).fields[0]?.field;
    expect(field({ valid_from: "2026-01-01" })).toBe("valid_from");
    expect(field({ bonus: ONE })).toBe("bonus_base");
    expect(field({ bonus_base: ONE })).toBe("bonus");
    expect(field({ valid_to: "2026-01-15" })).toBe("valid_to");
    expect(term(shop, depot, milk, { discount: 0 }, row).net_cost).toBe(
      9.0909 * ONE
    );
    expect(
      shop.rows("replenish.supplier-term", {
        filters: { supplier: [depot.id], product: [milk.id] },
        sort: { field: "valid_from", direction: "asc" },
      })
    ).toHaveLength(1);
    const [now] = shop.rows("replenish.supplier-term");
    shop.call("replenish.supplier-term:remove", {
      id: now!.id,
      version: now!.version,
    });
    expect(shop.answer("replenish.supplier-term:get", now!.id)).toMatchObject({
      ok: false,
    });
  });
});

describe("the order suggestion", () => {
  it("fills to the level in whole cartons from the cheapest supplier", () => {
    const shop = openShop();
    const food = shop.group("Gıda");
    const milk = shop.product({
      name: "Süt",
      group: shop.group("Süt", food),
      critical: 10 * ONE,
      order_multiple: 12 * ONE,
    });
    const tea = shop.product({
      name: "Çay",
      critical: 2 * ONE,
      purchase_price: 5.05 * ONE,
      vat_rate: 100,
    });
    const salt = shop.product({ name: "Tuz" });
    shop.product({ name: "Bol", critical: ONE });
    shop.call("stock.enter", { product: milk.id, quantity: 4 * ONE });
    const dear = shop.supplier("Pahalı");
    const cheap = shop.supplier("Ucuz");
    term(shop, dear, milk, { list_price: 9 * ONE });
    term(shop, dear, milk, { list_price: 12 * ONE, valid_from: "2026-06-01" });
    term(shop, cheap, milk, { list_price: 11 * ONE });
    term(shop, cheap, tea, { list_price: ONE, valid_to: "2026-02-01" });
    const note = shop.save("replenish.shortage", {
      product: salt.id,
      quantity: 3 * ONE,
      note: "Bitti",
    });
    const rows = suggest(shop);
    expect(rows.map(({ product }) => product)).toEqual(
      expect.arrayContaining([milk.id, tea.id, salt.id])
    );
    const of = (row: Row) => rows.find(({ product }) => product === row.id);
    expect(of(milk)).toMatchObject({
      quantity: 12 * ONE,
      supplier: cheap.id,
      supplierName: "Ucuz",
      unitPrice: 11 * ONE,
    });
    expect(of(tea)).toMatchObject({
      quantity: 3 * ONE,
      supplier: null,
      unitPrice: 5 * ONE,
    });
    expect(of(salt)).toMatchObject({ quantity: 3 * ONE });
    expect(suggest(shop, { groups: [food] })).toHaveLength(1);

    const { orders } = shop.call<{ orders: string[] }>(
      "replenish.createOrders",
      {
        deliveryDate: "2026-12-24",
        rows: [
          {
            product: milk.id,
            supplier: cheap.id,
            quantity: 12 * ONE,
            unitPrice: 11 * ONE,
          },
          { product: salt.id, supplier: cheap.id, quantity: 3 * ONE },
          { product: tea.id, supplier: dear.id, quantity: 3 * ONE },
        ],
      }
    );
    expect(orders).toHaveLength(2);
    expect(shop.call<Row>("replenish.shortage:get", note.id).status).toBe(
      "ordered"
    );
    expect(suggest(shop)).toHaveLength(1);
    const order = shop.call<Row>("replenish.order:get", orders[0]);
    expect(order).toMatchObject({
      status: "draft",
      party_name: "Ucuz",
      delivery_date: "2026-12-24",
    });
    const lines = (id: string) =>
      shop.call<Row[]>("replenish.order.lines", { id });
    expect(lines(order.id)).toMatchObject([
      { name: "Süt", quantity: 12 * ONE, waiting: 12 * ONE, amount: 13_200 },
      { name: "Tuz" },
    ]);
    shop.call("replenish.order.saveLines", {
      id: order.id,
      version: order.version,
      rows: [{ product: milk.id, quantity: 24 * ONE, unitPrice: 11 * ONE }],
    });
    const draft = shop.call<Row>("replenish.order:get", order.id);
    const final = shop.call<Row>("replenish.order.finalize", {
      id: draft.id,
      version: draft.version,
    });
    expect(final).toMatchObject({
      status: "final",
      number: "SIP2026000000001",
    });

    // Half of it comes, then the rest.
    const receive = (number: string, quantity: number) => {
      const receiving = shop.call<Row>("purchase.receiving.start", {
        source: "manual",
        supplier: cheap.id,
        order: order.id,
        number,
      });
      const compared = shop.call<{ lines: { line: string }[] }>(
        "purchase.receiving.compare",
        {
          id: receiving.id,
        }
      );
      shop.call("purchase.receiving.line", {
        id: receiving.id,
        line: compared.lines[0]!.line,
        quantity: quantity * ONE,
      });
      shop.call("purchase.receiving.fill", { id: receiving.id });
      const { version } = shop.call<Row>(
        "purchase.receiving:get",
        receiving.id
      );
      shop.call("purchase.receiving.post", { id: receiving.id, version });
    };
    receive("F1", 12);
    expect(shop.call<Row>("replenish.order:get", order.id).status).toBe(
      "partial"
    );
    expect(lines(order.id)).toMatchObject([{ waiting: 12 * ONE }]);
    receive("F2", 12);
    expect(shop.call<Row>("replenish.order:get", order.id).status).toBe(
      "completed"
    );
  });

  it("follows how fast a product goes and asks the supplier it last came from", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt", purchase_price: 10 * ONE });
    const depot = shop.supplier();
    const receiving = shop.call<Row>("purchase.receiving.start", {
      source: "manual",
      supplier: depot.id,
    });
    shop.call("purchase.receiving.scan", {
      id: receiving.id,
      product: milk.id,
      quantity: 40 * ONE,
    });
    shop.call("purchase.receiving.post", {
      id: receiving.id,
      version: receiving.version,
    });
    expect(suggest(shop, { method: "speed" })).toEqual([]);
    shop.sell(milk.id, 30);
    expect(
      suggest(shop, { method: "speed", window: 30, cover: 20 })
    ).toMatchObject([
      { quantity: 10 * ONE, supplier: depot.id, sold: 30 * ONE },
    ]);
  });
});

describe("the orders", () => {
  it("are filtered by where they stand, cancelled and written to a file", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt", barcode: "8690000000012" });
    const depot = shop.supplier();
    const { orders } = shop.call<{ orders: string[] }>(
      "replenish.createOrders",
      {
        date: "2026-12-20",
        rows: [
          {
            product: milk.id,
            supplier: depot.id,
            quantity: 1.5 * ONE,
            unitPrice: ONE,
          },
        ],
      }
    );
    const id = orders[0]!;
    const draft = shop.call<Row>("replenish.order:get", id);
    const noted = shop.save("replenish.order", { note: "Sabah" }, draft);
    expect(
      shop.call<{ fileName: string }>("replenish.export", { id }).fileName
    ).toBe("siparis-2026-12-20.csv");
    shop.call("replenish.order.finalize", { id, version: noted.version });
    const file = shop.call<{ fileName: string; text: string }>(
      "replenish.export",
      { id }
    );
    expect(file.fileName).toBe("siparis-SIP2026000000001.csv");
    expect(file.text.split("\r\n")[1]).toBe(
      `8690000000012;${String(milk.code)};Süt;1,5;adet`
    );
    const found = (filters: object) =>
      shop.rows("replenish.order", { filters }).length;
    expect([
      found({ status: ["final"] }),
      found({ status: ["draft"] }),
      found({ status: [] }),
    ]).toEqual([1, 0, 1]);
    expect(
      shop.call<Row>("replenish.order.cancel", { id, reason: "Vazgeçildi" })
        .status
    ).toBe("cancelled");
    expect(shop.refused("replenish.order.lines", { id: "yok" }).code).toBe(
      "NOT_FOUND"
    );
  });

  it("stand where their goods do, there and back: one whole line of two is a part", () => {
    const shop = openShop();
    const depot = shop.supplier();
    const [milk, salt] = ["Süt", "Tuz"].map((name) => shop.product({ name }));
    const {
      orders: [id],
    } = shop.call<{ orders: string[] }>("replenish.createOrders", {
      rows: [milk, salt].map((product) => ({
        product: product!.id,
        supplier: depot.id,
        quantity: 10 * ONE,
        unitPrice: ONE,
      })),
    });
    const { version } = shop.call<Row>("replenish.order:get", id);
    const status = () => {
      const { status: now } = shop.call<Row>("replenish.order:get", id);
      // The list says what the order's own page does, and its filter finds it there alone.
      for (const each of ["draft", "final", "partial", "completed"])
        expect(
          shop.rows("replenish.order", { filters: { status: [each] } }).length
        ).toBe(each === now ? 1 : 0);
      for (const several of [
        ["draft", "final"],
        ["final", "partial"],
        ["partial", "completed"],
        ["draft", "completed"],
      ])
        expect(
          shop.call("replenish.order:list", {
            filters: { status: several },
            limit: 1,
          })
        ).toMatchObject({ total: several.includes(String(now)) ? 1 : 0 });
      return now;
    };
    expect(status()).toBe("draft");
    shop.call("replenish.order.finalize", { id, version });
    expect(status()).toBe("final");
    const receive = (number: string, product: Row, quantity: number) => {
      const receiving = shop.call<Row>("purchase.receiving.start", {
        source: "manual",
        supplier: depot.id,
        order: id,
        number,
      });
      const { lines } = shop.call<{
        lines: { line: string; name: string }[];
      }>("purchase.receiving.compare", { id: receiving.id });
      for (const { line, name } of lines)
        shop.call("purchase.receiving.line", {
          id: receiving.id,
          line,
          ...(name === product.name
            ? { quantity: quantity * ONE }
            : { remove: true }),
        });
      shop.call("purchase.receiving.fill", { id: receiving.id });
      const { version: now } = shop.call<Row>(
        "purchase.receiving:get",
        receiving.id
      );
      expect(status()).not.toBe("completed");
      return shop.call<Row>("purchase.receiving.post", {
        id: receiving.id,
        version: now,
      });
    };
    const cancel = ({ id: receiving }: Row) =>
      shop.call("purchase.receiving.cancel", {
        id: receiving,
        version: shop.call<Row>("purchase.receiving:get", receiving).version,
        reason: "Yanlış",
      });
    const first = receive("F1", milk!, 10);
    expect(status()).toBe("partial");
    const second = receive("F2", salt!, 10);
    expect(status()).toBe("completed");
    cancel(second);
    expect(status()).toBe("partial");
    cancel(first);
    expect(status()).toBe("final");
  });

  it("are on the way for what they still wait for: drafts too, neither cancelled ones nor what came", () => {
    const shop = openShop();
    const depot = shop.supplier();
    // Far below its critical level a product stays in the suggestion whatever is on the way.
    const [milk, salt] = ["Süt", "Tuz"].map((name) =>
      shop.product({ name, critical: 1_000 * ONE })
    ) as [Row, Row];
    const waiting = () => suggest(shop).map(({ onOrder }) => onOrder / ONE);
    const order = (rows: readonly (readonly [Row, number])[]): string =>
      shop.call<{ orders: [string] }>("replenish.createOrders", {
        rows: rows.map(([product, quantity]) => ({
          product: product.id,
          supplier: depot.id,
          quantity: quantity * ONE,
          unitPrice: ONE,
        })),
      }).orders[0];
    const give = (id: string): string => {
      const { version } = shop.call<Row>("replenish.order:get", id);
      shop.call("replenish.order.finalize", { id, version });
      return id;
    };
    const receive = (id: string, product: Row, quantity: number): Row => {
      const receiving = shop.call<Row>("purchase.receiving.start", {
        source: "manual",
        supplier: depot.id,
        order: id,
      });
      shop.call("purchase.receiving.scan", {
        id: receiving.id,
        product: product.id,
        quantity: quantity * ONE,
      });
      return shop.call<Row>("purchase.receiving.post", {
        id: receiving.id,
        version: receiving.version,
      });
    };
    expect(waiting()).toEqual([0, 0]);
    order([[milk, 3]]);
    expect(waiting()).toEqual([3, 0]);
    const given = give(
      order([
        [milk, 10],
        [salt, 7],
      ])
    );
    expect(waiting()).toEqual([13, 7]);
    const came = receive(given, milk, 4);
    expect(waiting()).toEqual([9, 7]);
    // More than was ordered is not taken off what the others wait for.
    receive(given, salt, 9);
    expect(waiting()).toEqual([9, 0]);
    const gone = give(order([[salt, 5]]));
    expect(waiting()).toEqual([9, 5]);
    shop.call("replenish.order.cancel", { id: gone, reason: "Vazgeçildi" });
    expect(waiting()).toEqual([9, 0]);
    shop.call("purchase.receiving.cancel", {
      id: came.id,
      version: shop.call<Row>("purchase.receiving:get", came.id).version,
      reason: "Yanlış",
    });
    expect(waiting()).toEqual([13, 0]);
  });

  it("start from notes at the counter that close by themselves or by hand", () => {
    const shop = openShop();
    const milk = shop.product({ name: "Süt" });
    const note = shop.save("replenish.shortage", { product: milk.id });
    const changed = shop.save(
      "replenish.shortage",
      { quantity: 4 * ONE },
      note
    );
    expect(changed).toMatchObject({ quantity: 4 * ONE, status: "open" });
    const closed = shop.call<Row>("replenish.shortage.close", {
      id: changed.id,
      version: changed.version,
    });
    expect(closed.status).toBe("closed");
    expect(
      shop.rows("replenish.shortage", {
        filters: { status: ["closed"] },
        search: "süt",
        sort: { field: "status", direction: "asc" },
      })
    ).toHaveLength(1);
    shop.call("replenish.shortage:remove", {
      id: closed.id,
      version: closed.version,
    });
    expect(shop.rows("replenish.shortage")).toEqual([]);
  });
});
