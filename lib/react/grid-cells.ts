import type { EditableGrid } from "@handijitcom/app-kit/react";
import { parseDecimalText, toDecimalText } from "@handijitcom/decimal";
import type { ComponentProps } from "react";

type Cell = NonNullable<
  ComponentProps<typeof EditableGrid<object>>["columns"][number]["edit"]
>;
type Parsed = ReturnType<Cell["parse"]>;

const SCALE = 4;

/** A `Qty4` or a `Price4` as it is typed into a grid cell: "12,5". */
const cellText = (value: number | null, digits = 0): string =>
  value === null
    ? ""
    : toDecimalText(value, SCALE, { minFractionDigits: digits }).replace(
        ".",
        ","
      );

/** Reads "1.234,5" or "1234.5" back; a point with a comma after it separates thousands. */
const parseCell = (
  text: string,
  { isRequired = false }: { readonly isRequired?: boolean } = {}
): Parsed => {
  const typed = text.trim();
  if (typed === "" && !isRequired) return { value: null };
  const plain = typed.includes(",")
    ? typed.replaceAll(".", "").replace(",", ".")
    : typed;
  const parsed = parseDecimalText(plain, SCALE);
  return parsed === null || parsed.value < 0
    ? { error: "Sayı yazın, örneğin 12,50." }
    : { value: parsed.value };
};

export { cellText, parseCell };
