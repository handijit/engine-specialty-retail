import { uniqueKey } from "@handijitcom/data";
import { parseDecimalText } from "@handijitcom/decimal";

/** A spreadsheet cell as app-kit's `transfer.readSheet` hands it to the page. */
type SheetCell = string | number | boolean | null;

/** One line of a supplier's list or of an invoice kept as a spreadsheet. */
type SheetLine = {
  readonly code: string;
  readonly name: string;
  /** `Qty4`. */
  readonly quantity: number;
  /** `Price4` without VAT; null when the column is missing or the cell is empty. */
  readonly unitPrice: number | null;
  /** `Price4` the consumer pays, or the file's only price; null when it has none. */
  readonly price: number | null;
  /** `Pct2`. */
  readonly discountRate: number;
  /** `Pct2`; null when the sheet does not say. */
  readonly vatRate: number | null;
};

type Column =
  "code" | "name" | "quantity" | "unitPrice" | "salePrice" | "discount" | "vat";
/** What a file has to say about every product in it. */
type Needed = "quantity" | "price";

/** The words a heading says a column with. */
const HEADINGS: Readonly<Record<Column, readonly string[]>> = {
  code: ["barkod", "barkod no", "ürün kodu", "stok kodu", "kod", "gtin"],
  name: ["ürün", "ürün adı", "ad", "açıklama", "mal hizmet", "cinsi"],
  quantity: ["miktar", "adet", "mik", "miktarı"],
  unitPrice: ["birim fiyat", "birim fiyatı", "fiyat", "alış fiyatı"],
  salePrice: [
    "satış fiyatı",
    "perakende satış fiyatı",
    "perakende fiyat",
    "psf",
  ],
  discount: ["iskonto", "iskonto %", "isk", "indirim", "iskonto oranı"],
  vat: ["kdv", "kdv %", "kdv oranı"],
};

/** The rows looked through for the heading: a file may start with the firm's own lines. */
const HEADING_ROWS = 20;

const keyOf = (cell: SheetCell): string =>
  uniqueKey(
    String(cell ?? "")
      .replace(/[()]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );

const WORDS = Object.fromEntries(
  Object.entries(HEADINGS).map(([column, words]) => [
    column,
    new Set(words.map((word) => uniqueKey(word))),
  ])
) as Record<Column, Set<string>>;

const columnsOf = (
  row: readonly SheetCell[]
): Partial<Record<Column, number>> => {
  const found: Partial<Record<Column, number>> = {};
  row.forEach((cell, index) => {
    const key = keyOf(cell);
    for (const column of Object.keys(WORDS) as Column[])
      if (found[column] === undefined && WORDS[column].has(key))
        found[column] = index;
  });
  return found;
};

/** A cell as a scaled whole number; null when it is not a number. */
const scaledOf = (
  cell: SheetCell | undefined,
  digits: number
): number | null => {
  if (cell === null || cell === undefined || cell === "") return null;
  const typed = String(cell).replace(/\s|TL|₺|%/gi, "");
  // 1.250,50 as people write it; a cell without a comma is already 1250.5.
  const text = typed.includes(",")
    ? typed.replaceAll(".", "").replace(",", ".")
    : typed;
  return parseDecimalText(text, digits)?.value ?? null;
};

/** The lines of a sheet; null when it has no code or name beside what is needed. */
const sheetLines = (
  sheet: readonly (readonly SheetCell[])[],
  needed: Needed = "quantity"
): readonly SheetLine[] | null => {
  const at = sheet.slice(0, HEADING_ROWS).findIndex((row) => {
    const found = columnsOf(row);
    return (
      (needed === "quantity"
        ? found.quantity
        : (found.salePrice ?? found.unitPrice)) !== undefined &&
      (found.code !== undefined || found.name !== undefined)
    );
  });
  if (at < 0) return null;
  const columns = columnsOf(sheet[at] as readonly SheetCell[]);
  const cell = (row: readonly SheetCell[], column: Column) =>
    columns[column] === undefined ? undefined : row[columns[column]];
  return sheet.slice(at + 1).flatMap((row) => {
    const code = String(cell(row, "code") ?? "").trim();
    const name = String(cell(row, "name") ?? "").trim();
    const unitPrice = scaledOf(cell(row, "unitPrice"), 4);
    const price = scaledOf(cell(row, "salePrice"), 4) ?? unitPrice;
    const quantity = scaledOf(cell(row, "quantity"), 4) ?? 0;
    const said = needed === "quantity" ? quantity : (price ?? 0);
    if ((code === "" && name === "") || said <= 0) return [];
    return [
      {
        code,
        name,
        quantity,
        unitPrice,
        price,
        discountRate: scaledOf(cell(row, "discount"), 2) ?? 0,
        vatRate: scaledOf(cell(row, "vat"), 2),
      },
    ];
  });
};

export type { SheetCell, SheetLine };
export { sheetLines };
