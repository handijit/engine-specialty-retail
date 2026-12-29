// "Borç yaz" from the customer's page: written, opened from the statement, deleted and taken back.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, settled, show } from "../support/program";
import { openCounter, tl } from "../support/till";

it("is written by hand, told in the statement, deleted and taken back", async () => {
  const shop = openCounter();
  const veli = shop.save("party.contact", {
    name: "Veli Borçlu",
    kind: "customer",
  });
  show(shop);
  await press("link", "Kişiler");
  await press("tab", /^Müşteriler/u);
  fireEvent.click(await screen.findByText("Veli Borçlu"));
  await settled();
  const more = screen.getByRole("button", { name: /Diğer işlemler/u });
  fireEvent.pointerDown(more, { button: 0 });
  fireEvent.click(more);
  await settled();
  fireEvent.click(screen.getByRole("menuitem", { name: "Borç yaz" }));
  await settled();
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText(/^Tutar/u), {
    target: { value: "250" },
  });
  fireEvent.change(dialog.getByLabelText(/^Açıklama/u), {
    target: { value: "Eski defterden" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Kaydet" }));
  await waitFor(() => {
    expect(shop.debt(veli)).toBe(tl(250));
  });
  await settled();

  await press("tab", "Hesap dökümü");
  // One row under the open debts: what it is, what it was for and how much; it opens the debt.
  const row = screen
    .getAllByRole("row")
    .findLast(
      ({ textContent }) =>
        /Borç/u.test(textContent) && textContent.includes("Eski defterden")
    ) as HTMLElement;
  expect(row.textContent).toContain("250,00");
  const statement = shop.call<{ rows: { documentId: string }[] }>(
    "party.account.statement",
    { contact: veli.id }
  );
  expect(statement.rows).toMatchObject([
    { document: "charge", type: "Borç", no: "", description: "Eski defterden" },
  ]);
  fireEvent.click(row);
  await settled();
  const opened = screen.queryByTestId("hand-debt");
  expect(opened).not.toBeNull();
  fireEvent.click(
    within(opened as HTMLElement).getByRole("button", { name: "Sil" })
  );
  await waitFor(() => {
    expect(shop.debt(veli)).toBe(0);
  });
  await settled();
  // The message of its writing may still stand beside the one of its deletion.
  const offers = screen.getAllByRole("button", { name: "Geri al" });
  const offer = offers.find((each) =>
    each.parentElement?.textContent.includes("silindi")
  );
  fireEvent.click(offer as HTMLElement);
  await waitFor(() => {
    expect(shop.debt(veli)).toBe(tl(250));
  });
}, 60_000);
