import type { JsonValue } from "@handijitcom/data";
import { SCANNER_DEFAULTS } from "@handijitcom/devices";

/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  readonly label: string;
  readonly setting: string;
  readonly marks: readonly string[];
  /** The module it belongs to: a program without it has no such text. */
  readonly module: "repairs" | "claims";
};

/**
 * The program's ready texts (ORTAK section 13: the program sends nothing, the user presses Send
 * in WhatsApp). Every text also has {müşteri}, {firma} and {telefon}.
 */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([
  {
    kind: "repairReady",
    label: "Tamir hazır",
    setting: "messaging.text.repairReady",
    marks: ["ürün", "fişNo"],
    module: "repairs",
  },
  {
    kind: "refill",
    label: "İlaç bitişi",
    setting: "messaging.text.refill",
    marks: ["tarih"],
    module: "claims",
  },
  {
    kind: "documentExpiry",
    label: "Rapor bitişi",
    setting: "messaging.text.documentExpiry",
    marks: ["tarih"],
    module: "claims",
  },
]);

/** A cooler whose temperature is written down every day; tenths of a degree. */
type Cooler = {
  readonly name: string;
  readonly min: number;
  readonly max: number;
};

/** The settings of the engine by what they decide. */
const SETTING = Object.freeze({
  /** The value (kuruş) a count's difference may reach without a reason. */
  countLimit: "limit.countDifference",
  /** The grams (`Qty4`) a repaired piece may come back lighter or heavier by without a warning. */
  repairTolerance: "repairs.tolerance",
  /** What a line or a sale may be reduced by without a reason (`Pct2`). */
  discountLimit: "limit.discount",
  /** Each person's own discount limit, by their id. */
  staffLimits: "limit.staffDiscount",
  /** The VAT rate a group gives its new products (`Pct2`), by the group's id. */
  groupVat: "catalog.groupVat",
  groupExemption: "catalog.groupExemption",
  /** How many days ahead Son kullanma looks. */
  expiryDays: "expiry.days",
  /** The label sizes, by the label's kind. */
  shelfLabel: "labels.size.shelf",
  discountLabel: "labels.size.discount",
  unitLabel: "labels.size.unit",
  usageLabel: "labels.size.usage",
  /** The coolers with their limits in tenths of a degree (`Cooler`). */
  coolers: "cooler.list",
  /** How many days before a medicine or a report runs out its patient is on the list. */
  reminderDays: "messaging.reminderDays",
  /** How a scanner is told from a person typing (`ScannerSettings`). */
  scanner: "hardware.scanner",
  /** The label printer's system name; empty: the preview and the system's print dialog. */
  labelPrinter: "hardware.labelPrinter",
  /** The receipt printer whose port opens the cash drawer (`DrawerSettings`). */
  drawer: "hardware.drawer",
  /** How the counter's scale talks (`ScaleSettings`). */
  scale: "hardware.scale",
  /** The monitor of the customer's screen, by the system's id; empty: none. */
  customerScreen: "hardware.customerScreen",
} as const);

/** The label sizes a roll comes in (`width x height`, millimetres), by the setting. */
const LABEL_SIZES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  [SETTING.shelfLabel]: ["60x40", "40x30", "80x40", "100x50"],
  [SETTING.discountLabel]: ["60x40", "40x30", "80x40"],
  [SETTING.unitLabel]: ["72x10", "60x12"],
  [SETTING.usageLabel]: ["60x40", "40x30"],
});

/** Every setting's value until the user changes it. */
const SETTING_DEFAULTS: Readonly<Record<string, JsonValue>> = Object.freeze({
  "messaging.text.repairReady":
    "Merhaba {müşteri}, {fişNo} numaralı {ürün} hazır. Fişinizle gelip alabilirsiniz. {firma}, {telefon}",
  // No medicine is named in a message (health data).
  "messaging.text.refill":
    "Merhaba {müşteri}, eczanemizden aldığınız ürünün {tarih} tarihinde bitmesi bekleniyor. Devamı için bize uğrayabilir ya da arayabilirsiniz. {firma}, {telefon}",
  "messaging.text.documentExpiry":
    "Merhaba {müşteri}, eczanemizde kayıtlı raporunuzun süresi {tarih} tarihinde doluyor. {firma}, {telefon}",
  [SETTING.countLimit]: 50_000,
  [SETTING.repairTolerance]: 2_000,
  [SETTING.discountLimit]: 1_000,
  [SETTING.staffLimits]: {},
  [SETTING.groupVat]: {},
  [SETTING.groupExemption]: {},
  [SETTING.expiryDays]: 90,
  [SETTING.shelfLabel]: "60x40",
  [SETTING.discountLabel]: "60x40",
  [SETTING.unitLabel]: "72x10",
  [SETTING.usageLabel]: "60x40",
  [SETTING.coolers]: [{ name: "Buzdolabı", min: 20, max: 80 }],
  [SETTING.reminderDays]: 7,
  [SETTING.scanner]: { ...SCANNER_DEFAULTS },
  [SETTING.labelPrinter]: "",
  [SETTING.drawer]: { host: "", port: 9_100 },
  [SETTING.scale]: { baudRate: 9_600, unit: "g" },
  [SETTING.customerScreen]: "",
});

export type { Cooler, MessageText };
export { LABEL_SIZES, MESSAGE_TEXTS, SETTING, SETTING_DEFAULTS };
