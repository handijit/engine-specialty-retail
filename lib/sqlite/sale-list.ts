import { paymentType } from "@handijitcom/engine-specialty-retail";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  columnReader,
  withColumns,
  workText,
} from "@handijitcom/engine-kit/sqlite";
import type { ListColumns } from "@handijitcom/engine-kit/sqlite";
import { SALE_SOURCE } from "./sources";
import type { RetailWorld } from "./world";

/** A finished cart's debt on the ledger, as a column of the open one. */
const debtSql = (column: string): string => `(SELECT ${column}
  FROM party_movement m JOIN party_open_item o ON o.movement_id = m.id
  LEFT JOIN party_item_due u ON u.movement_id = m.id AND u.deleted_at IS NULL
  WHERE m.source_type = '${SALE_SOURCE}' AND m.source_id = t.id AND m.side = 'debit')`;
const OPEN_DEBT = `COALESCE(${debtSql("o.open_amount")}, 0)`;

/** What a sale held, how it was paid, what was paid of it and whose phone rings. */
const SALE_MORE = `SELECT t.id AS id, c.phone_e164 AS phone,
    (SELECT json_group_array(named.name) FROM (SELECT name FROM pos_cart_line
      WHERE cart_id = t.id AND deleted_at IS NULL ORDER BY seq) named) AS names,
    (SELECT json_group_array(DISTINCT p.method) FROM pos_payment p
      WHERE p.cart_id = t.id AND p.reverses_id IS NULL AND p.deleted_at IS NULL) AS methods,
    CASE WHEN t.kind = 'sale' AND t.status = 'completed' THEN MAX(0, t.total - ${OPEN_DEBT}
      - COALESCE((SELECT SUM(b.total) FROM pos_cart_line l
        JOIN pos_cart_line b ON b.return_of_line_id = l.id
        JOIN pos_cart r ON r.id = b.cart_id AND r.status = 'completed'
        WHERE l.cart_id = t.id), 0)) END AS paid
  FROM json_each(?1) j CROSS JOIN pos_cart t ON t.id = j.value
  LEFT JOIN party_contact c ON c.id = t.customer_id`;
const saleColumns = ({ data }: Pick<RetailWorld, "data">): ListColumns => ({
  columns: ["contents", "phone", "methods", "paid"],
  read: columnReader(data, SALE_MORE, ({ methods, names }) => ({
    contents: workText(names as string),
    methods: (JSON.parse(methods as string) as string[])
      .map((method) => paymentType(method)?.label ?? method)
      .join(", "),
  })),
});

/** What a customer had last or a supplier brought last, what it came to and its day. */
const CONTACT_MORE = `WITH last AS (
    SELECT c.id AS id,
      (SELECT t.id FROM pos_cart t WHERE t.customer_id = c.id AND t.kind = 'sale'
        AND t.status = 'completed' AND t.deleted_at IS NULL ORDER BY t.completed_at DESC LIMIT 1) AS sale,
      (SELECT d.id FROM party_account a
        JOIN commercialdocument_document d ON d.account_id = a.id
        WHERE a.contact_id = c.id AND d.type = 'purchase_invoice' AND d.finalized_at IS NOT NULL
          AND d.deleted_at IS NULL ORDER BY d.date DESC, d.created_at DESC LIMIT 1) AS purchase
    FROM json_each(?1) j CROSS JOIN party_contact c ON c.id = j.value
  )
  SELECT last.id AS id, COALESCE(t.business_day, d.date) AS last_on,
    COALESCE(t.total, d.payable_amount) AS last_total,
    (SELECT json_group_array(named.name) FROM (SELECT name FROM pos_cart_line
      WHERE cart_id = t.id AND deleted_at IS NULL ORDER BY seq) named) AS sold,
    (SELECT json_group_array(n.description) FROM commercialdocument_line n
      WHERE n.document_id = d.id AND n.deleted_at IS NULL) AS bought
  FROM last LEFT JOIN pos_cart t ON t.id = last.sale
  LEFT JOIN commercialdocument_document d ON d.id = last.purchase AND t.id IS NULL`;
const contactColumns = ({ data }: Pick<RetailWorld, "data">): ListColumns => ({
  columns: ["last_on", "last_total", "last_work"],
  read: columnReader(data, CONTACT_MORE, ({ bought, sold }) => ({
    last_work:
      workText(sold as string | null) || workText(bought as string | null),
  })),
});

/** What a document holds, and the phone of whom it is with. */
const DOCUMENT_MORE = `SELECT d.id AS id, c.phone_e164 AS phone,
    (SELECT json_group_array(n.description) FROM commercialdocument_line n
      WHERE n.document_id = d.id AND n.deleted_at IS NULL) AS names
  FROM json_each(?1) j CROSS JOIN commercialdocument_document d ON d.id = j.value
  LEFT JOIN party_account a ON a.id = d.account_id
  LEFT JOIN party_contact c ON c.id = a.contact_id`;
/** The columns of a list of documents, or of rows that name theirs in `of`. */
const documentColumns = (
  { data }: Pick<RetailWorld, "data">,
  of?: string
): ListColumns => ({
  columns: ["contents", "phone"],
  read: columnReader(data, DOCUMENT_MORE, ({ names }) => ({
    contents: workText(names as string),
  })),
  ...(of === undefined ? {} : { of: (row) => row[of] }),
});

/** A page an operation reads by itself, with the same columns as the record's own list. */
const toldPage = (
  page: { readonly rows: readonly object[]; readonly total: number },
  columns: ListColumns
): { rows: readonly RecordServiceRow[]; total: number } => {
  const read: Pick<RecordService, "get" | "list"> = {
    list: () => page as ReturnType<RecordService["list"]>,
    get: () => null,
  };
  return withColumns(read, columns).list({
    search: "",
    filters: {},
    sort: { field: "id", direction: "asc" },
    offset: 0,
    limit: page.rows.length,
  });
};

export {
  contactColumns,
  debtSql,
  documentColumns,
  OPEN_DEBT,
  saleColumns,
  toldPage,
};
