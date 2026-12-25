// A scale on a port that is played: no test sees the ports of the computer it runs on.
import type { ElectronApplication, Page } from "@playwright/test";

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

export { plugScale };
