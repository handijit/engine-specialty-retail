import { instantToZonedTime } from "@handijitcom/date";
import { SALES_INVOICE_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  AccountId,
  AccountSummary,
  CustomerStatement,
  OpenDebt,
  StatementSource,
} from "@handijitcom/domain-party";
import { PARTY_RECORD_TYPES, PARTY_TEXTS } from "@handijitcom/domain-party";
import { customerStatement } from "@handijitcom/domain-party/sqlite";
import { workText } from "@handijitcom/engine-kit/sqlite";

import {
  CHARGE_SOURCE,
  DEDUCTION_SOURCE,
  DOCUMENT_SOURCE,
  EXAM_SOURCE,
  PERIOD_SOURCE,
  SALE_SOURCE,
  SCRAP_SOURCE,
} from "./sources";
import type { RetailWorld } from "./world";

/** The engine's own movements as a statement and a letter name them; the shared ones have theirs. */
const OWN_KINDS: Readonly<Record<string, string>> = {
  exam_fee: "Hastadan alınan muayene payı",
  claim_deduction: "Kurum kesintisi",
  gold_debt: "Has borç",
  labour: "İşçilik borcu",
  wastage: "Fire",
};
const PEOPLE_TEXTS: typeof PARTY_TEXTS = {
  ...PARTY_TEXTS,
  movementKinds: { ...PARTY_TEXTS.movementKinds, ...OWN_KINDS },
  errors: {
    ...PARTY_TEXTS.errors,
    contactHasMovements: "Hesabında hareket olan kişi silinemez.",
  },
};

/** A debt written by hand, by what it was written for. */
const chargeName = (description: string): string =>
  description === "" ? "Borç" : `Borç · ${description}`;

/** A person's account in one currency, as a page and a slip say it. */
type AccountState = AccountSummary & { readonly overdue: number };

type PeriodDays = {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
};

/** The people's accounts (ORTAK section 17) as the engine's modules read them. */
type PeopleAccounts = {
  readonly state: (account: string) => AccountState;
  /** What is owed, the oldest first, each named by its document. */
  readonly openDebts: (
    account: string
  ) => readonly (OpenDebt & { readonly label: string })[];
  /** Every movement and invoice named by its document, with what is owed after each. */
  readonly statement: (
    account: string,
    range?: PeriodDays
  ) => CustomerStatement;
};

