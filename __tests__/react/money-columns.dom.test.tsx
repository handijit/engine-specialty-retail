// A long name or description leaves the amounts of a till's row in sight.
import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, settled, show } from "../support/program";
import { openCounter } from "../support/till";

const WORDS = "Dükkânın ocak ayı kirası ile geçen yıldan kalan elektrik borcu";
/** Seven digits before the comma. */
const AMOUNT = 123_456_789;

/** The long words of a row give way to its amounts: they take a second line, in this many columns. */
const givesWay = async (words: string, columns: number): Promise<void> => {
  const [found] = await screen.findAllByText((_, element) =>
    element?.tagName === "TR" ? element.textContent.includes(words) : false
  );
  const cells = [...(found as HTMLTableRowElement).cells];
  const last = cells.findLastIndex(({ className }) =>
    className.includes("cell--money")
  );
  const long = cells
    .slice(0, last)
    .filter(({ textContent }) => textContent.length > 40);
  expect(long).toHaveLength(columns);
  for (const { className } of long)
    expect(className).toContain("cell--wrapped");
  expect(found?.textContent).toContain("1.234.567,89");
};

it("the movements of a till", async () => {
  const shop = openCounter();
  const { tills } = shop.call<{ tills: { accountId: string }[] }>(
    "treasury.session.read"
  );
  shop.call("treasury.expense", {
    account: tills[0]?.accountId,
    amount: AMOUNT,
    kind: "income",
    description: WORDS,
  });
  show(shop);
  await press("link", "Kasa");
  await press("tab", /^Kasalar/u);
  const held = await screen.findAllByText(/1\.234\.567,89/u);
  fireEvent.click(held.find((each) => each.closest("tr")) as HTMLElement);
  await settled();
  await givesWay(WORDS, 1);
});
