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
  "hardware:screens",
  "hardware:customer-screen",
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

/** A serial port the scale may be on, or a monitor for the customer. */
type DeviceChoice = { readonly id: string; readonly name: string };

/** How the counter's scale talks; which port it is on is kept by the computer, not the file. */
type ScaleSettings = {
  readonly baudRate: number;
  /** The unit of a weight sent without one. */
  readonly unit: "g" | "kg";
};

/** What the customer's monitor shows; the texts are ready to be read. */
type CustomerView = {
  readonly company: string;
  readonly lines: readonly {
    readonly name: string;
    readonly quantity: string;
    readonly amount: string;
  }[];
  /** The sale's total, or the change of the one just paid; null: only the company's name. */
  readonly total: { readonly label: string; readonly amount: string } | null;
};

/** What Ayarlar › Cihazlar keeps, by the setting that holds it. */
type DeviceSettings = {
  readonly scanner: ScannerSettings;
  /** The label printer's system name; empty: the preview and the system's dialog. */
  readonly labelPrinter: string;
  readonly drawer: DrawerSettings;
  readonly scale: ScaleSettings;
  /** The monitor the customer looks at; empty: none. */
  readonly customerScreen: string;
};

export type {
  CustomerView,
  DeviceSettings,
  DrawerSettings,
  Printer,
  DeviceChoice,
  ScaleSettings,
};
export { ATTACHMENTS_CHANNEL, HARDWARE_CHANNELS };
