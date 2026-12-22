import { z } from "zod";

type Issue = Parameters<z.core.$ZodErrorMap>[0];

/** What is wrong with a value, as the user reads it under the field. */
const sentenceOf = (issue: Issue): string => {
  if (issue.code === "too_big") {
    const most = String(issue.maximum);
    if (issue.origin === "string")
      return `En çok ${most} karakter yazılabilir.`;
    return issue.origin === "array"
      ? `En çok ${most} satır olabilir.`
      : "Değer çok büyük.";
  }
  if (issue.code === "too_small") {
    if (issue.origin === "string") return "Bu alan boş bırakılamaz.";
    return issue.origin === "array"
      ? "En az bir satır gerekir."
      : "Değer çok küçük.";
  }
  return issue.input === undefined || issue.input === null
    ? "Bu alan boş bırakılamaz."
    : "Geçersiz değer.";
};

/** Says the inputs' faults in Turkish; a schema's own sentence still comes first. */
const sayInputsInTurkish = (): void => {
  z.config({ customError: sentenceOf });
};

export { sayInputsInTurkish };
