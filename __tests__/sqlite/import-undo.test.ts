// "Geri al" of an import takes back no record "Sil" would keep: the same papers hold it, and the
// row is left with that reason. Every record a sheet can bring is in the table.
import { ALL_RECORDS } from "@handijitcom/engine-specialty-retail";
import type { ContactId } from "@handijitcom/domain-party";
import { describe, expect, it, vi } from "vitest";

import { ONE } from "../support/shop";
import type { Row } from "../support/shop";
import { cash, openCounter } from "../support/till";

type Counter = ReturnType<typeof openCounter>;
type Undone = {
  readonly done: number;
  readonly skipped: readonly { readonly reason: string }[];
};
type Sheet = {
  readonly rows: readonly (readonly string[])[];
  readonly mapping: Readonly<Record<string, number>>;
};
type Use = readonly [string, (shop: Counter, id: string) => void];

const order = (shop: Counter, supplier: string, product: string): void => {
  shop.call("replenish.createOrders", {
    rows: [{ product, supplier, quantity: ONE }],
  });
};
const receive = (shop: Counter, supplier: string, product: string): void => {
  const { id } = shop.call<Row>("purchase.receiving.start", {
    source: "manual",
    supplier,
  });
  shop.call("purchase.receiving.scan", { id, product, quantity: ONE });
};
const invoice = (shop: Counter, customer: string): Row => {
  const sale = shop.sale(shop.stocked({ name: "Çay" }), 1, [cash(100)], {
    customer,
  });
  return shop.call<Row>("billing.invoice.draft", { sale: sale.id });
};

/** What a sheet can bring, and what the shop then does with it. */
const IMPORTED: Readonly<
  Record<string, { readonly sheet: Sheet; readonly uses: readonly Use[] }>
> = {
  "party.contact": {
    sheet: {
      rows: [["Yıldız Toptan", "Tedarikçi", "250"]],
      mapping: { name: 0, kind: 1 },
    },
    uses: [
      [
        "a supplier's order",
        (shop, id) => order(shop, id, shop.product({ name: "Süt" }).id),
      ],
      [
        "a receipt",
        (shop, id) => receive(shop, id, shop.product({ name: "Süt" }).id),
      ],
      [
        "an invoice",
        (shop, id) => {
          invoice(shop, id);
        },
      ],
      [
        "a return list",
        (shop, id) => {
          shop.engine.store("return_list").insert({
            supplier_contact_id: id,
            no: "IL1",
            kind: "expiry_return",
            status: "draft",
          });
        },
      ],
    ],
  },
  "catalog.product": {
    sheet: {
      rows: [["Ayran", "İçecek", "10"]],
      mapping: { name: 0, group: 1, sale_price: 2 },
    },
    uses: [
      ["an order", (shop, id) => order(shop, shop.supplier().id, id)],
      ["a receipt", (shop, id) => receive(shop, shop.supplier().id, id)],
      [
        "a sale",
        (shop, id) => {
          shop.sale(shop.call<Row>("catalog.product:get", id), 1, [cash(10)]);
        },
      ],
    ],
  },
  "replenish.supplier-term": {
    sheet: {
      rows: [["Ova Süt", "Peynir", "80", "22.12.2026"]],
      mapping: { supplier: 0, product: 1, list_price: 2, valid_from: 3 },
    },
    // An order takes the term's price with it: nothing stands on the term.
    uses: [],
  },
};

const bring = (channel: string, sheet = IMPORTED[channel]?.sheet) => {
  const shop = openCounter();
  shop.group("İçecek");
  shop.supplier("Ova Süt");
  shop.product({ name: "Peynir" });
  const before = new Set(shop.rows(channel).map(({ id }) => id));
  const { batchId } = shop.answer<{ batchId: number }>(
    `${channel}:import-commit`,
    { fileName: "liste.xlsx", ...sheet }
  );
  const row = shop.rows(channel).find(({ id }) => !before.has(id)) as Row;
  return {
    shop,
    row,
    undo: () => shop.answer<Undone>(`${channel}:import-undo`, batchId),
  };
};

it("knows every record a sheet can bring", () => {
  expect(
    ALL_RECORDS.filter((record) => record.import !== undefined)
      .map(({ channel }) => channel)
      .toSorted()
  ).toEqual(Object.keys(IMPORTED).toSorted());
});

describe.each(Object.entries(IMPORTED))("%s", (channel, { uses }) => {
  it("goes with its import while nothing names it", () => {
    const { row, shop, undo } = bring(channel);
    expect(undo()).toMatchObject({ done: 1, skipped: [] });
    expect(shop.rows(channel).map(({ id }) => id)).not.toContain(row.id);
  });
  it.each(uses)("stays with %s, for the reason Sil gives", (_, use) => {
    const { row, shop, undo } = bring(channel);
    use(shop, row.id);
    const kept = shop.call<Row>(`${channel}:get`, row.id);
    const { message } = shop.refused(`${channel}:remove`, {
      id: row.id,
      version: kept.version,
    });
    const undone = undo();
    expect(undone.done).toBe(0);
    expect(JSON.stringify(undone.skipped)).toContain(message);
    expect(shop.call(`${channel}:get`, row.id)).toEqual(kept);
  });
});

