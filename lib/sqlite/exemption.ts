import { refuse } from "./kit";

/**
 * GİB's code of why a line of an invoice has no VAT: the card's, never one the program supposes.
 * A line with VAT has none.
 */
const reasonOf = ({
  code,
  name,
  rate,
}: {
  readonly code: string | null;
  readonly name: string;
  readonly rate: number;
}): string | null =>
  rate !== 0
    ? null
    : (code ??
      refuse(
        "INVALID",
        `“${name}” KDV'siz satılıyor. Fatura için ürünün sayfasında “KDV'siz satış nedeni”ni seçin.`,
        { details: { reason: "exemptionMissing" } }
      ));

export { reasonOf };
