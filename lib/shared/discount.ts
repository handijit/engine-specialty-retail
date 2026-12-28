import { discountName } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";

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
  if (discountRate > 0 && discountAmount === 0)
    return { rate: discountRate as never };
  return totals.cartDiscount === 0
    ? null
    : { amount: totals.cartDiscount as never };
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

export { discountRows, saleDiscount };
