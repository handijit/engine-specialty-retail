import {
  defineReport,
  labelSql,
  periodDays,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import type {
  ReportColumn,
  ReportDefinition,
  ReportFilter,
  ReportGroup,
} from "@handijitcom/report";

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

/** What left without being sold, and what a count found. */
const LOSS_KINDS = Object.freeze([
  { value: "scrap", label: "Zayi" },
  { value: "count_shortage", label: "Sayım eksiği" },
  { value: "count_surplus", label: "Sayım fazlası" },
] as const);

/** The engine's reports (Raporlar): the screen, printout and Excel of each come from it. */
const REPORTS: readonly ReportDefinition[] = Object.freeze([
  defineReport({
    id: "stock.value",
    group: "stock",
    title: "Stok değeri",
    description: "Eldeki her ürünün miktarı, ortalama maliyeti ve değeri.",
    keywords: "envanter maliyet",
    source: `SELECT v.id AS id, ${PRODUCT_SQL}, t.quantity AS quantity, (c.avg_cost + 50) / 100 AS cost, t.value AS value
      FROM stock_item_total t JOIN product_variant v ON v.id = t.variant_id ${PRODUCT_JOIN}
      LEFT JOIN stock_item_cost c ON c.variant_id = v.id
      WHERE t.quantity <> 0 AND p.deleted_at IS NULL`,
    rowKey: "id",
    columns: [
      ...PRODUCT_COLUMNS,
      GROUP_COLUMN,
      quantity("quantity", "Miktar"),
      { key: "cost", label: "Ortalama maliyet", kind: "money", ...TRY },
      reportColumn.money("value", "Değer", TRY),
    ],
    filters: [PRODUCT_FILTER],
    groupings: [BY_GROUP],
    sort: { key: "value", direction: "desc" },
  }),
  defineReport({
    id: "stock.idle",
    group: "stock",
    title: "Hareketsiz ürünler",
    description: "Stokta duran ve seçilen süredir hiç çıkmayan ürünler.",
    keywords: "satılmayan ölü stok",
    source: ({ as_of: day, days }) => ({
      sql: `SELECT * FROM (SELECT v.id AS id, ${PRODUCT_SQL}, t.quantity AS quantity, t.value AS value,
          (SELECT MAX(d.date) FROM stock_daily d WHERE d.variant_id = v.id AND d.issued > 0) AS last_out,
          (SELECT MIN(m.date) FROM stock_movement m WHERE m.variant_id = v.id) AS first_in
        FROM stock_item_total t JOIN product_variant v ON v.id = t.variant_id ${PRODUCT_JOIN}
        WHERE t.quantity > 0 AND p.deleted_at IS NULL)
        WHERE COALESCE(last_out, first_in) <= date(?, '-' || ? || ' days')`,
      params: [day as string, days as number],
    }),
    rowKey: "id",
    columns: [
      ...PRODUCT_COLUMNS,
      GROUP_COLUMN,
      quantity("quantity", "Miktar"),
      reportColumn.money("value", "Değer", TRY),
      reportColumn.day("last_out", "Son satış"),
      reportColumn.day("first_in", "İlk giriş"),
    ],
    filters: [
      reportFilter.asOf(),
      {
        key: "days",
        label: "Kaç gündür",
        type: "number",
        min: 1,
        max: 3_650,
        default: 60,
        required: true,
      },
      PRODUCT_FILTER,
    ],
    groupings: [BY_GROUP],
    sort: { key: "value", direction: "desc" },
  }),
  defineReport({
    id: "stock.losses",
    group: "stock",
    title: "Zayi ve sayım farkı",
    description: "Zayi olan, sayımda eksik ve fazla çıkan ürünler, değeriyle.",
    keywords: "fire kayıp",
    source: `SELECT m.id AS id, m.date AS date, ${PRODUCT_SQL}, ${labelSql("m.kind", LOSS_KINDS)} AS kind_name,
        m.kind AS kind, COALESCE(r.name, '') AS reason, m.direction * m.quantity AS quantity,
        m.direction * ${worth("m.quantity", "m.unit_cost")} AS value
      FROM stock_movement m JOIN product_variant v ON v.id = m.variant_id ${PRODUCT_JOIN}
      LEFT JOIN stock_reason r ON r.id = m.reason_id
      WHERE m.kind IN ('scrap', 'count_shortage', 'count_surplus') AND m.reverses_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM stock_movement x WHERE x.reverses_id = m.id)`,
    rowKey: "id",
    columns: [
      reportColumn.day("date", "Tarih"),
      ...PRODUCT_COLUMNS,
      GROUP_COLUMN,
      reportColumn.text("kind_name", "Tür"),
      reportColumn.text("reason", "Neden"),
      quantity("quantity", "Miktar"),
      reportColumn.money("value", "Değer", TRY),
    ],
    filters: [
      reportFilter.period("date", { default: "month" }),
      reportFilter.choice("kind", "Tür", {
        column: "kind",
        options: LOSS_KINDS,
      }),
      PRODUCT_FILTER,
    ],
    groupings: [
      BY_GROUP,
      { key: "kind", label: "Türe göre", columns: ["kind_name"] },
      { key: "reason", label: "Nedene göre", columns: ["reason"] },
    ],
    sort: { key: "date", direction: "desc" },
  }),
  defineReport({
    id: "purchase.suppliers",
    group: "purchase",
    title: "Tedarikçiye göre alış",
    description: "Her tedarikçiden alınan mal ve iade, KDV'siyle.",
    keywords: "depo alış iade",
    source: (values) => {
      const [from, to] = periodDays(values);
      return {
        sql: `SELECT c.id AS id, c.name AS name, c.name_sort AS name_sort, c.search AS account_search,
            SUM(d.type = 'purchase_invoice') AS documents,
            SUM(CASE WHEN d.type = 'purchase_invoice' THEN d.subtotal ELSE 0 END) AS bought,
            SUM(CASE WHEN d.type = 'purchase_return' THEN d.subtotal ELSE 0 END) AS returned,
            SUM(CASE WHEN d.type = 'purchase_invoice' THEN d.payable_amount ELSE -d.payable_amount END) AS net
          FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
          JOIN party_contact c ON c.id = a.contact_id
          WHERE d.type IN ('purchase_invoice', 'purchase_return') AND ${STANDING_SQL}
            AND d.date BETWEEN ? AND ? GROUP BY c.id`,
        params: [from, to],
      };
    },
    rowKey: "id",
    columns: [
      reportColumn.text("name", "Tedarikçi", { sort: "name_sort", width: 32 }),
      reportColumn.integer("documents", "Fatura", "sum"),
      reportColumn.money("bought", "Alış (KDV hariç)", TRY),
      reportColumn.money("returned", "İade (KDV hariç)", TRY),
      reportColumn.money("net", "Net (KDV dahil)", TRY),
    ],
    filters: [
      reportFilter.sourcePeriod(),
      reportFilter.account({ label: "Tedarikçi" }),
    ],
    sort: { key: "net", direction: "desc" },
  }),
  defineReport({
    id: "purchase.products",
    group: "purchase",
    title: "Ürüne göre alış ve net maliyet",
    description:
      "Gelen ürünler, mal fazlası ve iskonto düşüldükten sonraki birim maliyetiyle.",
    keywords: "mal fazlası iskonto net maliyet",
    source: (values) => {
      const [from, to] = periodDays(values);
      return {
        sql: `SELECT m.variant_id || '|' || c.id AS id, ${PRODUCT_SQL}, c.name AS supplier, c.name_sort AS supplier_sort,
            c.search AS account_search, SUM(m.quantity) AS quantity,
            ${worth("SUM(CAST(m.quantity AS REAL) * m.unit_cost)", "1")} AS value,
            CAST(ROUND(SUM(CAST(m.quantity AS REAL) * m.unit_cost) / SUM(m.quantity) / 100) AS INTEGER) AS cost
          FROM stock_movement m JOIN product_variant v ON v.id = m.variant_id ${PRODUCT_JOIN}
          JOIN commercialdocument_document d ON d.id = m.source_id JOIN party_account a ON a.id = d.account_id
          JOIN party_contact c ON c.id = a.contact_id
          WHERE m.source_type = 'commercialdocument.document' AND d.type = 'purchase_invoice'
            AND ${STANDING_SQL} AND m.direction = 1 AND m.reverses_id IS NULL
            AND m.date BETWEEN ? AND ? GROUP BY m.variant_id, c.id`,
        params: [from, to],
      };
    },
    rowKey: "id",
    columns: [
      ...PRODUCT_COLUMNS,
      reportColumn.text("supplier", "Tedarikçi", {
        sort: "supplier_sort",
        width: 28,
      }),
      quantity("quantity", "Miktar"),
      {
        key: "cost",
        label: "Birim net maliyet",
        kind: "money",
        ...TRY,
        sort: true,
        aggregate: "max",
      },
      reportColumn.money("value", "Tutar (KDV hariç)", TRY),
    ],
    filters: [
      reportFilter.sourcePeriod(),
      PRODUCT_FILTER,
      reportFilter.account({ label: "Tedarikçi" }),
    ],
    sort: { key: "value", direction: "desc" },
  }),
  defineReport({
    id: "expiry.soon",
    group: "expiry",
    title: "Miadı yaklaşanlar",
    description: "Son tarihi seçilen güne kadar dolacak lotlar ve değerleri.",
    keywords: "son kullanma skt",
    source: `SELECT l.id AS id, ${PRODUCT_SQL}, l.lot_no AS lot_no, l.expires_on AS expires_on,
        q.quantity AS quantity, ${worth("q.quantity", "COALESCE(c.avg_cost, 0)")} AS value
      FROM stock_lot l JOIN product_variant v ON v.product_id = l.product_id AND v.deleted_at IS NULL
      ${PRODUCT_JOIN} LEFT JOIN stock_item_cost c ON c.variant_id = v.id
      JOIN (SELECT lot, SUM(quantity) AS quantity FROM (
          SELECT b.lot_key AS lot, b.quantity AS quantity FROM stock_balance b
            JOIN stock_warehouse w ON w.id = b.warehouse_id AND w.kind <> 'virtual' WHERE b.lot_key <> ''
          UNION ALL SELECT n.lot_id, 10000 FROM stock_serial n JOIN stock_serial_state s ON s.serial_id = n.id
            WHERE n.lot_id IS NOT NULL AND s.status = 'in_stock') GROUP BY lot) q ON q.lot = l.id
      WHERE l.deleted_at IS NULL AND l.expires_on IS NOT NULL AND q.quantity > 0`,
    rowKey: "id",
    columns: [
      reportColumn.day("expires_on", "Son tarih"),
      ...PRODUCT_COLUMNS,
      GROUP_COLUMN,
      reportColumn.code("lot_no", "Lot no"),
      quantity("quantity", "Miktar"),
      reportColumn.money("value", "Değer", TRY),
    ],
    filters: [
      reportFilter.period("expires_on", { label: "Son tarih" }),
      PRODUCT_FILTER,
    ],
    groupings: [BY_GROUP],
    sort: { key: "expires_on", direction: "asc" },
  }),
  defineReport({
    id: "replenish.critical",
    group: "replenish",
    title: "Kritik stok",
    description: "Kritik seviyesinin altına inen ürünler ve eksik miktarı.",
    keywords: "azalan biten",
    source: `SELECT v.id AS id, ${PRODUCT_SQL}, COALESCE(s.quantity, 0) AS quantity, y.min_qty AS critical,
        y.min_qty - COALESCE(s.quantity, 0) AS missing
      FROM stock_item_policy y JOIN product_variant v ON v.id = y.variant_id ${PRODUCT_JOIN}
      LEFT JOIN stock_summary s ON s.variant_id = v.id AND s.warehouse_id = y.warehouse_id
      WHERE y.deleted_at IS NULL AND y.min_qty IS NOT NULL AND p.deleted_at IS NULL
        AND p.status = 'active' AND COALESCE(s.quantity, 0) < y.min_qty`,
    rowKey: "id",
    columns: [
      ...PRODUCT_COLUMNS,
      GROUP_COLUMN,
      quantity("quantity", "Eldeki"),
      quantity("critical", "Kritik seviye"),
      quantity("missing", "Eksik"),
    ],
    filters: [PRODUCT_FILTER],
    sort: { key: "name", direction: "asc" },
  }),
]);

/** Raporlar's headings: the modules that have reports, in order. */
const REPORT_GROUPS: readonly ReportGroup[] = Object.freeze([
  { id: "stock", label: "Stok" },
  { id: "purchase", label: "Alış" },
  { id: "expiry", label: "Son kullanma" },
  { id: "replenish", label: "Sipariş" },
]);

export { LOSS_KINDS, REPORT_GROUPS, REPORTS };
