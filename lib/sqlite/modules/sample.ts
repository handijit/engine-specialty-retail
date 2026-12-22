import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { RETAIL_MIGRATION_CHAIN } from "../chain";
import type { RetailWorld } from "../world";

const LOAD = "sample.load";

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, program, stock, undo }: RetailWorld,
  script: SampleScript
): OperationTable => {
  // Whom to write to is as the coming night would find it.
  const remind = (): void => {
    if (program.isModuleOn("messaging"))
      (ops["messaging.reminders.scan"] as OperationTable[string])({});
  };
  const table = sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(RETAIL_MIGRATION_CHAIN),
    clock,
    undo,
    // The balances are keyed by several columns, which no mark covers: the ledger gives them.
    afterClear: ({ rowIds }) => {
      stock.rebuild(rowIds("product_variant"));
      // A reminder of somebody who went with the sample closes.
      remind();
    },
  });
  const load = table[LOAD] as OperationTable[string];
  return {
    ...table,
    // After the script, not in it: the rules of the reminders are the file's own, and stay when
    // the sample goes.
    [LOAD]: (input) => {
      const answer = load(input);
      remind();
      return answer;
    },
  };
};

export { sampleModule };
