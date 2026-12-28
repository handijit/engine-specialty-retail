import { Alert, Field, FormGridItem, Input } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { refusalDetails } from "./kit";

type Limit = {
  /** Why the shop's own limit is passed; null until the engine says so. */
  readonly warning: string | null;
  readonly reason: string;
  /** Passed to a dialog's `check`: a passed limit wants its reason. */
  readonly check: () => Readonly<Record<string, string>>;
  /** Runs a write; answers whether it was done. A passed limit is shown with the reason's field. */
  readonly guard: (write: () => Promise<unknown>) => Promise<boolean>;
  /** The warning and the reason's field, under the dialog's own. */
  readonly fields: (error: string | undefined) => ReactElement | null;
};

/**
 * A shop's limit (discount, lowest milyem, credit) is passed only with a written reason. The
 * warning is of the values it was given for (`asked`): once they change it is gone, and the engine
 * is asked anew.
 */
const useLimit = (asked: unknown): Limit => {
  const now = JSON.stringify(asked);
  const [passed, setPassed] = useState<{ of: string; text: string } | null>(
    null
  );
  const warning = passed?.of === now ? passed.text : null;
  const [reason, setReason] = useState("");
  return {
    warning,
    reason: warning === null ? "" : reason.trim(),
    check: (): Readonly<Record<string, string>> =>
      warning !== null && reason.trim() === ""
        ? { reason: "Nedenini yazın." }
        : {},
    guard: async (write) => {
      try {
        await write();
        return true;
      } catch (error) {
        const { warning: text } = refusalDetails(error);
        if (text === undefined) throw error;
        setPassed({ of: now, text });
        return false;
      }
    },
    fields: (error) =>
      warning === null ? null : (
        <>
          <FormGridItem span={12}>
            <Alert tone="warning" variant="inline">
              {warning}
            </Alert>
          </FormGridItem>
          <FormGridItem span={12}>
            <Field label="Neden" isRequired error={error}>
              {(props) => (
                <Input
                  {...props}
                  autoFocus
                  maxLength={300}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      ),
  };
};

export type { Limit };
export { useLimit };
