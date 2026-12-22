import { defineTable } from "@handijitcom/data";
import type { ColumnSpec, TableDefinition } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import { settingTable } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "retail", prefix: "retail_" });

const SETTING = settingTable(ENGINE.prefix);

/**
 * One column written once: its SQL (`$` stands for its name) and its declaration for the store.
 * The table's SQL and its `defineTable` declaration are both made from it, so they never differ.
 */
type Column = { readonly sql: string; readonly spec: ColumnSpec };

const text: Column = {
  sql: "TEXT NOT NULL DEFAULT ''",
  spec: { type: "text" },
};
const required: Column = {
  sql: "TEXT NOT NULL CHECK ($ <> '')",
  spec: { type: "text" },
};
const instant: Column = { sql: "TEXT NOT NULL", spec: { type: "instant" } };
const optionalInstant: Column = {
  sql: "TEXT",
  spec: { type: "instant", nullable: true },
};
const day: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 10)",
  spec: { type: "date" },
};
const optionalDay: Column = {
  sql: "TEXT CHECK (length($) = 10)",
  spec: { type: "date", nullable: true },
};
const list: Column = {
  sql: "TEXT NOT NULL DEFAULT '[]'",
  spec: { type: "json" },
};
const object: Column = {
  sql: "TEXT NOT NULL DEFAULT '{}'",
  spec: { type: "json" },
};
const anyId: Column = { sql: "TEXT NOT NULL", spec: { type: "id" } };
/** The folded key of a text column, unique among live rows (its index is in `unique`). */
const key = (of: string): Column => ({
  sql: "TEXT NOT NULL",
  spec: { type: "text", businessKey: of },
});
const flag = (isOn = false): Column => ({
  sql: `INTEGER NOT NULL DEFAULT ${isOn ? 1 : 0} CHECK ($ IN (0,1))`,
  spec: { type: "boolean" },
});
const whole = (check = "$ >= 0", initial?: number): Column => ({
  sql: `INTEGER NOT NULL${initial === undefined ? "" : ` DEFAULT ${initial}`} CHECK (${check})`,
  spec: { type: "integer" },
});
const optionalWhole = (check = "$ >= 0"): Column => ({
  sql: `INTEGER CHECK (${check})`,
  spec: { type: "integer", nullable: true },
});
const scaled = (
  scale: NonNullable<ColumnSpec["scale"]>,
  check = "$ >= 0"
): Column => ({
  sql: `INTEGER NOT NULL DEFAULT 0 CHECK (${check})`,
  spec: { type: "integer", scale },
});
const optionalScaled = (scale: NonNullable<ColumnSpec["scale"]>): Column => ({
  sql: "INTEGER CHECK ($ >= 0)",
  spec: { type: "integer", scale, nullable: true },
});
/** An amount that is something: a tip, a deposit. */
const amount: Column = {
  sql: "INTEGER NOT NULL CHECK ($ > 0)",
  spec: { type: "integer", scale: "kurus" },
};
const quantity: Column = {
  sql: "INTEGER NOT NULL CHECK ($ > 0)",
  spec: { type: "integer", scale: "qty4" },
};
const ref = (table: string, cascade = ""): Column => ({
  sql: `TEXT NOT NULL REFERENCES ${table} (id)${cascade}`,
  spec: { type: "id", references: table },
});
const childOf = (table: string): Column => ref(table, " ON DELETE CASCADE");
const optionalRef = (table: string): Column => ({
  sql: `TEXT REFERENCES ${table} (id)`,
  spec: { type: "id", references: table, nullable: true },
});
const choice = (values: readonly string[], initial?: string): Column => ({
  sql: `TEXT NOT NULL${initial === undefined ? "" : ` DEFAULT '${initial}'`} CHECK ($ IN (${values.map((value) => `'${value}'`).join(",")}))`,
  spec: { type: "text" },
});
/** A number that may be below zero: a correction, a temperature. */
const signed = (scale?: NonNullable<ColumnSpec["scale"]>): Column => ({
  sql: "INTEGER NOT NULL",
  spec: { type: "integer", ...(scale === undefined ? {} : { scale }) },
});
const currency: Column = {
  sql: "TEXT NOT NULL DEFAULT 'TRY' CHECK (length($) BETWEEN 3 AND 8)",
  spec: { type: "text" },
};
/** `HH:MM`, the company's clock. */
const timeOfDay: Column = {
  sql: "TEXT CHECK (length($) = 5)",
  spec: { type: "text", nullable: true },
};
/** `YYYY-MM`. */
const optionalPeriod: Column = {
  sql: "TEXT CHECK (length($) = 7)",
  spec: { type: "text", nullable: true },
};

