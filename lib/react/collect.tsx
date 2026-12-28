import { useEngine } from "@handijitcom/app-kit/program-react";
import { CollectDialog, useAcceptQuestion } from "@handijitcom/app-kit/react";
import { formatMoney, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";

const METHODS = [
  { value: "cash", label: "Nakit" },
  { value: "card", label: "Kart" },
  { value: "transfer", label: "Havale" },
] as const;

type Method = (typeof METHODS)[number]["value"];

/** Tahsil et: the oldest debt closes first; a part may be paid. */
const CollectFor = ({
  contact,
  onClose,
  onCollected,
  suggested,
}: {
  readonly contact: { readonly id: string; readonly name: string };
  /** What is owed. */
  readonly suggested: number;
  readonly onClose: () => void;
  readonly onCollected: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const ask = useAcceptQuestion();
  return (
    <CollectDialog<Method>
      isOpen
      testId="collect-dialog"
      title={`Tahsil et · ${contact.name}`}
      suggested={suggested}
      methods={METHODS}
      onClose={onClose}
      onCollect={async ({ amount, method }) => {
        const input = { contact: contact.id, amount, method };
        const taken = await ask((yes) =>
          call<{ id: string }>("billing.collect", { ...input, ...yes })
        );
        if (taken === null) return;
        toast.success(`${formatMoney(amount)} tahsil edildi.`, {
          action: {
            label: "Makbuzu yazdır",
            onClick: () => void print({ output: "receipt", record: taken.id }),
          },
        });
        onCollected();
      }}
    />
  );
};

export { CollectFor };
