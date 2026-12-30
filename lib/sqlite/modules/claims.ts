import {
  CLAIM,
  CLAIM_PERIOD,
  NOTICE,
  OUTPUT,
  PATIENT_REPORT,
  omit,
} from "@handijitcom/engine-specialty-retail";
import type { GroupId, ProductId } from "@handijitcom/domain-product";
import type { Kurus, Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import type { AccountId, MovementId } from "@handijitcom/domain-party";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  hasWord,
  inClause,
  operation,
  operationTable,
  rangeClause,
  readPage,
  searchClause,
  searchOver,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { Clause, OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { approvalInput, AS_PAID, completeInput, serialsOf } from "../claims";
import type { ClaimRow, Claims, PeriodRow } from "../claims";
import { reasonOf } from "../exemption";
import { askFirst, IN, NO_REASON, refuse } from "../kit";
import { boxesOf } from "../notices";
import type { NoticeRow } from "../notices";
import {
  DEDUCTION_SOURCE,
  EXAM_SOURCE,
  movementDocuments,
  PERIOD_SOURCE,
} from "../sources";
import { RETAIL_TABLE } from "../schema";
import type { Till } from "../till";
import { usageInput } from "../usages";
import type { Usages } from "../usages";
import { hit } from "../world";
import type { RetailWorld, StoredRow } from "../world";

const ONE = 10_000;
const reason = z.string().trim().min(1, "Nedenini yazın.").max(300);

/** What the pharmacist looks at before a month is closed. */
/** What of an institution's debt is of one VAT rate and reason. */
type RateShare = {
  readonly rate: Pct2;
  readonly code: string | null;
  readonly name: string;
  readonly amount: number;
};
type PeriodIssue = {
  readonly kind: "draft" | "rejected" | "boxes" | "gap" | "notice";
  readonly claim: string | null;
  readonly text: string;
};

const CLAIM_FROM = `retail_claim t LEFT JOIN party_contact p ON p.id = t.patient_contact_id
  LEFT JOIN party_contact i ON i.id = t.institution_contact_id`;
/** The prescriptions every word finds, in their own text or their patient's. */
const found = (search: string): Clause => {
  const { params, sql } = searchOver(
    [
      hasWord("s.search"),
      `s.patient_contact_id IN (SELECT id FROM party_contact WHERE ${hasWord("search")})`,
    ],
    search
  );
  return sql === ""
    ? { sql, params }
    : {
        sql: `t.rowid IN (SELECT s.rowid FROM retail_claim s WHERE s.deleted_at IS NULL AND ${sql})`,
        params,
      };
};
const CLAIM_SELECT = `t.id, t.version, t.created_at, t.updated_at, t.deleted_at, t.no AS number, t.claim_on,
  t.patient_contact_id AS patient, p.name AS patient_name, t.institution_contact_id AS institution,
  i.name AS institution_name, t.kind, NULLIF(t.external_ref, '') AS external_ref,
  NULLIF(t.prescriber, '') AS prescriber, NULLIF(t.facility, '') AS facility,
  NULLIF(t.diagnosis_codes, '') AS diagnosis, NULLIF(t.auth_no, '') AS auth_no,
  NULLIF(t.group_code, '') AS "group", t.seq_no, t.period, t.patient_share, t.price_difference, t.exam_fee,
  t.institution_share, t.status, t.cart_id IS NOT NULL AS is_completed, NULLIF(NULLIF(t.note, ''), '${NO_REASON}') AS note`;

/** A period's claims, over `d`. */
const OF_PERIOD = `c.institution_contact_id = d.institution_contact_id AND c.period = d.period
  AND c.group_code = d.group_code AND c.status = 'approved' AND c.cart_id IS NOT NULL AND c.deleted_at IS NULL`;
const PERIOD_FROM = `retail_claim_period d LEFT JOIN party_contact i ON i.id = d.institution_contact_id`;
const PERIOD_OPEN = `COALESCE((SELECT o.open_amount FROM party_movement m
  JOIN party_open_item o ON o.movement_id = m.id
  WHERE m.source_type = '${PERIOD_SOURCE}' AND m.source_id = d.id AND m.side = 'debit'), 0)`;
const PERIOD_STATUS = `CASE WHEN d.status = 'finalized' AND ${PERIOD_OPEN} = 0 THEN 'paid' ELSE d.status END`;
const PERIOD_SELECT = `d.id, d.version, d.created_at, d.updated_at, d.deleted_at, d.period,
  NULLIF(d.group_code, '') AS "group", d.institution_contact_id AS institution, i.name AS institution_name,
  COALESCE(d.claim_count, (SELECT COUNT(*) FROM retail_claim c WHERE ${OF_PERIOD})) AS claim_count,
  COALESCE(d.total, (SELECT SUM(c.patient_share + c.institution_share) FROM retail_claim c WHERE ${OF_PERIOD}), 0) AS total,
  COALESCE(d.institution_total,
    (SELECT SUM(c.institution_share - c.exam_fee) FROM retail_claim c WHERE ${OF_PERIOD}), 0) AS institution_total,
  ${PERIOD_OPEN} AS open_debt, NULLIF(d.finalize_ref, '') AS finalize_ref, ${PERIOD_STATUS} AS status`;

const periodName = ({ group_code: group, period }: PeriodRow): string =>
  `${period}${group === "" ? "" : ` ${group}`} dönemi`;
/** The month in a sentence: Aralık 2026. */
const monthOf = ({ period }: PeriodRow): string =>
  new Intl.DateTimeFormat("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(Date.parse(`${period}-01T00:00:00.000Z`));

/** `claims`: prescriptions, the institutions' months, the patients' reports and the İTS notices. */
const claimsModule = (
  world: RetailWorld,
  {
    claims,
    till,
    usages,
  }: {
    readonly claims: Claims;
    readonly till: Till;
    readonly usages: Usages;
  }
): OperationTable => {
  const {
    clock,
    data,
    documents,
    headOf,
    invoices,
    operations,
    outputs,
    party: { ledger },
    product,
    read,
    record,
    registry,
    sequences,
    treasury,
  } = world;
  const claimStore = world.store<ClaimRow>("claim");
  const lineStore = world.store("claim_line");
  const periodStore = world.store<PeriodRow>("claim_period");
  const deductions = world.store("claim_deduction");
  const noticeStore = world.store<NoticeRow>("official_notice");
  const sourceNames = movementDocuments(read);

  // --- Reçete -----------------------------------------------------------------------------
  const claimOf = (id: string): StoredRow | null =>
    read.one<StoredRow>(
      `SELECT ${CLAIM_SELECT} FROM ${CLAIM_FROM} WHERE t.id = ? AND t.deleted_at IS NULL`,
      id
    ) ?? null;
  const claimRecord: RecordService = {
    list: ({ filters, limit, offset, search, sort }) =>
      readPage<StoredRow>(data.db, {
        select: CLAIM_SELECT,
        from: CLAIM_FROM,
        where: allOf([
          { sql: "t.deleted_at IS NULL", params: [] },
          found(search),
          inClause("t.status", filters.status),
          inClause("t.kind", filters.kind),
          inClause("t.institution_contact_id", filters.institution),
          inClause("t.patient_contact_id", filters.patient),
        ]),
        orderBy: `${sort.field === "claim_on" ? "t.claim_on" : "t.no"} ${
          sort.direction === "asc" ? "ASC" : "DESC"
        }, t.id`,
        offset,
        limit,
      }),
    get: claimOf,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      if (previous !== null && previous.status !== "draft")
        refuse("WRONG_STATUS", "Yalnız taslak reçete değişir.");
      if ((value("claim_on") as string) > clock.today())
        refuse("INVALID", "Reçete tarihi ileride olamaz.", {
          field: "claim_on",
        });
      const text = (field: string): string => (value(field) ?? "") as string;
      const row = {
        claim_on: value("claim_on"),
        patient_contact_id: value("patient"),
        institution_contact_id: value("institution"),
        kind: value("kind"),
        external_ref: text("external_ref"),
        prescriber: text("prescriber"),
        facility: text("facility"),
        diagnosis_codes: text("diagnosis"),
      };
      return id === null
        ? claimStore.insert({
            no: sequences.next("retail.claim", { prefix: "RC", width: 6 }).text,
            ...row,
          }).id
        : claimStore.update(id, version as number, row).id;
    },
    remove: ({ id, version }, previous) => {
      if (previous.status !== "draft")
        refuse(
          "WRONG_STATUS",
          "Yalnız taslak reçete silinir; ötekini iptal edin."
        );
      claimStore.remove(id, version);
    },
  };
  registry.sources.push({
    module: "claims",
    find: (search, limit) =>
      claimRecord
        .list({
          search,
          filters: {},
          sort: { field: "number", direction: "desc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit(
            "claim",
            row.id,
            `Reçete ${row.number as string}`,
            row.patient_name as string
          )
        ),
  });
  const reportsOf = (patient: string) =>
    read.all<{ id: string; report_no: string; ends_on: string }>(
      `SELECT id, report_no, ends_on FROM retail_patient_report
        WHERE patient_contact_id = ? AND deleted_at IS NULL ORDER BY ends_on DESC`,
      patient
    );
  /** The month's own invoice holds the prescription: it is opened first. */
  const billedProblem = (row: ClaimRow): string | null => {
    if (row.status !== "approved" || row.period === null) return null;
    const [period] = periodStore.list({
      where: "institution_contact_id = ? AND period = ? AND group_code = ?",
      params: [row.institution_contact_id, row.period, row.group_code],
    });
    return period?.status === "finalized"
      ? `Bu reçete ${monthOf(period)} döneminin faturasında. İptal için önce dönemin faturasını iptal edip dönemi yeniden açın.`
      : null;
  };
  const detail = (id: string) => {
    const row = claims.need(id);
    const reports = reportsOf(row.patient_contact_id);
    return {
      claim: claimOf(id),
      /** Whether a medicine on it asks for the doctor and the e-prescription number. */
      needsPrescriber: claims.needsPrescriber(id),
      /** The patient's money a cancellation gives back by hand, and the ways it can. */
      refund: claims.refundOf(id),
      /** Why it is not cancelled any more; null when it can be. */
      cancelProblem: billedProblem(row),
      sale:
        row.cart_id === null
          ? null
          : read.one(
              "SELECT id, receipt_no AS number FROM pos_cart WHERE id = ?",
              row.cart_id
            ),
      reports,
      lines: claims.linesOf(id).map((line) => {
        const head = headOf(line.variant_id);
        const boxes = serialsOf(line).length;
        const report = reports.find(
          ({ report_no }) => report_no === line.report_no
        );
        return {
          id: line.id,
          version: line.version,
          product: head.productId,
          name: head.name,
          unit: head.unit,
          decimals: head.decimals,
          quantity: line.qty,
          boxes,
          price: head.salePrice,
          dosage: line.dosage,
          reportNo: line.report_no,
          isEquivalent: line.equivalent_given === 1,
          retail: line.retail_amount,
          institution: line.institution_amount,
          patient: line.patient_amount,
          usage: usages.of("retail.claim_line", line.id),
          warnings:
            line.report_no === ""
              ? []
              : report === undefined
                ? ["Bu numarada kayıtlı rapor yok."]
                : report.ends_on < row.claim_on
                  ? ["Raporun süresi reçete tarihinden önce bitmiş."]
                  : [],
        };
      }),
    };
  };

  // --- Dönem ------------------------------------------------------------------------------
  const periodOf = (id: string): StoredRow | null =>
    read.one<StoredRow>(
      `SELECT ${PERIOD_SELECT} FROM ${PERIOD_FROM} WHERE d.id = ? AND d.deleted_at IS NULL`,
      id
    ) ?? null;
  const notByHand = (): never =>
    refuse(
      "WRONG_STATUS",
      "Dönem, tamamlanan reçetelerden kendiliğinden açılır."
    );
  const periodRecord: RecordService = {
    list: ({ filters, limit, offset, search, sort }) =>
      readPage<StoredRow>(data.db, {
        select: PERIOD_SELECT,
        from: PERIOD_FROM,
        where: allOf([
          { sql: "d.deleted_at IS NULL", params: [] },
          searchClause("(d.period || ' ' || i.search)", search),
          inClause(PERIOD_STATUS, filters.status),
          inClause("d.institution_contact_id", filters.institution),
        ]),
        orderBy: `d.period ${sort.direction === "asc" ? "ASC" : "DESC"}, i.name_sort, d.group_code, d.id`,
        offset,
        limit,
      }),
    get: periodOf,
    save: notByHand,
    remove: notByHand,
  };
  const needPeriod = (id: string): PeriodRow =>
    periodStore.get(id) ?? refuse("NOT_FOUND", "Dönem bulunamadı.");
  const claimsIn = ({
    group_code,
    institution_contact_id,
    period,
  }: PeriodRow): readonly ClaimRow[] =>
    claimStore.list({
      where: `institution_contact_id = ? AND period = ? AND group_code = ? AND status = 'approved'
        AND cart_id IS NOT NULL`,
      params: [institution_contact_id, period, group_code],
      orderBy: "seq_no, no",
    });
  const issuesOf = (row: PeriodRow): readonly PeriodIssue[] => {
    const inside = claimsIn(row);
    // A draft or a refused one has no group yet: it is of the month it was written in.
    const outside = claimStore.list({
      where: `institution_contact_id = ? AND substr(claim_on, 1, 7) = ?
        AND (status = 'rejected' OR (status IN ('draft', 'approved') AND cart_id IS NULL))`,
      params: [row.institution_contact_id, row.period],
      orderBy: "no",
    });
    const seen = new Set(inside.map(({ seq_no }) => seq_no as number));
    const gaps = Array.from(
      { length: Math.max(0, ...seen) },
      (_, n) => n + 1
    ).filter((n) => !seen.has(n));
    return [
      ...outside.map(({ id, no, status }): PeriodIssue => ({
        kind: status === "rejected" ? "rejected" : "draft",
        claim: id,
        text:
          status === "rejected"
            ? `${no}: kurum reddetti, faturaya girmez.`
            : `${no}: tamamlanmamış, faturaya girmez.`,
      })),
      ...inside.flatMap(({ cart_id, id, no }): PeriodIssue[] => {
        const isBare = claims
          .linesOf(id)
          .some(
            (line) =>
              serialsOf(line).length === 0 &&
              read.one(
                `SELECT 1 FROM product_flag WHERE product_id = ? AND flag = 'medicine' AND deleted_at IS NULL`,
                headOf(line.variant_id).productId
              ) !== undefined
          );
        const isWaiting =
          read.one(
            `SELECT 1 FROM retail_official_notice WHERE source_type = 'pos.cart' AND source_id = ?
              AND status = 'pending' AND deleted_at IS NULL`,
            cart_id
          ) !== undefined;
        return [
          ...(isBare
            ? [
                {
                  kind: "boxes",
                  claim: id,
                  text: `${no}: karekodu okutulmamış ilaç var.`,
                } as const,
              ]
            : []),
          ...(isWaiting
            ? [
                {
                  kind: "notice",
                  claim: id,
                  text: `${no}: İTS satış bildirimi bekliyor.`,
                } as const,
              ]
            : []),
        ];
      }),
      ...gaps.map((n): PeriodIssue => ({
        kind: "gap",
        claim: null,
        text: `${String(n)} sıra numarası boş.`,
      })),
    ];
  };
  /** The institution's shares by VAT rate, as the invoice says them. */
  const sharesByRate = (ids: readonly string[]): readonly RateShare[] => {
    const shares = new Map<string, RateShare>();
    for (const row of read.all<{
      readonly id: ProductId;
      readonly groupId: GroupId | null;
      readonly vatRate: Pct2 | null;
      readonly exemptionCode: string | null;
      readonly name: string;
      readonly amount: number;
    }>(
      `SELECT p.id AS id, p.group_id AS groupId, p.vat_rate AS vatRate,
          p.exemption_code AS exemptionCode, p.name AS name, SUM(l.institution_amount) AS amount
        FROM retail_claim_line l JOIN product_variant v ON v.id = l.variant_id
        JOIN product_product p ON p.id = v.product_id
        WHERE l.claim_id IN (SELECT value FROM json_each(?)) AND l.deleted_at IS NULL
        GROUP BY p.id HAVING SUM(l.institution_amount) > 0
        ORDER BY p.name_sort, p.id`,
      JSON.stringify(ids)
    )) {
      const { exemptionCode: code, rate } = product.vat.resolve(row, "sale");
      const key = `${String(rate)}/${code ?? ""}`;
      const known = shares.get(key);
      shares.set(key, {
        rate,
        code,
        name: known?.name ?? row.name,
        amount: (known?.amount ?? 0) + row.amount,
      });
    }
    return [...shares.values()].sort(
      (one, other) =>
        other.rate - one.rate ||
        (one.code ?? "").localeCompare(other.code ?? "")
    );
  };
  const accountOf = (row: PeriodRow): AccountId =>
    world.accountOf(row.institution_contact_id) as AccountId;

  /** The institution's invoice of a month, its prescriptions' shares a line a VAT rate. */
  const issueInvoice = (
    row: PeriodRow,
    inside: readonly ClaimRow[]
  ): CommercialDocument => {
    const name = periodName(row);
    const draft = documents.createDraft({
      type: "sales_invoice",
      date: clock.today(),
      accountId: accountOf(row),
      origin: { type: PERIOD_SOURCE, id: row.id },
      pricesIncludeVat: true,
      lines: sharesByRate(inside.map(({ id }) => id)).map(
        ({ amount, code, name: product, rate }) => ({
          description: `${name} reçete bedeli (${String(inside.length)} reçete)`,
          quantity: ONE as Qty4,
          unitCode: "C62",
          unitPrice: (amount * 100) as Price4,
          vatRate: rate as Pct2,
          exemptionCode: reasonOf({ code, name: product, rate }),
        })
      ),
    });
    return invoices.issue(draft.id, draft.version);
  };

  const invoiceState = (document: string) => {
    const { cancelledAt, id, number } = documents.get(
      document
    ) as CommercialDocument;
    return { id, number, isCancelled: cancelledAt !== null };
  };
  /** A billed month with what is still owed for it. */
  const needBilled = (id: string) => {
    const row = needPeriod(id);
    const [debt] = ledger.sourceDebts({
      sourceType: PERIOD_SOURCE,
      sourceId: id,
    });
    if (debt === undefined)
      return refuse("WRONG_STATUS", "Bu dönem henüz faturalanmadı.");
    return { row, debit: debt.movement.id, open: debt.movement.openAmount };
  };
  /** Whether money or a deduction closed some of a month's debt. */
  const isPaidIn = (debt: MovementId): boolean =>
    read.one(
      `SELECT 1 FROM party_allocation a JOIN party_movement c ON c.id = a.credit_id
        WHERE a.debit_id = ? AND a.reversal_of IS NULL AND a.reversed_by IS NULL
          AND COALESCE(c.source_type, '') <> '${EXAM_SOURCE}' LIMIT 1`,
      debt
    ) !== undefined;
  const payOff = (
    id: string,
    amount: number,
    posting: {
      readonly kind: string;
      readonly sourceType: string;
      readonly sourceId: string;
      readonly description: string;
    }
  ): void => {
    const { debit, row } = needBilled(id);
    const credit = ledger.post({
      accountId: accountOf(row),
      date: clock.today(),
      side: "credit",
      amount: amount as Kurus,
      ...posting,
    });
    ledger.allocate(debit, credit.id, amount as Kurus);
  };

  // --- Rapor ------------------------------------------------------------------------------
  const reportRecord = omit(
    tableRecord(data, {
      table: RETAIL_TABLE.patient_report,
      joins: "JOIN party_contact p ON p.id = t.patient_contact_id",
      select:
        () => `t.patient_contact_id AS patient, p.name AS patient_name, t.report_no,
      t.starts_on, t.ends_on, NULLIF(t.diagnosis, '') AS diagnosis, NULLIF(t.substances, '') AS substances,
      NULLIF(t.note, '') AS note, CAST(julianday(t.ends_on) - julianday('${clock.today()}') AS INTEGER) AS days_left`,
      search: "(t.search || ' ' || p.search)",
      name: "t.report_no",
      // The reports in force first, the one that ends soonest on top; then the ended ones, the last first.
      sorts: {
        ends_on:
          "CASE WHEN days_left >= 0 THEN days_left ELSE 1000000 - days_left END",
      },
      filters: {
        patient: (value) => inClause("t.patient_contact_id", value),
        ends: (value) => rangeClause("t.ends_on", value),
      },
      write: ({ value }) => {
        const starts = (value("starts_on") ?? null) as string | null;
        if (starts !== null && starts > (value("ends_on") as string))
          refuse("INVALID", "Bitiş, başlangıçtan önce olamaz.", {
            field: "ends_on",
          });
        return {
          patient_contact_id: value("patient"),
          report_no: value("report_no"),
          diagnosis: value("diagnosis") ?? "",
          substances: value("substances") ?? "",
          starts_on: starts,
          ends_on: value("ends_on"),
          note: value("note") ?? "",
        };
      },
    }),
    "restore"
  );

  // --- İTS bildirimi ----------------------------------------------------------------------
  /** The medicines of a notice by name, and who took them or whom they came from. */
  const saidOf = (row: NoticeRow) => ({
    medicines:
      [...new Set(boxesOf(row).map(({ name }) => name))].join(", ") || null,
    person:
      read.one<{ name: string | null }>(
        `SELECT COALESCE(
            (SELECT NULLIF(c.customer_name, '') FROM pos_cart c WHERE c.id = ?1),
            (SELECT h.name FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
              JOIN party_contact h ON h.id = a.contact_id WHERE d.id = ?1)) AS name`,
        row.source_id
      )?.name ?? null,
  });
  const named = (rows: readonly NoticeRow[]): StoredRow[] => {
    const names = sourceNames(
      rows.map((row) => ({
        movementId: row.id as never,
        source: { type: row.source_type, id: row.source_id },
      })) as never
    );
    return rows.map((row) => {
      const from = names.get(row.id as never);
      return {
        id: row.id,
        version: row.version,
        created_at: row.created_at,
        noticed_at: row.created_at,
        updated_at: row.updated_at,
        deleted_at: row.deleted_at,
        kind: row.kind,
        source: from?.label ?? "Stok hareketi",
        source_view: from?.view ?? null,
        source_id: from?.id ?? null,
        ...saidOf(row),
        box_count: boxesOf(row).length,
        status: row.status,
        done_at: row.done_at,
        note: row.note || null,
      };
    });
  };
  const byMoves = (): never =>
    refuse("WRONG_STATUS", "İTS bildirimleri kutu hareketlerinden doğar.");
  const noticeRecord: RecordService = {
    list: ({ filters, limit, offset, sort }) => {
      const page = readPage<NoticeRow>(data.db, {
        select: "t.*",
        from: "retail_official_notice t",
        where: allOf([
          { sql: "t.deleted_at IS NULL", params: [] },
          inClause("t.status", filters.status),
          inClause("t.kind", filters.kind),
        ]),
        orderBy: `t.created_at ${sort.direction === "asc" ? "ASC" : "DESC"}, t.id`,
        offset,
        limit,
      });
      return { rows: named(page.rows), total: page.total };
    },
    get: (id) => {
      const row = noticeStore.get(id);
      return row === undefined ? null : (named([row])[0] as StoredRow);
    },
    save: byMoves,
    remove: byMoves,
  };

  return {
    ...record(CLAIM as never, claimRecord),
    ...record(CLAIM_PERIOD as never, periodRecord),
    ...record(PATIENT_REPORT as never, reportRecord),
    ...record(NOTICE as never, noticeRecord),
    ...operationTable(operations, "claims", {
      "claims.claim.detail": operation({
        input: z.object({ claim: IN.id }),
        run: ({ claim }) => detail(claim),
      }),
      "claims.claim.addLine": operation({
        input: z.object({
          claim: IN.id,
          text: z.string().trim().min(1).max(500).optional(),
          product: IN.id.optional(),
          quantity: IN.quantity.default(ONE),
        }),
        write: true,
        run: ({ claim, product, quantity, text }) => {
          const line = claims.add(
            claim,
            product === undefined ? { text: text ?? "" } : { product, quantity }
          );
          return { ...detail(claim), line };
        },
      }),
      "claims.claim.updateLine": operation({
        input: z.object({
          line: IN.id,
          version: IN.version,
          quantity: IN.quantity.optional(),
          dosage: z.string().trim().max(120).optional(),
          reportNo: z.string().trim().max(60).optional(),
          isEquivalent: z.boolean().optional(),
          usage: usageInput.optional(),
        }),
        write: true,
        run: ({
          dosage,
          isEquivalent,
          line,
          quantity,
          reportNo,
          usage,
          version,
        }) => {
          const kept = lineStore.get(line) as unknown as
            { claim_id: string; serials_json: string } | undefined;
          if (kept === undefined)
            return refuse("NOT_FOUND", "Satır bulunamadı.");
          const row = claims.need(kept.claim_id);
          if (quantity !== undefined) {
            if (row.status !== "draft")
              refuse("WRONG_STATUS", "Onaylanan reçetenin miktarı değişmez.");
            if (serialsOf(kept).length > 0)
              refuse("INVALID", "Karekodlu ilaçta her kutu okutulur.", {
                field: "quantity",
              });
          }
          lineStore.update(line, version, {
            ...(quantity === undefined ? {} : { qty: quantity }),
            ...(dosage === undefined ? {} : { dosage }),
            ...(reportNo === undefined ? {} : { report_no: reportNo }),
            ...(isEquivalent === undefined
              ? {}
              : { equivalent_given: isEquivalent ? 1 : 0 }),
          });
          if (usage !== undefined)
            usages.save(
              "retail.claim_line",
              line,
              usage,
              row.patient_contact_id
            );
          return detail(row.id);
        },
      }),
      "claims.claim.removeLine": operation({
        input: z.object({ line: IN.id, version: IN.version }),
        undo: "İlaç reçeteden çıkarıldı",
        run: ({ line, version }) => {
          const { claim_id: claim } = lineStore.require(line) as unknown as {
            claim_id: string;
          };
          if (claims.need(claim).status !== "draft")
            refuse("WRONG_STATUS", "Onaylanan reçeteden ilaç çıkmaz.");
          lineStore.remove(line, version);
          return detail(claim);
        },
      }),
      "claims.claim.recordManual": operation({
        input: approvalInput.extend({ claim: IN.id, version: IN.version }),
        undo: "Reçete onayı yazıldı",
        run: ({ claim, version, ...approval }) => {
          claims.approve(claim, version, approval);
          return detail(claim);
        },
      }),
      "claims.claim.reject": operation({
        input: z.object({ claim: IN.id, version: IN.version, reason }),
        undo: "Reçete reddedildi",
        run: ({ claim, reason: why, version }) => {
          claims.reject(claim, version, why);
          return detail(claim);
        },
      }),
      "claims.claim.complete": operation({
        input: completeInput,
        write: true,
        run: claims.complete,
      }),
      "claims.claim.cancel": operation({
        input: z.object({
          claim: IN.id,
          version: IN.version,
          reason: IN.why,
          /** How the patient's money went back, one of the `refund.ways` of the detail. */
          refund: z.enum([AS_PAID, "cash", "transfer"]).default(AS_PAID),
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, claim, reason: why, refund, version }) => {
          world.answering(accept, () => {
            claims.cancel(claim, version, { reason: why, refund });
          });
          return detail(claim);
        },
      }),
      "claims.claim.reopen": operation({
        input: z.object({ claim: IN.id, version: IN.version }),
        undo: "Reçete taslağa döndü",
        run: ({ claim, version }) => {
          claims.reopen(claim, version);
          return detail(claim);
        },
      }),

      "claims.period.detail": operation({
        input: z.object({ period: IN.id }),
        run: ({ period }) => {
          const row = needPeriod(period);
          return {
            period: periodOf(period),
            issues: row.status === "finalized" ? [] : issuesOf(row),
            claims: claimsIn(row).map(({ id }) => claimOf(id)),
            deductions: read.all(
              `SELECT d.id, d.amount, d.reason, d.created_at AS at, c.no AS claim,
                  NOT EXISTS (SELECT 1 FROM party_movement m WHERE m.source_type = '${DEDUCTION_SOURCE}'
                    AND m.source_id = d.id AND m.reversal_of IS NULL AND m.reversed_by IS NULL) AS isUndone
                FROM retail_claim_deduction d
                LEFT JOIN retail_claim c ON c.id = d.claim_id WHERE d.period_id = ? ORDER BY d.created_at`,
              period
            ),
            invoice:
              row.document_id === null ? null : invoiceState(row.document_id),
          };
        },
      }),
      "claims.period.check": operation({
        input: z.object({ period: IN.id, version: IN.version }),
        undo: "Dönem kontrol edildi",
        run: ({ period, version }) => {
          const row = needPeriod(period);
          if (row.status === "finalized")
            refuse("WRONG_STATUS", "Bu dönem sonlandırılmış.");
          const issues = issuesOf(row);
          const bad = new Set(issues.map(({ claim }) => claim));
          for (const claim of claimsIn(row))
            claimStore.update(claim.id, claim.version, {
              check_status: bad.has(claim.id) ? "issue" : "ok",
            });
          periodStore.update(period, version, { status: "checked" });
          return { issues };
        },
      }),
      "claims.period.finalize": operation({
        input: z.object({
          period: IN.id,
          version: IN.version,
          reference: z
            .string()
            .trim()
            .min(1, "MEDULA'nın verdiği sonlandırma numarasını yazın.")
            .max(40),
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, period, reference, version }) => {
          const row = needPeriod(period);
          if (row.status !== "checked")
            refuse(
              "WRONG_STATUS",
              row.status === "finalized"
                ? "Bu dönem sonlandırılmış."
                : "Önce kontrol listesini çalıştırın."
            );
          const inside = claimsIn(row);
          if (inside.length === 0)
            refuse("WRONG_STATUS", "Bu dönemde tamamlanan reçete yok.");
          askFirst(accept, [
            row.period >= clock.today().slice(0, 7)
              ? {
                  word: "month_not_over",
                  text: `${monthOf(row)} bitmedi. Bu aya sonradan yazılan reçete faturaya girmez. Yine de sonlandırılsın mı?`,
                }
              : null,
          ]);
          const sum = (of: (claim: ClaimRow) => number): number =>
            inside.reduce((all, claim) => all + of(claim), 0);
          const billed = sum(({ institution_share }) => institution_share);
          const fees = sum(({ exam_fee }) => exam_fee);
          const account = accountOf(row);
          const name = periodName(row);
          let document: string | null = null;
          let debt: MovementId | null = null;
          if (billed > 0) {
            const issued = issueInvoice(row, inside);
            document = issued.id;
            // The share waited among the claims; from here on the institution owes it by name.
            treasury.recordMovement({
              accountId: till.accountOf("institution").id,
              kind: "claim_period",
              amount: billed as Kurus,
              date: clock.today(),
              method: "other",
              description: name,
              documentRef: issued.number,
              sourceType: PERIOD_SOURCE,
              sourceId: period,
            });
            debt = ledger.post({
              accountId: account,
              date: clock.today(),
              kind: "invoice",
              side: "debit",
              amount: billed as Kurus,
              sourceType: PERIOD_SOURCE,
              sourceId: period,
              reference: issued.number as string,
              description: name,
            }).id;
          }
          if (fees > 0) {
            // What the patients paid for the visit is the institution's: it comes off its debt.
            const { id: fee } = ledger.post({
              accountId: account,
              date: clock.today(),
              kind: "exam_fee",
              side: "credit",
              amount: fees as Kurus,
              sourceType: EXAM_SOURCE,
              sourceId: period,
              description: `${name} muayene payı`,
            });
            // Its own month first; only what is left of it goes to an older one.
            if (debt !== null)
              ledger.allocate(debt, fee, Math.min(fees, billed) as Kurus);
            ledger.settle(account);
          }
          // Printed after the fees are taken off: the invoice closes with what the summary asks for.
          if (document !== null)
            outputs.render({ output: OUTPUT.invoice, record: document });
          periodStore.update(period, version, {
            status: "finalized",
            finalize_ref: reference,
            document_id: document,
            claim_count: inside.length,
            total: sum(
              ({ institution_share, patient_share }) =>
                institution_share + patient_share
            ),
            // The column holds no debt of ours: a month of visit fees alone is read from its
            // prescriptions, which a billed month keeps as they are.
            institution_total: billed < fees ? null : billed - fees,
          });
          outputs.render({ output: OUTPUT.periodSummary, record: period });
          return { invoice: document };
        },
      }),
      // Checked or billed too early: the month takes prescriptions again, what was owed for it goes.
      "claims.period.reopen": operation({
        input: z.object({ period: IN.id, version: IN.version }),
        write: true,
        run: ({ period, version }) => {
          const row = needPeriod(period);
          if (row.status === "open")
            refuse("WRONG_STATUS", "Bu dönem zaten açık.");
          if (row.status === "finalized") {
            if (
              row.document_id !== null &&
              documents.get(row.document_id)?.cancelledAt === null
            )
              refuse("WRONG_STATUS", "Önce dönemin faturasını iptal edin.");
            const debt = ledger.findBySource(PERIOD_SOURCE, period);
            if (debt !== null && isPaidIn(debt.id))
              refuse(
                "WRONG_STATUS",
                "Bu dönemin ödemesi ya da kesintisi yazılmış. Önce onu geri alın."
              );
            const why = `${periodName(row)} yeniden açıldı`;
            const today = clock.today();
            for (const type of [EXAM_SOURCE, PERIOD_SOURCE]) {
              const posted = ledger.findBySource(type, period);
              if (posted !== null)
                ledger.reverse(posted.id, { date: today, reason: why });
            }
            for (const { id } of treasury.movements({
              sourceType: PERIOD_SOURCE,
              sourceId: period,
              onlyStanding: true,
            }).rows)
              treasury.takeBack(id, { reason: why });
          }
          periodStore.update(period, version, {
            status: "open",
            finalize_ref: "",
            document_id: null,
            claim_count: null,
            total: null,
            institution_total: null,
          });
          return periodOf(period);
        },
      }),
      // Its invoice was cancelled: another is issued for the same month, what is owed stays as it is.
      "claims.period.invoice": operation({
        input: z.object({ period: IN.id, version: IN.version }),
        write: true,
        run: ({ period, version }) => {
          const { row } = needBilled(period);
          const before = documents.get(row.document_id as string);
          if (before?.cancelledAt === null)
            refuse("CONFLICT", "Bu dönemin faturası zaten var.");
          const { id, number } = issueInvoice(row, claimsIn(row));
          periodStore.update(period, version, { document_id: id });
          outputs.render({ output: OUTPUT.invoice, record: id });
          return { id, number };
        },
      }),
      "claims.period.deduction": operation({
        input: z.object({
          period: IN.id,
          claim: IN.id.nullable().default(null),
          amount: z
            .number()
            .int()
            .positive("Tutar sıfırdan büyük olmalı.")
            .max(1e13),
          reason,
        }),
        write: true,
        run: ({ amount, claim, period, reason: why }) => {
          const { open } = needBilled(period);
          if (amount > open)
            refuse(
              "INVALID",
              "Kesinti, kurumun kalan borcundan büyük olamaz.",
              {
                field: "amount",
              }
            );
          const { id } = deductions.insert({
            period_id: period,
            claim_id: claim,
            amount,
            reason: why,
          });
          payOff(period, amount, {
            kind: "claim_deduction",
            sourceType: DEDUCTION_SOURCE,
            sourceId: id,
            description: `Kesinti: ${why}`,
          });
          return periodOf(period);
        },
      }),
      "claims.period.deduction.reverse": operation({
        input: z.object({ deduction: IN.id }),
        write: true,
        run: ({ deduction }) => {
          const { period_id: period } = deductions.require(
            deduction
          ) as unknown as { period_id: string };
          const posted = ledger.findBySource(DEDUCTION_SOURCE, deduction);
          if (posted === null)
            return refuse("WRONG_STATUS", "Bu kesinti geri alınmış.");
          ledger.reverse(posted.id, {
            date: clock.today(),
            reason: "Kesinti geri alındı",
          });
          return periodOf(period);
        },
      }),
      "claims.period.markPaid": operation({
        input: z.object({
          period: IN.id,
          amount: z
            .number()
            .int()
            .positive("Tutar sıfırdan büyük olmalı.")
            .max(1e13),
          date: IN.day,
        }),
        write: true,
        run: ({ amount, date, period }) => {
          const { debit, open, row } = needBilled(period);
          if (date > clock.today())
            refuse("INVALID", "Ödeme günü ileride olamaz.", { field: "date" });
          if (amount > open)
            refuse("INVALID", "Ödeme, kurumun kalan borcundan büyük olamaz.", {
              field: "amount",
            });
          const { cash } = ledger.collect({
            // Bound by the period's own rest above; the account may owe less by another paper.
            accept: ["over_debt"],
            accountId: accountOf(row),
            date,
            amount: amount as Kurus,
            cashAccountId: till.accountOf("transfer").id,
            method: "wire_transfer",
            allocate: [{ movementId: debit, amount: amount as Kurus }],
          });
          outputs.render({ output: OUTPUT.receipt, record: cash.sourceId });
          return periodOf(period);
        },
      }),

      "claims.notice.boxes": operation({
        input: z.object({ notice: IN.id }),
        run: ({ notice }) =>
          boxesOf(
            noticeStore.get(notice) ??
              refuse("NOT_FOUND", "Bildirim bulunamadı.")
          ),
      }),
      // Said to be done by mistake: it waits again.
      "claims.notice.markPending": operation({
        input: z.object({
          notices: z.array(IN.id).min(1, "Bildirimleri seçin.").max(500),
        }),
        undo: "İTS bildirimleri bekliyor yazıldı",
        run: ({ notices }) => {
          let done = 0;
          for (const id of notices) {
            const row = noticeStore.get(id);
            if (row?.status !== "done_manual") continue;
            noticeStore.update(id, row.version, {
              status: "pending",
              done_at: null,
              note: "",
            });
            done += 1;
          }
          return { done };
        },
      }),
      "claims.notice.markDone": operation({
        input: z.object({
          notices: z.array(IN.id).min(1, "Bildirimleri seçin.").max(500),
          note: IN.note,
        }),
        undo: "İTS bildirimleri yapıldı",
        run: ({ note, notices }) => {
          let done = 0;
          for (const id of notices) {
            const row = noticeStore.get(id);
            if (row?.status !== "pending") continue;
            noticeStore.update(id, row.version, {
              status: "done_manual",
              done_at: clock.now(),
              note,
            });
            done += 1;
          }
          return { done };
        },
      }),
    }),
  };
};

export type { PeriodIssue };
export { claimsModule };
