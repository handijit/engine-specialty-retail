import { zonedTimeToInstant } from "@handijitcom/date";
import {
  defineReport,
  labelSql,
  periodDays,
  reportColumn,
  reportFilter,
} from "@handijitcom/report";
import type {
  FilterValues,
  ReportColumn,
  ReportDefinition,
  ReportFilter,
} from "@handijitcom/report";

import { CARATS, COIN_GRAMS, coinCarat, finenessOf } from "./gold";
import {
  CART_DAYS_SQL,
  GROUP_COLUMN,
  phoneSql,
  PRODUCT_SQL,
  PRODUCT_JOIN,
  shortOver,
  TODAY_SQL,
  TRY,
  turnId,
} from "./report-parts";
import { CLAIM_KINDS, NOTICE_KINDS } from "./records/claims";
import { JOB_KINDS, JOB_STATUSES } from "./records/repairs";

const money = (key: string, label: string): ReportColumn =>
  reportColumn.money(key, label, TRY);
/** A weight, to the milligram. */
const grams = (key: string, label: string): ReportColumn => ({
  key,
  label,
  kind: "quantity",
  unit: "g",
  sort: true,
  aggregate: "sum",
});
const CARAT_SQL = `COALESCE(json_extract(p.custom_json, '$.carat'), '24')`;
const FINENESS_SQL = `COALESCE(json_extract(p.custom_json, '$.fineness'), CASE ${CARAT_SQL}
  ${CARATS.map(({ fineness, value }) => `WHEN '${value}' THEN ${String(fineness)}`).join(" ")} END)`;
const COIN_SQL = "json_extract(p.custom_json, '$.price_key')";
const COIN_CARAT_SQL = `CASE ${COIN_SQL} WHEN 'coin.gram' THEN '${coinCarat("coin.gram")}' ELSE '${coinCarat(null)}' END`;
const COIN_FINENESS_SQL = `CASE ${COIN_SQL} WHEN 'coin.gram' THEN ${String(finenessOf(coinCarat("coin.gram")))} ELSE ${String(finenessOf(coinCarat(null)))} END`;
const COIN_GRAMS_SQL = `CASE ${COIN_SQL} ${Object.entries(COIN_GRAMS)
  .map(([key, grams]) => `WHEN '${key}' THEN ${String(grams)}`)
  .join(" ")} END`;
/** The fine gold (`Qty4` grams) of so many coins. */
const COIN_FINE_SQL = (quantity: string): string =>
  `CAST(ROUND(CAST(${quantity} AS REAL) * ${COIN_GRAMS_SQL} / 10000 * ${COIN_FINENESS_SQL} / 1000) AS INTEGER)`;
const PATIENT_JOIN = `JOIN party_contact h ON h.id = c.patient_contact_id
  JOIN party_contact i ON i.id = c.institution_contact_id`;
const BY_INSTITUTION = {
  key: "institution",
  label: "Kuruma göre",
  columns: ["institution"],
};

/** The instants a period begins and ends at: the day of every row would take longer to read than the report. */
const periodInstants = (values: FilterValues): string[] => {
  const [from, to] = periodDays(values);
  return [
    new Date(zonedTimeToInstant(from, "00:00")).toISOString(),
    new Date(zonedTimeToInstant(to, "23:59:59") + 1_000).toISOString(),
  ];
};

/** The pieces nobody has come for yet, whatever is being done to them. */
const WAITING = "waiting";
const isOver = (status: string): boolean =>
  status === "delivered" || status === "cancelled";
const WAITING_STATUSES = JOB_STATUSES.filter(({ value }) => !isOver(value))
  .map(({ value }) => `'${value}'`)
  .join(", ");
/** Never every job there ever was: one step of them, and of what is over the last year. */
const JOB_FILTER: ReportFilter = {
  key: "status",
  label: "Durum",
  type: "choice",
  required: true,
  default: WAITING,
  options: [
    { value: WAITING, label: "Teslim bekleyenler" },
    ...JOB_STATUSES.map(({ label, value }) => ({
      value,
      label: isOver(value) ? `${label} (son 1 yıl)` : label,
    })),
  ],
};

