import { CONTACT } from "@handijitcom/engine-specialty-retail";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { hit } from "../world";
import type { RetailWorld } from "../world";

/** `party`: the people of `domain-party`; a purchase needs its supplier. */
const partyModule = ({
  contacts,
  record,
  registry,
}: RetailWorld): OperationTable => {
  registry.sources.push({
    module: "party",
    find: (search, limit) =>
      contacts
        .list({
          search,
          // Of the people only a supplier has a page.
          filters: { kind: ["supplier"] },
          sort: { field: "name", direction: "asc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit("supplier", row.id, row.name as string, "Tedarikçi")
        ),
  });
  return record(CONTACT as never, contacts);
};

export { partyModule };
