import {
  ALL_RECORDS,
  isExported,
  isImported,
} from "@handijitcom/engine-specialty-retail";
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
    exports: ALL_RECORDS.filter(isExported),
    // A file is asked only for what the program keeps of a person and of a product.
    imports: ALL_RECORDS.filter(isImported).map(
      (record) =>
        [program.contact, program.product].find(({ id }) => id === record.id) ??
        record
    ),
    ops,
    journal: context.journal,
    term: program.term,
  });

export { transferModule };
