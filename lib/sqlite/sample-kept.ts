import { createStore } from "@handijitcom/data/sqlite";
import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";

import type { RetailWorld, StoredRow } from "./world";

/** A row the sample wrote, and one it did not or no longer takes with it. */
const isSample = (table: string, id: string): string =>
  `EXISTS (SELECT 1 FROM data_sample s WHERE s.table_name = '${table}' AND s.row_id = ${id})`;
const isOwn = (table: string, id: string): string =>
  `NOT ${isSample(table, id)}`;

/** The till days the shop used itself: its money, its sales or its own day's end is in them. */
const USED_DAYS = `SELECT m.session_id FROM treasury_movement m
    WHERE m.session_id IS NOT NULL AND ${isOwn("treasury_movement", "m.id")}
  UNION SELECT c.session_ref FROM pos_cart c
    WHERE c.session_ref IS NOT NULL AND ${isOwn("pos_cart", "c.id")}
  UNION SELECT j.value FROM retail_day_end d, json_each(d.session_ids_json) j
    WHERE ${isOwn("retail_day_end", "d.id")}`;
/** The accounts those days and the shop's own money are of. */
const USED_ACCOUNTS = `SELECT m.account_id FROM treasury_movement m
    WHERE ${isOwn("treasury_movement", "m.id")}
  UNION SELECT t.account_id FROM treasury_session t
    WHERE ${isOwn("treasury_session", "t.id")}`;

/**
 * Takes the sample's mark off the tills the shop has used beside it: its money stays where it was
 * taken, the sample's goes.
 */
const keepUsedTills = ({ data: { db } }: Pick<RetailWorld, "data">): void => {
  const release = (table: string, rows: string): void => {
    db.exec(
      `DELETE FROM data_sample WHERE table_name = '${table}' AND row_id IN (${rows})`
    );
  };
  release("treasury_session", USED_DAYS);
  release("treasury_account", USED_ACCOUNTS);
  release("treasury_balance", USED_ACCOUNTS);
};

/** Counts the tills again once the sample is gone: the running day began without its money. */
const recountTills = ({
  data,
  treasury,
}: Pick<RetailWorld, "data" | "treasury">): void => {
  treasury.rebuildBalances();
  const sessions = createStore<StoredRow & { readonly opening_count: number }>(
    data,
    TREASURY_TABLES.session
  );
  for (const row of sessions.list({ where: "status = 'open'" })) {
    const { account, totalIn, totalOut } = treasury.sessionSummary(
      row.id as never
    );
    const before = Math.max(account.balance - totalIn + totalOut, 0);
    if (before !== row.opening_count)
      sessions.update(row.id, row.version, { opening_count: before });
  }
};

export { keepUsedTills, recountTills };
