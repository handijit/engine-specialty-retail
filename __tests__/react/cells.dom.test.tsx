// TASARIM §6 "Hücre yerinde düzenlenir": every table of the program says how each column is edited
// or why it is not, and what is typed in a cell is written as the record's own form writes it.
import { undeclaredCells } from "@handijitcom/qa";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { onView, press, rowsIn, settled, show, type } from "../support/program";
import { ONE, openShop } from "../support/shop";
import type { Row } from "../support/shop";
import { openCounter } from "../support/till";

/** The sidebar's pages; the till and the settings hold no list of records. */
const pagesOf = (): string[] =>
  within(screen.getAllByRole("navigation")[0]!)
    .getAllByRole("link")
    .map(({ textContent }) => textContent ?? "")
    .filter((name) => !["Bugün", "Raporlar", "Ayarlar"].includes(name));
const tabs = (): HTMLElement[] => screen.queryAllByRole("tab");

describe("the cells of the tables", () => {
  // In four parts: every record opened stays in the page, and the more there are the slower it reads.
  it.each([0, 1, 2, 3])(
    "say how they are edited, or why they are not, part %i",
    async (part) => {
      const shop = openCounter(openShop({ sector: { sample: SAMPLE } }));
      shop.call("sample.load");
      show(shop);
      await screen.findAllByRole("navigation");
      await settled();
      const unsaid = new Set<string>();
      const tables = new Set<string>();
      const read = (where: string): void => {
        for (const column of undeclaredCells())
          unsaid.add(`${where}: ${column}`);
        for (const table of screen.queryAllByRole("table"))
          tables.add(table.getAttribute("aria-label") ?? "");
      };
      const readTabs = async (
        where: string,
        each: (tab: string) => Promise<void> = async () => undefined
      ): Promise<void> => {
        const names = tabs().map(({ textContent }) => textContent ?? "");
        for (const name of names.length === 0 ? [""] : names) {
          const tab = tabs().find(({ textContent }) => textContent === name);
          if (tab !== undefined) {
            fireEvent.click(tab);
            await settled();
          }
          read(`${where} › ${name}`);
          await each(name);
        }
      };
      for (const [at, page] of pagesOf().entries()) {
        if (at % 4 !== part) continue;
        await press("link", page);
        await readTabs(page, async (tab) => {
          const [row] = onView([...document.querySelectorAll("tbody tr")]);
          if (row === undefined) return;
          fireEvent.click(row);
          await settled();
          await readTabs(`${page} › ${tab} › kayıt`);
          await press("link", page);
          const again = tabs().find(({ textContent }) => textContent === tab);
          if (again !== undefined) fireEvent.click(again);
          await settled();
        });
      }
      expect([...unsaid]).toEqual([]);
      // Lists were on view, not empty pages; a quarter of the pages has four at the least.
      expect(tables.size).toBeGreaterThan(3);
    },
    180_000
  );
});

describe("a value typed in a list", () => {
  it("is written to the product's record", async () => {
    const shop = openShop();
    const soap = shop.product({ name: "Sabun", shelf: "A 1" });
    show(shop);
    await press("link", "Ürünler");
    const [row] = await rowsIn("Ürünler");
    await type(row as HTMLElement, /Raf/u, "B 4");
    await waitFor(() =>
      expect(shop.call<Row>("catalog.product:get", soap.id)["shelf"]).toBe(
        "B 4"
      )
    );
    await type(row as HTMLElement, /Satış fiyatı/u, "125,50");
    await waitFor(() =>
      expect(shop.call<Row>("catalog.product:get", soap.id)["sale_price"]).toBe(
        125.5 * ONE
      )
    );
  });

  it("is written to a waiting label and to a batch", async () => {
    const shop = openShop();
    const cheese = shop.product({ name: "Peynir", tracking: "lot" });
    shop.call("stock.enter", {
      product: cheese.id,
      quantity: 5 * ONE,
      lot: "A",
      expires_on: "2027-06-01",
    });
    show(shop);
    await press("link", "Ürünler");
    await press("tab", /^Etiket bekleyen/u);
    const [label] = await rowsIn("Basılacak etiketler");
    await type(label as HTMLElement, /Adet/u, "12");
    await waitFor(() =>
      expect(shop.rows("labels.queue")[0]?.["copies"]).toBe(12)
    );
    await press("tab", /^Tümü/u);
    fireEvent.click((await rowsIn("Ürünler"))[0] as HTMLElement);
    await press("tab", /^Stok/u);
    const [lot] = await rowsIn("Lotlar");
    await type(lot as HTMLElement, /Künye no/u, "3401200000000000017");
    await waitFor(() =>
      expect(shop.rows("stock.lot")[0]?.["ref_no"]).toBe("3401200000000000017")
    );
  });

  it("keeps its row in its place when it leaves the open tab, until another is opened", async () => {
    const shop = openShop();
    for (const name of ["Ayşe", "Mehmet"])
      shop.save("staff.employee", { name });
    show(shop);
    await press("link", "Personel");
    const names = async (): Promise<(string | null | undefined)[]> =>
      (await rowsIn("Personel")).map(
        (row) => within(row).getAllByRole("cell")[0]?.textContent
      );
    expect(await names()).toEqual(["Ayşe", "Mehmet"]);
    const [first] = await rowsIn("Personel");
    fireEvent.click(within(first as HTMLElement).getByRole("checkbox"));
    await waitFor(() =>
      expect(
        shop.rows("staff.employee", { filters: { active: false } })
      ).toHaveLength(1)
    );
    await settled();
    expect(await names()).toEqual(["Ayşe", "Mehmet"]);
    screen.getByText("1 kayıt");
    await press("tab", /^Ayrılan/u);
    expect(await names()).toEqual(["Ayşe"]);
    await press("tab", /^Çalışan/u);
    expect(await names()).toEqual(["Mehmet"]);
  });

  it("is refused in its cell with what is wrong", async () => {
    const shop = openShop();
    const supplier = shop.supplier();
    const soap = shop.product({ name: "Sabun", shelf: "A 1" });
    shop.save("replenish.supplier-term", {
      product: soap.id,
      supplier: supplier.id,
      list_price: 10 * ONE,
      valid_from: "2026-12-01",
    });
    show(shop);
    await press("link", "Sipariş önerisi");
    await press("tab", /koşul/iu);
    const [term] = await rowsIn("Alış koşulları");
    await type(term as HTMLElement, /İskonto/u, "");
    const box = within(term as HTMLElement).getByRole("textbox");
    await waitFor(() => expect(box.getAttribute("aria-invalid")).toBe("true"));
    const said = document.getElementById(
      box.getAttribute("aria-describedby") ?? ""
    );
    expect(said?.textContent).toMatch(/\S/u);
    expect(shop.rows("replenish.supplier-term")[0]?.["discount"]).toBe(0);
  });
});
