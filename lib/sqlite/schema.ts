import { column, defineSchema } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "retail", prefix: "retail_" });

const {
  text,
  required,
  instant,
  optionalInstant,
  day,
  optionalDay,
  list,
  object,
  anyId,
  key,
  flag,
  whole,
  optionalWhole,
  scaled,
  optionalScaled,
  amount,
  quantity,
  ref,
  childOf,
  optionalRef,
  choice,
  signed,
  currency,
} = column;

/** `HH:MM`, the company's clock. */
const timeOfDay = {
  sql: "TEXT CHECK (length($) = 5)",
  spec: { type: "text", nullable: true },
} as const;
/** `YYYY-MM`. */
const optionalPeriod = {
  sql: "TEXT CHECK (length($) = 7)",
  spec: { type: "text", nullable: true },
} as const;

/**
 * Section 3.1's tables in its order, by the module that writes them, as one migration step. Until
 * the engine is published this step may change; once a program has shipped, every change is a new
 * step.
 */
const SCHEMA = defineSchema(ENGINE.prefix, {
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
      kind: choice(["fixed", "official_price"]),
      rounding_kurus: whole("$ >= 1", 1),
      manual_price: choice(
        ["free", "within_limit", "reason", "never"],
        "reason"
      ),
      active: flag(true),
    },
    search: ["code", "name"],
    unique: [["code_key"]],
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
  labour: {
    columns: {
      group_id: optionalRef("product_group"),
      group_key: required,
      carat: required,
      sell: whole("$ BETWEEN 0 AND 10000"),
      least: whole("$ BETWEEN 0 AND 10000", 0),
    },
    unique: [["group_key", "carat"]],
    checks: ["least <= sell"],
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
  /**
   * A bulk price change, written a slice at a time (`plan_json`: variant, price before, price
   * after). One that a closed program left half done is finished at the next start.
   */
  price_run: {
    columns: {
      plan_json: list,
      done: whole("$ >= 0"),
      is_undo: flag(),
      finished_at: optionalInstant,
    },
    index: [["finished_at"]],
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
    index: [["printed_at", "kind"], ["variant_id"], ["changed_on"]],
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
    search: ["code", "name"],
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
      source: choice(["file", "manual", "order"]),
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
  job: {
    columns: {
      work_order_id: ref("workorder_work_order"),
      // What was handed in, as the slip names it.
      piece: required,
      workshop_contact_id: optionalRef("party_contact"),
      fee: optionalScaled("kurus"),
      cart_id: optionalRef("pos_cart"),
    },
    search: ["piece"],
    unique: [["work_order_id"]],
    index: [["workshop_contact_id"], ["cart_id"]],
  },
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
      // Why it was turned down or given up.
      note: text,
      check_status: choice(["unchecked", "ok", "issue"], "unchecked"),
    },
    search: ["no", "external_ref", "auth_no"],
    unique: [["no"]],
    index: [
      ["institution_contact_id", "period", "group_code"],
      ["patient_contact_id"],
      ["cart_id"],
    ],
    checks: ["status <> 'approved' OR auth_no <> ''"],
  },
  claim_line: {
    columns: {
      claim_id: childOf("retail_claim"),
      seq: whole("$ >= 1"),
      variant_id: ref("product_variant"),
      qty: quantity,
      // The boxes read (`stock_serial`), or the batch of goods without a data matrix.
      serials_json: list,
      lot_id: optionalRef("stock_lot"),
      dosage: text,
      report_no: text,
      equivalent_given: flag(),
      retail_amount: scaled("kurus"),
      institution_amount: scaled("kurus"),
      patient_amount: scaled("kurus"),
    },
    unique: [["claim_id", "seq"]],
  },
  patient_report: {
    columns: {
      patient_contact_id: ref("party_contact"),
      report_no: required,
      diagnosis: text,
      substances: text,
      starts_on: optionalDay,
      ends_on: day,
      note: text,
    },
    search: ["report_no", "substances"],
    index: [["patient_contact_id"], ["ends_on"]],
  },
  claim_period: {
    columns: {
      institution_contact_id: ref("party_contact"),
      period: {
        sql: "TEXT NOT NULL CHECK (length($) = 7)",
        spec: { type: "text" },
      },
      group_code: text,
      status: choice(["open", "checked", "finalized"], "open"),
      claim_count: optionalWhole(),
      total: optionalScaled("kurus"),
      institution_total: optionalScaled("kurus"),
      currency,
      document_id: optionalRef("commercialdocument_document"),
      finalize_ref: text,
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
      // Whether it was past the cooler's limits on that day: they may change later.
      is_out: flag(),
      day,
      measured_at: instant,
      staff_id: optionalRef("employee_staff"),
      note: text,
    },
    search: ["cooler"],
    index: [["cooler", "measured_at"], ["measured_at"]],
  },
});

