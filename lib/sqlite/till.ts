import { paymentType } from "@handijitcom/engine-specialty-retail";
import type { Account } from "@handijitcom/domain-treasury";

import { refuse } from "./kit";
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
  /** The tills that are counted at the day's end: lira's, and each other one in use. */
  readonly tills: () => readonly Account[];
  /** The accounts of what a card company is still to pay out. */
  readonly claims: () => readonly Account[];
  /** The running day of the lira till, or null when none is open. */
  readonly session: () => string | null;
};

const createTill = ({ treasury }: Pick<RetailWorld, "treasury">): Till => {
  const cash = (currency: string): Account => {
    const name = TILL_NAMES[currency];
    if (
      name !== undefined &&
      !treasury
        .listAccounts({ kind: "cash" })
        .some((account) => account.currency === currency)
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
      return type?.kind === "cash"
        ? cash(type.currency ?? currency)
        : refuse("INVALID", "Bu ödeme türünün kasası yok.", {
            field: "method",
          });
    },
    tills: () => {
      const lira = cash("TRY");
      return [
        lira,
        ...treasury
          .listAccounts({ kind: "cash" })
          .filter(({ id, ownerType }) => id !== lira.id && ownerType === null),
      ];
    },
    // What an institution owes leaves with its month's invoice, not with a payout.
    claims: () =>
      treasury
        .listAccounts({ kind: "pos" })
        .filter(({ ownerId }) => ownerId !== CLAIMS.institution?.id),
    session: () => {
      const [lira] = treasury
        .listAccounts({ kind: "cash" })
        .filter(
          ({ currency, ownerType }) => currency === "TRY" && ownerType === null
        );
      return lira === undefined
        ? null
        : (treasury.currentSession(lira.id)?.id ?? null);
    },
  };
};

export type { Till };
export { createTill };
