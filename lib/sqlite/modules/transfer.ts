import { isExported, isImported } from "@handijitcom/engine-specialty-retail";
import { transferOps } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { RetailWorld } from "../world";

/** `transfer`: the records as one Excel file, and those a spreadsheet brings in. */
const transferModule = ({
  context,
  operations,
  ops,
  program,
}: RetailWorld): OperationTable =>
  transferOps(operations, {
    exports: program.records.filter(isExported),
    imports: program.records.filter(isImported),
    ops,
    journal: context.journal,
    term: program.term,
  });

export { transferModule };
