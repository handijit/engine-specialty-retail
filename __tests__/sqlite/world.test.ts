// The promises of the engine document's section 3.4 this slice can break, after every step of
// random worlds: what the shop does with goods, prices, counts, labels and lists.
import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import { createTestWorld } from "@handijitcom/engine-specialty-retail/testing";
import type { RetailWorld } from "@handijitcom/engine-specialty-retail/sqlite";
import type { TestWorld } from "@handijitcom/engine-specialty-retail/testing";
import { expect, it } from "vitest";

const ONE = 10_000;
const BOX = "8690000000012";
const GS = "\u001D";

type World = TestWorld & {
  readonly products: { id: string; tracking: string }[];
  readonly suppliers: string[];
  readonly receivings: string[];
  /** The ledger rows as they were first seen, by id. */
  readonly ledger: Map<string, string>;
};
type Given = { id: string; version: number };

const setup = (): World => {
  let engine: RetailWorld | undefined;
  const opened = createTestWorld({
    now: () => Date.parse("2026-12-22T09:00:00.000Z"),
    sector: {
      operations: (inside) => {
        engine = inside;
        return {};
      },
    },
  });
  // The open file's own connection: a second one for every read would be most of the time.
  const read: TestWorld["read"] = (sql, ...params) =>
    (engine as RetailWorld).read.all(sql, ...params);
  const world = { ...opened, read };
  const { id: group } = world.call<Given>("catalog.group:save", {
    name: "Genel",
  });
  const products = ["none", "none", "lot", "box"].map((tracking, index) => ({
    id: world.call<Given>("catalog.product:save", {
      name: `Ürün ${String(index)}`,
      group,
      tracking,
      sale_price: (index + 1) * 25 * ONE,
      purchase_price: (index + 1) * 10 * ONE,
      critical: 5 * ONE,
      ...(tracking === "box" ? { barcode: BOX } : {}),
      ...(tracking === "lot" ? { expiry_kind: "use_by" } : {}),
    }).id,
    tracking,
  }));
  const suppliers = ["Depo A", "Depo B"].map(
    (name) =>
      world.call<Given>("party.contact:save", { name, kind: "supplier" }).id
  );
  return {
    ...world,
    products,
    suppliers,
    receivings: [],
    ledger: new Map(),
  };
};

const exec = (world: World, { draws, op }: WorldStep): unknown => {
  let at = 0;
  const draw = (below: number): number =>
    Math.floor((draws[at++] as number) * below);
  const one = <T>(items: readonly T[]): T | undefined =>
    items[draw(Math.max(items.length, 1))];
  const product = one(world.products) as World["products"][number];
  const quantity = (1 + draw(12)) * ONE;
  const latest = (channel: string, id: string): Given =>
    world.answer<{ row?: Given } & Given>(`${channel}:get`, id);
  const versioned = (channel: string, id: string) => {
    const given = latest(channel, id) as Given & { row?: Given };
    return { id, version: (given.row ?? given).version };
  };
  const row = (sql: string): string | undefined =>
    one(world.read<{ id: string }>(sql))?.id;
  const lot = () =>
    row("SELECT id FROM stock_lot WHERE deleted_at IS NULL ORDER BY id");
  const session = () =>
    row(
      "SELECT id FROM retail_count_session WHERE status IN ('open', 'reviewing') ORDER BY id"
    ) ?? "yok";
  switch (op) {
    case "receive": {
      // The supplier itself may have been undone.
      const { value: receiving } = world.answer<{ value?: Given }>(
        "purchase.receiving.start",
        { source: "manual", supplier: one(world.suppliers) }
      );
      if (receiving === undefined) return null;
      world.receivings.push(receiving.id);
      for (let index = 0; index < 3; index += 1) {
        const chosen = one(world.products) as World["products"][number];
        const serial = String(draw(40));
        world.answer("purchase.receiving.scan", {
          id: receiving.id,
          ...(chosen.tracking === "box"
            ? { code: `]d201${`0${BOX}`}21${serial}${GS}1727013110K1` }
            : {
                product: chosen.id,
                quantity: (1 + draw(20)) * ONE,
                ...(chosen.tracking === "lot"
                  ? { lot: `L${String(draw(3))}`, expiresOn: "2027-01-15" }
                  : {}),
              }),
        });
      }
      return draw(5) === 0
        ? world.answer("purchase.receiving.unscan", {
            id: receiving.id,
            scan: row(
              `SELECT id FROM retail_receiving_scan WHERE receiving_id = '${receiving.id}' ORDER BY id`
            ),
          })
        : world.answer(
            "purchase.receiving.post",
            versioned("purchase.receiving", receiving.id)
          );
    }
    case "cancel": {
      const id = one(world.receivings);
      return id === undefined
        ? null
        : world.answer("purchase.receiving.cancel", {
            ...versioned("purchase.receiving", id),
            reason: "deneme",
          });
    }
    case "return":
      return world.answer("purchase.return.create", {
        supplier: one(world.suppliers),
        lines: [{ product: product.id, quantity }],
      });
    case "scrap": {
      const id = lot();
      return id === undefined
        ? null
        : world.answer("expiry.scrap", {
            rows: [{ lot: id, quantity }],
          });
    }
    case "discount": {
      const id = lot();
      return id === undefined
        ? null
        : world.answer(
            draw(3) === 0 ? "expiry.discount.end" : "expiry.discount",
            draw(3) === 0
              ? { lots: [id] }
              : { lots: [id], percent: 1_000 + draw(5_000) }
          );
    }
    case "count":
      return world.answer("count.session.open", {});
    case "enter-count":
      return world.answer("count.entry.set", {
        session: session(),
        product: product.id,
        total: draw(30) * ONE,
      });
    case "undo-count":
      return world.answer("count.entry.remove", {
        session: session(),
        entry:
          row("SELECT id FROM retail_count_entry ORDER BY scanned_at") ?? "yok",
      });
    case "approve": {
      const id = session();
      return id === "yok"
        ? null
        : world.answer("count.session.approve", {
            ...versioned("count.session", id),
            reason: "deneme",
            zeroMissing: draw(2) === 0,
          });
    }
    case "raise":
      return world.answer("pricing.bulkChange", {
        products: [product.id],
        change: { kind: "percent", percent: draw(4_000) - 1_500 },
      });
    case "print":
      return world.answer("labels.print", {});
    case "order":
      return world.answer("replenish.createOrders", {
        rows: [
          { product: product.id, supplier: one(world.suppliers), quantity },
        ],
      });
    default:
      return world.answer("core.undo");
  }
};

