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

/** Written with the ready lists: how many products are among them (a jeweller's coins and scrap). */
const SETUP_SETTING = "shell.setup";

const countProducts = ({ read }: Pick<RetailWorld, "read">): number =>
  (
    read.one(
      "SELECT COUNT(*) AS count FROM product_product WHERE deleted_at IS NULL"
    ) as { count: number }
  ).count;

/** Whether the file has a product the program did not write itself: it is then no new file. */
const hasOwnProducts = (
  world: Pick<RetailWorld, "read"> & { readonly settings: SettingStore }
): boolean =>
  countProducts(world) > Number(world.settings.read(SETUP_SETTING) ?? 0);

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
    const before = countProducts({ read });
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
    settings.save(SETUP_SETTING, countProducts({ read }) - before);
  });
  // Nobody's work: "Geri al" never offers it.
  undo.clear();
};

export type { RetailSetupScript };
export { hasOwnProducts, installSetup };
