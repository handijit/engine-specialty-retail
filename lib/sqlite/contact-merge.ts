import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import type { CommercialDocumentService } from "@handijitcom/domain-commercial-document/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { createPosService } from "@handijitcom/domain-pos/sqlite";
import { createPricingService } from "@handijitcom/domain-pricing/sqlite";
import { createPromotionService } from "@handijitcom/domain-promotion/sqlite";
import { createFollowupService } from "@handijitcom/domain-reminder/sqlite";
import { createWorkOrderService } from "@handijitcom/domain-work-order/sqlite";

import { refuse } from "./kit";
import { RETAIL_TABLE } from "./schema";
import type { RetailTableName } from "./schema";
import type { StoredRow } from "./world";

/** Every column of the engine that names a card of domain-party. */
const CONTACT_COLUMNS: readonly (readonly [RetailTableName, string])[] = [
  ["item_debt", "contact_id"],
  ["lot_provenance", "supplier_contact_id"],
  ["return_list", "supplier_contact_id"],
  ["line_usage", "contact_id"],
  ["claim", "institution_contact_id"],
  ["claim", "patient_contact_id"],
  ["patient_report", "patient_contact_id"],
  ["job", "workshop_contact_id"],
];

type PeriodRow = StoredRow & {
  readonly period: string;
  readonly group_code: string;
  readonly status: string;
};

const CHANGEABLE = ["open", "checked"];

/**
 * An institution's periods. The claims name theirs by institution, month and group, so a month
 * both cards have needs one row, checked anew; one that has its invoice cannot be put together.
 */
const movePeriods = (data: DataContext, from: string, to: string): void => {
  const periods = createStore<PeriodRow>(data, RETAIL_TABLE.claim_period);
  const of = (institution: string) =>
    periods.list({
      where: "institution_contact_id = ?",
      params: [institution],
    });
  const kept = of(to);
  for (const row of of(from)) {
    const twin = kept.find(
      ({ group_code, period }) =>
        period === row.period && group_code === row.group_code
    );
    if (twin === undefined) {
      periods.update(row.id, row.version, { institution_contact_id: to });
      continue;
    }
    if (![row, twin].every(({ status }) => CHANGEABLE.includes(status)))
      refuse(
        "WRONG_STATUS",
        `Bu iki kurum birleştirilemez: ${row.period} dönemi sonlandırılmış.`
      );
    periods.remove(row.id, row.version);
    periods.update(twin.id, twin.version, { status: "open" });
  }
};

/** Two cards became one: what the engine keeps about the one that goes moves to the other. */
const moveContact = (data: DataContext, from: string, to: string): void => {
  for (const [table, column] of CONTACT_COLUMNS) {
    const store = createStore<StoredRow>(data, RETAIL_TABLE[table]);
    for (const row of store.list({ where: `${column} = ?`, params: [from] }))
      store.update(row.id, row.version as number, { [column]: to });
  }
  // One term a day: the card that stays keeps its own.
  const terms = createStore<StoredRow>(data, RETAIL_TABLE.supplier_term);
  const kept = new Set(
    terms
      .list({ where: "supplier_contact_id = ?", params: [to] })
      .map((row) => `${row.variant_id as string}|${row.valid_from as string}`)
  );
  for (const row of terms.list({
    where: "supplier_contact_id = ?",
    params: [from],
  })) {
    const version = row.version as number;
    if (kept.has(`${row.variant_id as string}|${row.valid_from as string}`))
      terms.remove(row.id, version);
    else terms.update(row.id, version, { supplier_contact_id: to });
  }
  movePeriods(data, from, to);
};

type SubjectMover = {
  readonly moveSubject: (type: string, from: string, to: string) => unknown;
};

type AccountMover = Pick<CommercialDocumentService, "movePartyAccount">;

/** The shared services a merge moves through. */
type MergeServices = {
  readonly party: PartyStore;
  readonly stock: SubjectMover;
  readonly product: SubjectMover;
  readonly employee: SubjectMover;
  readonly documents: AccountMover;
  readonly treasury: AccountMover;
};

type Merge = (type: string, from: string, to: string) => void;

/**
 * Moves what every table of the file keeps about a card that goes (`ORTAK.md` section 17), each
 * package through its own mover. A package whose module is not opened yet has its tables in the
 * file already, so it is asked too.
 */
const createMerge = (
  data: DataContext,
  { party, stock, product, employee, documents, treasury }: MergeServices
): Merge => {
  const subjects: readonly SubjectMover[] = [
    stock,
    product,
    createAttachmentStore(data),
    employee,
    createPosService(data),
    createPricingService(data),
    createPromotionService(data),
    createWorkOrderService(data, {
      // The repairs module gives the flow; a merge starts none.
      workflow: refuse.bind(null, "WRONG_STATUS", "Tamir akışı açık değil."),
      party,
    }),
    createFollowupService({ context: data, triggers: [] }),
  ];
  const accounts = [documents, treasury];
  return (type, from, to) => {
    for (const { moveSubject } of subjects) moveSubject(type, from, to);
    if (type === "party.contact") moveContact(data, from, to);
    else
      for (const { movePartyAccount } of accounts)
        movePartyAccount(from as never, to as never);
  };
};

export { createMerge };
