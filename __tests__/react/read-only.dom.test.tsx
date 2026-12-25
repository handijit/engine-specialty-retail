// A program whose license ended opens no form: not from the help, not from a notice, not by a button.
import {
  cleanup,
  createEvent,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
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
  // The license's state comes after the page: until then nothing is greyed.
  if (own === ENDED)
    await waitFor(() => {
      expect(document.querySelector("[data-read-only]")).not.toBeNull();
    });
};
const followHelp = async (article: string): Promise<void> => {
  await press("link", "Yardım");
  await press("button", new RegExp(`^${article}`, "u"));
  await press("button", "Bu ekrana git");
};
/** Reads a barcode nobody registered, as a scanner types it: at its pace on a busy machine too. */
const scan = async (): Promise<void> => {
  const start = performance.now();
  for (const [at, key] of [..."8690000000012", "Enter"].entries()) {
    const event = createEvent.keyDown(document.body, { key });
    Object.defineProperty(event, "timeStamp", { value: start + at });
    fireEvent(document.body, event);
  }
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
}, 60_000);

it("greys every button that leads to a form", async () => {
  await open(ENDED);
  const isGreyed = async (name: string): Promise<void> => {
    for (const button of await screen.findAllByRole("button", { name })) {
      expect(button.matches(":disabled"), name).toBe(true);
      expect(button.closest("[data-read-only]"), name).not.toBeNull();
    }
  };
  const areGreyed = async (...names: readonly string[]): Promise<void> => {
    await press("button", "Diğer işlemler");
    for (const name of names)
      expect(
        (await screen.findByRole("menuitem", { name })).getAttribute(
          "aria-disabled"
        ),
        name
      ).toBe("true");
  };
  await press("link", "Ürünler");
  await isGreyed("Yeni ürün");
  await areGreyed(
    "Toplu fiyat değiştir",
    "Hedef kâra göre fiyat öner",
    "Fiyat listesi içe al",
    "Sayım başlat"
  );
  await press("link", "Mal kabul");
  await isGreyed("Mal kabul başlat");
  await areGreyed("Tedarikçiye iade");
  await press("link", "Kasa");
  await press("tab", /^Satışlar/u);
  await isGreyed("İade al");
  await press("link", "Tamir ve emanet");
  await isGreyed("Yeni kayıt");
}, 60_000);
