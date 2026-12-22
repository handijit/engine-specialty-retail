import { z } from "zod";

import { refuse } from "./kit";
import type { RetailWorld, StoredRow } from "./world";

const USAGE_LINES = ["pos.cart_line", "retail.claim_line"] as const;

/** How a medicine is taken: what the usage label says and when it runs out. */
const usageInput = z.object({
  /** `Qty4` taken each time: half a tablet is 5.000. */
  dose: z.number().int().positive().max(1e8).nullable().default(null),
  timesPerDay: z.number().int().min(1).max(24).nullable().default(null),
  timing: z.enum(["", "before_meal", "after_meal", "with_meal"]).default(""),
  instructions: z.string().trim().max(200).default(""),
  days: z.number().int().min(1).max(3_650).nullable().default(null),
  continuous: z.boolean().default(false),
});

type UsageLine = (typeof USAGE_LINES)[number];
type UsageInput = z.output<typeof usageInput>;
type Usage = UsageInput & { readonly id: string };
type UsageRow = StoredRow & {
  readonly line_type: UsageLine;
  readonly line_id: string;
  readonly contact_id: string | null;
  readonly dose_qty: number | null;
  readonly times_per_day: number | null;
  readonly timing: UsageInput["timing"];
  readonly instructions: string;
  readonly days_supply: number | null;
  readonly continuous: number;
};

type Usages = {
  /** Writes a line's usage, or writes it again. */
  readonly save: (
    type: UsageLine,
    line: string,
    usage: UsageInput,
    contact: string | null
  ) => string;
  readonly of: (type: UsageLine, line: string) => Usage | null;
};

const createUsages = ({ store }: Pick<RetailWorld, "store">): Usages => {
  const usages = store<UsageRow>("line_usage");
  const kept = (type: UsageLine, line: string): UsageRow | undefined =>
    usages.list({
      where: "line_type = ? AND line_id = ?",
      params: [type, line],
    })[0];
  return {
    save: (type, line, usage, contact) => {
      if (usage.timesPerDay === null && usage.instructions === "")
        refuse("INVALID", "Günde kaç kez kullanılacağını yazın.", {
          field: "timesPerDay",
        });
      const row = {
        line_type: type,
        line_id: line,
        contact_id: contact,
        dose_qty: usage.dose,
        times_per_day: usage.timesPerDay,
        timing: usage.timing,
        instructions: usage.instructions,
        days_supply: usage.days,
        continuous: usage.continuous ? 1 : 0,
      };
      const previous = kept(type, line);
      return previous === undefined
        ? usages.insert(row).id
        : usages.update(previous.id, previous.version, row).id;
    },
    of: (type, line) => {
      const row = kept(type, line);
      return row === undefined
        ? null
        : {
            id: row.id,
            dose: row.dose_qty,
            timesPerDay: row.times_per_day,
            timing: row.timing,
            instructions: row.instructions,
            days: row.days_supply,
            continuous: row.continuous === 1,
          };
    },
  };
};

export type { Usage, UsageInput, UsageLine, Usages };
export { createUsages, USAGE_LINES, usageInput };
