import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { RetailProgramDefinition } from "@handijitcom/engine-specialty-retail";
import {
  OUTPUT_NAMES,
  RETAIL_CHANNELS,
} from "@handijitcom/engine-specialty-retail";

type RetailProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, and the outputs' names.
 */
const retailProgramOptions = (
  program: RetailProgramDefinition
): RetailProgramOptions => ({
  ...engineProgramOptions({
    channels: RETAIL_CHANNELS,
    modules: program.modules,
  }),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { RetailProgramOptions };
export { retailProgramOptions };
