import { formatMoney } from "@handijitcom/app-kit";
import { TREASURY_TEXTS } from "@handijitcom/domain-treasury";
import type { Movement } from "@handijitcom/domain-treasury";
import type { TreasuryService } from "@handijitcom/domain-treasury/sqlite";

import { askFirst } from "./kit";

const SHORT = "insufficient_balance";

/**
 * Money handed back to a customer by taking its movements back. The package never asks of what is
 * taken back, for a mistake moved no money; here it leaves the till, so a till that holds less is
 * asked about as of any payment. Refused, nothing of the write stays.
 */
const askOfHandedBack = (
  treasury: Pick<TreasuryService, "getAccount">,
  back: readonly Movement[],
  accepted: readonly string[]
): void => {
  if (accepted.includes(SHORT)) return;
  const left = new Map<Movement["accountId"], number>();
  for (const { accountId, amount } of back)
    left.set(accountId, (left.get(accountId) ?? 0) - amount);
  for (const [id, needed] of left) {
    const { allowNegative, balance, currency, name } = treasury.getAccount(id);
    if (needed <= 0 || balance >= 0 || allowNegative) continue;
    const money = (amount: number): string =>
      formatMoney(amount as never, currency);
    askFirst(accepted, [
      {
        word: SHORT,
        text: TREASURY_TEXTS.errors.INSUFFICIENT_BALANCE.replace("{name}", name)
          .replace("{balance}", money(balance + needed))
          .replace("{needed}", money(needed)),
      },
    ]);
  }
};

export { askOfHandedBack };
