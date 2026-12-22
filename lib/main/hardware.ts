import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { Handlers } from "@handijitcom/electron/main";
import { EscPosBuilder, PrinterError } from "@handijitcom/print";
import {
  listSystemPrinters,
  PRINT_WINDOW_OPTIONS,
  printHtmlSilently,
} from "@handijitcom/print/electron";
import { sendRaw } from "@handijitcom/print/node";
import { BrowserWindow } from "electron";
import { z } from "zod";

import { createCustomerScreen } from "./customer-screen";

/** How it went, with the sentence the page shows when it did not. */
const outcome = z.object({ error: z.string().nullable() });

/** A port or a monitor to choose from. */
const choice = z.object({ id: z.string(), name: z.string() });

/** The devices the main process reaches: the printers, the cash drawer and the scale's port. */
const HARDWARE_CONTRACT = {
  invoke: {
    "hardware:printers": {
      output: z.array(z.object({ name: z.string(), displayName: z.string() })),
    },
    "hardware:print": {
      input: z.object({
        html: z.string().min(1),
        widthMm: z.number().positive().max(500),
        heightMm: z.number().positive().max(5_000),
        printer: z.string().min(1),
      }),
      output: outcome,
    },
    "hardware:drawer": {
      input: z.object({
        host: z.string().trim().min(1).max(255),
        port: z.number().int().min(1).max(65_535),
      }),
      output: outcome,
    },
    // The scale chosen on this computer.
    "hardware:scale": { output: choice.nullable() },
    // The page's `requestPort()` of the same click waits for the answer of `choose`.
    "hardware:scale-ports": { output: z.array(choice) },
    "hardware:scale-choose": {
      input: z.object({ id: z.string().min(1).nullable() }),
      output: choice.nullable(),
    },
    "hardware:scale-forget": {},
    // The monitors the customer's screen may be on.
    "hardware:screens": { output: z.array(choice) },
    "hardware:customer-screen": {
      input: z.object({
        screen: z.string().max(64),
        view: z.object({
          company: z.string().max(300),
          lines: z
            .array(
              z.object({
                name: z.string().max(500),
                quantity: z.string().max(60),
                amount: z.string().max(60),
              })
            )
            .max(20),
          total: z
            .object({ label: z.string().max(60), amount: z.string().max(60) })
            .nullable(),
        }),
      }),
    },
  },
  events: {},
} as const;

type Extension = NonNullable<ProgramOptions["extension"]>;

const PRINT_FAILED =
  "Etiket basılamadı. Yazıcının açık ve bağlı olduğunu kontrol edip yeniden deneyin.";
const NO_ANSWER =
  "Fiş yazıcısı yanıt vermedi. Açık olduğunu ve adresini kontrol edin.";
const DRAWER_FAILED = "Çekmece açılamadı. Yazıcının bağlantısını kontrol edin.";

/** The bytes that open the drawer on a receipt printer's drawer port. */
const drawerKick = (): Uint8Array =>
  new EscPosBuilder("pc857").drawerKick().build();

type Port = {
  readonly portName: string;
  readonly displayName?: string | undefined;
};
const portView = (port: Port | null, id = port?.portName ?? "") =>
  port === null ? null : { id, name: port.displayName ?? port.portName };

/**
 * The engine's main-side channels: labels printed without a dialog, the drawer opened, and the one
 * serial port of the scale, which the user chooses.
 */
const hardwareHandlers = ({
  serialPort: asked,
  window,
}: Pick<
  Parameters<Extension["handlers"]>[0],
  "serialPort" | "window"
>): Handlers<typeof HARDWARE_CONTRACT> => {
  // `retailProgramOptions` asks for the port, so the program has one.
  const serialPort = asked as NonNullable<typeof asked>;
  const customerScreen = createCustomerScreen(window);
  return {
    "hardware:printers": async () =>
      (await listSystemPrinters(window().webContents)).map(
        ({ displayName, name }) => ({ name, displayName })
      ),
    "hardware:print": async ({ heightMm, html, printer, widthMm }) => {
      try {
        await printHtmlSilently(
          () => new BrowserWindow(PRINT_WINDOW_OPTIONS) as never,
          { html, widthMm, heightMm, deviceName: printer }
        );
        return { error: null };
      } catch {
        return { error: PRINT_FAILED };
      }
    },
    "hardware:drawer": async ({ host, port }) => {
      try {
        await sendRaw({ host, port, data: drawerKick() });
        return { error: null };
      } catch (error) {
        return {
          error:
            error instanceof PrinterError && error.code !== "FAILED"
              ? NO_ANSWER
              : DRAWER_FAILED,
        };
      }
    },
    "hardware:scale": async () => portView(serialPort.chosen()),
    "hardware:scale-ports": async () =>
      (await serialPort.ask()).map(
        (port) => portView(port, port.portId) as { id: string; name: string }
      ),
    "hardware:scale-choose": async ({ id }) =>
      portView(await serialPort.choose(id)),
    "hardware:scale-forget": async () => serialPort.forget(),
    "hardware:screens": async () => customerScreen.list(),
    "hardware:customer-screen": async ({ screen, view }) =>
      customerScreen.show(screen, view),
  };
};

export { HARDWARE_CONTRACT, hardwareHandlers };
