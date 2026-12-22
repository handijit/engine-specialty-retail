import { uniqueKey } from "@handijitcom/data";
import type { ProductUnitId, VariantId } from "@handijitcom/domain-product";
import { mulDiv } from "@handijitcom/decimal";
import { parseGs1 } from "@handijitcom/print";

import type { RetailWorld, VariantHead } from "./world";

/** What a scanned code is (engine document section 5.2, `catalog.scan.resolve`). */
type ScanKind =
  "unit" | "gs1" | "discount" | "barcode" | "carton" | "scale_label";

/** A read code as a product: how much of it, and which piece, box or batch. */
type Scanned = {
  readonly kind: ScanKind;
  readonly code: string;
  readonly variant: VariantHead;
  /** `Qty4` of the product's own unit: a carton's pieces, a scale label's weight. */
  readonly quantity: number;
  /** `Kurus` the label itself says; the price is not asked again. */
  readonly amount: number | null;
  readonly unitId: string | null;
  readonly serialNo: string | null;
  readonly lotNo: string | null;
  readonly lotId: string | null;
  readonly expiresOn: string | null;
  /** The carton's multiplier when it is one. */
  readonly productUnitId: ProductUnitId | null;
  readonly gtin: string | null;
};

const ONE = 10_000;

/** A GTIN as the barcodes it may be registered under: 14, 13, 12 and 8 digits. */
const gtinForms = (gtin: string): readonly string[] => [
  gtin,
  ...[13, 12, 8].flatMap((length) => {
    const lead = gtin.slice(0, gtin.length - length);
    return /^0+$/.test(lead) ? [gtin.slice(-length)] : [];
  }),
];

/**
 * Reads a code in the one order the engine has: a piece's own code, a discount label's code, a
 * GS1 data matrix, a registered barcode (a carton's gives its pieces), then a scale label.
 */
const createScan = ({
  headOf,
  product,
  read,
}: Pick<RetailWorld, "headOf" | "product" | "read">) => {
  const plain = {
    amount: null,
    unitId: null,
    serialNo: null,
    lotNo: null,
    lotId: null,
    expiresOn: null,
    productUnitId: null,
    gtin: null,
  } as const;
  return (raw: string): Scanned | null => {
    const code = raw.trim();
    if (code === "") return null;
    const key = uniqueKey(code);
    const piece = read.one<{ id: string; variant: VariantId; serial: string }>(
      `SELECT u.id AS id, u.variant_id AS variant, s.serial_no AS serial FROM retail_unit u
        JOIN stock_serial s ON s.id = u.serial_id
        WHERE u.code_key = ? AND u.deleted_at IS NULL`,
      key
    );
    if (piece !== undefined)
      return {
        ...plain,
        kind: "unit",
        code,
        variant: headOf(piece.variant),
        quantity: ONE,
        unitId: piece.id,
        serialNo: piece.serial,
      };
    const reduced = read.one<{
      variant: string;
      lot: string | null;
      lotNo: string | null;
      expires: string | null;
    }>(
      `SELECT d.price_key AS variant, d.lot_id AS lot, l.lot_no AS lotNo, l.expires_on AS expires
        FROM retail_daily_price d LEFT JOIN stock_lot l ON l.id = d.lot_id
        WHERE d.code_key = ? AND d.deleted_at IS NULL ORDER BY d.priced_on DESC LIMIT 1`,
      key
    );
    if (reduced !== undefined)
      return {
        ...plain,
        kind: "discount",
        code,
        variant: headOf(reduced.variant),
        quantity: ONE,
        lotId: reduced.lot,
        lotNo: reduced.lotNo,
        expiresOn: reduced.expires,
      };
    const gs1 = parseGs1(raw);
    if (gs1.ok && gs1.data.gtin !== undefined) {
      const { expiry, gtin, lot, serial } = gs1.data;
      for (const form of gtinForms(gtin)) {
        const found = product.barcodes.lookup(form);
        if (!found.found) continue;
        const stored =
          lot === undefined
            ? undefined
            : read.one<{ id: string }>(
                `SELECT id FROM stock_lot WHERE product_id = ? AND lot_no = ? AND deleted_at IS NULL`,
                found.productId,
                lot
              );
        return {
          ...plain,
          kind: "gs1",
          code,
          variant: headOf(found.variantId),
          quantity: found.factor,
          serialNo: serial ?? null,
          lotNo: lot ?? null,
          lotId: stored?.id ?? null,
          expiresOn: expiry ?? null,
          productUnitId: found.productUnitId,
          gtin,
        };
      }
      if (gs1.data.elements.length > 1) return null;
    }
    const found = product.barcodes.resolve(code);
    if (!found.found) return null;
    const variant = headOf(found.variantId);
    if (found.label === null)
      return {
        ...plain,
        kind: found.productUnitId === null ? "barcode" : "carton",
        code,
        variant,
        quantity: found.factor,
        productUnitId: found.productUnitId,
      };
    const { amount, quantity } = found.label;
    // A label with the amount only: the quantity comes from the price the shop has now.
    const bought =
      quantity ??
      (variant.salePrice === null || variant.salePrice === 0
        ? 0
        : mulDiv(amount as number, 100 * ONE, variant.salePrice));
    return {
      ...plain,
      kind: "scale_label",
      code,
      variant,
      quantity: bought,
      amount,
    };
  };
};

type Scan = ReturnType<typeof createScan>;

export type { Scan, ScanKind, Scanned };
export { createScan };
