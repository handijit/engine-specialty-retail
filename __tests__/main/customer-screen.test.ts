import { createCustomerScreen } from "../../lib/main/customer-screen";
import { beforeEach, expect, it } from "vitest";

import { BrowserWindow, screen } from "../support/electron";

const at = (id: number, label: string) => ({
  id,
  label,
  bounds: { x: 0, y: 0, width: 1_280, height: 800 },
});
const view = (amount: string) => ({
  company: "Demir Market",
  lines: [{ name: "</script><b>Çay</b>", quantity: "1 adet", amount }],
  total: { label: "Toplam", amount },
});
const start = () => {
  const main = Object.assign(new BrowserWindow(null), {
    getBounds: () => at(1, "").bounds,
  });
  BrowserWindow.made.length = 0;
  return { main, customer: createCustomerScreen(() => main as never) };
};
const shownBy = (window: BrowserWindow | undefined): string[] =>
  window?.webContents.executeJavaScript.mock.calls.map(([code]) => code) ?? [];

beforeEach(() => {
  screen.displays = [at(1, "Dahili"), at(2, ""), at(3, "LG")];
});

it("offers the monitors the program is not on", () => {
  expect(start().customer.list()).toEqual([
    { id: "2", name: "Ekran (1280 x 800)" },
    { id: "3", name: "LG (1280 x 800)" },
  ]);
});

it("opens one window without taking the keyboard and shows every view in it", async () => {
  const { customer, main } = start();
  await Promise.all([
    customer.show("2", view("10,00 TL")),
    customer.show("2", view("20,00 TL")),
  ]);
  const [window, ...more] = BrowserWindow.made;
  expect(more).toEqual([]);
  expect(window?.options).toMatchObject({ focusable: false, show: false });
  expect(window?.showInactive).toHaveBeenCalledOnce();
  expect(shownBy(window)).toEqual([
    `show(${JSON.stringify(view("10,00 TL"))})`,
    `show(${JSON.stringify(view("20,00 TL"))})`,
  ]);
  main.emit("closed");
  expect(window?.isGone).toBe(true);
});

it("moves to another monitor, and closes when the monitor is gone or none is chosen", async () => {
  const { customer } = start();
  await customer.show("2", view("1"));
  await customer.show("3", view("2"));
  const [second, third] = BrowserWindow.made;
  expect([second?.isGone, third?.isGone]).toEqual([true, false]);
  screen.displays = [at(1, "Dahili")];
  await customer.show("3", view("3"));
  expect(third?.isGone).toBe(true);
  await customer.show("", view("4"));
  expect(BrowserWindow.made).toHaveLength(2);
});

it("opens again after a window that failed", async () => {
  const { customer } = start();
  await customer.show("2", view("1"));
  BrowserWindow.made[0]?.webContents.executeJavaScript.mockRejectedValueOnce(
    new Error("crashed")
  );
  await customer.show("2", view("2"));
  expect(BrowserWindow.made[0]?.isGone).toBe(true);
  await customer.show("2", view("3"));
  expect(shownBy(BrowserWindow.made[1])).toHaveLength(1);
});
