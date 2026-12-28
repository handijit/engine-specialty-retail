// The till's promises of the engine document's section 3.4 after every step of random worlds:
// sales, what comes back, collections, prescriptions and day ends, in any order.
import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import { createTestWorld } from "@handijitcom/engine-specialty-retail/testing";
import type { RetailWorld } from "@handijitcom/engine-specialty-retail/sqlite";
import type { TestWorld } from "@handijitcom/engine-specialty-retail/testing";
import { expect, it } from "vitest";

import { changedSince, reportsOn } from "../support/past";
import type { CartView } from "../support/till";

const ONE = 10_000;
const DAY = 24 * 60 * 60_000;
const BOX = "8690000000012";
const GS = "\u001D";
const matrix = (serial: number): string =>
  `]d201${`0${BOX}`}21K${String(serial)}${GS}1728013110K1`;

type Given = { id: string; version: number };
type World = TestWorld & {
  readonly products: readonly string[];
  readonly people: readonly string[];
  readonly institution: string;
  readonly today: () => string;
  /** Keeps the reports of the day that ends, and goes on to the next one. */
  readonly nextDay: () => void;
  /** The reports of the days gone by, as they read when each ended. */
  readonly past: Map<string, Readonly<Record<string, string>>>;
  readonly request: () => string;
  /** The lines of finished slips as they were first seen. */
  readonly sold: Map<string, string>;
  /** The lira till was left short by what was taken back, which is never refused. */
  isShort: boolean;
};

