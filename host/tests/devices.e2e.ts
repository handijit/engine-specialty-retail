// The devices of the counter without the devices: a scale on a port that is played, and a second
// monitor the computer is told it has. Everything between them and the user is the real program.
import { expect, test } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import { menu, scan, settings } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const TEA = "8690000000074";

/** What the played scale sends, once every tenth of a second. */
const say = (page: Page, line: string): Promise<void> =>
  page.evaluate((text) => {
    (window as unknown as { scaleLine: string }).scaleLine = text;
  }, line);

/**
 * Chromium's port chooser with two ports in sight. The page's request reaches the program's main
 * process as Electron hands it over, and is answered with the port only when it was chosen there.
 */
const plugScale = async (
  app: ElectronApplication,
  page: Page
): Promise<void> => {
  await page.exposeFunction("chromiumAsks", () =>
    app.evaluate(
      ({ BrowserWindow, session }) =>
        new Promise<string>((resolve) => {
          const [window] = BrowserWindow.getAllWindows();
          session.defaultSession.emit(
            "select-serial-port",
            { preventDefault: () => undefined },
            [
              {
                portId: "a",
                portName: "COM3",
                displayName: "USB Seri",
                vendorId: "1027",
                productId: "24577",
                serialNumber: "T1",
              },
              { portId: "b", portName: "COM4", displayName: "Bluetooth" },
            ],
            (window as Electron.BrowserWindow).webContents,
            resolve
          );
        })
    )
  );
  await page.evaluate(() => {
    const asks = window as unknown as {
      chromiumAsks: () => Promise<string>;
      scaleLine: string;
      opened: { id: string; baudRate: number }[];
    };
    asks.opened = [];
    asks.scaleLine = "";
    const portOf = (id: string) => {
      const port = {
        readable: null as ReadableStream<Uint8Array> | null,
        open: async ({ baudRate }: { baudRate: number }) => {
          asks.opened.push({ id, baudRate });
          let timer = 0;
          port.readable = new ReadableStream({
            start: (controller) => {
              timer = window.setInterval(() => {
                if (asks.scaleLine !== "")
                  controller.enqueue(
                    new TextEncoder().encode(`${asks.scaleLine}\r\n`)
                  );
              }, 100);
            },
            cancel: () => window.clearInterval(timer),
          });
        },
        close: async () => {
          port.readable = null;
        },
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      };
      return port;
    };
    const granted: ReturnType<typeof portOf>[] = [];
    Object.defineProperty(navigator, "serial", {
      value: {
        getPorts: async () => granted,
        requestPort: async () => {
          const id = await asks.chromiumAsks();
          if (id === "") throw new DOMException("none", "NotFoundError");
          granted.splice(0, granted.length, portOf(id));
          return granted[0];
        },
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
    });
  });
};

test("the scale is chosen by the user and weighs the scrap", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Kuyum", isSample: true });
  await plugScale(app, page);
  await settings(page, "Cihazlar");
  await expect(page.getByText(/^Terazi seçilmedi/)).toBeVisible();
  await page.getByRole("button", { name: "Teraziyi seç" }).click();
  await expect(page.getByRole("button", { name: "Bluetooth" })).toBeVisible();
  // No port is opened before the user points at one.
  expect(await page.evaluate("window.opened")).toEqual([]);
  await say(page, "ST,GS,+0012.35 g");
  await page.getByRole("button", { name: "USB Seri" }).click();
  await expect(page.getByText(/USB Seri: 12,35\d* g/)).toBeVisible();
  expect(await page.evaluate("window.opened")).toEqual([
    { id: "a", baudRate: 9_600 },
  ]);
  await say(page, "US,GS,+0012.90 g");
  await expect(page.getByText(/Tartı durmadı/)).toBeVisible();
  await say(page, "");
  await expect(page.getByText(/Teraziden değer gelmiyor/)).toBeVisible();

  await menu(page, "Hurda alım");
  await page.getByRole("button", { name: "İleri" }).click();
  const weigh = page.getByRole("button", { name: /Teraziden al/ }).first();
  await expect(weigh).toBeDisabled();
  await say(page, "ST,GS,+0004.20 g");
  await weigh.click();
  await expect(page.getByLabel(/^Brüt gram/).first()).toHaveValue(/^4,2/);
  await page.getByRole("combobox", { name: "Hurda" }).click();
  await page.getByRole("option", { name: /Hurda/ }).first().click();
  await app.close();
});

test("the customer's monitor shows the sale and leaves the reader alone", async () => {
  test.setTimeout(120_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Market", isSample: true });
  await app.evaluate(({ screen }) => {
    const real = screen.getAllDisplays.bind(screen);
    screen.getAllDisplays = () => {
      const [first] = real();
      return [
        ...real(),
        {
          ...(first as Electron.Display),
          id: 77,
          label: "Müşteri",
          bounds: { x: 40, y: 40, width: 1_024, height: 600 },
        },
      ];
    };
  });
  await settings(page, "Cihazlar");
  await page.getByRole("combobox", { name: "Ekran" }).click();
  await page.getByRole("option", { name: /^Müşteri/ }).click();
  await page
    .getByRole("button", { name: "Kaydet", exact: true, disabled: false })
    .click();
  await expect(page.getByText("Cihaz ayarları kaydedildi.")).toBeVisible();

  await menu(page, "Kasa");
  await expect.poll(() => app.windows().length).toBe(2);
  const customer = app
    .windows()
    .find((each) => each.url().startsWith("data:")) as Page;
  await expect(customer.locator("h1")).toHaveText("Demir Market");
  await scan(app, TEA);
  await expect(customer.locator("li")).toContainText("Çay 1 kg");
  await expect(customer.locator("p")).toContainText("Toplam");
  const folder = process.env["LOOK"];
  if (folder !== undefined)
    await customer.screenshot({ path: `${folder}/musteri-ekrani.png` });
  // A second scan still reaches the till: the new window took no focus.
  await scan(app, TEA);
  await expect(customer.locator("li")).toContainText("2 adet");
  await menu(page, "Bugün");
  await expect(customer.locator("li")).toHaveCount(0);
  await app.close();
});
