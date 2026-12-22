// A shop's years written straight into its file: the engine would take hours for two million
// lines. Every row is a copy of one the engine wrote, so a new column needs nothing here. The
// change journal is left out.
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

type Volume = {
  readonly directory: string;
  /** Finished sales, and the lines of each. */
  readonly sales: number;
  readonly lines: number;
  /** Boxes in stock, spread over the medicines. */
  readonly boxes: number;
};

/** Days the sales are spread over. */
const DAYS = 1_460;
const LAST = "2026-12-21";

/** An id of its own for the `n`th row of a kind. */
const idOf = (kind: number, n: string): string =>
  `printf('00000000-0000-7%03d-8000-%012x', ${String(kind)}, ${n})`;

/** Fills the file of a shop that made one sale and took one box in. */
const fillVolume = ({ boxes, directory, lines, sales }: Volume): void => {
  const db = new DatabaseSync(join(directory, "data", "data.sqlite"));
  db.exec("PRAGMA synchronous = OFF; PRAGMA temp_store = MEMORY");
  /** Copies the row `where` finds for every row of `from`, with the columns given here. */
  const copy = (
    table: string,
    where: string,
    from: string,
    changed: Readonly<Record<string, string>>
  ): void => {
    const columns = (
      db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    ).map(({ name }) => name);
    db.exec(`INSERT INTO ${table} (${columns.join(", ")})
      SELECT ${columns.map((name) => changed[name] ?? `t.${name}`).join(", ")}
      FROM (${from}) n CROSS JOIN (SELECT * FROM ${table} WHERE ${where} LIMIT 1) t`);
  };
  db.exec("BEGIN");
  db.exec(`CREATE TEMP TABLE numbers (n INTEGER PRIMARY KEY);
    WITH RECURSIVE r (n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM r WHERE n + 1 < ${String(Math.max(sales * lines, boxes))})
      INSERT INTO numbers SELECT n FROM r;
    CREATE TEMP TABLE goods AS SELECT ROW_NUMBER() OVER (ORDER BY v.id) - 1 AS at, v.id, p.name
      FROM product_variant v JOIN product_product p ON p.id = v.product_id
      WHERE p.tracking = 'none' AND p.kind = 'goods';
    CREATE UNIQUE INDEX temp.goods_at ON goods (at);
    CREATE TEMP TABLE medicines AS SELECT ROW_NUMBER() OVER (ORDER BY v.id) - 1 AS at, v.id, v.product_id
      FROM product_variant v JOIN product_product p ON p.id = v.product_id
      WHERE p.tracking = 'serial' AND v.id NOT IN (SELECT variant_id FROM stock_serial)`);
  const { goods, medicines } = db
    .prepare(
      "SELECT (SELECT COUNT(*) FROM goods) AS goods, (SELECT COUNT(*) FROM medicines) AS medicines"
    )
    .get() as { goods: number; medicines: number };
  const day = (sale: string): string =>
    `date('${LAST}', '-' || (${sale} % ${String(DAYS)}) || ' days')`;
  const moment = (sale: string): string =>
    `${day(sale)} || printf('T%02d:%02d:00.000Z', 6 + ${sale} % 12, ${sale} % 60)`;
  const numbersTo = (count: number): string =>
    `SELECT n FROM temp.numbers WHERE n < ${String(count)}`;
  copy("pos_cart", "status = 'completed'", numbersTo(sales), {
    id: idOf(1, "n.n"),
    request_id: "'hacim-' || n.n",
    created_at: moment("n.n"),
    updated_at: moment("n.n"),
    completed_at: moment("n.n"),
    business_day: day("n.n"),
    receipt_no: "'H' || n.n",
    search: "'h' || n.n",
    session_ref: "'onceki'",
    total: `t.total * ${String(lines)}`,
  });
  copy("pos_payment", "method = 'cash'", numbersTo(sales), {
    id: idOf(2, "n.n"),
    cart_id: idOf(1, "n.n"),
    created_at: moment("n.n"),
    updated_at: moment("n.n"),
    occurred_at: moment("n.n"),
    business_day: day("n.n"),
    amount: `t.amount * ${String(lines)}`,
    change_amount: `t.change_amount * ${String(lines)}`,
    amount_base: `t.amount_base * ${String(lines)}`,
  });
  copy("treasury_movement", "kind = 'sale'", numbersTo(sales), {
    id: idOf(3, "n.n"),
    source_id: idOf(2, "n.n"),
    created_at: moment("n.n"),
    updated_at: moment("n.n"),
    date: day("n.n"),
    amount: `t.amount * ${String(lines)}`,
    amount_base: `t.amount_base * ${String(lines)}`,
    document_ref: "'H' || n.n",
    search: "'h' || n.n",
  });
  const sale = `(n.n / ${String(lines)})`;
  // A step prime to the count sells every product, a few of them on every slip.
  const sold = `SELECT m.n, g.id, g.name FROM temp.numbers m
    JOIN temp.goods g ON g.at = (m.n * 7919) % ${String(goods)} WHERE m.n < ${String(sales * lines)}`;
  copy("pos_cart_line", "item_id IS NOT NULL", sold, {
    id: idOf(4, "n.n"),
    cart_id: idOf(1, sale),
    seq: `1 + n.n % ${String(lines)}`,
    item_id: "n.id",
    name: "n.name",
    created_at: moment(sale),
    updated_at: moment(sale),
  });
  copy("stock_movement", "kind = 'issue'", sold, {
    id: idOf(5, "n.n"),
    variant_id: "n.id",
    source_id: idOf(1, sale),
    source_line_id: idOf(4, "n.n"),
    created_at: moment(sale),
    updated_at: moment(sale),
    occurred_at: moment(sale),
    date: day(sale),
  });
  db.exec(`INSERT INTO stock_daily (date, warehouse_id, variant_id, net, issued, consumed)
    SELECT date, warehouse_id, variant_id, SUM(direction * quantity), SUM(quantity), 0
    FROM stock_movement WHERE id LIKE '00000000-0000-7005-%' GROUP BY date, warehouse_id, variant_id`);
  // One lot to each medicine: a box's expiry day is its lot's.
  const received = "id IN (SELECT lot_id FROM stock_serial)";
  copy(
    "stock_lot",
    received,
    "SELECT at AS n, product_id FROM temp.medicines",
    {
      id: idOf(8, "n.n"),
      product_id: "n.product_id",
    }
  );
  const box = `SELECT m.n, g.id, g.at FROM temp.numbers m
    JOIN temp.medicines g ON g.at = m.n % ${String(medicines)} WHERE m.n < ${String(boxes)}`;
  copy("stock_serial", "1", box, {
    id: idOf(6, "n.n"),
    variant_id: "n.id",
    serial_no: "'H' || n.n",
    serial_key: "'H' || n.n",
    lot_id: idOf(8, "n.at"),
  });
  copy("stock_serial_state", "status = 'in_stock'", box, {
    serial_id: idOf(6, "n.n"),
  });
  copy("stock_movement", "serial_id IS NOT NULL AND kind = 'receipt'", box, {
    id: idOf(7, "n.n"),
    variant_id: "n.id",
    serial_id: idOf(6, "n.n"),
    lot_id: idOf(8, "n.at"),
  });
  const each = Math.floor(boxes / medicines);
  for (const table of ["stock_summary", "stock_item_total", "stock_balance"]) {
    db.exec(
      `DELETE FROM ${table} WHERE variant_id IN (SELECT id FROM temp.medicines)`
    );
    copy(
      table,
      `quantity > 0 AND variant_id = (SELECT variant_id FROM stock_serial WHERE id NOT LIKE '00000000-%')`,
      "SELECT at AS n, id, product_id FROM temp.medicines",
      {
        variant_id: "n.id",
        product_id: "n.product_id",
        lot_key: idOf(8, "n.n"),
        quantity: `t.quantity * ${String(each)}`,
        value: `t.value * ${String(each)}`,
        visible_quantity: `t.visible_quantity * ${String(each)}`,
        visible_value: `t.visible_value * ${String(each)}`,
      }
    );
  }
  db.exec("COMMIT");
  db.exec("ANALYZE; PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
};

export { fillVolume };
