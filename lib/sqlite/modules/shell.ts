import { firstRunOps, searchOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SearchSource,
} from "@handijitcom/engine-kit/sqlite";

import type { Scan } from "../scan";
import { hit } from "../world";
import type { RetailWorld } from "../world";

/** What Ctrl+K finds; each module gives its own source. */
type ShellOptions = {
  readonly sources: readonly SearchSource[];
  /** Whether the file has a record of its own: a restored one never asks for the first start. */
  readonly hasRecords: () => boolean;
  /** A code read outside a screen that waits for one opens its product or its piece. */
  readonly scan: Scan;
};

/** `shell`: the first start and the search in the top bar. */
const shellModule = (
  { data, operations, settings }: RetailWorld,
  { hasRecords, scan, sources }: ShellOptions
): OperationTable => ({
  ...firstRunOps(operations, { data, settings, hasRecords }),
  ...searchOps(operations, {
    sources,
    scan: [
      {
        module: "catalog",
        find: (code) => {
          const found = scan(code);
          if (found === null) return null;
          const { unitId, variant } = found;
          return unitId === null
            ? hit("product", variant.productId, variant.name, variant.code)
            : hit("unit", unitId, code, variant.name);
        },
      },
    ],
  }),
});

export type { ShellOptions };
export { shellModule };
