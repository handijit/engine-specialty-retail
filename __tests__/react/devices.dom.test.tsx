// A device that fails says why on the screen: the sentence main answers with, never "İşlem yapılamadı".
import { SETTING } from "@handijitcom/engine-specialty-retail";
import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, settled, show } from "../support/program";
import { openShop } from "../support/shop";
import type { Shop } from "../support/shop";

const FAILED =
  "Etiket basılamadı. Yazıcının açık ve bağlı olduğunu kontrol edip yeniden deneyin.";
const HIDDEN = /İşlem yapılamadı/u;
const set = (shop: Shop, key: string, value: unknown): void => {
  shop.call("core.settings.save", { key, value });
};
const inSettings = async (
  shop: Shop,
  own?: Readonly<Record<string, unknown>>
): Promise<void> => {
  show(shop, { "hardware:printers": [], "hardware:screens": [], ...own });
  await press("link", "Ayarlar");
  await screen.findByRole("heading", { name: "Cihazlar" });
  await settled();
};

it("says why the label printer printed nothing, and keeps the labels waiting", async () => {
  const shop = openShop();
  shop.product({ name: "Süt" });
  set(shop, SETTING.labelPrinter, "Zebra");
  show(shop, { "hardware:print": { error: FAILED } });
  await press("link", "Ürünler");
  await press("tab", /^Etiket/u);
  await press("button", "Etiketleri bas");
  expect(await screen.findByText(FAILED)).toBeTruthy();
  expect(screen.queryByText(HIDDEN)).toBeNull();
  expect(
    shop.rows("labels.queue", { filters: { printed: false } })
  ).toHaveLength(1);
});

it("says that the scale's port could not be opened", async () => {
  await inSettings(openShop(), {
    "hardware:scale": null,
    "hardware:scale-ports": [{ id: "1", name: "COM3" }],
    "hardware:scale-choose": { id: "1", name: "COM3" },
  });
  // The page of the test has no serial port to give.
  await press("button", "Teraziyi seç");
  await press("button", "COM3");
  expect(await screen.findByText("Terazinin portu açılamadı.")).toBeTruthy();
  expect(screen.queryByText(HIDDEN)).toBeNull();
});

it("says why the drawer did not open, and asks for the port before it is tried", async () => {
  const shop = openShop();
  set(shop, SETTING.drawer, { host: "192.168.1.50", port: 9_100 });
  await inSettings(shop, {
    "hardware:drawer": { error: "Çekmece açılamadı." },
  });
  await press("button", "Çekmeceyi aç");
  expect(await screen.findByText("Çekmece açılamadı.")).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox", { name: /^Kapı/u }), {
    target: { value: "" },
  });
  await settled();
  const open = screen.getByRole("button", { name: "Çekmeceyi aç" });
  expect(
    open.getAttribute("aria-disabled") ?? open.getAttribute("disabled")
  ).not.toBeNull();
});
