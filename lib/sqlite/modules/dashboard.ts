import {
  REPORT_GROUPS,
  REPORTS,
  SETTING,
} from "@handijitcom/engine-specialty-retail";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import { IN } from "../kit";
import { lotQuantity } from "../world";
import type { RetailWorld } from "../world";

const DAY = 86_400_000;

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
}: RetailWorld): OperationTable => {
  registerReportFunctions(db.raw);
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
  /** The batches in stock that expire by a day; those past it are a part of them. */
  const expiring = (until: string): number =>
    count(
      `SELECT COUNT(*) AS n FROM stock_lot t WHERE t.deleted_at IS NULL AND t.expires_on <= ?
        AND ${lotQuantity("t.id")} > 0`,
      until
    );

  return operationTable(operations, "dashboard", {
    ...reports.operations,
    "dashboard.today": operation({
      input: IN.noInput,
      run: () => {
        const today = clock.today();
        const days = settings.read(SETTING.expiryDays) as number;
        const until = new Date(Date.parse(today) + days * DAY)
          .toISOString()
          .slice(0, 10);
        const yesterday = new Date(Date.parse(today) - DAY)
          .toISOString()
          .slice(0, 10);
        return {
          products: count(
            "SELECT COUNT(*) AS n FROM product_product WHERE deleted_at IS NULL"
          ),
          critical: count(
            `SELECT COUNT(*) AS n FROM stock_item_policy y JOIN product_variant v ON v.id = y.variant_id
              JOIN product_product p ON p.id = v.product_id
              LEFT JOIN stock_summary s ON s.variant_id = v.id AND s.warehouse_id = y.warehouse_id
              WHERE y.warehouse_id = ? AND y.min_qty IS NOT NULL AND y.deleted_at IS NULL
                AND p.deleted_at IS NULL AND COALESCE(s.quantity, 0) < y.min_qty`,
            shop()
          ),
          labels: count(
            "SELECT COUNT(*) AS n FROM retail_label_queue WHERE printed_at IS NULL AND deleted_at IS NULL"
          ),
          expiring: expiring(until),
          expired: expiring(yesterday),
          expiryDays: days,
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