/** The jeweller's and the pharmacy's own reports. */
const SECTOR_REPORTS: readonly ReportDefinition[] = [
  defineReport({
    id: "claims.periods",
    group: "claims",
    title: "Dönem reçete icmali",
    description:
      "Kurumların dönem ve gruba göre reçete sayısı, tutarı, kesintisi ve kalan borcu.",
    keywords: "sgk kurum alacak kesinti fatura",
    source: `SELECT d.id AS id, d.period AS period_sort, substr(d.period, 6, 2) || '.' || substr(d.period, 1, 4) AS period, i.name AS institution, i.search AS account_search,
        d.group_code AS grp, COUNT(c.id) AS claims, COALESCE(SUM(c.patient_share + c.institution_share), 0) AS total,
        COALESCE(SUM(c.institution_share), 0) AS billed, COALESCE(SUM(c.exam_fee), 0) AS fees,
        COALESCE((SELECT SUM(k.amount) FROM retail_claim_deduction k WHERE k.period_id = d.id), 0) AS deducted,
        COALESCE((SELECT o.open_amount FROM party_movement m JOIN party_open_item o ON o.movement_id = m.id
          WHERE m.source_type = 'retail.claim_period' AND m.source_id = d.id AND m.side = 'debit'), 0) AS open
      FROM retail_claim_period d JOIN party_contact i ON i.id = d.institution_contact_id
      LEFT JOIN retail_claim c ON c.institution_contact_id = d.institution_contact_id AND c.period = d.period
        AND c.group_code = d.group_code AND c.status = 'approved' AND c.cart_id IS NOT NULL AND c.deleted_at IS NULL
      WHERE d.deleted_at IS NULL GROUP BY d.id`,
    rowKey: "id",
    columns: [
      reportColumn.text("period", "Dönem", { sort: "period_sort" }),
      reportColumn.text("institution", "Kurum", { width: 28 }),
      reportColumn.text("grp", "Grup"),
      reportColumn.integer("claims", "Reçete", "sum"),
      money("total", "Toplam"),
      money("billed", "Kurum payı"),
      money("fees", "Muayene payı"),
      money("deducted", "Kesinti"),
      money("open", "Kalan"),
    ],
    filters: [reportFilter.account({ label: "Kurum" })],
    groupings: [BY_INSTITUTION],
    sort: { key: "period", direction: "desc" },
  }),
  defineReport({
    id: "claims.list",
    group: "claims",
    title: "Kaydedilen ve reddedilen reçeteler",
    description:
      "Takip numarası elle yazılan reçeteler ve kurumun reddettikleri, yazıldıkları gün. Sonraki bir gün iptal edilen, o gün düşülür.",
    keywords: "ret takip no elle",
    source: (values) => ({
      sql: `SELECT a.id AS id, c.no AS number, report_day(a.at) AS day, h.name AS patient, i.name AS institution,
        ${labelSql("c.kind", CLAIM_KINDS)} AS kind_name, a.auth_no AS auth_no, a.status AS status,
        CASE WHEN a.reverses_id IS NOT NULL THEN 'Geri alındı' WHEN a.status = 'rejected' THEN 'Reddedildi'
          ELSE 'Onaylı' END AS status_name, a.note AS note,
        a.turn * a.patient_share AS patient_share, a.turn * a.institution_share AS institution_share
      FROM (SELECT *, CASE WHEN reverses_id IS NULL THEN 1 ELSE -1 END AS turn FROM retail_claim_answer) a
      JOIN retail_claim c ON c.id = a.claim_id ${PATIENT_JOIN}
      WHERE a.at >= ? AND a.at < ? AND a.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM retail_claim_answer x
        WHERE (x.reverses_id = a.id OR x.id = a.reverses_id) AND x.deleted_at IS NULL
          AND report_day(x.at) = report_day(a.at))`,
      params: periodInstants(values),
    }),
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Tarih"),
      reportColumn.code("number", "Reçete"),
      reportColumn.text("patient", "Hasta", { width: 24 }),
      reportColumn.text("institution", "Kurum", { width: 24 }),
      reportColumn.text("kind_name", "Tür"),
      reportColumn.code("auth_no", "Takip no"),
      money("patient_share", "Hasta payı"),
      money("institution_share", "Kurum payı"),
      reportColumn.text("status_name", "Durum"),
      reportColumn.text("note", "Neden", { width: 24 }),
    ],
    filters: [
      reportFilter.sourcePeriod(),
      reportFilter.choice("status", "Durum", {
        column: "status",
        options: [
          { value: "approved", label: "Onaylı" },
          { value: "rejected", label: "Reddedildi" },
        ],
      }),
    ],
    groupings: [BY_INSTITUTION],
    sort: { key: "day", direction: "desc" },
  }),
  // CROSS JOIN keeps the order: from the few controlled medicines to their movements, never through
  // every movement of the shop. What is left is carried along, not added up again on every row.
  defineReport({
    id: "claims.controlled",
    group: "claims",
    title: "Kontrole tabi ilaç defteri",
    description:
      "Kontrole tabi ilaçların her girişi ve çıkışı, hastası, reçetesi ve kalan miktarıyla. İlacın o gün kontrole tabi olduğu satırlar yazılır.",
    keywords: "kırmızı yeşil reçete defter",
    source: `SELECT m.id AS id, m.date AS day, p.name AS name, p.name_sort AS name_sort, p.search AS product_search,
        u.symbol AS unit, COALESCE(n.serial_no, '') AS serial_no,
        CASE WHEN m.direction = 1 THEN m.quantity ELSE 0 END AS came,
        CASE WHEN m.direction = -1 THEN m.quantity ELSE 0 END AS went,
        m.remaining AS remaining,
        COALESCE(h.name, t.customer_name, '') AS patient,
        COALESCE(NULLIF(c.external_ref, ''), c.no, NULLIF(t.note, ''), '') AS prescription,
        COALESCE(NULLIF(c.prescriber, ''), '') AS prescriber
      FROM (SELECT x.id, x.date, x.direction, x.quantity, x.serial_id, x.source_type, x.source_id, v.product_id,
          SUM(x.direction * x.quantity) OVER (PARTITION BY x.variant_id ORDER BY x.id) AS remaining
        FROM (SELECT DISTINCT product_id FROM retail_controlled_mark WHERE is_controlled = 1 AND deleted_at IS NULL) f
        CROSS JOIN product_variant v ON v.product_id = f.product_id CROSS JOIN stock_movement x ON x.variant_id = v.id
        JOIN stock_warehouse k ON k.id = x.warehouse_id AND k.kind <> 'virtual') m
      JOIN product_product p ON p.id = m.product_id AND (SELECT o.is_controlled FROM retail_controlled_mark o
          WHERE o.product_id = p.id AND o.valid_from <= m.date AND o.deleted_at IS NULL
          ORDER BY o.created_at DESC, o.id DESC LIMIT 1) = 1
      JOIN product_unit u ON u.id = p.base_unit_id
      LEFT JOIN stock_serial n ON n.id = m.serial_id
      LEFT JOIN pos_cart t ON m.source_type = 'pos.cart' AND t.id = m.source_id
      LEFT JOIN retail_claim c ON c.cart_id = t.id LEFT JOIN party_contact h ON h.id = c.patient_contact_id`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Tarih"),
      reportColumn.text("name", "İlaç", { sort: "name_sort", width: 28 }),
      reportColumn.code("serial_no", "Kutu no"),
      reportColumn.text("patient", "Hasta", { width: 22 }),
      reportColumn.text("prescription", "Reçete"),
      reportColumn.text("prescriber", "Hekim"),
      {
        key: "came",
        label: "Giren",
        kind: "quantity",
        unit: { field: "unit" },
      },
      {
        key: "went",
        label: "Çıkan",
        kind: "quantity",
        unit: { field: "unit" },
      },
      {
        key: "remaining",
        label: "Kalan",
        kind: "quantity",
        unit: { field: "unit" },
      },
    ],
    filters: [
      reportFilter.period("day", { default: "month" }),
      {
        ...reportFilter.account({ label: "İlaç", column: "product_search" }),
        key: "product",
      },
    ],
    groupings: [{ key: "name", label: "İlaca göre", columns: ["name"] }],
    sort: { key: "day", direction: "asc" },
  }),
  defineReport({
    id: "claims.notices",
    group: "claims",
    title: "Bekleyen İTS bildirimleri",
    description: "İTS'de henüz yapılmamış bildirimler, kutu kutu.",
    keywords: "karekod its bildirim kutu",
    source: `SELECT n.id || '|' || json_extract(b.value, '$.serial') AS id, date(n.created_at, '+3 hours') AS day,
        ${labelSql("n.kind", NOTICE_KINDS)} AS kind_name, json_extract(b.value, '$.name') AS name,
        json_extract(b.value, '$.gtin') AS gtin, json_extract(b.value, '$.serialNo') AS serial_no,
        json_extract(b.value, '$.lotNo') AS lot_no, json_extract(b.value, '$.expiresOn') AS expires_on
      FROM retail_official_notice n, json_each(n.serials_json) b
      WHERE n.status = 'pending' AND n.deleted_at IS NULL`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Tarih"),
      reportColumn.text("kind_name", "Bildirim"),
      reportColumn.text("name", "İlaç", { width: 28 }),
      reportColumn.code("gtin", "Barkod"),
      reportColumn.code("serial_no", "Seri no"),
      reportColumn.code("lot_no", "Lot no"),
      reportColumn.day("expires_on", "Son tarih"),
    ],
    groupings: [
      { key: "kind", label: "Bildirime göre", columns: ["kind_name"] },
    ],
    sort: { key: "day", direction: "asc" },
  }),
  defineReport({
    id: "claims.deposits",
    group: "claims",
    title: "Açık emanet ve borç ilaç",
    description: "Hastaya verilecek ve hastanın reçetesi beklenen ilaçlar.",
    keywords: "emanet borç eksik",
    source: `SELECT d.id AS id, d.opened_on AS day, h.name AS patient, h.search AS account_search,
        ${phoneSql("h.phone")} AS phone, p.name AS name, u.symbol AS unit, d.qty AS quantity, d.note AS note,
        CASE d.kind WHEN 'held_for_customer' THEN 'Emanet' ELSE 'Borç' END AS kind_name
      FROM retail_item_debt d JOIN party_contact h ON h.id = d.contact_id JOIN product_variant v ON v.id = d.variant_id
      JOIN product_product p ON p.id = v.product_id JOIN product_unit u ON u.id = p.base_unit_id
      WHERE d.closed_on IS NULL AND d.deleted_at IS NULL`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Tarih"),
      reportColumn.text("kind_name", "Tür"),
      reportColumn.text("patient", "Hasta", { width: 24 }),
      reportColumn.text("phone", "Telefon"),
      reportColumn.text("name", "İlaç", { width: 28 }),
      {
        key: "quantity",
        label: "Miktar",
        kind: "quantity",
        unit: { field: "unit" },
      },
      reportColumn.text("note", "Not"),
    ],
    filters: [reportFilter.account({ label: "Hasta" })],
    groupings: [{ key: "kind", label: "Türe göre", columns: ["kind_name"] }],
    sort: { key: "day", direction: "asc" },
  }),
  defineReport({
    id: "idcheck.gold-stock",
    group: "idcheck",
    title: "Has stok",
    description:
      "Eldeki takı, sarrafiye ve hurdanın gramı, hası ve günün has fiyatıyla değeri.",
    keywords: "altın ayar milyem gram",
    source: `SELECT id, name, name_sort, group_name, group_sort, carat, pieces, gross, fine,
          CAST(ROUND(CAST(fine AS REAL) * (SELECT COALESCE(g.buy_price, g.sell_price) FROM retail_daily_price g
            WHERE g.kind = 'daily' AND g.price_key = 'gold.24' AND g.priced_on <= ${TODAY_SQL}
              AND g.deleted_at IS NULL ORDER BY g.priced_on DESC LIMIT 1) / 1000000) AS INTEGER) AS value
        FROM (
          SELECT v.id AS id, ${PRODUCT_SQL}, ${CARAT_SQL} || ' ayar' AS carat, COUNT(*) AS pieces,
            SUM(json_extract(r.custom_json, '$.gross')) AS gross, SUM(r.second_qty) AS fine
          FROM retail_unit r JOIN stock_serial_state s ON s.serial_id = r.serial_id AND s.status = 'in_stock'
          JOIN product_variant v ON v.id = r.variant_id ${PRODUCT_JOIN}
          WHERE r.deleted_at IS NULL AND json_extract(p.custom_json, '$.gold') = 'jewel' GROUP BY v.id
          UNION ALL SELECT v.id, ${PRODUCT_SQL}, ${CARAT_SQL} || ' ayar', 0, t.quantity,
            CAST(ROUND(CAST(t.quantity AS REAL) * ${FINENESS_SQL} / 1000) AS INTEGER)
          FROM stock_item_total t JOIN product_variant v ON v.id = t.variant_id ${PRODUCT_JOIN}
          WHERE t.quantity > 0 AND json_extract(p.custom_json, '$.gold') = 'scrap'
          UNION ALL SELECT v.id, ${PRODUCT_SQL}, ${COIN_CARAT_SQL} || ' ayar', t.quantity / 10000,
            t.quantity * ${COIN_GRAMS_SQL} / 10000,
            ${COIN_FINE_SQL("t.quantity")}
          FROM stock_item_total t JOIN product_variant v ON v.id = t.variant_id ${PRODUCT_JOIN}
          WHERE t.quantity > 0 AND json_extract(p.custom_json, '$.gold') = 'coin')`,
    rowKey: "id",
    columns: [
      reportColumn.text("name", "Ürün", { sort: "name_sort", width: 28 }),
      GROUP_COLUMN,
      reportColumn.text("carat", "Ayar"),
      reportColumn.integer("pieces", "Adet", "sum"),
      grams("gross", "Gram"),
      grams("fine", "Has"),
      money("value", "Has değeri"),
    ],
    groupings: [
      { key: "carat", label: "Ayara göre", columns: ["carat"] },
      { key: "group", label: "Gruba göre", columns: ["group_name"] },
    ],
    sort: { key: "fine", direction: "desc" },
  }),
  defineReport({
    id: "idcheck.scrap",
    group: "idcheck",
    title: "Hurda alım",
    description:
      "Tezgâhta alınan ve ödemede verilen altın: gramı, hası ve ödenen değer.",
    keywords: "bozdurma eski altın",
    source: `SELECT * FROM (
        SELECT ${turnId("l.id")} AS id, c.day AS day, c.receipt_no AS number, c.customer_name AS person, l.name AS name,
          u.symbol AS unit, c.turn * l.quantity AS gross,
          c.turn * COALESCE(json_extract(l.price_basis, '$.fine'), ${COIN_FINE_SQL("l.quantity")}) AS fine,
          c.turn * l.total AS value, 'Alım' AS kind_name
        FROM ${CART_DAYS_SQL} c JOIN pos_cart_line l ON l.cart_id = c.id JOIN product_variant v ON v.id = l.item_id
        JOIN product_product p ON p.id = v.product_id JOIN product_unit u ON u.id = p.base_unit_id
        WHERE c.kind = 'purchase' AND l.deleted_at IS NULL
        UNION ALL SELECT ${turnId("g.id")}, c.day, c.receipt_no, c.customer_name, p.name, u.symbol, c.turn * g.gross_qty,
          c.turn * COALESCE(g.fine_qty, ${COIN_FINE_SQL("g.gross_qty")}), c.turn * g.value, 'Ödemede'
        FROM retail_goods_tender g JOIN pos_payment y ON y.id = g.payment_id JOIN ${CART_DAYS_SQL} c ON c.id = y.cart_id
        JOIN product_variant v ON v.id = g.variant_id JOIN product_product p ON p.id = v.product_id
        JOIN product_unit u ON u.id = p.base_unit_id
        WHERE c.kind = 'sale' AND y.direction = 1)`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.code("number", "Fiş"),
      reportColumn.text("person", "Kişi", { width: 24 }),
      reportColumn.text("name", "Ürün", { width: 24 }),
      reportColumn.text("kind_name", "Nasıl"),
      {
        key: "gross",
        label: "Miktar",
        kind: "quantity",
        unit: { field: "unit" },
      },
      grams("fine", "Has"),
      money("value", "Değer"),
    ],
    filters: [reportFilter.period("day", { default: "month" })],
    groupings: [
      { key: "name", label: "Ürüne göre", columns: ["name"] },
      { key: "kind", label: "Nasıl alındığına göre", columns: ["kind_name"] },
    ],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "idcheck.vault",
    group: "idcheck",
    title: "Altın kasası sayımı",
    description:
      "Gün sonunda sayılan sarrafiye ve hurda, beklenenden farkıyla.",
    keywords: "sarrafiye hurda sayım fark",
    source: `SELECT d.id || '|' || json_extract(i.value, '$.product') AS id, d.day AS day,
        json_extract(i.value, '$.name') AS name, json_extract(i.value, '$.unit') AS unit,
        json_extract(i.value, '$.expected') AS expected, json_extract(i.value, '$.counted') AS counted,
        ${shortOver("json_extract(i.value, '$.counted') - json_extract(i.value, '$.expected')")},
        json_extract(i.value, '$.note') AS note
      FROM retail_day_end d, json_each(d.item_counts_json) i WHERE d.status = 'closed' AND d.deleted_at IS NULL`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.text("name", "Ürün", { width: 28 }),
      ...(["expected", "counted", "short", "over"] as const).map(
        (key): ReportColumn => ({
          key,
          label: {
            expected: "Beklenen",
            counted: "Sayılan",
            short: "Eksik",
            over: "Fazla",
          }[key],
          kind: "quantity",
          unit: { field: "unit" },
        })
      ),
      reportColumn.text("note", "Not", { width: 28 }),
    ],
    filters: [reportFilter.period("day", { default: "month" })],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "idcheck.records",
    group: "idcheck",
    title: "Kimlik kaydı alınan işlemler",
    description: "Kimliği yazılan satış ve alımlar.",
    keywords: "masak kimlik tespit",
    source: `SELECT ${turnId("r.id")} AS id, c.day AS day, c.receipt_no AS number,
        CASE c.kind WHEN 'purchase' THEN 'Alım' ELSE 'Satış' END || CASE c.turn WHEN 1 THEN '' ELSE ' iptali' END AS kind_name, r.full_name AS person,
        r.national_id AS national_id, c.turn * c.total AS total,
        CASE WHEN r.attachment_id IS NULL THEN 'Yok' ELSE 'Var' END AS image
      FROM retail_id_record r JOIN ${CART_DAYS_SQL} c ON c.id = r.subject_id
      WHERE r.subject_type = 'pos.cart'`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.code("number", "Fiş"),
      reportColumn.text("kind_name", "İşlem"),
      reportColumn.text("person", "Adı soyadı", { width: 26 }),
      reportColumn.code("national_id", "T.C. kimlik no"),
      money("total", "Tutar"),
      reportColumn.text("image", "Görüntü"),
    ],
    filters: [reportFilter.period("day", { default: "year" })],
    sort: { key: "day", direction: "desc" },
  }),
  defineReport({
    id: "repairs.jobs",
    group: "repairs",
    title: "Tamir ve emanet durumu",
    description:
      "Teslim bekleyen ürünler, aşaması, gram farkı ve alınan ücret. Teslim edilenler ve iptaller durumundan seçilir.",
    keywords: "atölye termin gram farkı teslim",
    source: ({ status }) => ({
      sql: `SELECT j.id AS id, o.code AS number, o.opened_on AS day, substr(o.planned_end, 1, 10) AS due_on,
          h.name AS person, j.piece AS piece, COALESCE(w.name, '') AS workshop,
          CASE t.code ${JOB_KINDS.map(({ code, label }) => `WHEN '${code}' THEN '${label}'`).join(" ")} END AS kind_name,
          ${labelSql("o.status", JOB_STATUSES)} AS status_name,
          (SELECT m.qty FROM retail_job_measure m WHERE m.work_order_id = o.id ORDER BY m.id LIMIT 1) AS intake,
          (SELECT m.qty FROM retail_job_measure m WHERE m.work_order_id = o.id ORDER BY m.id DESC LIMIT 1)
            - (SELECT m.qty FROM retail_job_measure m WHERE m.work_order_id = o.id ORDER BY m.id LIMIT 1) AS difference,
          CASE o.status WHEN 'delivered' THEN COALESCE(j.fee, 0) ELSE 0 END AS fee
        FROM retail_job j JOIN workorder_work_order o ON o.id = j.work_order_id JOIN workorder_type t ON t.id = o.type_id
        JOIN party_account a ON a.id = o.customer_account_id JOIN party_contact h ON h.id = a.contact_id
        LEFT JOIN party_contact w ON w.id = j.workshop_contact_id
        WHERE j.deleted_at IS NULL AND ${
          status === WAITING
            ? `o.status IN (${WAITING_STATUSES})`
            : // What is over is locked: it changed last on the day it ended.
              `o.status = ? AND (o.status IN (${WAITING_STATUSES})
              OR report_day(o.updated_at) > date(${TODAY_SQL}, '-1 year'))`
        }`,
      params: status === WAITING ? [] : [status as string],
    }),
    rowKey: "id",
    columns: [
      reportColumn.code("number", "Fiş no"),
      reportColumn.day("day", "Geliş"),
      reportColumn.day("due_on", "Teslim günü"),
      reportColumn.text("person", "Müşteri", { width: 22 }),
      reportColumn.text("kind_name", "Tür"),
      reportColumn.text("piece", "Ürün", { width: 24 }),
      reportColumn.text("workshop", "Atölye"),
      reportColumn.text("status_name", "Durum"),
      grams("intake", "Kabul"),
      grams("difference", "Fark"),
      money("fee", "Ücret"),
    ],
    filters: [JOB_FILTER],
    groupings: [
      { key: "status", label: "Duruma göre", columns: ["status_name"] },
      { key: "workshop", label: "Atölyeye göre", columns: ["workshop"] },
    ],
    sort: { key: "number", direction: "desc" },
  }),
  defineReport({
    id: "cooler.log",
    group: "cooler",
    title: "Sıcaklık dökümü",
    description: "Dolapların yazılan sıcaklıkları; sınır dışı olanlar notuyla.",
    keywords: "buzdolabı soğuk zincir derece",
    source: `SELECT t.id AS id, t.day AS day, substr(datetime(t.measured_at, '+3 hours'), 12, 5) AS hour,
        t.cooler AS cooler, replace(printf('%.1f', t.value_c10 / 10.0), '.', ',') || ' °C' AS value,
        CASE t.is_out WHEN 1 THEN 'Sınır dışı' ELSE 'Uygun' END AS state, t.is_out AS is_out,
        COALESCE(s.name, '') AS staff, t.note AS note
      FROM retail_cooler_reading t LEFT JOIN employee_staff e ON e.id = t.staff_id
        LEFT JOIN party_contact s ON s.id = e.contact_id`,
    rowKey: "id",
    columns: [
      reportColumn.day("day", "Gün"),
      reportColumn.text("hour", "Saat"),
      reportColumn.text("cooler", "Dolap", { width: 20 }),
      reportColumn.text("value", "Sıcaklık"),
      reportColumn.text("state", "Durum"),
      reportColumn.text("staff", "Ölçen"),
      reportColumn.text("note", "Not", { width: 28 }),
    ],
    filters: [reportFilter.period("day", { default: "month" })],
    groupings: [
      { key: "cooler", label: "Dolaba göre", columns: ["cooler"] },
      { key: "state", label: "Duruma göre", columns: ["state"] },
    ],
    sort: { key: "day", direction: "desc" },
  }),
];

export { SECTOR_REPORTS };