const createAccounts = ({
  clock,
  documents,
  party: { ledger },
  read,
}: Pick<
  RetailWorld,
  "clock" | "documents" | "party" | "read"
>): PeopleAccounts => {
  /** A purchase opens the page it came from: the goods received, or the list sent back. */
  const purchase: StatementSource = (documentId) => {
    const row = read.one(
      `SELECT CASE d.type WHEN 'purchase_return' THEN 'Alış iadesi' ELSE 'Alış faturası' END AS type,
          COALESCE(NULLIF(d.external_ref, ''), d.number) AS number,
          (SELECT json_group_array(n.description) FROM (SELECT description FROM commercialdocument_line
            WHERE document_id = d.id AND deleted_at IS NULL ORDER BY position) n) AS names,
          CASE WHEN r.id IS NOT NULL THEN 'receiving' WHEN l.id IS NOT NULL THEN 'return-list' ELSE 'purchase' END
            AS document,
          COALESCE(r.id, l.id, d.id) AS documentId
        FROM commercialdocument_document d LEFT JOIN retail_receiving r ON r.document_id = d.id
        LEFT JOIN retail_return_list l ON l.document_id = d.id WHERE d.id = ?`,
      documentId
    ) as {
      type: string;
      number: string;
      names: string;
      document: string;
      documentId: string;
    };
    const { names, number, type, ...opened } = row;
    return {
      ...opened,
      number,
      label: `${type} ${number}`,
      type,
      description: workText(names),
    };
  };
  /** What was sold: "Süt, Ekmek". */
  const soldIn = (cart: string): string =>
    workText(
      (
        read.one<{ names: string }>(
          `SELECT json_group_array(l.name) AS names FROM (SELECT name FROM pos_cart_line
            WHERE cart_id = ? AND deleted_at IS NULL ORDER BY seq) l`,
          cart
        ) as { names: string }
      ).names
    );
  /** The invoice a sale has now: it is named on the sale's own line. */
  const invoiceOf = (cart: string): string | undefined =>
    read.one<{ number: string }>(
      `SELECT d.number FROM commercialdocument_document d
        WHERE d.origin_type = '${SALE_SOURCE}' AND d.origin_id = ? AND d.finalized_at IS NOT NULL
          AND d.type IN ('${SALES_INVOICE_TYPES.join("', '")}') AND NOT EXISTS (
            SELECT 1 FROM commercialdocument_event e WHERE e.document_id = d.id AND e.kind = 'cancelled')`,
      cart
    )?.number;
  /** Whether a sale is on the account; one paid at the till is not, and its invoice has a line. */
  const isOnAccount = (cart: string, account: string): boolean =>
    read.one(
      `SELECT 1 FROM party_movement WHERE account_id = ? AND source_type = '${SALE_SOURCE}'
        AND source_id = ? LIMIT 1`,
      account,
      cart
    ) !== undefined;
  /** An institution's month under the invoice that stands for it now, the last one issued. */
  const period: StatementSource = (documentId) => {
    const { number } = read.one<{ number: string }>(
      `SELECT d.number FROM retail_claim_period p JOIN commercialdocument_document d ON d.id = p.document_id
        WHERE p.id = ?`,
      documentId
    ) as { number: string };
    return {
      document: "movement",
      documentId,
      number,
      label: `Fatura ${number}`,
      type: "Fatura",
    };
  };
  /**
   * A movement of the engine's own kind; its sources write no other. Only a `movement` is taken
   * back from the statement, what a month wrote (`period`) is not.
   */
  const ownKind =
    (document: "movement" | "period"): StatementSource =>
    (documentId, { kind }) => ({
      document,
      documentId,
      number: "",
      label: OWN_KINDS[kind] as string,
      type: OWN_KINDS[kind] as string,
    });
  const sources = new Map<string, StatementSource>([
    [PARTY_RECORD_TYPES.movement, ownKind("movement")],
    [EXAM_SOURCE, ownKind("period")],
    [DEDUCTION_SOURCE, ownKind("period")],
    [
      SALE_SOURCE,
      (documentId, row) => {
        const invoice = invoiceOf(documentId);
        const type = row.kind === "return" ? "İade" : "Satış";
        const named = invoice === undefined ? [] : [`Fatura ${invoice}`];
        return {
          document: "sale",
          documentId,
          number: row.documentLabel,
          label: [`${type} ${row.documentLabel}`, ...named].join(" · "),
          type,
          description: [soldIn(documentId), ...named]
            .filter((text) => text !== "")
            .join(" · "),
        };
      },
    ],
    [
      CHARGE_SOURCE,
      // It goes by what was written of it, and opens its window from each of its lines, corrected
      // or not; one deleted has nothing left to open.
      (documentId, { id }) => {
        const { description, stands } = read.one<{
          description: string;
          stands: number;
        }>(
          `SELECT o.description, EXISTS (SELECT 1 FROM party_movement s
            WHERE s.source_type = m.source_type AND s.source_id = m.source_id
              AND s.reversed_by IS NULL AND s.reversal_of IS NULL) AS stands
          FROM party_movement m
          JOIN party_movement o ON o.id = COALESCE(m.reversal_of, m.id) WHERE m.id = ?`,
          id
        ) as { description: string; stands: number };
        return {
          document: stands === 1 ? "charge" : "deleted-charge",
          documentId,
          number: "",
          label: chargeName(description),
          type: "Borç",
          description,
        };
      },
    ],
    [PERIOD_SOURCE, period],
    [DOCUMENT_SOURCE, purchase],
    [
      SCRAP_SOURCE,
      (documentId) => ({
        document: "scrap",
        documentId,
        number: "",
        label: "Hurda teslimi",
        type: "Hurda teslimi",
      }),
    ],
  ]);

  const openDebts: PeopleAccounts["openDebts"] = (account) =>
    ledger
      .openDebts({ accountId: account as AccountId, today: clock.today() })
      .map((debt) => ({
        ...debt,
        label:
          debt.movement.sourceType === SALE_SOURCE
            ? `Satış ${debt.movement.reference}`
            : debt.movement.sourceType === CHARGE_SOURCE
              ? chargeName(debt.movement.description)
              : debt.movement.description,
      }));

  return {
    openDebts,
    state: (account) => ({
      ...ledger.accountSummary(account as AccountId, { today: clock.today() }),
      overdue: openDebts(account)
        .filter((debt) => debt.overdue)
        .reduce((sum, { movement }) => sum + movement.openAmount, 0),
    }),
    statement: (account, { from, to } = {}) =>
      customerStatement(
        {
          ledger,
          sources,
          // The invoice of a sale on the account is named on the sale's line; that of a sale paid
          // at the till has its own, though it posts no debt. One cancelled on a
          // later day keeps it, and has another on that day; on its own day it never was. An older
          // one may have been cancelled in the days asked for, so they are not cut from the start.
          documents: (accountId, range) =>
            documents
              .list({
                types: [...SALES_INVOICE_TYPES],
                accountIds: [accountId],
                ...(range.to === undefined ? {} : { to: range.to }),
                limit: Number.MAX_SAFE_INTEGER,
              })
              .rows.flatMap((invoice) => {
                const { cancelledAt, date, finalizedAt, id, origin } = invoice;
                // An institution's month has its invoice on the debt's own line.
                if (finalizedAt === null || origin?.type === PERIOD_SOURCE)
                  return [];
                const number = invoice.number as string;
                const cut = {
                  id: id as string,
                  date,
                  postedAt: finalizedAt,
                  document: "invoice",
                  documentId: id,
                  number,
                  label: `Fatura ${number}`,
                  type: "Fatura",
                };
                if (cancelledAt === null)
                  return isOnAccount(String(origin?.id), accountId)
                    ? []
                    : [cut];
                const cancelledOn = instantToZonedTime(
                  new Date(cancelledAt)
                ).date;
                return cancelledOn <= date
                  ? []
                  : [
                      cut,
                      {
                        ...cut,
                        id: `${id}:cancelled`,
                        date: cancelledOn,
                        postedAt: cancelledAt,
                        label: `Fatura ${number} iptal edildi`,
                        type: "Fatura iptali",
                      },
                    ];
              }),
        },
        account as AccountId,
        {
          ...(from === undefined ? {} : { from }),
          ...(to === undefined ? {} : { to }),
        }
      ),
  };
};

export type { AccountState, PeopleAccounts };
export { createAccounts, PEOPLE_TEXTS };
