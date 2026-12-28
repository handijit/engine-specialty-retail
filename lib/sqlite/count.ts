import type { Store } from "@handijitcom/data/sqlite";
import { lineAmount } from "@handijitcom/decimal";
import type { Price4, Qty4 } from "@handijitcom/decimal";

import { inGroups, marks, refuse } from "./kit";
import { COUNT_SOURCE } from "./sources";
import type { RetailWorld, StoredRow, VariantHead } from "./world";

type SessionRow = StoredRow & {
  readonly no: string;
  readonly warehouse_id: string;
  readonly scope_kind: "all" | "location" | "group" | "list";
  readonly scope_json: string;
  readonly mode: "quantity" | "presence";
  readonly status: "open" | "reviewing" | "approved" | "cancelled";
  readonly snapshot_ref: string;
  readonly reason: string;
  readonly approved_at: string | null;
};

/** One line of a count's result: what should be there, what was counted and the difference. */
type CountLine = {
  readonly variantId: string;
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly lotId: string | null;
  readonly lotNo: string | null;
  readonly serialId: string | null;
  readonly serialNo: string | null;
  /** `Qty4`: what the stock said when it was counted. */
  readonly expected: number;
  readonly counted: number;
  readonly difference: number;
  /** `Kurus`, at the average cost; negative for a shortage. */
  readonly value: number;
};

type CountResult = {
  /** Counted things, the ones with a difference first. */
  readonly lines: readonly CountLine[];
  /** What the scope holds and nobody counted. */
  readonly missing: readonly CountLine[];
  readonly totals: {
    readonly surplus: number;
    readonly shortage: number;
    readonly missing: number;
    /** What the uncounted would add when the stock says less than none of them. */
    readonly missingSurplus: number;
    /** The largest single difference in `Kurus`, for the limit. */
    readonly largest: number;
  };
};

type Counts = {
  readonly sessions: Store<SessionRow>;
  /** Whether a product is one the session counts. */
  readonly isInScope: (session: SessionRow, variantId: string) => boolean;
  /** An open session, or the refusal that says why it takes nothing more. */
  readonly openSession: (id: string) => SessionRow;
  readonly resultOf: (session: SessionRow) => CountResult;
  /** The one shelf of a shelf's count; null when the count does not ask for the shelf. */
  readonly shelfOf: (session: SessionRow) => string | null;
};

type Place = {
  readonly variant: string;
  readonly lot: string | null;
  readonly serial: string | null;
};
type Counted = Place & { readonly quantity: number; readonly at: string };
type Held = Place & { readonly quantity: number };

const totalsOf = (
  lines: readonly CountLine[],
  missing: readonly CountLine[]
): CountResult["totals"] => {
  const sum = (rows: readonly CountLine[], sign: 1 | -1): number =>
    rows
      .filter(({ value }) => value * sign > 0)
      .reduce((total, { value }) => total + value, 0);
  return {
    surplus: sum(lines, 1),
    shortage: sum(lines, -1),
    missing: sum(missing, -1),
    missingSurplus: sum(missing, 1),
    largest: Math.max(0, ...lines.map(({ value }) => Math.abs(value))),
  };
};
const byName = (a: CountLine, b: CountLine): number =>
  a.name.localeCompare(b.name, "tr");
const byValue = (a: CountLine, b: CountLine): number =>
  Math.abs(b.value) - Math.abs(a.value) || byName(a, b);

const keyOf = ({ lot, serial, variant }: Place): string =>
  [variant, lot ?? "", serial ?? ""].join("|");

