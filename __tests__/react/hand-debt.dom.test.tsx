// "Borç yaz" from the customer's page: written, opened from the statement, corrected, deleted and taken back.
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
  const openDebt = async (): Promise<HTMLElement> => {
    fireEvent.click(
      screen
        .getAllByRole("row")
        .findLast(({ textContent }) =>
          textContent.includes("Eski defterden")
        ) as HTMLElement
    );
    await settled();
    return screen.getByTestId("hand-debt");
  };
  const pressIn = async (inside: HTMLElement, name: string): Promise<void> => {
    fireEvent.click(within(inside).getByRole("button", { name }));
    await settled();
  };
  const isOwed = (amount: number): Promise<void> =>
    waitFor(() => {
      expect(shop.debt(veli)).toBe(tl(amount));
    });
  // One notice stands: that of the last change. Its writing's would have deleted the correction.
  const undo = (): Promise<void> => pressIn(document.body, "Geri al");

  await pressIn(await openDebt(), "Düzelt");
  const again = screen.getByRole("dialog");
  fireEvent.change(within(again).getByLabelText(/^Tutar/u), {
    target: { value: "200" },
  });
  await pressIn(again, "Kaydet");
  await isOwed(200);
  await settled();
  await undo();
  await isOwed(250);
  await settled();

  await pressIn(await openDebt(), "Sil");
  await isOwed(0);
  await undo();
  await isOwed(250);
  await settled();

  // Written again on another computer before "Geri al" is pressed here: nothing is written.
  await pressIn(await openDebt(), "Sil");
  await isOwed(0);
  shop.call("party.charge.change", {
    debt: statement.rows[0]?.documentId,
    amount: tl(300),
  });
  await undo();
  await screen.findByText("Bu borç sonradan değişti; geri alınmadı.");
  expect(shop.debt(veli)).toBe(tl(300));
}, 60_000);
