import type { ScannerSettings } from "@handijitcom/devices";

/** The engine's own main-side channels, beside the program's (`startProgram`'s `extension`). */
const HARDWARE_CHANNELS = Object.freeze([
  "hardware:printers",
  "hardware:print",
  "hardware:drawer",
] as const);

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

/** What Ayarlar › Cihazlar keeps, by the setting that holds it. */
type DeviceSettings = {
  readonly scanner: ScannerSettings;
  /** The label printer's system name; empty: the preview and the system's dialog. */
  readonly labelPrinter: string;
  readonly drawer: DrawerSettings;
};

export type { DeviceSettings, DrawerSettings, Printer };
export { HARDWARE_CHANNELS };