it("leaves a product an order names with the stock it came with", () => {
  const { row, shop, undo } = bring("catalog.product", {
    rows: [["Ayran", "İçecek", "24"]],
    mapping: { name: 0, group: 1, opening_stock: 2 },
  });
  order(shop, shop.supplier().id, row.id);
  const undone = undo();
  expect(undone.done).toBe(0);
  expect(undone.skipped[0]?.reason).toContain("Ürün silinemez");
  expect(shop.onHand(row.id)).toBe(24 * ONE);
});

it.each(["party.contact", "catalog.product"])(
  "lets a record of %s go once the draft that named it is removed",
  (channel) => {
    const { row, shop, undo } = bring(channel);
    const isProduct = channel === "catalog.product";
    order(
      shop,
      isProduct ? shop.supplier().id : row.id,
      isProduct ? row.id : shop.product().id
    );
    const [draft] = shop.rows("replenish.order") as [Row];
    shop.call("replenish.order:remove", {
      id: draft.id,
      version: draft.version,
    });
    expect(undo()).toMatchObject({ done: 1, skipped: [] });
  }
);

it("keeps an employee a sale names, however they are taken back", () => {
  const shop = openCounter();
  const [first, second] = ["Ayşe", "Can"].map((name) =>
    shop.save("staff.employee", { name })
  ) as [Row, Row];
  shop.sale(shop.stocked({ name: "Çay" }), 1, [cash(100)], { staff: first.id });
  const service = shop.engine.registry.services.get("employee");
  expect(() => service?.undoInsert?.(first, first)).toThrow(
    "Satışta adı geçen çalışan silinmez"
  );
  service?.undoInsert?.(second, second);
  expect(shop.rows("staff.employee").map(({ id }) => id)).toEqual([first.id]);
});

it("opens an invoice whose buyer an older version removed", () => {
  const shop = openCounter();
  const buyer = shop.save("party.contact", { name: "Ayşe", kind: "customer" });
  const { id } = invoice(shop, buyer.id);
  // What 1.0.8 did to the card and its account, whatever stood on them.
  const { data, party } = shop.engine;
  const [account] = party.accounts.forContact(buyer.id as ContactId);
  for (const [table, row] of [
    ["party_contact", buyer.id],
    ["party_account", account?.id as string],
  ] as const)
    data.db
      .prepare(`UPDATE ${table} SET deleted_at = ? WHERE id = ?`)
      .run(data.now(), row);
  expect(shop.call("billing.invoice:get", id)).toMatchObject({
    party_name: "Ayşe",
  });
  expect(shop.call("billing.invoice.detail", { invoice: id })).toBeTruthy();
  expect(shop.rows("billing.invoice")).toHaveLength(1);
});

it("finds what names a record by an index, however many papers there are", () => {
  const shop = openCounter();
  const { db } = shop.engine.data;
  const asked = new Set<string>();
  const { prepare } = db;
  const watch = vi.spyOn(db, "prepare").mockImplementation((sql) => {
    if (/^SELECT (1 FROM|\* FROM retail_)/u.test(sql)) asked.add(sql);
    return prepare.call(db, sql);
  });
  for (const [channel, row] of [
    ["party.contact", shop.supplier()],
    ["catalog.product", shop.product()],
    ["staff.employee", shop.save("staff.employee", { name: "Can" })],
  ] as const)
    shop.call(`${channel}:remove`, { id: row.id, version: row.version });
  watch.mockRestore();
  for (const table of [
    "commercialdocument_document",
    "commercialdocument_line",
    "workorder_work_order",
    "retail_claim",
    "retail_cooler_reading",
    "retail_count_entry",
    "retail_item_debt",
    "retail_quick_key",
    "retail_receiving_scan",
    "retail_return_list",
    "retail_return_list_line",
    "retail_shortage_note",
    "retail_supplier_term",
  ])
    expect([...asked].join("\n")).toMatch(new RegExp(`\\b${table}\\b`, "u"));
  const scanned = [...asked].flatMap((sql) =>
    (
      db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...(sql.match(/\?(?!1)/gu) ?? ["x"]).map(() => "x")) as {
        detail: string;
      }[]
    ).flatMap(({ detail }) => /^SCAN (\S+)/u.exec(detail)?.[1] ?? [])
  );
  // The register's own table is read whole, once, when one employee is removed: no sheet brings them.
  expect(scanned).toEqual(["pos_cart"]);
});