const promise = (name: string, sql: string): Invariant<World> => ({
  name,
  check: (world) => world.read(sql).map((row) => JSON.stringify(row)),
});

const invariants: readonly Invariant<World>[] = [
  promise(
    "the balance is the sum of its movements",
    `SELECT v.id FROM product_variant v WHERE
      COALESCE((SELECT SUM(direction * quantity) FROM stock_movement m WHERE m.variant_id = v.id), 0)
      <> COALESCE((SELECT SUM(quantity) FROM stock_summary s WHERE s.variant_id = v.id), 0)`
  ),
  promise(
    "a serial is in one place at most",
    `SELECT serial_id, SUM(direction) AS n FROM stock_movement WHERE serial_id IS NOT NULL
      GROUP BY serial_id HAVING n NOT IN (0, 1)`
  ),
  promise(
    "a supplier's debt is written once for a receipt",
    `SELECT source_id, COUNT(*) AS n FROM party_movement WHERE source_id IS NOT NULL
      GROUP BY source_type, source_id, side HAVING n > 1`
  ),
  promise(
    "what we owe is what was received less what went back",
    `SELECT * FROM (SELECT
      COALESCE((SELECT SUM(CASE side WHEN 'credit' THEN amount ELSE -amount END) FROM party_movement), 0) AS owed,
      COALESCE((SELECT SUM(CASE type WHEN 'purchase_invoice' THEN payable_amount ELSE -payable_amount END)
        FROM commercialdocument_document d WHERE type IN ('purchase_invoice', 'purchase_return')
          AND status = 'final' AND NOT EXISTS (SELECT 1 FROM commercialdocument_event e
            WHERE e.document_id = d.id AND e.kind = 'cancelled')), 0) AS bought) WHERE owed <> bought`
  ),
  promise(
    "one label waits for one thing",
    `SELECT variant_id, kind, COUNT(*) AS n FROM retail_label_queue
      WHERE printed_at IS NULL AND deleted_at IS NULL
      GROUP BY variant_id, kind, IFNULL(lot_id, ''), IFNULL(unit_id, '') HAVING n > 1`
  ),
  promise(
    "a reading is taken back once",
    `SELECT reverses_id, COUNT(*) AS n FROM retail_count_entry WHERE reverses_id IS NOT NULL
      GROUP BY reverses_id HAVING n > 1`
  ),
  promise(
    "an approved count moved the stock once",
    `SELECT s.id FROM retail_count_session s WHERE s.status <> 'approved' AND EXISTS (
      SELECT 1 FROM stock_movement m WHERE m.source_type = 'retail.count' AND m.source_id = s.id)`
  ),
  {
    name: "a ledger row never changes",
    check: (world) => {
      const problems: string[] = [];
      for (const table of ["retail_count_entry", "retail_receiving_scan"]) {
        const rows = new Map(
          world
            .read<{ id: string }>(`SELECT * FROM ${table}`)
            .map((row) => [`${table}/${row.id}`, JSON.stringify(row)])
        );
        for (const [key, text] of world.ledger)
          if (key.startsWith(table) && rows.get(key) !== text)
            problems.push(key);
        for (const [key, text] of rows) world.ledger.set(key, text);
      }
      return problems;
    },
  },
];

const OPS = [
  "receive",
  "receive",
  "receive",
  "cancel",
  "return",
  "scrap",
  "discount",
  "count",
  "enter-count",
  "enter-count",
  "undo-count",
  "approve",
  "raise",
  "print",
  "order",
  "undo",
] as const;

it("keeps its promises in random worlds", { timeout: 120_000 }, () => {
  const seeds = Array.from(
    { length: Number(process.env.WORLDS ?? 12) },
    (_, index) => index + 1
  );
  expect(
    checkWorlds({
      seeds,
      length: 40,
      ops: OPS,
      run: (steps, log) =>
        runWorld<World>({
          steps,
          setup,
          exec,
          invariants,
          teardown: (world) => world.close(),
          ...(log === undefined ? {} : { log }),
        }),
    })
  ).toEqual([]);
});
