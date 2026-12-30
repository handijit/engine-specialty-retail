import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, rowsIn, settled, show } from "../support/program";
import { openShop } from "../support/shop";

/** Chooses from the ⋯ menu of the page. */
const menu = async (name: string): Promise<void> => {
  await press("button", "Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name }));
  await settled();
};

/** Two cards of one person, the first of them on its page. */
const openTwins = async (): Promise<ReturnType<typeof openShop>> => {
  const shop = openShop();
  for (const name of ["Ayşe Yılmaz", "Ayşe Yılmz"])
    shop.save("party.contact", {
      name,
      kind: "customer",
      phone: "05321112233",
    });
  show(shop);
  await press("link", "Kişiler");
  await press("tab", /^Tümü/u);
  const row = (await rowsIn("Tümü")).find(
    (each) => within(each).queryByText("Ayşe Yılmaz") !== null
  );
  fireEvent.click(row as HTMLElement);
  await settled();
  return shop;
};

it("leaves no merge window over the card once the other one was opened from it", async () => {
  await openTwins();
  await menu("Birleştir");
  const dialog = within(await screen.findByTestId("merge-dialog"));
  fireEvent.click(await dialog.findByRole("button", { name: "Ayşe Yılmz" }));
  await settled();
  await press("button", "Ayşe Yılmaz");
  expect(screen.queryByTestId("merge-dialog")).toBeNull();
});

it("takes a merge back from the menu, and its message goes with it", async () => {
  const shop = await openTwins();
  await menu("Birleştir");
  const dialog = within(await screen.findByRole("dialog"));
  // The card with the same phone is offered; it is the one that closes.
  fireEvent.click(await dialog.findByRole("button", { name: /kullan/iu }));
  await settled();
  fireEvent.click(dialog.getByRole("button", { name: "Birleştir" }));
  await screen.findByText("İki kayıt birleştirildi.");
  expect(shop.rows("party.contact")).toHaveLength(1);

  await menu("Birleştirmeyi geri al");
  await press("button", "Birleştirmeyi geri al");
  await screen.findByText(/Birleştirme geri alındı, Ayşe Yılmz/u);
  await waitFor(() =>
    expect(screen.queryByText("İki kayıt birleştirildi.")).toBeNull()
  );
  expect(shop.rows("party.contact")).toHaveLength(2);
});
