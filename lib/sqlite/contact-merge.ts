import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";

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
  ["claim_period", "institution_contact_id"],
];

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
};

export { moveContact };
