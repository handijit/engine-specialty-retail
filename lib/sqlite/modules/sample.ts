import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { RETAIL_MIGRATION_CHAIN } from "../chain";
import { keepUsedTills, recountTills } from "../sample-kept";
import type { RetailSampleScript } from "../sample-script";
import type { RetailWorld } from "../world";

const LOAD = "sample.load";
const CLEAR = "sample.clear";

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  world: RetailWorld,
  script: RetailSampleScript
): OperationTable => {
  const { clock, data, operations, ops, program, stock, undo } = world;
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
      recountTills(world);
      // A reminder of somebody who went with the sample closes.
      remind();
    },
    extra: {
      isTillNew: () =>
        data.db.prepare("SELECT 1 FROM treasury_session LIMIT 1").get() ===
        undefined,
    },
  });
  const [load, clear] = [LOAD, CLEAR].map((channel) => table[channel]) as [
    OperationTable[string],
    OperationTable[string],
  ];
  return {
    ...table,
    // After the script, not in it: the rules of the reminders are the file's own, and stay when
    // the sample goes.
    [LOAD]: (input) => {
      const answer = load(input);
      remind();
      return answer;
    },
    // Before the clearing, not in it: a till the shop used is its own even when that is refused.
    [CLEAR]: (input) => {
      keepUsedTills(world);
      return clear(input);
    },
  };
};

export { sampleModule };
