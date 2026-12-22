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

/** How it went, with the sentence the page shows when it did not. */
const outcome = z.object({ error: z.string().nullable() });

/** The devices the main process reaches: the printers and the cash drawer. */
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

/** The engine's main-side channels: labels printed without a dialog, the drawer opened. */
const hardwareHandlers = ({
  window,
}: Pick<Parameters<Extension["handlers"]>[0], "window">): Handlers<
  typeof HARDWARE_CONTRACT
> => ({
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
});

const hardwareExtension = {
  contract: HARDWARE_CONTRACT,
  handlers: hardwareHandlers,
} as unknown as Extension;

export { HARDWARE_CONTRACT, hardwareExtension, hardwareHandlers };
