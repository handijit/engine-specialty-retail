import {
  defineReport,
  labelSql,
  periodDays,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import { openItemsOnSql } from "@handijitcom/domain-party";
import { countedMovementSql } from "@handijitcom/domain-treasury";
import type { ReportColumn, ReportDefinition } from "@handijitcom/report";

import { PAYMENT_TYPES } from "./payments";
import {
  ALL_CART_DAYS_SQL,
  BY_GROUP,
  CART_DAYS_SQL,
  GROUP_COLUMN,
  phoneSql,
  PRODUCT_COLUMNS,
  PRODUCT_FILTER,
  PRODUCT_JOIN,
  PRODUCT_SQL,
  quantity,
  shortOver,
  TRY,
  turnId,
} from "./report-parts";

const PAYMENT_OPTIONS = [
  ...PAYMENT_TYPES.map(({ id, label }) => ({ value: id, label })),
  { value: "exchange", label: "Değişim" },
];
/** A sale adds, a return takes away; what is voided on a later day turns the other way on it. */
const SIGN = "c.turn * CASE c.kind WHEN 'return' THEN -1 ELSE 1 END";
const SOLD = "c.kind IN ('sale', 'return')";
const HOUR = "substr(datetime(c.at, '+3 hours'), 12, 2)";
/** What a line's goods cost, by the stock's own movements; those that took a voided sale back are not its cost. */
const COST = `COALESCE((SELECT SUM(CAST(ROUND(CAST(m.quantity AS REAL) * m.unit_cost / 1000000) AS INTEGER))
  FROM stock_movement m WHERE m.source_type = 'pos.cart' AND m.source_id = l.cart_id AND m.reverses_id IS NULL
    AND m.source_line_id = COALESCE(l.return_of_line_id, l.id)), 0)`;
/** Why; of what is taken back, why it was voided. */
const why = (reason: string): string =>
  `CASE c.turn WHEN 1 THEN ${reason} ELSE 'İptal: ' || c.void_reason END`;
const CASHIER = reportColumn.text("cashier", "Personel", { width: 20 });
const CASHIER_SQL = "COALESCE(NULLIF(c.staff_name, ''), '–') AS cashier";
const BY_CASHIER = {
  key: "cashier",
  label: "Personele göre",
  columns: ["cashier"],
};
const money = (key: string, label: string): ReportColumn =>
  reportColumn.money(key, label, TRY);

/** What was sold, what it was paid with, and what was let go. */
const SALE_REPORTS: readonly ReportDefinition[] = [
  defineReport({
    id: "pos.turnover",
    group: "pos",
    title: "Günlük ve saatlik ciro",
    description: "Her günün ve saatin satışı, iadesi ve kalanı, KDV dahil.",
    keywords: "günlük satış kazanç",
    source: (values) => ({
      sql: `SELECT c.day || '|' || ${HOUR} AS id, c.day AS day, ${HOUR} || ':00' AS hour,
          SUM(c.kind = 'sale' AND c.turn = 1) AS sales, SUM(CASE c.kind WHEN 'sale' THEN c.turn * c.total ELSE 0 END) AS sold,
          SUM(CASE c.kind WHEN 'return' THEN c.turn * c.total ELSE 0 END) AS returned, SUM(${SIGN} * c.total) AS net
        FROM ${CART_DAYS_SQL} c WHERE ${SOLD} AND c.day BETWEEN ? AND ? GROUP BY c.day, hour`,
      params: [...periodDays(values)],
    }),
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.text("hour", "Saat"),
      reportColumn.integer("sales", "Satış sayısı", "sum"),
      money("sold", "Satış"),
      money("returned", "İade"),
      money("net", "Kalan"),
    ],
    filters: [reportFilter.sourcePeriod()],
    groupings: [
      { key: "day", label: "Güne göre", columns: ["day"] },
      { key: "hour", label: "Saate göre", columns: ["hour"] },
    ],
    defaultGrouping: "day",
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "pos.products",
    group: "pos",
    title: "Ürüne göre satış ve brüt kâr",
    description:
      "Satılan ürünler, KDV hariç tutarı, stok maliyeti ve aradaki kâr. Çok satan üstte.",
    keywords: "en çok satan en az satan kâr marj",
    source: (values) => ({
      sql: `SELECT v.id AS id, ${PRODUCT_SQL}, SUM(${SIGN} * l.quantity) AS quantity,
          SUM(${SIGN} * l.total) AS gross, SUM(${SIGN} * (l.total - l.vat)) AS net, SUM(${SIGN} * ${COST}) AS cost,
          SUM(${SIGN} * (l.total - l.vat - ${COST})) AS profit
        FROM ${CART_DAYS_SQL} c JOIN pos_cart_line l ON l.cart_id = c.id AND l.deleted_at IS NULL
        JOIN product_variant v ON v.id = l.item_id ${PRODUCT_JOIN}
        WHERE ${SOLD} AND c.day BETWEEN ? AND ? GROUP BY v.id`,
      params: [...periodDays(values)],
    }),
    rowKey: "id",
    columns: [
      ...PRODUCT_COLUMNS,
      GROUP_COLUMN,
      quantity("quantity", "Miktar"),
      money("gross", "Satış (KDV dahil)"),
      money("net", "Satış (KDV hariç)"),
      money("cost", "Maliyet"),
      money("profit", "Brüt kâr"),
    ],
    filters: [reportFilter.sourcePeriod(), PRODUCT_FILTER],
    groupings: [BY_GROUP],
    sort: { key: "gross", direction: "desc" },
  }),
  defineReport({
    id: "pos.discounts",
    group: "pos",
    title: "İndirimler ve sınır aşımları",
    description:
      "Elle verilen indirimler, değiştirilen fiyatlar ve yazılan gerekçeler.",
    keywords: "gerekçe indirim sınırı kasiyer veresiye limiti",
    source: `SELECT * FROM (
        SELECT ${turnId("l.id")} AS id, c.day AS day, c.receipt_no AS number, ${CASHIER_SQL}, l.name AS what,
          CASE WHEN l.unit_price <> l.list_price AND l.fixed_amount IS NULL THEN 'Fiyat değişti'
            ELSE 'Satır indirimi' END AS kind_name,
          c.turn * (CASE WHEN l.unit_price <> l.list_price AND l.fixed_amount IS NULL
            THEN CAST(ROUND(CAST(l.quantity AS REAL) * (l.list_price - l.unit_price) / 1000000) AS INTEGER) ELSE 0 END
            + l.line_discount) AS amount, ${why("l.reason")} AS reason
        FROM ${CART_DAYS_SQL} c JOIN pos_cart_line l ON l.cart_id = c.id
        WHERE c.kind = 'sale' AND l.deleted_at IS NULL
          AND (l.line_discount > 0 OR (l.unit_price <> l.list_price AND l.fixed_amount IS NULL) OR l.reason <> '')
        UNION ALL SELECT ${turnId("c.id")}, c.day, c.receipt_no, ${CASHIER_SQL}, 'Satışın tamamı', 'Genel indirim',
          c.turn * (SELECT SUM(l.cart_discount) FROM pos_cart_line l WHERE l.cart_id = c.id AND l.deleted_at IS NULL),
          ${why("c.discount_reason")}
        FROM ${CART_DAYS_SQL} c WHERE c.kind = 'sale'
          AND (c.discount_rate > 0 OR c.discount_amount > 0)
        UNION ALL SELECT ${turnId("p.id")}, c.day, c.receipt_no, ${CASHIER_SQL}, 'Ödeme', 'Limit aşımı',
          c.turn * p.amount_base, ${why("p.reason")}
        FROM ${CART_DAYS_SQL} c JOIN pos_payment p ON p.cart_id = c.id
        WHERE p.reason <> '' AND p.reverses_id IS NULL)`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.code("number", "Satış"),
      CASHIER,
      reportColumn.text("kind_name", "Tür"),
      reportColumn.text("what", "Ürün", { width: 28 }),
      money("amount", "Tutar"),
      reportColumn.text("reason", "Gerekçe", { width: 28 }),
    ],
    filters: [reportFilter.period("day", { default: "month" })],
    groupings: [
      BY_CASHIER,
      { key: "kind", label: "Türe göre", columns: ["kind_name"] },
    ],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "treasury.payments",
    group: "treasury",
    title: "Ödeme türü dağılımı",
    description:
      "Satış, iade ve alımlarda her ödeme türüyle giren ve çıkan para, lira karşılığıyla. Sonraki bir gün iptal edilen, iki günde de görünür.",
    keywords: "nakit kart yemek kartı veresiye",
    source: `SELECT p.id AS id, p.business_day AS day, ${labelSql("p.method", PAYMENT_OPTIONS)} AS method,
        CASE WHEN p.direction = 1 THEN p.amount_base ELSE 0 END AS came,
        CASE WHEN p.direction = -1 THEN p.amount_base ELSE 0 END AS went, p.direction * p.amount_base AS net
      FROM pos_payment p JOIN pos_cart c ON c.id = p.cart_id
      LEFT JOIN pos_payment b ON b.id = COALESCE(p.reverses_id, p.reversed_by)
      WHERE c.status IN ('completed', 'voided') AND (b.id IS NULL OR b.business_day <> p.business_day)`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.text("method", "Ödeme türü"),
      money("came", "Giren"),
      money("went", "Çıkan"),
      money("net", "Kalan"),
    ],
    filters: [reportFilter.period("day", { default: "month" })],
    groupings: [
      { key: "method", label: "Ödeme türüne göre", columns: ["method"] },
      { key: "day", label: "Güne göre", columns: ["day"] },
    ],
    defaultGrouping: "method",
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "treasury.cashiers",
    group: "treasury",
    title: "Personele göre satış",
    description: "Her çalışanın satışı, iadesi, iptali ve verdiği indirim.",
    keywords: "personel iptal iade",
    source: (values) => ({
      sql: `SELECT ${CASHIER_SQL}, SUM(c.kind = 'sale' AND c.turn = 1) AS sales,
          SUM(CASE c.kind WHEN 'sale' THEN c.turn * c.total ELSE 0 END) AS sold,
          SUM(CASE c.kind WHEN 'return' THEN c.turn * c.total ELSE 0 END) AS returned,
          SUM(c.turn < 1) AS voided,
          SUM(CASE WHEN c.kind = 'sale' THEN c.turn * (SELECT COALESCE(SUM(l.line_discount
            + l.cart_discount), 0) FROM pos_cart_line l WHERE l.cart_id = c.id AND l.deleted_at IS NULL) ELSE 0 END)
            AS discount
        FROM ${ALL_CART_DAYS_SQL} c WHERE c.day BETWEEN ? AND ? GROUP BY cashier`,
      params: [...periodDays(values)],
    }),
    rowKey: "cashier",
    columns: [
      CASHIER,
      reportColumn.integer("sales", "Satış sayısı", "sum"),
      money("sold", "Satış"),
      money("returned", "İade"),
      reportColumn.integer("voided", "İptal", "sum"),
      money("discount", "İndirim"),
    ],
    filters: [reportFilter.sourcePeriod()],
    sort: { key: "sold", direction: "desc" },
  }),
  defineReport({
    id: "treasury.day-ends",
    group: "treasury",
    title: "Gün sonları",
    description: "Kapanan kasaların beklenen ve sayılan parası, farkıyla.",
    keywords: "kasa farkı sayım kapanış",
    source: `SELECT s.id AS id, s.closing_date AS day, a.name AS account, a.currency AS currency,
        s.expected AS expected, s.counted AS counted, ${shortOver("s.difference")}, COALESCE(s.note, '') AS note
      FROM treasury_session s JOIN treasury_account a ON a.id = s.account_id WHERE s.status = 'closed'`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.text("account", "Kasa", { width: 24 }),
      reportColumn.money("expected", "Beklenen", {
        currency: { field: "currency" },
      }),
      reportColumn.money("counted", "Sayılan", {
        currency: { field: "currency" },
      }),
      reportColumn.money("short", "Eksik", { currency: { field: "currency" } }),
      reportColumn.money("over", "Fazla", { currency: { field: "currency" } }),
      reportColumn.text("note", "Not", { width: 28 }),
    ],
    filters: [reportFilter.period("day", { default: "month" })],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "treasury.claims",
    group: "treasury",
    title: "Kart alacağı",
    description:
      "Kredi kartıyla ödenen satışlar gibi sonradan yatan para: yazılan, yatan ve kalan.",
    keywords: "pos bloke banka komisyon",
    source: `SELECT m.id AS id, m.date AS day, a.name AS account, COALESCE(m.description, '') AS note,
        MAX(m.amount, 0) AS came, MAX(-m.amount, 0) AS went, m.amount AS net
      FROM treasury_movement m JOIN treasury_account a ON a.id = m.account_id
      WHERE a.kind = 'pos' AND ${countedMovementSql("m")}`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.text("account", "Alacak", { width: 24 }),
      reportColumn.text("note", "Açıklama", { width: 28 }),
      money("came", "Yazılan"),
      money("went", "Yatan ve düşen"),
      money("net", "Kalan"),
    ],
    filters: [reportFilter.period("day")],
    groupings: [
      { key: "account", label: "Alacağa göre", columns: ["account"] },
    ],
    defaultGrouping: "account",
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "party.debtors",
    group: "party",
    title: "Borçlular ve yaşlandırma",
    description:
      "Kapanmamış her borcun kaç gündür beklediği, para birimi başına toplamıyla.",
    keywords: "veresiye alacak vade geciken",
    source: ({ as_of: day }) => ({
      sql: `SELECT o.movement_id AS id, c.name AS name, c.name_sort AS name_sort, c.search AS account_search,
          ${phoneSql("c.phone")} AS phone, o.date AS day, u.due_on AS due_on, o.currency AS currency,
          CAST(julianday(?1) - julianday(o.date) AS INTEGER) AS days, o.open_amount AS amount,
          CASE WHEN julianday(?1) - julianday(o.date) <= 30 THEN '0–30 gün'
            WHEN julianday(?1) - julianday(o.date) <= 60 THEN '31–60 gün'
            WHEN julianday(?1) - julianday(o.date) <= 90 THEN '61–90 gün' ELSE '90 günden eski' END AS age
        FROM ${openItemsOnSql("?1")} o JOIN party_account a ON a.id = o.account_id JOIN party_contact c ON c.id = a.contact_id
        LEFT JOIN party_item_due u ON u.movement_id = o.movement_id AND u.deleted_at IS NULL
        WHERE o.side = 'debit'`,
      params: [day as string],
    }),
    rowKey: "id",
    columns: [
      reportColumn.text("name", "Kişi", { sort: "name_sort", width: 28 }),
      reportColumn.text("phone", "Telefon"),
      reportColumn.day("day", "Borç günü"),
      reportColumn.day("due_on", "Ödeme günü"),
      reportColumn.integer("days", "Gün", "max"),
      reportColumn.text("age", "Yaş"),
      reportColumn.money("amount", "Kalan borç", {
        currency: { field: "currency" },
      }),
    ],
    filters: [reportFilter.asOf(), reportFilter.account({ label: "Kişi" })],
    groupings: [
      { key: "name", label: "Kişiye göre", columns: ["name"] },
      { key: "age", label: "Yaşa göre", columns: ["age"] },
    ],
    defaultGrouping: "name",
    sort: { key: "days", direction: "desc" },
  }),
  defineReport({
    id: "promotions.results",
    group: "promotions",
    title: "Kampanya sonuçları",
    description:
      "Her kampanyanın geçtiği satış, sattığı tutar ve verdiği indirim.",
    keywords: "kampanya indirim etki",
    source: (values) => ({
      sql: `SELECT json_extract(o.value, '$.ref.id') AS id, json_extract(o.value, '$.label') AS name,
          COUNT(DISTINCT CASE c.turn WHEN 1 THEN c.id END) AS sales, SUM(c.turn * l.total) AS turnover,
          SUM(c.turn * json_extract(s.value, '$.amount')) AS discount
        FROM ${CART_DAYS_SQL} c, json_each(c.offers) o, json_each(o.value, '$.shares') s
        CROSS JOIN pos_cart_line l ON l.id = json_extract(s.value, '$.lineId')
        WHERE c.kind = 'sale' AND c.offers <> '[]' AND c.day BETWEEN ? AND ?
        GROUP BY json_extract(o.value, '$.ref.id')`,
      params: [...periodDays(values)],
    }),
    rowKey: "id",
    columns: [
      reportColumn.text("name", "Kampanya", { width: 32 }),
      reportColumn.integer("sales", "Satış sayısı", "sum"),
      money("turnover", "Satış tutarı"),
      money("discount", "Verilen indirim"),
    ],
    filters: [reportFilter.sourcePeriod()],
    sort: { key: "discount", direction: "desc" },
  }),
];

export { SALE_REPORTS };
