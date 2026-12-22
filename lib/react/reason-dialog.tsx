import { Field, FormGridItem, Input } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "./action-dialog";

/** An action that asks why, like a cancellation. */
const ReasonDialog = ({
  description,
  onClose,
  onSubmit,
  submitLabel,
  title,
}: {
  readonly title: string;
  readonly description: string;
  readonly submitLabel: string;
  readonly onClose: () => void;
  readonly onSubmit: (reason: string) => Promise<void>;
}): ReactElement => {
  const [reason, setReason] = useState("");
  return (
    <ActionDialog
      title={title}
      description={description}
      submitLabel={submitLabel}
      isDirty={reason !== ""}
      fields={["reason"]}
      onClose={onClose}
      check={() => (reason.trim() === "" ? { reason: "Nedenini yazın." } : {})}
      onSubmit={() => onSubmit(reason)}
    >
      {(problem) => (
        <FormGridItem span={12}>
          <Field label="Neden" isRequired error={problem("reason")}>
            {(props) => (
              <Input
                {...props}
                maxLength={300}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

export { ReasonDialog };
