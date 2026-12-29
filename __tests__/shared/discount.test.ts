import { expect, it } from "vitest";

import { discountRows } from "../../lib/shared/discount";

it("tells a campaign and the whole sale's discount apart between the lines and the total", () => {
  const sale = {
    discountRate: 1_000,
    discountAmount: 0,
    offers: [{ label: "Hafta sonu", amount: 2_000 }],
    totals: {
      gross: 20_000,
      discount: 3_800,
      lineDiscount: 0,
      cartDiscount: 1_800,
    },
  };
  expect(discountRows(sale)).toEqual([
    { label: "Ara toplam", amount: 20_000 },
    { label: "Hafta sonu", amount: -2_000 },
    { label: "İskonto (%10)", amount: -1_800 },
  ]);
});