type Table = {
  readonly class?: "main" | "ledger";
  readonly columns: Readonly<Record<string, Column>>;
  readonly search?: readonly string[];
  /** Unique among live rows. */
  readonly unique?: readonly (readonly string[])[];
  readonly index?: readonly (readonly string[])[];
  readonly checks?: readonly string[];
};

/** Section 3.1's tables in its order, by the module that writes them. */
const TABLES = {
  // catalog
  quick_key: {
    columns: {
      page: whole("$ BETWEEN 1 AND 20"),
      position: whole("$ BETWEEN 1 AND 64"),
      variant_id: ref("product_variant"),
      label: text,
      color: text,
    },
    unique: [["page", "position"]],
    index: [["variant_id"]],
  },
  // pricing
  price_rule: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      kind: choice(["fixed", "rate_and_labor", "official_price"]),
      tariff_id: optionalRef("pricing_tariff"),
      params_json: object,
      rounding_kurus: whole("$ >= 1", 1),
      manual_price: choice(
        ["free", "within_limit", "reason", "never"],
        "reason"
      ),
      active: flag(true),
    },
    search: ["code", "name"],
    unique: [["code_key"]],
    checks: ["kind <> 'rate_and_labor' OR tariff_id IS NOT NULL"],
  },
  price_rule_scope: {
    columns: {
      rule_id: ref("retail_price_rule"),
      scope_type: choice(["variant", "product", "group"]),
      scope_id: anyId,
    },
    unique: [["scope_type", "scope_id"]],
    index: [["rule_id"]],
  },
  margin_target: {
    columns: {
      group_id: optionalRef("product_group"),
      group_key: required,
      target_pct2: whole("$ BETWEEN 0 AND 100000"),
      rounding: choice(["none", "x0", "x50", "x90", "x99"], "none"),
    },
    unique: [["group_key"]],
  },
  daily_price: {
    columns: {
      kind: choice(["daily", "official", "intraday"]),
      price_key: required,
      lot_id: optionalRef("stock_lot"),
      priced_on: day,
      buy_price: optionalScaled("price4"),
      sell_price: optionalScaled("price4"),
      source: text,
      pinned: flag(),
      reason: text,
      // What the discount label's barcode says: the label alone tells the reduced batch.
      code: text,
      code_key: {
        sql: "TEXT NOT NULL DEFAULT ''",
        spec: { type: "text", businessKey: "code" },
      },
    },
    unique: [["kind", "price_key", "IFNULL(lot_id, '')", "priced_on"]],
    index: [["price_key", "kind", "priced_on"], ["code_key"], ["lot_id"]],
  },
  // stock
  unit: {
    columns: {
      code: required,
      code_key: key("code"),
      variant_id: ref("product_variant"),
      serial_id: ref("stock_serial"),
      second_qty: {
        sql: "INTEGER CHECK ($ IS NULL OR ($ >= 0 AND $ % 10 = 0))",
        spec: { type: "integer", scale: "qty4", nullable: true },
      },
      hold: choice(["none", "melt_reserved", "display_off"], "none"),
      custom_json: object,
    },
    unique: [["code_key"], ["serial_id"]],
    index: [["variant_id"]],
  },
  item_debt: {
    columns: {
      contact_id: ref("party_contact"),
      variant_id: ref("product_variant"),
      qty: quantity,
      kind: choice(["held_for_customer", "short_given"]),
      opened_on: day,
      closed_on: optionalDay,
      note: text,
    },
    index: [["contact_id", "closed_on"], ["variant_id"]],
  },
  lot_provenance: {
    columns: {
      lot_id: ref("stock_lot"),
      ref_no: required,
      ref_key: key("ref_no"),
      received_on: day,
      qty: scaled("qty4"),
      origin: text,
      supplier_contact_id: optionalRef("party_contact"),
    },
    unique: [["lot_id"]],
  },
  // expiry
  return_list: {
    columns: {
      no: required,
      kind: choice(["supplier_return", "expiry_return"]),
      supplier_contact_id: ref("party_contact"),
      status: choice(["draft", "final", "converted", "cancelled"], "draft"),
      document_id: optionalRef("commercialdocument_document"),
      note: text,
    },
    unique: [["no"]],
    index: [["status"]],
  },
  return_list_line: {
    columns: {
      list_id: childOf("retail_return_list"),
      variant_id: ref("product_variant"),
      lot_id: optionalRef("stock_lot"),
      serial_id: optionalRef("stock_serial"),
      qty: quantity,
      reason: text,
    },
    index: [["list_id"], ["serial_id"]],
  },
  // count
  count_session: {
    columns: {
      no: required,
      warehouse_id: ref("stock_warehouse"),
      scope_kind: choice(["all", "location", "group", "list"]),
      scope_json: list,
      mode: choice(["quantity", "presence"], "quantity"),
      status: choice(["open", "reviewing", "approved", "cancelled"], "open"),
      snapshot_ref: text,
      reason: text,
      approved_at: optionalInstant,
    },
    unique: [["no"]],
    index: [["status"]],
  },
  count_entry: {
    class: "ledger",
    columns: {
      session_id: ref("retail_count_session"),
      variant_id: ref("product_variant"),
      // A piece or a box is counted by its serial; `unit_id` names the piece's own card.
      unit_id: optionalRef("retail_unit"),
      serial_id: optionalRef("stock_serial"),
      lot_id: optionalRef("stock_lot"),
      location_id: optionalRef("stock_location"),
      qty: signed("qty4"),
      source: choice(["scan", "manual", "file"]),
      // The reading this one takes back: a reading itself is never changed or deleted.
      reverses_id: optionalRef("retail_count_entry"),
      scanned_at: instant,
    },
    index: [["session_id", "variant_id"], ["reverses_id"]],
  },
  // labels
  label_queue: {
    columns: {
      variant_id: ref("product_variant"),
      kind: choice(["shelf", "discount", "unit", "usage"]),
      reason: choice([
        "price_change",
        "new_product",
        "expiry_discount",
        "receiving",
        "manual",
      ]),
      old_price: optionalScaled("price4"),
      new_price: optionalScaled("price4"),
      changed_on: day,
      unit_id: optionalRef("retail_unit"),
      lot_id: optionalRef("stock_lot"),
      copies: whole("$ BETWEEN 1 AND 999", 1),
      printed_at: optionalInstant,
    },
    index: [["printed_at", "kind"], ["variant_id"]],
  },
  // treasury
  day_end: {
    columns: {
      day,
      status: choice(["open", "closed"], "open"),
      session_ids_json: list,
      item_counts_json: list,
      z_total: optionalScaled("kurus"),
      closed_at: optionalInstant,
    },
    index: [["day"]],
  },
  // billing
  goods_tender: {
    columns: {
      payment_id: ref("pos_payment"),
      variant_id: ref("product_variant"),
      unit_id: optionalRef("retail_unit"),
      gross_qty: quantity,
      net_qty: quantity,
      fine_qty: optionalScaled("qty4"),
      loss_pct2: whole("$ BETWEEN 0 AND 10000", 0),
      custom_json: object,
      basis_json: object,
      value: scaled("kurus"),
      currency,
      target_warehouse_id: ref("stock_warehouse"),
      scale_source: choice(["scale", "manual"]),
    },
    unique: [["payment_id"]],
  },
  // promotions
  restriction: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      kind: choice([
        "time_window",
        "required_fields",
        "no_promotion",
        "age_notice",
        "blocked",
      ]),
      scope_type: choice(["variant", "product", "group", "flag"]),
      scope_ref: required,
      weekdays: {
        sql: "TEXT NOT NULL DEFAULT '1234567'",
        spec: { type: "text" },
      },
      time_from: timeOfDay,
      time_to: timeOfDay,
      required_fields_json: list,
      message: required,
      valid_from: optionalDay,
      valid_to: optionalDay,
      active: flag(true),
    },
    unique: [["code_key"]],
    index: [["scope_type", "scope_ref"]],
  },
  // replenish
  supplier_term: {
    columns: {
      supplier_contact_id: ref("party_contact"),
      variant_id: ref("product_variant"),
      list_price: scaled("price4"),
      bonus_base_qty: optionalScaled("qty4"),
      bonus_qty: optionalScaled("qty4"),
      discount_pct2: whole("$ BETWEEN 0 AND 10000", 0),
      due_days: whole("$ >= 0", 0),
      valid_from: day,
      valid_to: optionalDay,
    },
    unique: [["supplier_contact_id", "variant_id", "valid_from"]],
    index: [["variant_id"]],
    checks: ["(bonus_base_qty IS NULL) = (bonus_qty IS NULL)"],
  },
  shortage_note: {
    columns: {
      variant_id: ref("product_variant"),
      qty: quantity,
      note: text,
      status: choice(["open", "ordered", "closed"], "open"),
      document_id: optionalRef("commercialdocument_document"),
    },
    index: [["status"]],
  },
  // purchase
  receiving: {
    columns: {
      document_id: ref("commercialdocument_document"),
      source: choice(["file", "manual"]),
      status: choice(
        ["scanning", "checked", "posted", "cancelled"],
        "scanning"
      ),
      posted_at: optionalInstant,
    },
    unique: [["document_id"]],
    index: [["status"]],
  },
  receiving_scan: {
    class: "ledger",
    columns: {
      receiving_id: ref("retail_receiving"),
      line_id: optionalRef("commercialdocument_line"),
      variant_id: ref("product_variant"),
      gtin: text,
      serial_no: text,
      lot_no: text,
      expires_on: optionalDay,
      qty: signed("qty4"),
      measure: optionalScaled("qty4"),
      raw: text,
      reverses_id: optionalRef("retail_receiving_scan"),
      scanned_at: instant,
    },
    index: [["receiving_id", "variant_id"], ["reverses_id"]],
  },
  // pos
  line_usage: {
    columns: {
      line_type: choice(["pos.cart_line", "retail.claim_line"]),
      line_id: anyId,
      contact_id: optionalRef("party_contact"),
      dose_qty: optionalScaled("qty4"),
      times_per_day: optionalWhole("$ BETWEEN 1 AND 24"),
      timing: choice(["", "before_meal", "after_meal", "with_meal"], ""),
      instructions: text,
      days_supply: optionalWhole("$ >= 1"),
      continuous: flag(),
    },
    unique: [["line_type", "line_id"]],
  },
  // repairs
  job_measure: {
    class: "ledger",
    columns: {
      work_order_id: ref("workorder_work_order"),
      phase: choice(["intake", "return", "delivery"]),
      qty: quantity,
      source: choice(["scale", "manual"]),
      measured_at: instant,
    },
    index: [["work_order_id", "phase"]],
  },
  // claims
  claim: {
    columns: {
      no: required,
      cart_id: optionalRef("pos_cart"),
      institution_contact_id: ref("party_contact"),
      patient_contact_id: ref("party_contact"),
      kind: required,
      external_ref: text,
      claim_on: day,
      prescriber: text,
      facility: text,
      diagnosis_codes: text,
      auth_no: text,
      status: choice(["draft", "approved", "rejected", "cancelled"], "draft"),
      period: optionalPeriod,
      group_code: text,
      seq_no: optionalWhole("$ >= 1"),
      patient_share: scaled("kurus"),
      price_difference: scaled("kurus"),
      exam_fee: scaled("kurus"),
      institution_share: scaled("kurus"),
      currency,
      check_status: choice(["unchecked", "ok", "issue"], "unchecked"),
    },
    unique: [["no"]],
    index: [
      ["institution_contact_id", "period", "group_code"],
      ["patient_contact_id"],
    ],
    checks: ["status <> 'approved' OR auth_no <> ''"],
  },
  claim_line: {
    columns: {
      claim_id: childOf("retail_claim"),
      seq: whole("$ >= 1"),
      variant_id: ref("product_variant"),
      qty: quantity,
      dosage: text,
      report_no: text,
      equivalent_given: flag(),
      retail_amount: scaled("kurus"),
      institution_amount: scaled("kurus"),
      patient_amount: scaled("kurus"),
      warnings_json: list,
    },
    unique: [["claim_id", "seq"]],
  },
  claim_period: {
    columns: {
      institution_contact_id: ref("party_contact"),
      period: {
        sql: "TEXT NOT NULL CHECK (length($) = 7)",
        spec: { type: "text" },
      },
      group_code: text,
      status: choice(
        ["open", "checked", "finalized", "delivered", "paid"],
        "open"
      ),
      claim_count: optionalWhole(),
      total: optionalScaled("kurus"),
      institution_total: optionalScaled("kurus"),
      currency,
      document_id: optionalRef("commercialdocument_document"),
      finalize_ref: text,
      paid_on: optionalDay,
    },
    unique: [["institution_contact_id", "period", "group_code"]],
  },
  claim_deduction: {
    class: "ledger",
    columns: {
      period_id: ref("retail_claim_period"),
      claim_id: optionalRef("retail_claim"),
      amount,
      currency,
      reason: required,
    },
    index: [["period_id"]],
  },
  official_notice: {
    columns: {
      system: choice(["its"]),
      kind: choice(["purchase", "sale", "sale_cancel", "return", "destroy"]),
      source_type: required,
      source_id: anyId,
      serials_json: list,
      status: choice(["pending", "done_manual"], "pending"),
      result_json: object,
      done_at: optionalInstant,
      note: text,
    },
    unique: [["system", "kind", "source_type", "source_id"]],
    index: [["status"]],
  },
  // idcheck
  id_rule: {
    columns: {
      operation: choice(["sale", "purchase", "exchange", "any"]),
      threshold: optionalScaled("kurus"),
      currency,
      required_fields_json: list,
      require_image: flag(true),
      valid_from: day,
      source_note: text,
    },
    index: [["operation", "valid_from"]],
  },
  id_record: {
    class: "ledger",
    columns: {
      subject_type: required,
      subject_id: anyId,
      rule_id: optionalRef("retail_id_rule"),
      full_name: required,
      national_id: text,
      doc_type: text,
      extra_json: object,
      attachment_id: optionalRef("attachment_document"),
    },
    index: [["subject_type", "subject_id"]],
  },
  // cooler
  cooler_reading: {
    class: "ledger",
    columns: {
      cooler: required,
      value_c10: signed(),
      measured_at: instant,
      staff_id: optionalRef("employee_staff"),
      note: text,
    },
    index: [["cooler", "measured_at"]],
  },
} as const satisfies Readonly<Record<string, Table>>;

