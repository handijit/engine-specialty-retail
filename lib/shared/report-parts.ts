import { reportColumn, reportFilter } from "@handijitcom/report";
import type { ReportColumn, ReportFilter } from "@handijitcom/report";

const TRY = { currency: "TRY" } as const;

const PRODUCT_COLUMNS: readonly ReportColumn[] = [
  reportColumn.code("code", "Kod"),
  reportColumn.text("name", "Ürün", { sort: "name_sort", width: 34 }),
];
const GROUP_COLUMN = reportColumn.text("group_name", "Grup", {
  sort: "group_sort",
  width: 20,
});
const PRODUCT_FILTER: ReportFilter = {
  ...reportFilter.account({
    label: "Ürün",
    column: "product_search",
  }),
  key: "product",
};
const quantity = (
  key: string,
  label: string,
  options: Partial<ReportColumn> = {}
): ReportColumn => ({
  key,
  label,
  kind: "quantity",
  unit: { field: "unit" },
  sort: true,
  ...options,
});
/** The product of a row, as every report names it, over `p`, `g` and `u`. */
const PRODUCT_SQL = `p.code AS code, p.name AS name, p.name_sort AS name_sort, p.search AS product_search,
  u.symbol AS unit, COALESCE(g.name, '–') AS group_name, COALESCE(g.name_sort, '') AS group_sort`;
const PRODUCT_JOIN = `JOIN product_product p ON p.id = v.product_id JOIN product_unit u ON u.id = p.base_unit_id
  LEFT JOIN product_group g ON g.id = p.group_id`;
/** A phone as the screens write it (0532 900 00 00); a foreign number stays as it is. */
const phoneSql = (value: string): string =>
  `CASE WHEN ${value} LIKE '+90%' AND length(${value}) = 13 THEN '0' || substr(${value}, 4, 3)
    || ' ' || substr(${value}, 7, 3) || ' ' || substr(${value}, 10, 2)
    || ' ' || substr(${value}, 12, 2) ELSE COALESCE(${value}, '') END`;
/** Qty4 x Price4 as Kurus. */
const worth = (amount: string, price: string): string =>
  `CAST(ROUND(CAST(${amount} AS REAL) * ${price} / 1000000) AS INTEGER)`;

/** The purchase papers, by the rule of `CART_DAYS_SQL`. */
const PAPER_DAYS_SQL = `(SELECT p.*, t.turn, CASE t.turn WHEN 1 THEN p.date ELSE p.ended END AS day FROM
  (SELECT d.*, (SELECT MIN(e.date) FROM commercialdocument_event e
      WHERE e.document_id = d.id AND e.kind IN ('cancelled', 'rejected')) AS ended
    FROM commercialdocument_document d WHERE d.status = 'final' AND d.deleted_at IS NULL
      AND d.type IN ('purchase_invoice', 'purchase_return')) p
  JOIN (SELECT 1 AS turn UNION ALL SELECT -1) t ON p.ended > MAX(p.date, report_day(p.created_at))
    OR (p.ended IS NULL AND t.turn = 1))`;

/** By the same rule, a movement of stock (`m`). The plus keeps off the index of the day, a whole day per row. */
const MOVED_SQL = `NOT EXISTS (SELECT 1 FROM stock_movement x
  WHERE +x.date = m.date AND (x.reverses_id = m.id OR x.id = m.reverses_id))`;

/** The shop's day (the dashboard's module defines it). */
const TODAY_SQL = "(SELECT retail_today())";

const VOIDED_LATER =
  "status = 'voided' AND report_day(voided_at) <> business_day";
/**
 * The finished carts, each on its `day` (`turn` 1), so that a past day reads as it was: one voided
 * on a later day is taken back on that one (`turn` -1), one voided the same day never was.
 */
const CART_DAYS_SQL = `(SELECT *, 1 AS turn, business_day AS day, completed_at AS at FROM pos_cart
    WHERE deleted_at IS NULL AND (status = 'completed' OR ${VOIDED_LATER})
  UNION ALL SELECT *, -1, report_day(voided_at), voided_at FROM pos_cart WHERE deleted_at IS NULL AND ${VOIDED_LATER})`;
/** With the carts voided on their own day too (`turn` 0). */
const ALL_CART_DAYS_SQL = `(SELECT * FROM ${CART_DAYS_SQL}
  UNION ALL SELECT *, 0, business_day, completed_at FROM pos_cart
    WHERE deleted_at IS NULL AND status = 'voided' AND report_day(voided_at) = business_day)`;
/** A row's own id, taken back or not. */
const turnId = (id: string): string =>
  `${id} || CASE c.turn WHEN 1 THEN '' ELSE '|void' END`;

const BY_GROUP = {
  key: "group",
  label: "Gruba göre",
  columns: ["group_name"],
} as const;

/** A count's difference as two columns, neither negative. */
const shortOver = (difference: string): string =>
  `NULLIF(MAX(-(${difference}), 0), 0) AS short, NULLIF(MAX(${difference}, 0), 0) AS over`;

export {
  ALL_CART_DAYS_SQL,
  BY_GROUP,
  CART_DAYS_SQL,
  GROUP_COLUMN,
  MOVED_SQL,
  phoneSql,
  PRODUCT_COLUMNS,
  PRODUCT_FILTER,
  PRODUCT_JOIN,
  PRODUCT_SQL,
  quantity,
  PAPER_DAYS_SQL,
  TODAY_SQL,
  TRY,
  turnId,
  worth,
  shortOver,
};
