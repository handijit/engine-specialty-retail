import type { ScannerSettings } from "@handijitcom/devices";

/** The engine's own main-side channels, beside the program's (`startProgram`'s `extension`). */
const HARDWARE_CHANNELS = Object.freeze([
  "hardware:printers",
  "hardware:print",
  "hardware:drawer",
  "hardware:scale",
  "hardware:scale-ports",
  "hardware:scale-choose",
  "hardware:scale-forget",
] as const);

/** The channel of the photos and papers (`domain-attachment`'s extension). */
const ATTACHMENTS_CHANNEL = "attachments:call";

/** A printer of this computer. */
type Printer = {
  /** The system's name, which a print job is sent to. */
  readonly name: string;
  readonly displayName: string;
};

/** The receipt printer on the network whose drawer port opens the cash drawer. */
type DrawerSettings = {
  /** Its address on the network; empty: no drawer. */
  readonly host: string;
  readonly port: number;
};

/** A serial port the scale may be on. */
type ScalePort = { readonly id: string; readonly name: string };

/** How the counter's scale talks; which port it is on is kept by the computer, not the file. */
type ScaleSettings = {
  readonly baudRate: number;
  /** The unit of a weight sent without one. */
  readonly unit: "g" | "kg";
};

/** What Ayarlar › Cihazlar keeps, by the setting that holds it. */
type DeviceSettings = {
  readonly scanner: ScannerSettings;
  /** The label printer's system name; empty: the preview and the system's dialog. */
  readonly labelPrinter: string;
  readonly drawer: DrawerSettings;
  readonly scale: ScaleSettings;
};

export type {
  DeviceSettings,
  DrawerSettings,
  Printer,
  ScalePort,
  ScaleSettings,
};
export { ATTACHMENTS_CHANNEL, HARDWARE_CHANNELS };
