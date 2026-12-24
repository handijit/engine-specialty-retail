import { uniqueKey } from "@handijitcom/data";
import { mulDiv } from "@handijitcom/decimal";
import type { Kurus, Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import type {
  CommercialDocument,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import type { WarehouseId } from "@handijitcom/domain-stock";

import { GOLD_BASE_CODE } from "./sales";
import { DOCUMENT_SOURCE } from "./sources";
import type { GoodsMoves } from "./goods";
import type { RetailWorld, StoredRow, VariantHead } from "./world";

const ONE = 10_000;
const VARIANT = "product.variant";
/** What a purchase without VAT is kept with when neither the supplier's file nor the card says why. */
const NO_VAT_REASON = "351";

/** The number series the engine numbers its own purchase documents from. */
const SERIES = [
  { prefix: "ALS", name: "Alış faturası", documentType: "purchase_invoice" },
  { prefix: "SIP", name: "Tedarikçi siparişi", documentType: "purchase_order" },
  { prefix: "IAD", name: "Alış iadesi", documentType: "purchase_return" },
] as const;

/** What a supplier's invoice says of a line, kept with it (`priceBasis`). */
type LineOrigin = {
  readonly name: string;
  readonly sellerCode: string | null;
  readonly gtin: string | null;
  /** `Qty4`: the product's own units in one of the invoice's (a carton of 24). */
  readonly factor: number;
  /** The supplier's list has no VAT rate: the product chosen for the line brings its card's. */
  readonly takesCardVat?: boolean;
};

/** A line as a file or a page gives it. */
type AskedLine = {
  readonly head: VariantHead | null;
  readonly quantity: number;
  /** `Price4` without VAT. */
  readonly unitPrice: number;
  readonly discountRate?: number;
  readonly discountAmount?: number;
  readonly vatRate: number;
  /** What VAT is taken on when the supplier's file has less than the whole amount (gold). */
  readonly specialVatBase?: number | null;
  /** The taxes beside VAT and the withheld VAT the supplier wrote on the line. */
  readonly taxes?: Pick<LineInput, "otherTaxes" | "otv" | "withholding">;
  readonly origin?: LineOrigin;
};

/** A price without the VAT it includes, and the reverse. */
const withoutVat = (price: number, vatRate: number): Price4 =>
  mulDiv(price, 10_000, 10_000 + vatRate) as Price4;
/**
 * The rate a purchase is written with when its supplier's file does not say: VAT on gold is on its
 * labour alone, so the whole price takes none.
 */
const purchaseVat = ({
  gold,
  purchaseVatRate,
}: Pick<VariantHead, "gold" | "purchaseVatRate">): number =>
  gold === null ? purchaseVatRate : 0;
/** What the card's purchase price comes to without VAT. */
const cardCost = (head: VariantHead): Price4 =>
  withoutVat(head.purchasePrice ?? 0, purchaseVat(head));
const withVat = (price: number, vatRate: number): Price4 =>
  mulDiv(price, 10_000 + vatRate, 10_000) as Price4;

type ReturnLine = {
  readonly head: VariantHead;
  readonly quantity: number;
  readonly lotId: string | null;
  readonly serialId: string | null;
  /** `Price4` without VAT; default what the goods cost. */
  readonly unitPrice?: number | undefined;
};

type SendBack = {
  readonly supplier: string;
  readonly lines: readonly ReturnLine[];
  readonly date?: string;
  readonly note?: string;
  readonly warehouse?: WarehouseId;
};

/** The VAT a line without a special base is bought with, and why it has none. */
const vatOf = (
  head: VariantHead | null,
  vatRate: number,
  exemptionCode: string | null = null
): Pick<LineInput, "exemptionCode" | "vatRate"> => ({
  vatRate: vatRate as Pct2,
  exemptionCode:
    vatRate === 0
      ? (exemptionCode ?? head?.exemptionCode ?? NO_VAT_REASON)
      : null,
});

type Purchases = {
  /** The series of the purchase documents, made once for the file. */
  readonly installSeries: () => void;
  readonly lineInput: (line: AskedLine) => LineInput;
  readonly originOf: (line: {
    readonly priceBasis: unknown;
  }) => LineOrigin | null;
  readonly factorOf: (line: { readonly priceBasis: unknown }) => number;
  /** What one of a product costs us now, without VAT: its stock's average, else its card. */
  readonly costOf: (head: VariantHead) => Price4;
  /** A return to a supplier made final: the goods leave and what we owe falls. */
  readonly sendBack: (asked: SendBack) => CommercialDocument;
  /** The contact a tax number or a name belongs to. */
  readonly supplierOf: (
    taxNumber: string | null,
    name: string
  ) => string | null;
};

/** What the modules that buy and send back share: the lines, the series and a return. */
const createPurchases = (
  world: RetailWorld,
  { goods }: { readonly goods: GoodsMoves }
): Purchases => {
  const { clock, documents, stock } = world;

  /** The series of the purchase documents, made once for the file. */
  const installSeries = (): void => {
    for (const series of SERIES)
      if (
        documents.series.list({ documentType: series.documentType }).length ===
        0
      )
        documents.series.create({ ...series, isDefault: true });
  };

  const lineInput = ({
    discountAmount = 0,
    discountRate = 0,
    head,
    origin,
    quantity,
    specialVatBase = null,
    taxes = {},
    unitPrice,
    vatRate,
  }: AskedLine): LineInput => ({
    item: head === null ? null : { type: VARIANT, id: head.variantId },
    itemCode: head?.code ?? origin?.sellerCode ?? null,
    description: (head ?? (origin as LineOrigin)).name,
    quantity: quantity as Qty4,
    unitPrice: unitPrice as Price4,
    discountRates: discountRate === 0 ? [] : [discountRate as Pct2],
    discountAmount: discountAmount as Kurus,
    ...vatOf(head, vatRate),
    ...taxes,
    specialVatBase: specialVatBase as Kurus | null,
    ...(vatRate === 0 || specialVatBase === null
      ? {}
      : { exemptionCode: GOLD_BASE_CODE }),
    tracksStock: head !== null,
    warehouse: { type: "stock.warehouse", id: world.shop() },
    priceBasis: origin === undefined ? null : { ...origin },
  });

  const originOf = (line: {
    readonly priceBasis: unknown;
  }): LineOrigin | null => line.priceBasis as LineOrigin | null;
  const factorOf = (line: { readonly priceBasis: unknown }): number =>
    originOf(line)?.factor ?? ONE;

  /** What one of a product costs us now, without VAT: its stock's average, else its card. */
  const costOf = (head: VariantHead): Price4 => {
    const average = stock.averageCost(head.variantId);
    if (average > 0) return average;
    return cardCost(head);
  };

  /** A return to a supplier made final: the goods leave and what we owe falls. */
  const sendBack = ({
    date = clock.today(),
    lines,
    note = "",
    supplier,
    warehouse = world.shop(),
  }: SendBack): CommercialDocument => {
    const draft = documents.createDraft({
      type: "purchase_return",
      date,
      accountId: world.accountOf(supplier),
      note: note === "" ? null : note,
      lines: lines.map(({ head, quantity, unitPrice }) =>
        lineInput({
          head,
          quantity,
          unitPrice: unitPrice ?? costOf(head),
          vatRate: purchaseVat(head),
        })
      ),
    });
    const final = documents.finalize(draft.id, draft.version);
    goods.leave(
      { type: DOCUMENT_SOURCE, id: final.id },
      lines.map(({ head, lotId, quantity, serialId }) => ({
        head,
        warehouse,
        quantity,
        lotId,
        serialId,
        kind: "purchase_return",
      }))
    );
    return final;
  };

  /** The contact a tax number or a name belongs to. */
  const supplierOf = (taxNumber: string | null, name: string): string | null =>
    world.read.one<{ id: string }>(
      `SELECT id FROM party_contact WHERE deleted_at IS NULL AND tax_number = ? AND tax_number <> ''
        ORDER BY created_at LIMIT 1`,
      taxNumber
    )?.id ??
    world.read
      .all<StoredRow & { readonly name: string }>(
        "SELECT id, name FROM party_contact WHERE deleted_at IS NULL"
      )
      .find((row) => uniqueKey(row.name) === uniqueKey(name))?.id ??
    null;

  return {
    costOf,
    factorOf,
    installSeries,
    lineInput,
    originOf,
    sendBack,
    supplierOf,
  };
};

export type { AskedLine, LineOrigin, Purchases, ReturnLine };
export { cardCost, createPurchases, purchaseVat, vatOf, withVat };
