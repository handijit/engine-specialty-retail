import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { RETAIL_MIGRATION_CHAIN } from "../chain";
import type { RetailWorld } from "../world";

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, undo }: RetailWorld,
  script: SampleScript
): OperationTable =>
  sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(RETAIL_MIGRATION_CHAIN),
    clock,
    undo,
  });

export { sampleModule };
