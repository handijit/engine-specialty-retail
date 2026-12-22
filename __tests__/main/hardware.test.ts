import { HARDWARE_CHANNELS } from "@handijitcom/engine-specialty-retail";
import {
  HARDWARE_CONTRACT,
  hardwareHandlers,
} from "@handijitcom/engine-specialty-retail/main";
import { RETAIL_PRELOAD_CHANNELS } from "@handijitcom/engine-specialty-retail/preload";
import { PrinterError } from "@handijitcom/print";
import { printHtmlSilently } from "@handijitcom/print/electron";
import { sendRaw } from "@handijitcom/print/node";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@handijitcom/print/electron", async (load) => ({
  ...(await load<object>()),
  printHtmlSilently: vi.fn(),
}));
vi.mock("@handijitcom/print/node", async (load) => ({
  ...(await load<object>()),
  sendRaw: vi.fn(),
}));

const handlers = hardwareHandlers({
  window: () =>
    ({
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
  expect(Object.keys(RETAIL_PRELOAD_CHANNELS.invoke)).toEqual(
    HARDWARE_CHANNELS
  );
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