/** The tables of the second step: a program has shipped with the first. */
const LATER = defineSchema(ENGINE.prefix, {
  // What was written of a prescription's answer, each on its own day; what a later one replaces or
  // a cancellation ends is taken back by a row of that day, so a past day's report stays.
  claim_answer: {
    columns: {
      claim_id: ref("retail_claim"),
      at: instant,
      status: choice(["approved", "rejected"]),
      auth_no: text,
      patient_share: scaled("kurus"),
      institution_share: scaled("kurus"),
      note: text,
      reverses_id: optionalRef("retail_claim_answer"),
    },
    index: [["claim_id"], ["at"], ["reverses_id"]],
  },
  // From which day a medicine is, or is no longer, a controlled one: the register reads each of its
  // days by the last row written that holds for it.
  controlled_mark: {
    columns: {
      product_id: ref("product_product"),
      valid_from: day,
      is_controlled: flag(),
    },
    index: [["product_id"]],
  },
});

/** The declarations of the tables by their short name, for the store. */
const RETAIL_TABLE = { ...LATER.table, ...SCHEMA.table };

/** A table of the engine by its name without the prefix. */
type RetailTableName = keyof typeof RETAIL_TABLE;

const RETAIL_SCHEMA_V1_SQL = SCHEMA.sql;
/** The day a mark holds from when it was on the card from the beginning. */
const ALWAYS = "1900-01-01";
/** What a file of version 1 has, on the days it knows: the sale's, else the last change's. */
const KEPT_BEFORE_SQL = `INSERT INTO retail_claim_answer (id, version, created_at, updated_at, claim_id, at, status,
    auth_no, patient_share, institution_share, note)
  SELECT c.id, 1, c.updated_at, c.updated_at, c.id,
    COALESCE((SELECT t.completed_at FROM pos_cart t WHERE t.id = c.cart_id), c.updated_at),
    CASE c.status WHEN 'rejected' THEN 'rejected' ELSE 'approved' END, c.auth_no, c.patient_share,
    c.institution_share, CASE c.status WHEN 'cancelled' THEN '' ELSE c.note END
  FROM retail_claim c WHERE c.deleted_at IS NULL
    AND (c.status IN ('approved', 'rejected') OR (c.status = 'cancelled' AND c.auth_no <> ''));
INSERT INTO retail_claim_answer (id, version, created_at, updated_at, claim_id, at, status, auth_no,
    patient_share, institution_share, note, reverses_id)
  SELECT substr(c.id, 1, 14) || '8' || substr(c.id, 16), 1, c.updated_at, c.updated_at, c.id, c.updated_at,
    'approved', c.auth_no, c.patient_share, c.institution_share, c.note, c.id
  FROM retail_claim c WHERE c.deleted_at IS NULL AND c.status = 'cancelled' AND c.auth_no <> '';
INSERT INTO retail_controlled_mark (id, version, created_at, updated_at, product_id, valid_from, is_controlled)
  SELECT f.product_id, 1, MIN(f.created_at), MIN(f.created_at), f.product_id, '${ALWAYS}', 1
  FROM product_flag f WHERE f.flag = 'controlled' AND f.deleted_at IS NULL GROUP BY f.product_id;`;
/** A schema opens with the settings table, which the first step has made. */
const RETAIL_SCHEMA_V2_SQL = `${LATER.sql.slice(defineSchema(ENGINE.prefix, {}).sql.length)}
-- What the search of the prescriptions reads: without it, every one of them whole.
CREATE INDEX retail_claim_search_idx ON retail_claim (patient_contact_id, search) WHERE deleted_at IS NULL;
${KEPT_BEFORE_SQL}`;
/**
 * What "Sil" and an import taken back ask, once a row: which papers name this person, product or
 * employee. Without these every paper of the shop is read for each of them.
 */
const RETAIL_SCHEMA_V3_SQL = (
  [
    ["receiving_scan", "variant_id"],
    ["count_entry", "variant_id"],
    ["return_list_line", "variant_id"],
    ["shortage_note", "variant_id"],
    ["return_list", "supplier_contact_id"],
    ["cooler_reading", "staff_id"],
  ] satisfies readonly (readonly [RetailTableName, string])[]
)
  .map(
    ([table, column]) =>
      `CREATE INDEX retail_${table}_named_idx ON retail_${table} (${column}) WHERE deleted_at IS NULL;`
  )
  .join("\n");
const SETTING_TABLE = RETAIL_TABLE.setting;
/** The declarations of the tables, for the undo stack, the sample and the backup. */
const RETAIL_TABLES = Object.freeze([
  ...SCHEMA.tables,
  ...LATER.tables.filter(({ name }) => name !== SETTING_TABLE.name),
]);

export type { RetailTableName };
export {
  ALWAYS,
  ENGINE,
  RETAIL_SCHEMA_V1_SQL,
  RETAIL_SCHEMA_V2_SQL,
  RETAIL_SCHEMA_V3_SQL,
  RETAIL_TABLE,
  RETAIL_TABLES,
  SETTING_TABLE,
};
