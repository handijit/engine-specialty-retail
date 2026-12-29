import {
  CART_DAYS_SQL,
  LOTS_IN_STOCK_SQL,
  REPORT_GROUPS,
  REPORTS,
  SETTING,
} from "@handijitcom/engine-specialty-retail";
import type { BarFigureId } from "@handijitcom/engine-specialty-retail";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import { IN } from "../kit";
import type { RetailWorld } from "../world";

const DAY = 86_400_000;
/** A month's institution invoices are called for from this many days before it ends. */
const PERIOD_NOTICE_DAYS = 3;

/** `dashboard`: what waits for someone (Bugün), and Raporlar, each report as a page, a printout and an Excel file. */
const dashboardModule = ({
  clock,
  db,
  operations,
  outputs,
  program,
  read,
  settings,
  shop,
  treasury,
}: RetailWorld): OperationTable => {
  registerReportFunctions(db.raw);
  // `TODAY_SQL`: the shop's day, as the reports of what is there now count to it.
  db.raw.function("retail_today", () => clock.today());
  const reports = createReportOperations({
    db: db.raw,
    definitions: () => REPORTS,
    groups: REPORT_GROUPS,
    isModuleOn: program.isModuleOn,
    today: clock.today,
    now: clock.now,
  });
  outputs.register(reportOutput(reports));

  const count = (sql: string, ...params: (string | number)[]): number =>
    (read.one<{ n: number }>(sql, ...params) as { n: number }).n;
  /** The batches in stock that expire by a day, and those past it already among them. */
  const batches = (until: string, yesterday: string) =>
    read.one(
      `SELECT COUNT(*) AS expiring, COALESCE(SUM(t.expires_on <= ?), 0) AS expired
        FROM ${LOTS_IN_STOCK_SQL} q JOIN stock_lot t ON t.id = q.lot
        WHERE t.deleted_at IS NULL AND t.expires_on <= ?`,
      yesterday,
      until
    ) as { readonly expiring: number; readonly expired: number };

  /** What the contacts chosen (`c`) owe in lira; with "credit", what they are owed. */
  const owing = (whose: string, side: "credit" | "debit" | "both"): number =>
    count(
      `SELECT COALESCE(SUM(b.debit - b.credit), 0) * ${side === "credit" ? "-1" : "1"} AS n
        FROM party_balance b JOIN party_account a ON a.id = b.account_id AND a.deleted_at IS NULL
        JOIN party_contact c ON c.id = a.contact_id AND c.deleted_at IS NULL
        WHERE a.currency = 'TRY' AND ${whose}
          AND ${{ credit: "b.credit > b.debit", debit: "b.debit > b.credit", both: "1" }[side]}`
    );
  /** What the lira accounts of a kind hold. */
  const held = (kind: string): number =>
    treasury
      .listAccounts()
      .filter((account) => account.currency === "TRY" && account.kind === kind)
      .reduce((sum, { balance }) => sum + balance, 0);
  const soldOn = (day: string): number =>
    count(
      `SELECT COALESCE(SUM(c.turn * CASE c.kind WHEN 'return' THEN -c.total ELSE c.total END), 0) AS n
        FROM ${CART_DAYS_SQL} c WHERE c.kind IN ('sale', 'return') AND c.day = ?`,
      day
    );
  const critical = (): number =>
    count(
      `SELECT COUNT(*) AS n FROM stock_item_policy y JOIN product_variant v ON v.id = y.variant_id
        JOIN product_product p ON p.id = v.product_id
        LEFT JOIN stock_summary s ON s.variant_id = v.id AND s.warehouse_id = y.warehouse_id
        WHERE y.warehouse_id = ? AND y.min_qty IS NOT NULL AND y.deleted_at IS NULL
          AND p.deleted_at IS NULL AND COALESCE(s.quantity, 0) < y.min_qty`,
      shop()
    );
  /** The batches in stock past their day or within the days of Kurallar. */
  const expiry = () => {
    const today = Date.parse(clock.today());
    const days = settings.read(SETTING.expiryDays) as number;
    const dayOf = (ahead: number): string =>
      new Date(today + ahead * DAY).toISOString().slice(0, 10);
    return { ...batches(dayOf(days), dayOf(-1)), expiryDays: days };
  };
  /** An institution is a customer's card with a role of its own. */
  const isInstitution =
    "EXISTS (SELECT 1 FROM json_each(c.roles) r WHERE r.value = 'institution')";
  /** Each figure of the bottom bar, read as the list it opens is. */
  const figures: Readonly<Record<BarFigureId, () => number>> = {
    "sold-today": () => soldOn(clock.today()),
    cash: () => held("cash"),
    bank: () => held("bank"),
    receivable: () =>
      owing(`c.kind = 'customer' AND NOT ${isInstitution}`, "debit"),
    institutions: () => owing(isInstitution, "both"),
    payable: () => owing("c.kind = 'supplier'", "credit"),
    critical,
    expiring: () => expiry().expiring,
  };

  /** The day's money and gold sold, the day still open and what the counter waits for. */
  const counter = (today: string) => {
    const { fine, pieces } = read.one(
      `SELECT COALESCE(SUM(c.kind = 'sale' AND c.turn = 1), 0) AS pieces,
          COALESCE(SUM(c.turn * (SELECT SUM(CASE c.kind WHEN 'return' THEN -1 ELSE 1 END
            * COALESCE(json_extract(l.price_basis, '$.fine') * l.quantity / 10000, 0))
            FROM pos_cart_line l WHERE l.cart_id = c.id AND l.deleted_at IS NULL)), 0) AS fine
        FROM ${CART_DAYS_SQL} c WHERE c.kind IN ('sale', 'return') AND c.day = ?`,
      today
    ) as { pieces: number; fine: number };
    return {
      sold: soldOn(today),
      pieces,
      fine,
      /** A till opened on an earlier day and never counted. */
      openDay:
        read.one<{ day: string | null }>(
          `SELECT MIN(opening_date) AS day FROM treasury_session WHERE status = 'open' AND opening_date < ?`,
          today
        )?.day ?? null,
      overdue: count(
        `SELECT COUNT(DISTINCT a.contact_id) AS n FROM party_open_item o
          JOIN party_item_due u ON u.movement_id = o.movement_id AND u.deleted_at IS NULL AND u.due_on < ?
          JOIN party_account a ON a.id = o.account_id WHERE o.side = 'debit'`,
        today
      ),
      /** What of it is in lira. */
      overdueAmount: count(
        `SELECT COALESCE(SUM(o.open_amount), 0) AS n FROM party_open_item o
          JOIN party_item_due u ON u.movement_id = o.movement_id AND u.deleted_at IS NULL AND u.due_on < ?
          JOIN party_account a ON a.id = o.account_id WHERE o.side = 'debit' AND a.currency = 'TRY'`,
        today
      ),
    };
  };
  const goldsmith = (today: string) => ({
    /** Whether the day's gold price is written, and when. */
    goldPrice:
      read.one<{ price: number | null; at: string }>(
        `SELECT sell_price AS price, updated_at AS at FROM retail_daily_price WHERE kind = 'daily'
          AND price_key = 'gold.24' AND priced_on = ? AND deleted_at IS NULL`,
        today
      ) ?? null,
    /** Fine gold the shop owes its wholesalers, in milligrams. */
    goldOwed: count(
      `SELECT COALESCE(SUM(CASE m.side WHEN 'credit' THEN m.amount ELSE -m.amount END), 0) AS n
        FROM party_movement m JOIN party_account a ON a.id = m.account_id
        JOIN party_contact c ON c.id = a.contact_id WHERE a.currency = 'HAS-G' AND c.kind = 'supplier'`
    ),
    readyJobs: count(
      `SELECT COUNT(*) AS n FROM retail_job j JOIN workorder_work_order o ON o.id = j.work_order_id
        WHERE o.status = 'completed' AND j.deleted_at IS NULL`
    ),
    lateJobs: read.all(
      `SELECT j.id AS id, o.code AS number, j.piece AS piece, c.name AS name, substr(o.planned_end, 1, 10) AS day
        FROM retail_job j JOIN workorder_work_order o ON o.id = j.work_order_id
        JOIN party_account a ON a.id = o.customer_account_id JOIN party_contact c ON c.id = a.contact_id
        WHERE o.status IN ('open', 'in_progress') AND substr(o.planned_end, 1, 10) < ? AND j.deleted_at IS NULL
        ORDER BY o.planned_end LIMIT 20`,
      today
    ),
  });
  const pharmacy = (today: string) => {
    const month = today.slice(0, 7);
    const isClosing =
      new Date(Date.parse(today) + PERIOD_NOTICE_DAYS * DAY)
        .toISOString()
        .slice(0, 7) !== month;
    return {
      notices: count(
        "SELECT COUNT(*) AS n FROM retail_official_notice WHERE status = 'pending' AND deleted_at IS NULL"
      ),
      reports: count(
        "SELECT COUNT(*) AS n FROM retail_patient_report WHERE ends_on BETWEEN ? AND ? AND deleted_at IS NULL",
        today,
        new Date(
          Date.parse(today) +
            (settings.read(SETTING.reminderDays) as number) * DAY
        )
          .toISOString()
          .slice(0, 10)
      ),
      drafts: read.all(
        `SELECT t.id AS id, t.no AS number, p.name AS name, t.claim_on AS day, t.status AS status
          FROM retail_claim t JOIN party_contact p ON p.id = t.patient_contact_id
          WHERE t.cart_id IS NULL AND t.status IN ('draft', 'approved') AND t.deleted_at IS NULL
          ORDER BY t.claim_on, t.no LIMIT 20`
      ),
      /** Last month's periods, and in the month's last days this one's. */
      periods: read.all(
        `SELECT d.id AS id, d.period AS period, d.group_code AS grp, i.name AS name FROM retail_claim_period d
          JOIN party_contact i ON i.id = d.institution_contact_id
          WHERE d.status <> 'finalized' AND d.deleted_at IS NULL AND (d.period < ? OR (d.period = ? AND ?))
          ORDER BY d.period, i.name_sort LIMIT 20`,
        month,
        month,
        isClosing ? 1 : 0
      ),
    };
  };
  const NO_COUNTER = {
    sold: 0,
    pieces: 0,
    fine: 0,
    openDay: null,
    overdue: 0,
    overdueAmount: 0,
  };
  const NO_GOLD = { goldPrice: null, goldOwed: 0, readyJobs: 0, lateJobs: [] };
  const NO_PHARMACY = { notices: 0, reports: 0, drafts: [], periods: [] };

  return operationTable(operations, "dashboard", {
    ...reports.operations,
    // The bottom bar: the program's figures by their ids; money in lira.
    "dashboard.bar": operation({
      input: IN.noInput,
      run: () =>
        Object.fromEntries(program.bar.map(({ id }) => [id, figures[id]()])),
    }),
    "dashboard.today": operation({
      input: IN.noInput,
      run: () => {
        const today = clock.today();
        const on = program.isModuleOn;
        return {
          ...(on("pos") ? counter(today) : NO_COUNTER),
          ...(on("repairs") ? goldsmith(today) : NO_GOLD),
          ...(on("claims") ? pharmacy(today) : NO_PHARMACY),
          products: count(
            "SELECT COUNT(*) AS n FROM product_product WHERE deleted_at IS NULL AND kind = 'stock'"
          ),
          critical: critical(),
          labels: count(
            "SELECT COUNT(*) AS n FROM retail_label_queue WHERE printed_at IS NULL AND deleted_at IS NULL"
          ),
          ...expiry(),
          shortages: count(
            "SELECT COUNT(*) AS n FROM retail_shortage_note WHERE status = 'open' AND deleted_at IS NULL"
          ),
          receivings: read.all(
            `SELECT r.id AS id, r.status AS status, d.date AS date, c.name AS supplier,
                COALESCE(d.external_ref, d.number) AS number
              FROM retail_receiving r JOIN commercialdocument_document d ON d.id = r.document_id
              JOIN party_account a ON a.id = d.account_id JOIN party_contact c ON c.id = a.contact_id
              WHERE r.status IN ('scanning', 'checked') AND r.deleted_at IS NULL
              ORDER BY d.date, r.id LIMIT 20`
          ),
          counts: read.all(
            `SELECT id, no, status, created_at AS openedAt FROM retail_count_session
              WHERE status IN ('open', 'reviewing') AND deleted_at IS NULL ORDER BY created_at LIMIT 20`
          ),
          returnLists: read.all(
            `SELECT r.id AS id, r.no AS no, r.status AS status, c.name AS supplier
              FROM retail_return_list r JOIN party_contact c ON c.id = r.supplier_contact_id
              WHERE r.status IN ('draft', 'final') AND r.deleted_at IS NULL ORDER BY r.created_at LIMIT 20`
          ),
        };
      },
    }),
  });
};

export { dashboardModule };
