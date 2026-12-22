import {
  createOperationJobs,
  engineProgramOptions,
} from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { RetailProgramDefinition } from "@handijitcom/engine-specialty-retail";
import {
  ATTACHMENTS_CHANNEL,
  OUTPUT_NAMES,
  RETAIL_CHANNELS,
} from "@handijitcom/engine-specialty-retail";

import { createRetailExtension } from "./extension";

type RetailProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<
    Pick<ProgramOptions, "extension" | "jobs" | "outputs" | "serialPort">
  >;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the outputs' names, the devices, the photos and what
 * runs by itself every day.
 */
const retailProgramOptions = (
  program: RetailProgramDefinition
): RetailProgramOptions => {
  const options = engineProgramOptions({
    channels: RETAIL_CHANNELS,
    modules: program.modules,
  });
  return {
    ...options,
    writeChannels: [...options.writeChannels, ATTACHMENTS_CHANNEL],
    extension: createRetailExtension(),
    // The counter's scale: the port the user chose, and no other device.
    serialPort: true,
    outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
    jobs: (data) =>
      createOperationJobs(
        data,
        [
          {
            channel: "messaging.reminders.scan",
            label: "Hatırlatmalar",
            schedule: { kind: "daily", at: "06:00" },
            module: "messaging",
          },
        ],
        program.modules
      ),
  };
};

export type { RetailProgramOptions };
export { retailProgramOptions };