/** A table's `CREATE TABLE` with its indexes. */
const sqlOf = (short: string, table: Table): string => {
  const name = `${ENGINE.prefix}${short}`;
  const lines = [
    COMMON_COLUMNS_SQL,
    ...Object.entries(table.columns).map(
      ([column, { sql }]) => `${column} ${sql.replaceAll("$", column)}`
    ),
    ...(table.search === undefined ? [] : [SEARCH_COLUMN_SQL]),
    ...(table.checks ?? []).map((check) => `CHECK (${check})`),
  ];
  // `_u1`, `_u2` for the unique ones, `_i1` for the rest: a name of its columns gets too long.
  // A unique one may hold an expression (`IFNULL(lot_id, '')`): SQLite takes two NULLs as unlike.
  const index = (kind: "i" | "u", columns: readonly string[], at: number) =>
    `CREATE ${kind === "u" ? "UNIQUE " : ""}INDEX ${name}_${kind}${at + 1}_idx ON ${name} (${columns.join(", ")})${kind === "u" ? " WHERE deleted_at IS NULL" : ""}`;
  return [
    `CREATE TABLE ${name} (\n  ${lines.join(",\n  ")}\n)`,
    ...(table.unique ?? []).map((columns, at) => index("u", columns, at)),
    ...(table.index ?? []).map((columns, at) => index("i", columns, at)),
  ]
    .map((statement) => `${statement};`)
    .join("\n");
};

