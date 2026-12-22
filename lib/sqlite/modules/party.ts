import { CONTACT } from "@handijitcom/engine-specialty-retail";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { hit } from "../world";
import type { RetailWorld } from "../world";

const KIND_NAMES: Readonly<Record<string, string>> = {
  customer: "Müşteri",
  supplier: "Tedarikçi",
};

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
          filters: {},
          sort: { field: "name", direction: "asc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit(
            "contact",
            row.id,
            row.name as string,
            KIND_NAMES[row.kind as string] as string
          )
        ),
  });
  return record(CONTACT as never, contacts);
};

export { partyModule };
