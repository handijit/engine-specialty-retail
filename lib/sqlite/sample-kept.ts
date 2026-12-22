import { createStore } from "@handijitcom/data/sqlite";
import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";
import type { SampleKeepOptions } from "@handijitcom/engine-kit/sqlite";

import type { RetailWorld, StoredRow } from "./world";

/** What a sample record of this engine is whole with when the shop's own work stands on it. */
const RETAIL_KEEP: SampleKeepOptions = {
  parts: [
    // A sale, and what it wrote in the stock, the till and the account.
    ["pos_cart_line", "cart_id"],
    ["pos_payment", "cart_id"],
    ["stock_movement", "source_id"],
    ["treasury_movement", "source_id"],
    ["party_movement", "source_id"],
    ["retail_goods_tender", "payment_id"],
    ["retail_line_usage", "line_id"],
    ["retail_official_notice", "source_id"],
    ["retail_id_record", "subject_id"],
    ["retail_unit", "serial_id"],
    ["retail_lot_provenance", "lot_id"],
    ["retail_price_rule_scope", "rule_id"],
    ["retail_return_list_line", "list_id"],
    ["retail_count_entry", "session_id"],
    ["retail_receiving", "document_id"],
    ["retail_receiving_scan", "receiving_id"],
    ["retail_job", "work_order_id"],
    ["retail_job_measure", "work_order_id"],
    ["retail_claim_line", "claim_id"],
    ["retail_claim_deduction", "period_id"],
  ],
  // Written by the program about a product or a person.
  followers: ["reminder_followup", "retail_label_queue"],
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

export { recountTills, RETAIL_KEEP };
