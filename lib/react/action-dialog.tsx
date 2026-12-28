import { ProgramRefusalError } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import { sayError } from "@handijitcom/app-kit/program-react";
import { Field, FormGrid, FormGridItem, Input } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { useQuestion } from "./question";

type Problems = Readonly<Record<string, string | undefined>>;

type ActionDialogProps = {
  readonly title: string;
  readonly description?: ReactNode;
  readonly submitLabel: string;
  readonly isDirty?: boolean;
  /** What the action is written from: nothing is saved before every one has arrived. */
  readonly reads?: readonly FormRead[];
  /** What is missing before the engine is asked, by field; nothing is sent while there is any. */
  readonly check?: () => Problems;
  /** The values it writes: with them what the engine asks is answered here by pressing again. */
  readonly asked?: unknown;
  /**
   * Writes; a refusal is said under its field, or at the foot when it has none here. `accept` is
   * what the user said yes to.
   */
  readonly onSubmit: (accept: readonly string[]) => Promise<void>;
  readonly onClose: () => void;
  /** The fields, each given the sentence under it. */
  readonly children: (
    problem: (field: string) => string | undefined
  ) => ReactNode;
  /** The fields the dialog shows a refusal under. */
  readonly fields?: readonly string[];
  readonly testId?: string;
};

/** A short action's form: its fields, its own checks and the engine's refusals under them. */
const ActionDialog = ({
  asked,
  check = () => ({}),
  children,
  description,
  fields = [],
  isDirty = true,
  onClose,
  onSubmit,
  reads = [],
  submitLabel,
  testId,
  title,
}: ActionDialogProps): ReactElement => {
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);
  const question = useQuestion(asked);
  const submit = async (): Promise<void> => {
    const missing = check();
    setProblems(missing);
    setError(null);
    if (Object.values(missing).some(Boolean)) return;
    setSaving(true);
    try {
      await onSubmit(question.accept);
    } catch (failure) {
      if (asked !== undefined && question.take(failure)) return;
      const refused =
        failure instanceof ProgramRefusalError ? failure.fields : [];
      const own = refused.filter(({ field }) => fields.includes(field));
      setProblems(
        Object.fromEntries(own.map(({ field, message }) => [field, message]))
      );
      if (own.length === 0) setError(sayError(failure));
    } finally {
      setSaving(false);
    }
  };
  return (
    <WriteFormDialog
      isOpen
      title={title}
      submitLabel={question.label(submitLabel)}
      isDirty={isDirty}
      isSubmitting={isSaving}
      reads={reads}
      error={error}
      onClose={onClose}
      onSubmit={submit}
      {...(description === undefined ? {} : { description })}
      {...(testId === undefined ? {} : { testId })}
    >
      <FormGrid>
        {children((field) => problems[field])}
        {question.alert === null ? null : (
          <FormGridItem span={12}>{question.alert}</FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Something taken back or cancelled: what happens, and why when the user wants to write it. */
const CancelDialog = ({
  children = null,
  description,
  onClose,
  onSubmit,
  submitLabel,
  testId = "reason-dialog",
  title,
}: Pick<ActionDialogProps, "onClose" | "submitLabel" | "testId" | "title"> & {
  readonly description: string;
  /** What else is asked: how the money went back. */
  readonly children?: ReactNode;
  readonly onSubmit: (reason: string) => Promise<void>;
}): ReactElement => {
  const [reason, setReason] = useState("");
  return (
    <ActionDialog
      testId={testId}
      title={title}
      description={description}
      submitLabel={submitLabel}
      isDirty={reason.trim() !== ""}
      onClose={onClose}
      onSubmit={() => onSubmit(reason.trim())}
    >
      {() => (
        <>
          {children}
          <FormGridItem span={12}>
            <Field label="Neden" hint="İsterseniz yazın">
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
        </>
      )}
    </ActionDialog>
  );
};

export { ActionDialog, CancelDialog };
