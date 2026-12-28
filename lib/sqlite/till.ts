import { paymentType } from "@handijitcom/engine-specialty-retail";
import type { Account } from "@handijitcom/domain-treasury";
import type { DayTill } from "@handijitcom/domain-treasury/sqlite";

import type { RetailWorld } from "./world";

const CLAIM = "retail.claim_account";

/**
 * What a third party owes the shop is an account of its own, kept apart from the cards' by an
 * owner that is the kind of claim: the same two ids in every file.
 */
const CLAIMS: Readonly<
  Record<string, { readonly id: string; readonly name: string }>
> = {
  meal_card: {
    id: "019b4a00-0000-7000-8000-000000000001",
    name: "Yemek kartı alacağı",
  },
  institution: {
    id: "019b4a00-0000-7000-8000-000000000002",
    name: "Kurum alacağı",
  },
};

const TILL_NAMES: Readonly<Record<string, string>> = {
  USD: "Dolar kasası",
  EUR: "Euro kasası",
  "HAS-G": "Has altın kasası",
};

/** Where money of each kind is kept. */
type Till = {
  /** The account of a way to pay; opened when the shop first needs it, a till with its day. */
  readonly accountOf: (method: string, currency?: string) => Account;
  /** The tills that are counted at the day's end, each with its day open: lira's, and each other one in use. */
  readonly tills: () => readonly DayTill[];
  /** The accounts of what a card company is still to pay out. */
  readonly claims: () => readonly Account[];
  /** The running day of the lira till, which the first sale opened; null when it was closed. */
  readonly session: () => string | null;
  /**
   * The ids a day's sales may carry: its own, and that of the day begun after it was counted and
   * given up when it was opened again.
   */
  readonly sessionIds: (session: string) => readonly string[];
};

const createTill = ({
  read,
  treasury,
}: Pick<RetailWorld, "read" | "treasury">): Till => {
  const cash = (currency: string): Account => {
    const name = TILL_NAMES[currency];
    if (
      name !== undefined &&
      treasury.defaultAccount({ method: "cash", currency }) === null
    )
      treasury.createAccount({ kind: "cash", name, currency });
    return treasury.accountFor({ method: "cash", currency });
  };
  const claim = (method: string): Account => {
    const { id, name } = CLAIMS[method] as { id: string; name: string };
    return (
      treasury.listAccounts({ ownerType: CLAIM, ownerId: id })[0] ??
      treasury.createAccount({
        kind: "pos",
        name,
        ownerType: CLAIM,
        ownerId: id,
      })
    );
  };
  return {
    accountOf: (method, currency = "TRY") => {
      const type = paymentType(method);
      if (type?.kind === "claim")
        return method in CLAIMS
          ? claim(method)
          : treasury.accountFor({ method: "card" });
      if (type?.kind === "bank")
        return treasury.accountFor({ method: "wire_transfer" });
      return cash(type?.currency ?? currency);
    },
    tills: () => treasury.dayTills(),
    // What an institution owes leaves with its month's invoice, not with a payout.
    claims: () =>
      treasury
        .listAccounts({ kind: "pos" })
        .filter(({ ownerId }) => ownerId !== CLAIMS.institution?.id),
    session: () => {
      const lira = treasury.defaultAccount({ method: "cash" }) as Account;
      return treasury.currentSession(lira.id)?.id ?? null;
    },
    sessionIds: (session) => [
      session,
      ...read
        .all<{ id: string }>(
          `SELECT g.id FROM treasury_session s JOIN treasury_session g
              ON g.account_id = s.account_id AND g.id <> s.id AND g.deleted_at IS NOT NULL
                AND g.opened_at >= s.opened_at AND (s.closed_at IS NULL OR g.opened_at < s.closed_at)
            WHERE s.id = ?`,
          session
        )
        .map(({ id }) => id),
    ],
  };
};

export type { Till };
export { createTill };
