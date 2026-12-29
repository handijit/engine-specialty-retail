// A code read while the keyboard is in a choice of the till is sold, and sold once.
import { createEvent, fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { onView, press, settled, show } from "../support/program";
import { openShop } from "../support/shop";
import { openCounter } from "../support/till";

/** Types a code into `box` as a reader does, at its pace on a busy machine too. */
const read = async (box: HTMLElement, code: string): Promise<void> => {
  box.focus();
  for (const [index, key] of [...code, "Enter"].entries()) {
    const event = createEvent.keyDown(box, { key });
    Object.defineProperty(event, "timeStamp", { value: 1_000 + index * 5 });
    fireEvent(box, event);
  }
  await settled();
};

it("takes a code read into a choice once", async () => {
  const shop = openCounter(openShop());
  const milk = shop.stocked({ name: "Süt" });
  show(shop);
  await press("link", "Kasa");
  await screen.findAllByRole("textbox", { name: /barkod/iu });
  const [customer] = onView(
    screen.getAllByRole("combobox", { name: /^Müşteri/u })
  );
  await read(customer!, milk.code as string);
  expect(shop.cart().lines).toHaveLength(1);
  expect(
    onView(screen.getAllByRole("row", { name: /Süt/u }))[0]?.textContent
  ).toContain("1 adet");
}, 60_000);
