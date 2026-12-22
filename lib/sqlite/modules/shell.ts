import { firstRunOps, searchOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SearchSource,
} from "@handijitcom/engine-kit/sqlite";

import type { RetailWorld } from "../world";

/** What Ctrl+K finds; each module gives its own source. */
type ShellOptions = {
  readonly sources: readonly SearchSource[];
  /** Whether the file has a record of its own: a restored one never asks for the first start. */
  readonly hasRecords: () => boolean;
};

/** `shell`: the first start and the search in the top bar. */
const shellModule = (
  { data, operations, settings }: RetailWorld,
  { hasRecords, sources }: ShellOptions
): OperationTable => ({
  ...firstRunOps(operations, { data, settings, hasRecords }),
  ...searchOps(operations, { sources }),
});

export type { ShellOptions };
export { shellModule };