/** A count's scope and its result, read from the entries and the stock's ledger. */
const createCounts = (world: RetailWorld): Counts => {
  const { read, stock } = world;
  const sessions = world.store<SessionRow>("count_session");

  /** The products a session looks at, as a condition over `v` (variant) and its product `p`. */
  const scopeSql = ({
    mode,
    scope_json,
    scope_kind,
  }: SessionRow): { readonly sql: string; readonly params: string[] } => {
    const ids = JSON.parse(scope_json) as string[];
    const pieces = mode === "presence" ? " AND p.tracking = 'serial'" : "";
    if (scope_kind === "group")
      return {
        sql: `${inGroups(ids)}${pieces}`,
        params: ids,
      };
    if (scope_kind === "list")
      return { sql: `p.id IN (${marks(ids)})${pieces}`, params: ids };
    return { sql: `1 = 1${pieces}`, params: [] };
  };
  /** The one shelf of a shelf's count; null when the count does not ask for the shelf. */
  const shelfOf = ({ scope_json, scope_kind }: SessionRow): string | null =>
    scope_kind === "location"
      ? ((JSON.parse(scope_json) as string[])[0] as string)
      : null;

  /** Whether a product is one the session counts. */
  const isInScope = (session: SessionRow, variantId: string): boolean => {
    const { params, sql } = scopeSql(session);
    return (
      read.one(
        `SELECT 1 FROM product_variant v JOIN product_product p ON p.id = v.product_id
          WHERE v.id = ? AND ${sql}`,
        variantId,
        ...params
      ) !== undefined
    );
  };

  // A piece is itself: the batch its code also names is no second place it is looked for at.
  const countedOf = (session: SessionRow): Counted[] =>
    read.all<Counted>(
      `SELECT variant_id AS variant, CASE WHEN serial_id IS NULL THEN lot_id END AS lot,
          serial_id AS serial, SUM(qty) AS quantity, MAX(scanned_at) AS at
        FROM retail_count_entry WHERE session_id = ?
        GROUP BY variant_id, 2, serial_id
        HAVING SUM(CASE WHEN reverses_id IS NULL THEN 1 ELSE -1 END) > 0`,
      session.id
    );

  /** What the warehouse (or its shelf) holds of the scope now. */
  const heldOf = (session: SessionRow): Held[] => {
    const { params, sql } = scopeSql(session);
    const shelf = shelfOf(session);
    const atShelf = (column: string): string =>
      shelf === null ? "" : ` AND ${column} = ?`;
    const place = shelf === null ? [] : [shelf];
    return [
      ...read.all<Held>(
        `SELECT b.variant_id AS variant, NULLIF(b.lot_key, '') AS lot, NULL AS serial,
            SUM(b.quantity) AS quantity
          FROM stock_balance b JOIN product_variant v ON v.id = b.variant_id
          JOIN product_product p ON p.id = v.product_id
          WHERE b.warehouse_id = ? AND p.tracking <> 'serial' AND ${sql}${atShelf("b.location_key")}
          GROUP BY b.variant_id, b.lot_key HAVING SUM(b.quantity) <> 0`,
        session.warehouse_id,
        ...params,
        ...place
      ),
      ...read.all<Held>(
        `SELECT s.variant_id AS variant, NULL AS lot, s.id AS serial, 10000 AS quantity
          FROM stock_serial_state t JOIN stock_serial s ON s.id = t.serial_id
          JOIN product_variant v ON v.id = s.variant_id JOIN product_product p ON p.id = v.product_id
          WHERE t.status = 'in_stock' AND t.warehouse_id = ? AND ${sql}${atShelf("t.location_id")}`,
        session.warehouse_id,
        ...params,
        ...place
      ),
    ];
  };

  /** What moved of a thing after it was counted: a sale during the count is no difference. */
  const movedAfter = (session: SessionRow, counted: Counted): number => {
    const shelf = shelfOf(session);
    return (
      read.one<{ moved: number }>(
        `SELECT COALESCE(SUM(direction * quantity), 0) AS moved FROM stock_movement
          WHERE variant_id = ? AND warehouse_id = ? AND created_at > ?
            AND (? IS NULL OR lot_id = ?) AND (? IS NULL OR serial_id = ?)
            AND (? IS NULL OR location_id = ?)`,
        counted.variant,
        session.warehouse_id,
        counted.at,
        counted.lot,
        counted.lot,
        counted.serial,
        counted.serial,
        shelf,
        shelf
      ) as { moved: number }
    ).moved;
  };

  /** What an approved count changed: its movements say it, whatever happened since. */
  const approvedResult = (session: SessionRow): CountResult => {
    const lines = read
      .all<{
        variant: string;
        lot: string | null;
        lotNo: string | null;
        serial: string | null;
        serialNo: string | null;
        difference: number;
        value: number;
        counted: number;
      }>(
        `SELECT m.variant_id AS variant, MIN(m.lot_id) AS lot,
            CASE WHEN COUNT(DISTINCT m.lot_id) = 1 THEN MIN(l.lot_no) END AS lotNo,
            m.serial_id AS serial, n.serial_no AS serialNo,
            SUM(m.direction * m.quantity) AS difference,
            CAST(ROUND(SUM(m.direction * CAST(m.quantity AS REAL) * m.unit_cost) / 1000000) AS INTEGER) AS value,
            COALESCE((SELECT SUM(e.qty) FROM retail_count_entry e WHERE e.session_id = ?1
              AND e.variant_id = m.variant_id AND e.serial_id IS m.serial_id), 0) AS counted
          FROM stock_movement m LEFT JOIN stock_lot l ON l.id = m.lot_id
          LEFT JOIN stock_serial n ON n.id = m.serial_id
          WHERE m.source_type = '${COUNT_SOURCE}' AND m.source_id = ?1
          GROUP BY m.variant_id, m.serial_id
          -- An approval taken back and given again leaves only what it changed at last.
          HAVING SUM(m.direction * m.quantity) <> 0`,
        session.id
      )
      .map(
        ({
          counted,
          difference,
          lot,
          lotNo,
          serial,
          serialNo,
          value,
          variant,
        }) => {
          const head = world.headOf(variant);
          return {
            variantId: variant,
            product: head.productId,
            code: head.code,
            name: head.name,
            unit: head.unit,
            lotId: lot,
            lotNo,
            serialId: serial,
            serialNo,
            expected: counted - difference,
            counted,
            difference,
            value,
          };
        }
      )
      .sort(byValue);
    return { lines, missing: [], totals: totalsOf(lines, []) };
  };

  const resultOf = (session: SessionRow): CountResult => {
    if (session.status === "approved") return approvedResult(session);
    const heads = new Map<string, VariantHead>();
    const headOf = (variant: string): VariantHead => {
      const kept = heads.get(variant) ?? world.headOf(variant);
      heads.set(variant, kept);
      return kept;
    };
    const lotNoOf = (lot: string | null): string | null =>
      lot === null
        ? null
        : (stock.lots.get(lot) as { readonly lotNo: string }).lotNo;
    const line = (
      place: Place,
      expected: number,
      counted: number
    ): CountLine => {
      const head = headOf(place.variant);
      const difference = counted - expected;
      const cost = stock.averageCost(head.variantId);
      const amount = lineAmount(
        Math.abs(difference) as Qty4,
        cost as Price4
      ) as number;
      return {
        variantId: head.variantId,
        product: head.productId,
        code: head.code,
        name: head.name,
        unit: head.unit,
        lotId: place.lot,
        lotNo: lotNoOf(place.lot),
        serialId: place.serial,
        serialNo:
          place.serial === null
            ? null
            : (stock.serials.get(place.serial) as { serialNo: string })
                .serialNo,
        expected,
        counted,
        difference,
        value: difference < 0 ? -amount : amount,
      };
    };

    const held = heldOf(session);
    const counted = countedOf(session);
    // A batch counted without saying which: the product is then compared as a whole.
    const whole = new Set(
      counted
        .filter(({ lot, serial }) => lot === null && serial === null)
        .map(({ variant }) => variant)
    );
    const merged = <T extends Held>(rows: readonly T[]): Map<string, T> => {
      const map = new Map<string, T>();
      for (const row of rows) {
        const place = whole.has(row.variant) ? { ...row, lot: null } : row;
        const key = keyOf(place);
        const kept = map.get(key);
        map.set(
          key,
          kept === undefined
            ? place
            : { ...kept, quantity: kept.quantity + row.quantity }
        );
      }
      return map;
    };
    const there = merged(held);
    const lines = [...merged(counted).entries()].map(([key, row]) => {
      const now = there.get(key)?.quantity ?? 0;
      there.delete(key);
      return line(row, now - movedAfter(session, row), row.quantity);
    });
    const missing = [...there.values()].map((row) =>
      line(row, row.quantity, 0)
    );
    return {
      lines: lines.sort(byValue),
      missing: missing.sort(byName),
      totals: totalsOf(lines, missing),
    };
  };

  /** An open session, or the refusal that says why it takes nothing more. */
  const openSession = (id: string): SessionRow => {
    const session = sessions.require(id);
    if (session.status !== "open")
      refuse(
        "WRONG_STATUS",
        session.status === "reviewing"
          ? "Sayım onay bekliyor. Okutmaya devam etmek için sayımı yeniden açın."
          : "Bu sayım kapanmış."
      );
    return session;
  };
  return { isInScope, openSession, resultOf, sessions, shelfOf };
};

export type { CountLine, CountResult, Counts, SessionRow };
export { createCounts };
