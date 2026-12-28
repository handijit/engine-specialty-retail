import type { WriteEvent } from "@handijitcom/data/sqlite";

import { refuse } from "./kit";

/** The tables of a day's end; a row of them that is closed never changes again. */
const DAY_TABLES: ReadonlySet<string> = new Set([
  "treasury_session",
  "retail_day_end",
]);

/** The connections of the files whose last day is being opened again just now. */
const reopening = new WeakSet<object>();

/** Lets `run` open a closed day again: the one way past the lock. */
const throughDayLock = <Result>(
  connection: object,
  run: () => Result
): Result => {
  reopening.add(connection);
  try {
    return run();
  } finally {
    reopening.delete(connection);
  }
};

/**
 * The closed day's lock: a day stays as it was counted, whoever writes (an operation, an undo,
 * an import). Its money and its sales need none of their own: a till's movement is a ledger row
 * and a completed sale never changes.
 */
const dayLock =
  ({ connection }: { readonly connection: object }) =>
  ({ previous, table }: WriteEvent): void => {
    if (
      DAY_TABLES.has(table.name) &&
      previous?.status === "closed" &&
      !reopening.has(connection)
    )
      refuse(
        "PERIOD_LOCKED",
        "Bu günün kasası kapandı. Değiştirmek için Gün sonları listesinden günü yeniden açın."
      );
  };

export { dayLock, throughDayLock };
