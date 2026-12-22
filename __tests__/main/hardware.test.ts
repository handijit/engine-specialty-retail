import {
  ATTACHMENTS_CHANNEL,
  HARDWARE_CHANNELS,
} from "@handijitcom/engine-specialty-retail";
import {
  HARDWARE_CONTRACT,
  hardwareHandlers,
} from "@handijitcom/engine-specialty-retail/main";
import { RETAIL_PRELOAD_CHANNELS } from "@handijitcom/engine-specialty-retail/preload";
import { PrinterError } from "@handijitcom/print";
import { printHtmlSilently } from "@handijitcom/print/electron";
import { sendRaw } from "@handijitcom/print/node";
import { beforeEach, expect, it, vi } from "vitest";

import { BrowserWindow, screen } from "../support/electron";

const BOUNDS = { x: 0, y: 0, width: 800, height: 600 };
screen.displays = [
  { id: 1, label: "", bounds: BOUNDS },
  { id: 2, label: "LG", bounds: BOUNDS },
];

vi.mock("@handijitcom/print/electron", async (load) => ({
  ...(await load<object>()),
  printHtmlSilently: vi.fn(),
}));
vi.mock("@handijitcom/print/node", async (load) => ({
  ...(await load<object>()),
  sendRaw: vi.fn(),
}));

const PORT = {
  portId: "7",
  portName: "COM3",
  displayName: "USB Seri (COM3)",
};
const serialPort = {
  chosen: vi.fn(),
  ask: vi.fn(),
  choose: vi.fn(),
  forget: vi.fn(),
};
const handlers = hardwareHandlers({
  serialPort: serialPort as never,
  window: () =>
    ({
      getBounds: () => ({}),
      once: () => undefined,
      webContents: {
        getPrintersAsync: () =>
          Promise.resolve([
            { name: "zebra", displayName: "", description: "ZD220" },
          ]),
      },
    }) as never,
});
const EVENT = undefined as never;
const LABEL = { html: "<p>1</p>", widthMm: 60, heightMm: 40, printer: "zebra" };
const DRAWER = { host: "192.168.1.50", port: 9_100 };

beforeEach(() => {
  vi.mocked(printHtmlSilently).mockReset().mockResolvedValue();
  vi.mocked(sendRaw).mockReset().mockResolvedValue();
});

it("names the same channels in the contract, the preload and the shared entry", () => {
  expect(Object.keys(HARDWARE_CONTRACT.invoke)).toEqual(HARDWARE_CHANNELS);
  expect(Object.keys(RETAIL_PRELOAD_CHANNELS.invoke)).toEqual([
    ...HARDWARE_CHANNELS,
    ATTACHMENTS_CHANNEL,
  ]);
});

it("lists the computer's printers by the name to show", async () => {
  expect(await handlers["hardware:printers"](undefined, EVENT)).toEqual([
    { name: "zebra", displayName: "zebra" },
  ]);
});

it("prints a label without a dialog, and says when the printer refuses", async () => {
  expect(await handlers["hardware:print"](LABEL, EVENT)).toEqual({
    error: null,
  });
  const [createWindow, job] = vi.mocked(printHtmlSilently).mock
    .calls[0] as Parameters<typeof printHtmlSilently>;
  expect(job).toEqual({
    html: "<p>1</p>",
    widthMm: 60,
    heightMm: 40,
    deviceName: "zebra",
  });
  expect(createWindow()).toMatchObject({ options: { show: false } });
  vi.mocked(printHtmlSilently).mockRejectedValue(
    new PrinterError("FAILED", "offline")
  );
  const { error } = await handlers["hardware:print"](LABEL, EVENT);
  expect(error).toMatch(/^Etiket basılamadı/);
});

it("opens the drawer through the receipt printer", async () => {
  expect(await handlers["hardware:drawer"](DRAWER, EVENT)).toEqual({
    error: null,
  });
  const { data, host } = vi.mocked(sendRaw).mock.calls[0]?.[0] as Parameters<
    typeof sendRaw
  >[0];
  expect(host).toBe("192.168.1.50");
  // ESC p: the pulse to the drawer.
  expect([...(data as Uint8Array)].join(",")).toContain("27,112,0");
});

it("tells a printer that does not answer from one that fails", async () => {
  vi.mocked(sendRaw).mockRejectedValue(new PrinterError("TIMEOUT", "x"));
  expect((await handlers["hardware:drawer"](DRAWER, EVENT)).error).toMatch(
    /yanıt vermedi/
  );
  vi.mocked(sendRaw).mockRejectedValue(new Error("x"));
  expect((await handlers["hardware:drawer"](DRAWER, EVENT)).error).toMatch(
    /^Çekmece açılamadı/
  );
});

it("shows the ports in sight, keeps the chosen one and forgets it", async () => {
  serialPort.chosen.mockReturnValue(null);
  expect(await handlers["hardware:scale"](undefined, EVENT)).toBeNull();
  serialPort.ask.mockResolvedValue([PORT, { portId: "8", portName: "COM4" }]);
  expect(await handlers["hardware:scale-ports"](undefined, EVENT)).toEqual([
    { id: "7", name: "USB Seri (COM3)" },
    { id: "8", name: "COM4" },
  ]);
  serialPort.choose.mockResolvedValue(PORT);
  expect(await handlers["hardware:scale-choose"]({ id: "7" }, EVENT)).toEqual({
    id: "COM3",
    name: "USB Seri (COM3)",
  });
  expect(serialPort.choose).toHaveBeenCalledWith("7");
  await handlers["hardware:scale-forget"](undefined, EVENT);
  expect(serialPort.forget).toHaveBeenCalledOnce();
});

it("shows the sale on the customer's monitor", async () => {
  expect(await handlers["hardware:screens"](undefined, EVENT)).toEqual([
    { id: "2", name: "LG (800 x 600)" },
  ]);
  await handlers["hardware:customer-screen"](
    { screen: "2", view: { company: "Demir", lines: [], total: null } },
    EVENT
  );
  expect(
    BrowserWindow.made.at(-1)?.webContents.executeJavaScript
  ).toHaveBeenCalledOnce();
});
