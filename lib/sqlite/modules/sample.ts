import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { RETAIL_MIGRATION_CHAIN } from "../chain";
import type { RetailWorld } from "../world";

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, stock, undo }: RetailWorld,
  script: SampleScript
): OperationTable =>
  sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(RETAIL_MIGRATION_CHAIN),
    clock,
    undo,
    // The balances are keyed by several columns, which no mark covers: the ledger gives them.
    afterClear: ({ rowIds }) => {
      stock.rebuild(rowIds("product_variant"));
    },
  });

export { sampleModule };
