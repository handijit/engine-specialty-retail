import { ProgramRefusalError } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import { sayError } from "@handijitcom/app-kit/program-react";
import { FormGrid } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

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
  /** Writes; a refusal is said under its field, or at the foot when it has none here. */
  readonly onSubmit: () => Promise<void>;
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
  const submit = async (): Promise<void> => {
    const missing = check();
    setProblems(missing);
    setError(null);
    if (Object.values(missing).some(Boolean)) return;
    setSaving(true);
    try {
      await onSubmit();
    } catch (failure) {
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
      submitLabel={submitLabel}
      isDirty={isDirty}
      isSubmitting={isSaving}
      reads={reads}
      error={error}
      onClose={onClose}
      onSubmit={submit}
      {...(description === undefined ? {} : { description })}
      {...(testId === undefined ? {} : { testId })}
    >
      <FormGrid>{children((field) => problems[field])}</FormGrid>
    </WriteFormDialog>
  );
};

export { ActionDialog };
