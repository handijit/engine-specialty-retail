import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { PatternState, WholeNumberInput } from "@handijitcom/app-kit/react";
import {
  Checkbox,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Select,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { usePrintSheets } from "../devices";
import type { Sheet } from "../devices";
import { QuantityField } from "../kit";

type Timing = "" | "before_meal" | "after_meal" | "with_meal";
type Usage = {
  readonly dose: number | null;
  readonly timesPerDay: number | null;
  readonly timing: Timing;
  readonly instructions: string;
  readonly days: number | null;
  readonly continuous: boolean;
};
/** A line whose medicine gets a label, of the register or of a prescription. */
type UsageLine = {
  readonly id: string;
  readonly name: string;
  readonly type: "pos.cart_line" | "retail.claim_line";
};

const NO_USAGE: Usage = {
  dose: null,
  timesPerDay: null,
  timing: "",
  instructions: "",
  days: null,
  continuous: false,
};
/** The option's value of "no matter": "" marks an empty box. */
const ANY = "any";
const TIMINGS = [
  { value: ANY, label: "Fark etmez" },
  { value: "before_meal", label: "Aç karnına" },
  { value: "after_meal", label: "Tok karnına" },
  { value: "with_meal", label: "Yemekle" },
] as const;

const countOf = (text: string): number | null =>
  text === "" ? null : Number(text);
const textOf = (count: number | null): string =>
  count === null ? "" : String(count);

/** Kullanım etiketi: how a medicine is taken, kept with the sale and printed on its box's label. */
const UsageDialog = ({
  lines,
  onClose,
  onSave,
}: {
  readonly lines: readonly UsageLine[];
  readonly onClose: () => void;
  /** Keeps a line's usage. */
  readonly onSave: (line: UsageLine, usage: Usage) => Promise<unknown>;
}): ReactElement => {
  const { call } = useEngine();
  const print = usePrintSheets();
  const [chosen, setChosen] = useState((lines[0] as UsageLine).id);
  const line = lines.find(({ id }) => id === chosen) as UsageLine;
  const [typed, setTyped] = useState<Usage | null>(null);
  const known = useLoad(
    () =>
      line.type === "pos.cart_line"
        ? call<Usage | null>("pos.lineUsage.of", { line: chosen })
        : Promise.resolve(null),
    [chosen]
  );
  // Until this medicine's own is read the one before is still held: it is neither shown nor written.
  const isRead = !known.isLoading && known.error === null;
  const usage = typed ?? (isRead ? known.data : null) ?? NO_USAGE;
  const set = (patch: Partial<Usage>): void => setTyped({ ...usage, ...patch });
  return (
    <ActionDialog
      title="Kullanım etiketi"
      submitLabel="Kaydet ve bas"
      testId="usage-dialog"
      fields={["timesPerDay", "days", "dose"]}
      isDirty={typed !== null}
      isLoading={known.isLoading}
      onClose={onClose}
      check={() =>
        usage.timesPerDay === null && usage.instructions.trim() === ""
          ? { timesPerDay: "Günde kaç kez kullanılacağını yazın." }
          : {}
      }
      onSubmit={async () => {
        await onSave(line, usage);
        const { sheets } = await call<{ sheets: readonly Sheet[] }>(
          "labels.usage",
          { usages: [{ type: line.type, line: line.id }] }
        );
        try {
          if (await print(sheets)) toast.success("Kullanım etiketi basıldı.");
        } catch (error) {
          toast.error(sayError(error));
          return;
        }
        const next = lines[lines.indexOf(line) + 1];
        if (next === undefined) onClose();
        else {
          setTyped(null);
          setChosen(next.id);
        }
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field label="İlaç">
              {({ id }) => (
                <Select<string>
                  id={id}
                  label="İlaç"
                  value={chosen}
                  onChange={(next) => {
                    setTyped(null);
                    setChosen(next);
                  }}
                  options={lines.map((each) => ({
                    value: each.id,
                    label: each.name,
                  }))}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <PatternState
              isLoading={known.isLoading}
              error={known.error}
              onRetry={known.reload}
            >
              <FormGrid>
                <FormGridItem span={6}>
                  <Field label="Günde" error={problem("timesPerDay")}>
                    {(props) => (
                      <WholeNumberInput
                        {...props}
                        unit="kez"
                        value={textOf(usage.timesPerDay)}
                        onChange={(text) => set({ timesPerDay: countOf(text) })}
                      />
                    )}
                  </Field>
                </FormGridItem>
                <FormGridItem span={6}>
                  <QuantityField
                    label="Her seferinde"
                    hint="Yarım tablet için 0,5"
                    value={usage.dose}
                    onChange={(dose) => set({ dose })}
                    error={problem("dose")}
                  />
                </FormGridItem>
                <FormGridItem span={6}>
                  <Field label="Ne zaman">
                    {({ id }) => (
                      <Select<string>
                        id={id}
                        label="Ne zaman"
                        value={usage.timing === "" ? ANY : usage.timing}
                        onChange={(timing) =>
                          set({
                            timing: timing === ANY ? "" : (timing as Timing),
                          })
                        }
                        options={[...TIMINGS]}
                      />
                    )}
                  </Field>
                </FormGridItem>
                <FormGridItem span={6}>
                  <Field
                    label="Kaç gün"
                    hint="Bitmeden hatırlatma çıkar."
                    error={problem("days")}
                  >
                    {(props) => (
                      <WholeNumberInput
                        {...props}
                        unit="gün"
                        value={textOf(usage.days)}
                        onChange={(text) => set({ days: countOf(text) })}
                      />
                    )}
                  </Field>
                </FormGridItem>
                <FormGridItem span={12}>
                  <Field label="Not">
                    {(props) => (
                      <Input
                        {...props}
                        maxLength={200}
                        value={usage.instructions}
                        onChange={(event) =>
                          set({ instructions: event.target.value })
                        }
                      />
                    )}
                  </Field>
                </FormGridItem>
                <FormGridItem span={12}>
                  <Checkbox
                    label="Sürekli kullanılıyor"
                    checked={usage.continuous}
                    onChange={(event) =>
                      set({ continuous: event.target.checked })
                    }
                  />
                </FormGridItem>
              </FormGrid>
            </PatternState>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

export type { Usage, UsageLine };
export { UsageDialog };
