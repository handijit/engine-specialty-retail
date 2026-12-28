import { checkProfile } from "@handijitcom/engine-kit";
import type {
  RecordDefinition,
  TermWords,
  TextRef,
} from "@handijitcom/engine-kit";

import { MODULE_LIST, MODULE_NEEDS } from "./modules";
import { PAYMENT_TYPES } from "./payments";
import type { PaymentId } from "./payments";
import { ALL_RECORDS } from "./records";
import { PRODUCT_FLAGS, productRecord } from "./records/catalog";
import { CONTACT_KINDS, contactRecord, CURRENCIES } from "./records/party";
import type { ContactProfile } from "./records/party";
import { accountRecord } from "./records/treasury";
import { ENGINE_TERMS } from "./terms";

type ProductFlag = (typeof PRODUCT_FLAGS)[number]["value"];

/** The sidebar's items the engine has, Bugün first and Raporlar last. */
const MENU_ITEMS = Object.freeze([
  "today",
  "till",
  "claims",
  "buyback",
  "products",
  "receiving",
  "replenish",
  "prices",
  "units",
  "repairs",
  "people",
  "campaigns",
  "periods",
  "institutions",
  "coolers",
  "staff",
  "reports",
] as const);

type MenuItemId = (typeof MENU_ITEMS)[number];

/** The figures the bottom bar can show, each of a list of the engine that opens with it. */
const BAR_FIGURES = Object.freeze([
  "sold-today",
  "cash",
  "bank",
  "receivable",
  "institutions",
  "payable",
  "critical",
  "expiring",
] as const);

type BarFigureId = (typeof BAR_FIGURES)[number];
type BarFigure = { readonly id: BarFigureId; readonly label: string };

/** Every program has a counter, a till and people who owe it. */
const DEFAULT_BAR: readonly BarFigure[] = Object.freeze([
  { id: "sold-today", label: "Bugünkü satış" },
  { id: "cash", label: "Kasa" },
  { id: "bank", label: "Banka" },
  { id: "receivable", label: "Alacak" },
  { id: "payable", label: "Borç" },
]);

/** What a program's sector file says (engine document section 8). */
type RetailProgramSpec = {
  /** The program's id at Han Dijit; it names its licence, backups and update feed. */
  readonly id: string;
  /** The name people see, ASCII. */
  readonly name: string;
  /** The logo's pictogram (`@handijitcom/program-identity`). */
  readonly glyph: string;
  /** The sidebar, in order; default every item of the engine. */
  readonly menu?: readonly MenuItemId[];
  /** The program's modules; default every module of the engine. */
  readonly modules?: readonly string[];
  /** Whom the program knows, the first a new person's; default every kind. */
  readonly contactKinds?: ContactProfile["contactKinds"];
  /** The currencies accounts are kept in, lira first; default every one. */
  readonly currencies?: ContactProfile["currencies"];
  /** The ways to pay the till offers; default every one. */
  readonly payments?: readonly PaymentId[];
  /** What a product of the program may be marked as (alcohol, medicine); default every flag. */
  readonly flags?: readonly ProductFlag[];
  /** Whether goods are sold loose: a scale's labels, quick keys and target margins; default yes. */
  readonly isLoose?: boolean;
  /**
   * Ayarlar › Firma › "KDV oranı" until the user writes another (`Pct2`): what a product whose card
   * and group say no rate is sold with; default the general rate, %20.
   */
  readonly vatRate?: number;
  /** The bottom bar's figures, in order, by the names the program gives them. */
  readonly bar?: readonly BarFigure[];
  /** The sector's words over the engine's. */
  readonly terms?: TermWords;
};

/** A program on the engine: the one object its three processes read. */
type RetailProgramDefinition = Readonly<Required<RetailProgramSpec>> & {
  readonly isModuleOn: (module: string) => boolean;
  /** The people's record with this program's kinds and currencies. */
  readonly contact: RecordDefinition;
  /** The product's record with this program's fields. */
  readonly product: RecordDefinition;
  /** Every record of the engine, those a trade changes as the program has them: its windows and its files. */
  readonly records: readonly RecordDefinition[];
  /** A word of the program; the key itself when it has none. */
  readonly term: (key: string) => string;
  /** The same for the screens: undefined when the program has none. */
  readonly lookup: (key: string) => string | undefined;
  /** A text of a definition as the user reads it: a term said in the program's words. */
  readonly text: (ref: TextRef) => string;
};

/** Builds a program from its sector's definition; a mistake in it is a `TypeError` at start. */
const defineRetailProgram = ({
  id,
  name,
  glyph,
  menu = MENU_ITEMS,
  modules = MODULE_LIST,
  contactKinds = CONTACT_KINDS.map(({ value }) => value),
  currencies = CURRENCIES,
  payments = PAYMENT_TYPES.map(({ id: payment }) => payment),
  flags = PRODUCT_FLAGS.map(({ value }) => value),
  isLoose = true,
  vatRate = 2_000,
  bar = DEFAULT_BAR,
  terms = {},
}: RetailProgramSpec): RetailProgramDefinition => {
  checkProfile(
    { menu, modules },
    {
      owner: "defineRetailProgram",
      knownItems: MENU_ITEMS,
      knownModules: MODULE_LIST,
      moduleNeeds: MODULE_NEEDS,
    }
  );
  const term = ENGINE_TERMS.of(terms);
  const contact = contactRecord({ contactKinds, currencies });
  const product = productRecord({ currencies, flags, isLoose });
  const own = [contact, product, accountRecord(currencies)];
  return Object.freeze({
    id,
    name,
    glyph,
    menu,
    modules,
    contactKinds,
    currencies,
    payments,
    flags,
    isLoose,
    vatRate,
    bar,
    contact,
    product,
    records: ALL_RECORDS.map(
      (record) => own.find(({ id }) => id === record.id) ?? record
    ),
    terms: ENGINE_TERMS.all(terms),
    isModuleOn: (module: string) => modules.includes(module),
    term,
    lookup: ENGINE_TERMS.lookup(terms),
    text: (ref: TextRef) => (typeof ref === "string" ? ref : term(ref.term)),
  });
};

export type {
  BarFigure,
  BarFigureId,
  MenuItemId,
  RetailProgramDefinition,
  RetailProgramSpec,
};
export { BAR_FIGURES, defineRetailProgram, MENU_ITEMS };
