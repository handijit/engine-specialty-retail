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
  /** Debts not paid yet, `DEBTS` to a customer. */
  readonly debts: number;
  /** Prescriptions given; every tenth is cancelled five days later. */
  readonly claims: number;
  /** Invoices of the sales, the customers taking turns; a few are drafts and a few cancelled. */
  readonly invoices: number;
  /** Orders given to the supplier, a few of them drafts and a few cancelled. */
  readonly orders: number;
};

/** Days the sales are spread over. */
const DAYS = 1_460;
const LAST = "2026-12-21";
/** Lots a medicine came in. */
const LOTS = 20;
/** Open debts of a customer. */
const DEBTS = 10;

/** An id of its own for the `n`th row of a kind. */
const idOf = (kind: number, n: string): string =>
  `printf('00000000-0000-7%03d-8000-%012x', ${String(kind)}, ${n})`;

/** Every so many documents one is a draft, and one is cancelled. */
const DRAFTS = 100;
const CANCELLED = 50;

/**
 * Fills the file of a shop that made one sale and invoiced it, took one box in, gave one order and
 * has one customer in debt.
 */
const fillVolume = ({
  boxes,
  claims,
  debts,
  directory,
  invoices,
  lines,
  orders,
  sales,
}: Volume): void => {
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
    WITH RECURSIVE r (n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM r WHERE n + 1 < ${String(Math.max(sales * lines, boxes, claims, invoices, orders))})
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
  copy(
    "pos_cart",
    "status = 'completed' AND id IN (SELECT cart_id FROM pos_payment WHERE method = 'cash')",
    numbersTo(sales),
    {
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
    }
  );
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
  // A medicine comes in lots, one after the other over the years; only the last is not sold yet.
  copy(
    "stock_lot",
    "id IN (SELECT lot_id FROM stock_serial)",
    `SELECT m.n, m.n % ${String(LOTS)} AS turn, g.at, g.product_id FROM temp.numbers m
      JOIN temp.medicines g ON g.at = m.n / ${String(LOTS)} WHERE m.n < ${String(medicines * LOTS)}`,
    {
      id: idOf(8, "n.n"),
      product_id: "n.product_id",
      lot_no: "'L' || n.turn",
      lot_key: "'L' || n.turn",
      expires_on: `date('${LAST}', CASE WHEN n.turn = ${String(LOTS - 1)} THEN n.at % 900
        ELSE (n.turn - ${String(LOTS)}) * 60 END || ' days')`,
    }
  );
  const box = `SELECT m.n, g.id, g.at * ${String(LOTS)} + m.n / ${String(medicines)} % ${String(LOTS)} AS lot,
      m.n / ${String(medicines)} % ${String(LOTS)} AS turn
    FROM temp.numbers m JOIN temp.medicines g ON g.at = m.n % ${String(medicines)}
    WHERE m.n < ${String(boxes)}`;
  copy("stock_serial", "1", box, {
    id: idOf(6, "n.n"),
    variant_id: "n.id",
    serial_no: "'H' || n.n",
    serial_key: "'H' || n.n",
    lot_id: idOf(8, "n.lot"),
  });
  copy("stock_serial_state", "status = 'in_stock'", box, {
    serial_id: idOf(6, "n.n"),
    status: `CASE WHEN n.turn = ${String(LOTS - 1)} THEN t.status ELSE 'sold' END`,
  });
  copy("stock_movement", "serial_id IS NOT NULL AND kind = 'receipt'", box, {
    id: idOf(7, "n.n"),
    variant_id: "n.id",
    serial_id: idOf(6, "n.n"),
    lot_id: idOf(8, "n.lot"),
    date: `date('${LAST}', '-' || ((${String(LOTS - 1)} - n.turn) * 60 + n.n % 60) || ' days')`,
  });
  db.exec(`INSERT INTO stock_daily (date, warehouse_id, variant_id, net, issued, consumed)
    SELECT date, m.warehouse_id, variant_id, SUM(quantity * (status = 'in_stock')), SUM(quantity * (status = 'sold')), 0
    FROM stock_movement m JOIN stock_serial_state s ON s.serial_id = m.serial_id
    WHERE m.id LIKE '00000000-0000-7007-%' GROUP BY date, m.warehouse_id, variant_id`);
  copy("retail_claim", "1", numbersTo(claims), {
    id: idOf(13, "n.n"),
    no: "'H' || n.n",
    cart_id: "NULL",
    seq_no: "1 + n.n",
    claim_on: day("n.n"),
    period: `substr(${day("n.n")}, 1, 7)`,
    search: "'h' || n.n",
    created_at: moment("n.n"),
    updated_at: moment("n.n"),
    status: "CASE n.n % 10 WHEN 0 THEN 'cancelled' ELSE t.status END",
  });
  const answer = {
    claim_id: idOf(13, "n.n"),
    created_at: moment("n.n"),
    updated_at: moment("n.n"),
  };
  copy("retail_claim_answer", "1", numbersTo(claims), {
    ...answer,
    id: idOf(14, "n.n"),
    at: moment("n.n"),
  });
  copy(
    "retail_claim_answer",
    "1",
    `SELECT n FROM temp.numbers WHERE n < ${String(claims)} AND n % 10 = 0`,
    {
      ...answer,
      id: idOf(15, "n.n"),
      at: `strftime('%Y-%m-%dT%H:%M:%fZ', ${moment("n.n")}, '+5 days')`,
      reverses_id: idOf(14, "n.n"),
    }
  );
  const people = Math.floor(debts / DEBTS);
  copy(
    "party_contact",
    "id IN (SELECT contact_id FROM party_account)",
    numbersTo(people),
    {
      id: idOf(9, "n.n"),
      code: "'H' || n.n",
      code_key: "'h' || n.n",
      name: "'Borçlu ' || n.n",
      name_key: "'borclu ' || n.n",
      name_sort: "printf('borclu %06d', n.n)",
      search: "'borclu ' || n.n",
    }
  );
  copy(
    "party_account",
    "id IN (SELECT account_id FROM party_open_item)",
    numbersTo(people),
    {
      id: idOf(10, "n.n"),
      contact_id: idOf(9, "n.n"),
      code: "'H' || n.n",
      code_key: "'h' || n.n",
      name: "'Borçlu ' || n.n",
      search: "'borclu ' || n.n",
    }
  );
  const person = `(n.n / ${String(DEBTS)})`;
  copy(
    "party_movement",
    "id IN (SELECT movement_id FROM party_open_item)",
    numbersTo(people * DEBTS),
    {
      id: idOf(11, "n.n"),
      account_id: idOf(10, person),
      source_id:
        "CASE WHEN t.source_id IS NULL THEN NULL ELSE 'hacim-' || n.n END",
      date: day("n.n"),
      due_date: day("n.n"),
      created_at: moment("n.n"),
      updated_at: moment("n.n"),
    }
  );
  copy("party_open_item", "side = 'debit'", numbersTo(people * DEBTS), {
    movement_id: idOf(11, "n.n"),
    account_id: idOf(10, person),
    date: day("n.n"),
    due_date: day("n.n"),
  });
  copy("party_balance", "debit > 0", numbersTo(people), {
    account_id: idOf(10, "n.n"),
    debit: `t.debit * ${String(DEBTS)}`,
    debit_base: `t.debit_base * ${String(DEBTS)}`,
  });
  for (const [type, kind, count, more] of [
    [
      "sales_invoice",
      16,
      invoices,
      {
        account_id: idOf(10, `n.n % ${String(people)}`),
        party_name: `'Borçlu ' || n.n % ${String(people)}`,
        origin_id: idOf(1, "n.n"),
        search: `'h' || n.n || ' borclu ' || n.n % ${String(people)}`,
      },
    ],
    ["purchase_order", 17, orders, { search: "'h' || n.n" }],
  ] as const) {
    const id = idOf(kind, "n.n");
    const unlessDraft = (value: string): string =>
      `CASE WHEN n.n % ${String(DRAFTS)} = 1 THEN NULL ELSE ${value} END`;
    copy(
      "commercialdocument_document",
      `type = '${type}' AND status = 'final'`,
      numbersTo(count),
      {
        id,
        created_at: moment("n.n"),
        updated_at: moment("n.n"),
        date: day("n.n"),
        status: `COALESCE(${unlessDraft("t.status")}, 'draft')`,
        number: unlessDraft("'H' || n.n"),
        finalized_at: unlessDraft(moment("n.n")),
        ...more,
      }
    );
    copy(
      "commercialdocument_line",
      `document_id = (SELECT id FROM commercialdocument_document WHERE type = '${type}' AND id NOT LIKE '00000000-%')`,
      numbersTo(count),
      { id: idOf(kind + 10, "n.n"), document_id: id }
    );
    db.exec(`INSERT INTO commercialdocument_event (id, created_at, updated_at, document_id, kind, reason, date)
      SELECT ${idOf(kind + 20, "n.n")}, ${moment("n.n")}, ${moment("n.n")}, ${id}, 'cancelled', 'Yanlış', ${day("n.n")}
      FROM temp.numbers n WHERE n.n < ${String(count)} AND n.n % ${String(CANCELLED)} = 2`);
  }
  const each = Math.floor(boxes / medicines / LOTS);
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
  // No ANALYZE: a program never runs it, so its own file has no statistics either.
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
};

export { fillVolume };
