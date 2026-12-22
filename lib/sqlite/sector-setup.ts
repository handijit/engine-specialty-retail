import type {
  OperationTable,
  SampleCall,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import { refuse } from "./kit";
import type { RetailWorld } from "./world";

/**
 * The ready lists of a sector (its product groups with their VAT rates, scale labels, labour):
 * written through the engine's operations into a new file, whose own they are from then on.
 */
type RetailSetupScript = (
  call: SampleCall,
  context: { readonly today: string }
) => void;

/** Whether the file has its ready lists. */
const SETUP_SETTING = "shell.setup";

/**
 * Writes the sector's ready lists once, when a new file is opened: before the first start asks
 * anything, so that a sample finds them, and what its user removes later never comes back.
 */
const installSetup = (
  {
    clock,
    context,
    read,
    settings,
    undo,
  }: Pick<RetailWorld, "clock" | "context" | "read" | "undo"> & {
    readonly settings: SettingStore;
  },
  operations: OperationTable,
  script: RetailSetupScript | undefined
): void => {
  if (script === undefined || settings.entry(SETUP_SETTING).version !== null)
    return;
  context.transaction(() => {
    // A file that was in use before the program had ready lists keeps its own.
    if (read.one("SELECT 1 FROM product_group LIMIT 1") === undefined)
      script(
        <T>(channel: string, input?: unknown): T => {
          const answer = (operations[channel] as OperationTable[string])(
            input
          ) as {
            readonly ok?: boolean;
            readonly message?: string;
            readonly value?: unknown;
          };
          if (answer.ok === false)
            refuse("INVALID", `${channel}: ${answer.message as string}`);
          return ("value" in answer ? answer.value : answer) as T;
        },
        { today: clock.today() }
      );
    settings.save(SETUP_SETTING, true);
  });
  // Nobody's work: "Geri al" never offers it.
  undo.clear();
};

export type { RetailSetupScript };
export { installSetup };
