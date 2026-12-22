import type { SampleScript } from "@handijitcom/engine-kit/sqlite";

/** What a program's sample script is told besides. */
type RetailSampleExtra = {
  /** Nobody has opened the till yet: its past evenings are the sample's to write. */
  readonly isTillNew: () => boolean;
};
/** A program's sample, written through the engine's operations. */
type RetailSampleScript = SampleScript<RetailSampleExtra>;

export type { RetailSampleExtra, RetailSampleScript };
