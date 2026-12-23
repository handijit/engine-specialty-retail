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

/** A document that stands: its cancellation is an event of its own, the row stays final. */
const STANDING_SQL = `d.status = 'final' AND d.deleted_at IS NULL AND NOT EXISTS (
  SELECT 1 FROM commercialdocument_event e WHERE e.document_id = d.id AND e.kind IN ('cancelled', 'rejected'))`;

const BY_GROUP = {
  key: "group",
  label: "Gruba göre",
  columns: ["group_name"],
} as const;

/** A count's difference as two columns, what is missing and what is over: neither is negative. */
const shortOver = (difference: string): string =>
  `NULLIF(MAX(-(${difference}), 0), 0) AS short, NULLIF(MAX(${difference}, 0), 0) AS over`;

export {
  BY_GROUP,
  GROUP_COLUMN,
  phoneSql,
  PRODUCT_COLUMNS,
  PRODUCT_FILTER,
  PRODUCT_JOIN,
  PRODUCT_SQL,
  quantity,
  STANDING_SQL,
  TRY,
  worth,
  shortOver,
};
