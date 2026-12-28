import { ProgramRefusalError } from "@handijitcom/app-kit";
import { Alert } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

/** What the engine asks before it writes something unusual; null for a refusal that is final. */
const questionIn = (
  error: unknown
): { readonly text: string; readonly words: readonly string[] } | null => {
  if (!(error instanceof ProgramRefusalError)) return null;
  const { accept } = error.details as {
    readonly accept?: string | readonly string[];
  };
  if (accept === undefined) return null;
  return {
    text: error.message,
    words: typeof accept === "string" ? [accept] : accept,
  };
};

type Asked = {
  /** What the user said yes to by pressing again, for the operation's `accept`. */
  readonly accept: readonly string[];
  /** Keeps the question of a refusal; false when the refusal asks nothing. */
  readonly take: (error: unknown) => boolean;
  /** The button's text: "Evet, kaydet" while there is a question. */
  readonly label: (text: string) => string;
  readonly alert: ReactElement | null;
};

/**
 * The engine's questions in a dialog. A question is of the values it was asked for (`asked`): once
 * they change it is gone, and the engine is asked anew.
 */
const useQuestion = (asked: unknown): Asked => {
  const now = JSON.stringify(asked);
  const [kept, setKept] = useState<{
    readonly of: string;
    readonly text: string;
    readonly words: readonly string[];
  } | null>(null);
  const open = kept?.of === now ? kept : null;
  return {
    accept: open?.words ?? [],
    take: (error) => {
      const question = questionIn(error);
      if (question === null) return false;
      setKept({
        of: now,
        text: question.text,
        words: [...(open?.words ?? []), ...question.words],
      });
      return true;
    },
    label: (text) =>
      open === null
        ? text
        : `Evet, ${text.charAt(0).toLocaleLowerCase("tr-TR")}${text.slice(1)}`,
    alert:
      open === null ? null : (
        <Alert tone="warning" variant="inline">
          {open.text}
        </Alert>
      ),
  };
};

export { questionIn, useQuestion };
