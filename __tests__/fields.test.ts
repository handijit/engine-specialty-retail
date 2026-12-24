// What a record keeps, a screen asks for: a field no window names could only be written by an
// import.
import { auditRecordFields } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

import { ALL_RECORDS } from "../lib/index";

const PAGES = import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

it("asks for every field a record keeps", () => {
  expect(Object.keys(PAGES).length).toBeGreaterThan(0);
  const elsewhere = [
    // Asked by `useOpeningFields`, which makes their names from the currencies the shop keeps.
    ...["has_g", "usd", "eur"].flatMap((currency) => [
      `contact.opening_balance_${currency}`,
      `contact.opening_payable_${currency}`,
    ]),
    // Asked by the product's windows from the sector's own list of them (`flags`).
    ...["alcohol", "tobacco", "medicine", "controlled", "cold_chain"].map(
      (flag) => `product.${flag}`
    ),
    // Typed in their own column of the list.
    "lot.ref_no",
    "label.copies",
  ];
  expect(
    auditRecordFields({ records: ALL_RECORDS, pages: PAGES, elsewhere })
  ).toEqual([]);
});