const declared = (short: string, table: Table): TableDefinition =>
  defineTable({
    name: `${ENGINE.prefix}${short}`,
    prefix: ENGINE.prefix,
    class: table.class ?? "main",
    columns: Object.fromEntries(
      Object.entries(table.columns).map(([column, { spec }]) => [column, spec])
    ),
    ...(table.search === undefined ? {} : { search: table.search }),
  });

/**
 * The engine's tables (engine document section 3.1) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const RETAIL_SCHEMA_V1_SQL = [
  SETTING.step,
  ...Object.entries(TABLES).map(([short, table]) => sqlOf(short, table)),
].join("\n\n");

/** The declarations of the tables by their short name, for the store. */
const RETAIL_TABLE = Object.freeze({
  setting: SETTING.table,
  ...Object.fromEntries(
    Object.entries(TABLES).map(([short, table]) => [
      short,
      declared(short, table),
    ])
  ),
}) as Readonly<Record<RetailTableName, TableDefinition>>;

/** A table of the engine by its name without the prefix. */
type RetailTableName = "setting" | keyof typeof TABLES;

/** The declarations of the tables, for the undo stack, the sample and the backup. */
const RETAIL_TABLES: readonly TableDefinition[] = Object.freeze(
  Object.values(RETAIL_TABLE)
);

const SETTING_TABLE = SETTING.table;

export type { RetailTableName };
export {
  ENGINE,
  RETAIL_SCHEMA_V1_SQL,
  RETAIL_TABLE,
  RETAIL_TABLES,
  SETTING_TABLE,
};
