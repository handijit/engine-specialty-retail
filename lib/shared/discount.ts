import {
  formatKurus,
  formatPct,
  parseKurus,
  parsePct,
} from "@handijitcom/app-kit";

// app-kit 8.32 has the first four by the same names; they go away with it.

/** What is taken off a whole document, as it was said: an amount stays, a share follows the lines. */
type Discount = { readonly amount: number } | { readonly rate: number };

/** What a person types as a discount: "250" is an amount, "%10" a share, blank none. */
const parseDiscount = (
  text: string
): { value: Discount | null } | { error: string } => {
  if (text.trim() === "") return { value: null };
  const isShare = text.includes("%");
  const value = isShare ? parsePct(text) : parseKurus(text);
  if (value === null) return { error: "Tutar (250) ya da yüzde (%10) yazın." };
  if (value < 0) return { error: "İskonto eksi olamaz." };
  if (isShare && value > 100_00)
    return { error: "İskonto %100'den büyük olamaz." };
  if (value === 0) return { value: null };
  return { value: isShare ? { rate: value } : { amount: value } };
};

/** A discount as its cell writes it: "250,00", "%10"; "" for none. */
const discountText = (discount: Discount | null): string => {
  if (discount === null) return "";
  return "rate" in discount
    ? formatPct(discount.rate as never)
    : formatKurus(discount.amount as never);
};

/** The name of a discount's line on a paper: "İskonto", "İskonto (%10)" for a share. */
const discountName = (discount: Discount | null): string =>
  discount !== null && "rate" in discount
    ? `İskonto (${discountText(discount)})`
    : "İskonto";

type DiscountedSale = {
  readonly discountRate: number;
  readonly discountAmount: number;
  readonly offers: readonly {
    readonly label: string;
    readonly amount: number;
  }[];
  readonly totals: {
    readonly gross: number;
    readonly discount: number;
    readonly lineDiscount: number;
    readonly cartDiscount: number;
  };
};

/** What was taken off the whole sale, as it was said; an old one with both parts is its amount. */
const saleDiscount = ({
  discountAmount,
  discountRate,
  totals,
}: Omit<DiscountedSale, "offers">): Discount | null => {
  if (discountRate > 0 && discountAmount === 0) return { rate: discountRate };
  return totals.cartDiscount === 0 ? null : { amount: totals.cartDiscount };
};

/** The rows between a sale's lines and its total, as its slip writes them; none without a discount. */
const discountRows = (
  sale: DiscountedSale
): readonly { readonly label: string; readonly amount: number }[] =>
  sale.totals.discount === 0
    ? []
    : [
        {
          label: "Ara toplam",
          amount: sale.totals.gross - sale.totals.lineDiscount,
        },
        ...sale.offers.map(({ amount, label }) => ({ label, amount: -amount })),
        {
          label: discountName(saleDiscount(sale)),
          amount: -sale.totals.cartDiscount,
        },
      ].filter(({ amount }) => amount !== 0);

export type { Discount };
export {
  discountName,
  discountRows,
  discountText,
  parseDiscount,
  saleDiscount,
};
