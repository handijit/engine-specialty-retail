// A screen stays as it was behind the others: what was saved, asked for or deleted there is not
// met again, and what runs for the whole program runs once however many tabs are open.
import {
  act,
  createEvent,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";
import { expect, it } from "vitest";

import { openPharmacy } from "../support/pharmacy";
import { onView, press, settled, show } from "../support/program";
import { ONE, openShop } from "../support/shop";
import type { Shop } from "../support/shop";

const choose = async (name: string): Promise<void> => {
  await press("button", "Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name }));
  await settled();
};
/** Opens a record from the list on view. */
const pick = async (name: string): Promise<void> => {
  await screen.findAllByRole("cell", { name: new RegExp(name, "u") });
  const [found] = onView(screen.getAllByText(name));
  fireEvent.click(found as HTMLElement);
};
const dialogs = (): number => screen.queryAllByRole("dialog").length;

it("closes the window of a saved record before it opens the record", async () => {
  show(openPharmacy());
  await press("link", "Kurumlar");
  await press("button", "Yeni kurum");
  const dialog = await screen.findByRole("dialog", { name: "Yeni kurum" });
  fireEvent.change(within(dialog).getAllByRole("textbox")[0] as HTMLElement, {
    target: { value: "Deneme Sigorta" },
  });
  await press("button", "Kaydet");
  expect(
    await screen.findByRole("heading", { name: "Deneme Sigorta" })
  ).toBeTruthy();
  await press("link", "Kurumlar");
  expect(
    (await screen.findAllByRole("cell", { name: /Deneme Sigorta/u })).length
  ).toBeGreaterThan(0);
  expect(dialogs()).toBe(0);
});

it("opens the prescription of a patient as often as it is asked for", async () => {
  show(openPharmacy());
  const open = async (): Promise<void> => {
    await press("link", "Kişiler");
    await press("tab", /^Müşteriler/u);
    await pick("Elif Kara");
    await settled();
    await choose("Yeni reçete");
  };
  for (const time of ["first", "second"]) {
    await open();
    const dialog = await screen.findByRole("dialog", { name: "Yeni reçete" });
    // Whom it is for is known, and still is after the route forgot it.
    expect(
      [...dialog.querySelectorAll("input, button")].some((field) =>
        `${(field as HTMLInputElement).value}${field.textContent}`.includes(
          "Elif Kara"
        )
      ),
      time
    ).toBe(true);
    // The only institution is filled in as it opens, so left as it is it asks nothing.
    expect(
      within(dialog).getByLabelText<HTMLInputElement>(/^Kurum/u).value,
      time
    ).not.toBe("");
    fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    await settled();
    expect(dialogs(), time).toBe(0);
  }
});

it("leaves the list in the place of a deleted record", async () => {
  show(openPharmacy());
  await press("link", "Kişiler");
  await press("tab", /^Müşteriler/u);
  await pick("Elif Kara");
  await settled();
  await choose("Sil");
  await press("button", "Kaydı sil");
  expect(await screen.findByTestId("people")).toBeTruthy();
  expect(screen.queryAllByText("Elif Kara", { selector: "h1" })).toHaveLength(
    0
  );
});

it("goes on with a bulk price change once, from whichever tab it is looked at", async () => {
  const shop = openShop();
  for (let n = 0; n < 251; n += 1)
    shop.product({ brand: "Pınar", sale_price: 5 * ONE });
  shop.call("pricing.bulkChange", {
    brand: "pınar",
    change: { kind: "amount", amount: 200 },
  });
  const asked: string[] = [];
  let letGo = (): void => undefined;
  show({
    answer: ((channel: string, input?: unknown) => {
      if (channel.startsWith("pricing.bulkChange")) asked.push(channel);
      return channel === "pricing.bulkChange.continue"
        ? new Promise((resolve) => {
            letGo = () => resolve(shop.answer(channel, input));
          })
        : shop.answer(channel, input);
    }) as Shop["answer"],
  });
  await settled();
  for (const page of ["Ürünler", "Kasa", "Kişiler"]) await press("link", page);
  expect(asked).toEqual([
    "pricing.bulkChange.current",
    "pricing.bulkChange.continue",
  ]);
  await act(async () => {
    letGo();
    await Promise.resolve();
  });
  await settled();
  expect(await screen.findAllByText("251 ürünün fiyatı değişti.")).toHaveLength(
    1
  );
  expect(asked).toHaveLength(2);
}, 60_000);

it("opens what a message offers, whichever tab is on view", async () => {
  show(openPharmacy());
  await press("link", "Personel");
  const start = performance.now();
  for (const [at, key] of [..."8690000000999", "Enter"].entries()) {
    const event = createEvent.keyDown(document.body, { key });
    Object.defineProperty(event, "timeStamp", { value: start + at });
    fireEvent(document.body, event);
  }
  await screen.findByText(/8690000000999 kayıtlı değil/u);
  await press("link", "Kişiler");
  await press("button", "Yeni ürün");
  expect(await screen.findByTestId("new-product")).toBeTruthy();
});
