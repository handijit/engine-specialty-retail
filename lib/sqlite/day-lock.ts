import type { WriteEvent } from "@handijitcom/data/sqlite";

import { refuse } from "./kit";

/** The tables of a day's end; a row of them that is closed never changes again. */
const DAY_TABLES: ReadonlySet<string> = new Set([
  "treasury_session",
  "retail_day_end",
]);

/**
 * The closed day's lock: a day stays as it was counted, whoever writes (an operation, an undo,
 * an import). Its money and its sales need none of their own: a till's movement is a ledger row
 * and a completed sale never changes.
 */
const dayLock =
  () =>
  ({ previous, table }: WriteEvent): void => {
    if (DAY_TABLES.has(table.name) && previous?.status === "closed")
      refuse(
        "PERIOD_LOCKED",
        "Bu günün kasası kapandı; kapanmış gün değişmez."
      );
  };

export { dayLock };
