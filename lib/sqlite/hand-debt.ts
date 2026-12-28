import { newId } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Kurus } from "@handijitcom/decimal";
import type { AccountId, OpenDebt } from "@handijitcom/domain-party";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { formatMoney } from "@handijitcom/app-kit";
import { EngineError } from "@handijitcom/engine-kit";

/** A debt written by hand, as its window opens it. */
type HandDebt = {
  readonly id: string;
  readonly amount: number;
  readonly date: string;
  readonly description: string;
};

/** What a person writes of it; without a day it is today's. */
type HandDebtInput = {
  readonly amount: number;
  readonly date?: string | undefined;
  readonly description: string;
};

type HandDebts = {
  readonly get: (id: string) => HandDebt | null;
  readonly write: (accountId: string, input: HandDebtInput) => { id: string };
  /**
   * Corrects one and says what it was, for "Geri al"; one taken back is written again (null: it
   * did not stand).
   */
  readonly change: (
    id: string,
    input: HandDebtInput,
    accepted: readonly string[]
  ) => HandDebt | null;
  readonly reverse: (id: string, accepted: readonly string[]) => HandDebt;
};

/** The word that says yes to moving what was collected of a debt. */
const PAID_DEBT = "collected";

/**
 * "Borç yaz": a debt written on a customer by hand. It is no work, no sale and no money, only what
 * the customer owes. A change is written on today, so a past day's report stays as it was; what was
 * collected of the debt is never lost: it goes to the other debts, or stays as credit.
 */
const createHandDebts = ({
  data,
  ledger,
  source,
  today,
}: {
  readonly data: Pick<DataContext, "db">;
  readonly ledger: PartyStore["ledger"];
  /** The debts' source type: the engine's own, or its older hand-written lines'. */
  readonly source: string;
  readonly today: () => string;
}): HandDebts => {
  const dayOf = (date: string | undefined): string => {
    const now = today();
    if (date === undefined || date <= now) return date ?? now;
    const message = "Tarih bugünden ileri olamaz.";
    throw new EngineError(message, "INVALID", {
      fields: [{ field: "date", message }],
    });
  };
  const missing = (): EngineError =>
    new EngineError("Borç bulunamadı.", "NOT_FOUND");
  const partsOf = (id: string): readonly OpenDebt[] =>
    ledger.sourceDebts({ sourceType: source, sourceId: id });
  /** The debt in one; two cards made one may have left it in parts. */
  const told = (
    id: string,
    parts: readonly OpenDebt[],
    { movement }: OpenDebt
  ): HandDebt => ({
    id,
    amount: parts.reduce((sum, part) => sum + part.movement.amount, 0),
    date: movement.countsFrom ?? movement.date,
    description: movement.description,
  });
  const askOfPaid = (
    parts: readonly OpenDebt[],
    amount: number,
    accepted: readonly string[]
  ): void => {
    const paid = parts.reduce(
      (sum, { movement }) => sum + movement.amount - movement.openAmount,
      0
    );
    if (paid <= amount || accepted.includes(PAID_DEBT)) return;
    const currency = parts[0]?.movement.currency;
    throw new EngineError(
      `Bu borcun ${formatMoney(paid as Kurus, currency)} kadarı tahsil edildi. Tahsilat silinmez: ${formatMoney((paid - amount) as Kurus, currency)} öteki borçlarına sayılır, artarsa alacağı olarak kalır. Devam edilsin mi?`,
      "BLOCKED",
      { details: { accept: PAID_DEBT } }
    );
  };
  return {
    get: (id) => {
      const parts = partsOf(id);
      return parts[0] === undefined ? null : told(id, parts, parts[0]);
    },
    write: (accountId, { amount, date, description }) => {
      const id = newId();
      ledger.setSourceDebt({
        accountId: accountId as AccountId,
        sourceType: source,
        sourceId: id,
        amount: amount as Kurus,
        date: dayOf(date),
        description,
      });
      return { id };
    },
    change: (id, { amount, date, description }, accepted) => {
      const parts = partsOf(id);
      const [first] = parts;
      const before = first === undefined ? null : told(id, parts, first);
      const last = data.db
        .prepare(
          `SELECT account_id AS account FROM party_movement
            WHERE source_type = ? AND source_id = ? AND side = 'debit' ORDER BY created_at DESC, id DESC LIMIT 1`
        )
        .get(source, id) as { account: string } | undefined;
      if (last === undefined) throw missing();
      askOfPaid(parts, amount, accepted);
      ledger.setSourceDebt({
        accountId: last.account as AccountId,
        sourceType: source,
        sourceId: id,
        amount: amount as Kurus,
        date: dayOf(date ?? before?.date),
        description,
        reversedOn: today(),
        // Of a foreign account the debt keeps the rate it was written at.
        ...(first === undefined || first.movement.rate === null
          ? {}
          : { rate: first.movement.rate }),
      });
      return before;
    },
    reverse: (id, accepted) => {
      const parts = partsOf(id);
      const [first] = parts;
      if (first === undefined) throw missing();
      askOfPaid(parts, 0, accepted);
      const debt = told(id, parts, first);
      for (const accountId of new Set(
        parts.map(({ movement }) => movement.accountId)
      ))
        ledger.setSourceDebt({
          accountId,
          sourceType: source,
          sourceId: id,
          amount: 0 as Kurus,
          date: debt.date,
          reversedOn: today(),
        });
      return debt;
    },
  };
};

export type { HandDebt, HandDebtInput, HandDebts };
export { createHandDebts };
