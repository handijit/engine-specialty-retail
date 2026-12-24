// A program whose license ended opens no form: not from the help, not from a notice, not by a button.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { LICENSE_TEXTS } from "@handijitcom/license";
import { expect, it } from "vitest";

import { ENDED, press, settled, show } from "../support/program";
import { openShop } from "../support/shop";

const WHY = LICENSE_TEXTS.readOnlyTooltip;
/** The help's articles that lead to a form, with the form's page. */
const FORMS = [
  ["İade almak, ürünü değiştirmek", "İade al"],
  ["Ürün eklemek", "Yeni ürün"],
  ["Fiyatları toplu değiştirmek", "Toplu fiyat değiştir"],
  ["Mal kabul yapmak", "Mal kabul"],
] as const;

/** The reason stands on the page, once; its notice, which outlives the page, is closed. */
const wasSaid = (): void => {
  screen.getByText(WHY);
  for (const close of screen.getAllByRole("button", {
    name: "Bildirimi kapat",
  }))
    fireEvent.click(close);
};
const heading = (): string =>
  screen.getAllByRole("heading", { level: 1 })[0]?.textContent ?? "";
const open = async (own?: Readonly<Record<string, unknown>>): Promise<void> => {
  show(openShop(), own);
  await press("link", "Personel");
};
const followHelp = async (article: string): Promise<void> => {
  await press("link", "Yardım");
  await press("button", new RegExp(`^${article}`, "u"));
  await press("button", "Bu ekrana git");
};
/** Reads a barcode nobody registered, as a scanner types it. */
const scan = async (): Promise<void> => {
  for (const key of [..."8690000000012", "Enter"])
    fireEvent.keyDown(document.body, { key });
  await settled();
  await screen.findByText(/8690000000012 kayıtlı değil/u);
};

it("opens a form from the help and from a notice only while it is licensed", async () => {
  for (const [article, title] of FORMS) {
    await open();
    await followHelp(article);
    expect(heading(), article).toContain(title);
    cleanup();
  }
  await open();
  await scan();
  await press("button", "Yeni ürün");
  await screen.findByTestId("new-product");
  cleanup();

  for (const [article] of FORMS) {
    await open(ENDED);
    await followHelp(article);
    expect(heading(), article).toBe("Personel");
    wasSaid();
    cleanup();
  }
  await open(ENDED);
  await scan();
  await press("button", "Yeni ürün");
  wasSaid();
  expect(screen.queryByTestId("new-product")).toBeNull();
  expect(heading()).toBe("Personel");
  // The way in of a return to a supplier is greyed like the others.
  await press("link", "Mal kabul");
  await press("button", "Diğer işlemler");
  const item = await screen.findByRole("menuitem", {
    name: /Tedarikçiye iade/u,
  });
  expect(item.getAttribute("aria-disabled")).toBe("true");
}, 60_000);