const setup = (): World => {
  let engine: RetailWorld | undefined;
  let at = Date.parse("2026-12-22T09:00:00.000Z");
  let asked = 0;
  const opened = createTestWorld({
    now: () => at,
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
  const save = (channel: string, values: object): string =>
    opened.call<Given>(`${channel}:save`, values).id;
  const group = save("catalog.group", { name: "Genel" });
  const products = [33.33, 100, 7.05].map((price, n) =>
    save("catalog.product", {
      name: `Ürün ${String(n)}`,
      group,
      sale_price: Math.round(price * ONE),
      purchase_price: ONE,
      vat_rate: [100, 1_000, 2_000][n],
      opening_stock: 500 * ONE,
    })
  );
  save("catalog.product", {
    name: "İlaç",
    group,
    barcode: BOX,
    tracking: "box",
    medicine: true,
    sale_price: 100 * ONE,
    purchase_price: 80 * ONE,
    vat_rate: 1_000,
  });
  const depot = save("party.contact", { name: "Depo", kind: "supplier" });
  const people = ["Ayşe", "Ali"].map((name) =>
    save("party.contact", { name, kind: "customer" })
  );
  const institution = save("party.contact", {
    name: "SGK",
    kind: "institution",
  });
  const receiving = opened.call<Given>("purchase.receiving.start", {
    source: "manual",
    supplier: depot,
  });
  for (let serial = 0; serial < 30; serial += 1)
    opened.call("purchase.receiving.scan", {
      id: receiving.id,
      code: matrix(serial),
    });
  opened.call("purchase.receiving.post", receiving);
  // What was saved here is used by now: the refusal empties the stack, so no step undoes it.
  opened.answer("core.undo");
  const past: World["past"] = new Map();
  const today = (): string => new Date(at).toISOString().slice(0, 10);
  return {
    ...opened,
    read,
    products,
    people,
    institution,
    past,
    today,
    nextDay: () => {
      past.set(today(), reportsOn(opened, today()));
      at += DAY;
    },
    request: () => `istek-${String((asked += 1))}`,
    sold: new Map(),
    isShort: false,
  };
};

const exec = (world: World, { draws, op }: WorldStep): unknown => {
  let at = 0;
  const draw = (below: number): number =>
    Math.floor((draws[at++] as number) * below);
  const one = <T>(items: readonly T[]): T | undefined =>
    items[draw(Math.max(items.length, 1))];
  const finished = (kind: string) =>
    one(
      world.read<Given>(
        `SELECT id, version FROM pos_cart WHERE kind = '${kind}' AND status = 'completed' ORDER BY id`
      )
    );
  const cart = (): CartView => world.call<CartView>("pos.cart.current");
  switch (op) {
    case "sell": {
      const { id } = cart();
      for (let n = 0; n <= draw(3); n += 1)
        world.answer("pos.cart.add", {
          cart: id,
          product: one(world.products),
          quantity: (1 + draw(5)) * ONE,
        });
      if (draw(4) === 0)
        world.answer("pos.cart.scan", { cart: id, text: matrix(draw(30)) });
      if (draw(3) === 0)
        world.answer("pos.cart.discount", {
          cart: id,
          version: cart().version,
          discount: { rate: 100 + draw(900) },
        });
      const isOwed = draw(3) === 0;
      if (isOwed)
        world.answer("pos.cart.head", {
          cart: id,
          version: cart().version,
          customer: one(world.people),
        });
      const { total, version } = cart();
      const first = Math.floor((total * draw(100)) / 100);
      return world.answer("pos.cart.complete", {
        cart: id,
        version,
        requestId: world.request(),
        payments: [
          { method: isOwed ? "account" : "card", amount: first },
          { method: "cash", amount: total - first + draw(3) * 5_000 },
        ].filter(({ amount }) => amount > 0),
      });
    }
    case "hold": {
      const { id, version } = cart();
      return world.answer("pos.cart.hold", { cart: id, version });
    }
    case "resume": {
      const held = one(world.call<Given[]>("pos.cart.held"));
      return held === undefined
        ? null
        : world.answer("pos.cart.resume", {
            cart: held.id,
            version: held.version,
          });
    }
    case "void": {
      const sale = finished(draw(4) === 0 ? "return" : "sale");
      return sale === undefined
        ? null
        : world.answer("pos.cart.void", {
            cart: sale.id,
            version: sale.version,
            reason: "deneme",
          });
    }
    case "return": {
      const sale = finished("sale");
      if (sale === undefined) return null;
      const lines = world.read<{ id: string; quantity: number }>(
        `SELECT id, quantity FROM pos_cart_line WHERE cart_id = '${sale.id}' AND deleted_at IS NULL ORDER BY seq`
      );
      return world.answer("pos.return.create", {
        requestId: world.request(),
        sale: sale.id,
        reason: "deneme",
        lines: lines.flatMap(({ id, quantity }) => {
          const whole = draw((quantity * 2) / ONE) + 1;
          return draw(3) === 0
            ? []
            : [{ line: id, quantity: Math.min(whole * ONE, quantity) }];
        }),
      });
    }
    case "collect":
      return world.answer("billing.collect", {
        contact: one(world.people),
        amount: 1 + draw(30_000),
        method: draw(2) === 0 ? "cash" : "card",
      });
    case "expense": {
      const till = one(
        world.read<Given>(
          "SELECT id, version FROM treasury_account WHERE kind = 'cash' AND currency = 'TRY' ORDER BY id"
        )
      );
      return world.answer("treasury.expense", {
        account: till?.id,
        amount: 1 + draw(20_000),
        kind: draw(2) === 0 ? "income" : "expense",
        description: "deneme",
      });
    }
    case "claim": {
      const { id } = world.call<Given>("claims.claim:save", {
        patient: one(world.people),
        institution: world.institution,
        claim_on: world.today(),
        kind: "green",
        prescriber: "Dr. Can Er",
        external_ref: "E1",
      });
      for (let n = 0; n <= draw(2); n += 1)
        world.answer("claims.claim.addLine", {
          claim: id,
          text: matrix(draw(30)),
        });
      const { claim: row, lines } = world.call<{
        claim: Given;
        lines: object[];
      }>("claims.claim.detail", { claim: id });
      const patient = draw(5_000);
      return world.answer("claims.claim.complete", {
        claim: id,
        version: row.version,
        requestId: world.request(),
        approval: {
          authNo: world.request(),
          patientShare: patient,
          // Now and then an answer that does not add up.
          institutionShare:
            lines.length * 10_000 - patient + (draw(6) === 0 ? 1 : 0),
        },
        payments: patient === 0 ? [] : [{ method: "cash", amount: patient }],
      });
    }
    case "cancel-claim": {
      const claim = one(
        world.read<Given>(
          "SELECT id, version FROM retail_claim WHERE status = 'approved' ORDER BY id"
        )
      );
      return claim === undefined
        ? null
        : world.answer("claims.claim.cancel", {
            claim: claim.id,
            version: claim.version,
            requestId: world.request(),
            reason: "deneme",
          });
    }
    case "close": {
      const { tills } = world.call<{
        tills: {
          summary: { session: Given; expected: number };
          comparisons: { expected: number }[];
        }[];
      }>("treasury.session.read");
      const closed = world.answer<{ ok: boolean }>("treasury.session.close", {
        counts: tills.map(({ comparisons, summary }) => ({
          sessionId: summary.session.id,
          counted: summary.expected,
          comparisons: comparisons.map((row) => ({
            ...row,
            reported: row.expected,
          })),
        })),
      });
      world.nextDay();
      return closed;
    }
    default:
      return world.answer("core.undo");
  }
};

/** What is taken back is as if it never was, on the days gone by too. */
const TAKES_BACK: ReadonlySet<string> = new Set([
  "void",
  "cancel-claim",
  "undo",
]);
const SHORT_TILL = `SELECT b.balance FROM treasury_balance b JOIN treasury_account a ON a.id = b.account_id
  WHERE a.kind = 'cash' AND b.balance < 0`;
const step = (world: World, taken: WorldStep): unknown => {
  const answer = exec(world, taken);
  world.isShort =
    (world.isShort || TAKES_BACK.has(taken.op)) &&
    world.read(SHORT_TILL).length > 0;
  if (TAKES_BACK.has(taken.op))
    for (const day of world.past.keys())
      world.past.set(day, reportsOn(world, day));
  return answer;
};

const promise = (name: string, sql: string): Invariant<World> => ({
  name,
  check: (world) => world.read(sql).map((row) => JSON.stringify(row)),
});

const invariants: readonly Invariant<World>[] = [
  promise(
    "what is paid is what was sold, to the kuruş; change is given only for cash",
    `SELECT c.id, c.total, SUM(p.amount_base) AS paid FROM pos_cart c
      LEFT JOIN pos_payment p ON p.cart_id = c.id AND p.reverses_id IS NULL
      WHERE c.status = 'completed' AND c.kind = 'sale' GROUP BY c.id HAVING COALESCE(paid, 0) <> c.total
      UNION ALL SELECT id, change_amount, 0 FROM pos_payment WHERE change_amount > 0 AND method <> 'cash'`
  ),
  promise(
    "a slip is the sum of its lines",
    `SELECT c.id, c.total, SUM(l.total) AS lines FROM pos_cart c JOIN pos_cart_line l
        ON l.cart_id = c.id AND l.deleted_at IS NULL
      WHERE c.completed_at IS NOT NULL GROUP BY c.id HAVING lines <> c.total`
  ),
  promise(
    "no more comes back than was sold, in goods and in money",
    `SELECT s.id, s.quantity, s.total, SUM(r.quantity) AS back, SUM(r.total) AS given FROM pos_cart_line r
      JOIN pos_cart c ON c.id = r.cart_id AND c.status = 'completed' JOIN pos_cart_line s ON s.id = r.return_of_line_id
      GROUP BY s.id HAVING back > s.quantity OR given > s.total
        OR (back = s.quantity AND given <> s.total)`
  ),
  promise(
    "an account holds the sum of its movements",
    `SELECT b.account_id, b.balance FROM treasury_balance b WHERE b.balance <>
      COALESCE((SELECT SUM(m.amount) FROM treasury_movement m WHERE m.account_id = b.account_id), 0)`
  ),
  {
    name: "the lira till never goes under zero unasked, but by a mistake taken back",
    check: (world) =>
      world.isShort
        ? []
        : world.read(SHORT_TILL).map((row) => JSON.stringify(row)),
  },
  promise(
    "the stock is the sum of its movements",
    `SELECT v.id FROM product_variant v WHERE
      COALESCE((SELECT SUM(direction * quantity) FROM stock_movement m WHERE m.variant_id = v.id), 0)
      <> COALESCE((SELECT SUM(quantity) FROM stock_summary s WHERE s.variant_id = v.id), 0)`
  ),
  promise(
    "a box is sold once",
    `SELECT serial_id, SUM(direction) AS n FROM stock_movement WHERE serial_id IS NOT NULL
      GROUP BY serial_id HAVING n NOT IN (0, 1)`
  ),
  promise(
    "a prescription's shares are its slip and its medicines",
    `SELECT c.id FROM retail_claim c JOIN pos_cart t ON t.id = c.cart_id WHERE c.status = 'approved'
      AND (c.patient_share + c.institution_share <> t.total OR t.total <> (SELECT SUM(l.retail_amount)
        FROM retail_claim_line l WHERE l.claim_id = c.id AND l.deleted_at IS NULL))`
  ),
  promise(
    "the notices of a box say where it is",
    `SELECT m.serial_id, SUM(m.direction) AS here, COALESCE((
        SELECT SUM(CASE WHEN n.kind IN ('purchase', 'sale_cancel') THEN 1 ELSE -1 END)
        FROM retail_official_notice n, json_each(n.serials_json) b
        WHERE n.deleted_at IS NULL AND json_extract(b.value, '$.serial') = m.serial_id), 0) AS told
      FROM stock_movement m WHERE m.serial_id IS NOT NULL GROUP BY m.serial_id HAVING here <> told`
  ),
  promise(
    "a sale's debt is what was left on account, less what its returns took off",
    `WITH slip AS (SELECT c.id, COALESCE((SELECT s.cart_id FROM pos_cart_line l
          JOIN pos_cart_line s ON s.id = l.return_of_line_id WHERE l.cart_id = c.id LIMIT 1), c.id) AS sale
        FROM pos_cart c WHERE c.status = 'completed'),
      owed AS (SELECT slip.sale, SUM(p.direction * p.amount) AS amount FROM slip
        JOIN pos_payment p ON p.cart_id = slip.id AND p.method = 'account' AND p.reverses_id IS NULL GROUP BY slip.sale),
      kept AS (SELECT COALESCE(c.return_of_id, c.id) AS sale,
          SUM(CASE m.side WHEN 'debit' THEN m.amount ELSE -m.amount END) AS amount
        FROM party_movement m JOIN pos_cart c ON c.id = m.source_id WHERE m.source_type = 'pos.cart' GROUP BY 1)
      SELECT slip.sale, owed.amount AS owed, kept.amount AS kept FROM slip
        LEFT JOIN owed ON owed.sale = slip.sale LEFT JOIN kept ON kept.sale = slip.sale
      WHERE COALESCE(owed.amount, 0) <> COALESCE(kept.amount, 0)`
  ),
  {
    name: "a past day's report knows nothing of the days after it",
    check: (world) =>
      [...world.past].flatMap(([day, before]) =>
        changedSince(world, day, before)
      ),
  },
  {
    name: "a finished slip never changes",
    check: (world) => {
      const problems: string[] = [];
      for (const row of world.read<{ id: string }>(
        `SELECT l.id, l.quantity, l.unit_price, l.total, l.vat, l.price_basis FROM pos_cart_line l
          JOIN pos_cart c ON c.id = l.cart_id WHERE c.completed_at IS NOT NULL AND l.deleted_at IS NULL`
      )) {
        const text = JSON.stringify(row);
        if ((world.sold.get(row.id) ?? text) !== text) problems.push(row.id);
        world.sold.set(row.id, text);
      }
      return problems;
    },
  },
];

const OPS = [
  "sell",
  "sell",
  "sell",
  "sell",
  "hold",
  "resume",
  "void",
  "return",
  "return",
  "collect",
  "expense",
  "claim",
  "claim",
  "cancel-claim",
  "close",
  "undo",
] as const;

it("keeps the till's promises in random worlds", { timeout: 120_000 }, () => {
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
          exec: step,
          invariants,
          teardown: (world) => world.close(),
          ...(log === undefined ? {} : { log }),
        }),
    })
  ).toEqual([]);
});
