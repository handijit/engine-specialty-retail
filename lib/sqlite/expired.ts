import { expiryName } from "@handijitcom/engine-specialty-retail";
import type { Qty4 } from "@handijitcom/decimal";

import { refuse } from "./kit";
import type { RetailWorld, VariantHead } from "./world";

/** What a customer is about to get: a batch or a box when it is known, else a quantity. */
type Handed = {
  readonly head: VariantHead;
  readonly quantity: number;
  readonly lotId?: string | null;
  readonly serialId?: string | null;
  /** The day the package's own code says. */
  readonly expiresOn?: string | null;
};

type Expired = {
  /** Refuses goods past the day after which they may be given to nobody. */
  readonly check: (handed: Handed) => void;
  /**
   * What the cashier is told of goods past their recommended day, or past a day whose kind the
   * card does not say yet (an older file's); null when nothing is.
   */
  readonly notice: (handed: Handed) => string | null;
};

/** The day's name inside a sentence: "son tüketim tarihi". */
const nameOf = ({ expiryKind, tracking }: VariantHead): string =>
  expiryName({ expiryKind, isBox: tracking === "serial" }).toLocaleLowerCase(
    "tr-TR"
  );

/**
 * Goods past their day at the till. The batch that would leave is looked at, so a product read
 * by its plain barcode is stopped too when nothing but expired batches is left of it.
 */
const createExpired = ({
  clock,
  read,
  shop,
  stock,
}: Pick<RetailWorld, "clock" | "read" | "shop" | "stock">): Expired => {
  const dayOf = (sql: string, id: string): string | null =>
    (read.one(sql, id) as { day: string | null }).day;
  const lotDay = (lot: string): string | null =>
    dayOf("SELECT expires_on AS day FROM stock_lot WHERE id = ?", lot);

  /** The earliest day of what would leave; null when it has none. */
  const dayOfHanded = ({
    expiresOn = null,
    head,
    lotId = null,
    quantity,
    serialId = null,
  }: Handed): string | null => {
    if (expiresOn !== null) return expiresOn;
    if (serialId !== null)
      return dayOf(
        `SELECT l.expires_on AS day FROM stock_serial s LEFT JOIN stock_lot l ON l.id = s.lot_id
          WHERE s.id = ?`,
        serialId
      );
    if (lotId !== null) return lotDay(lotId);
    if (head.tracking !== "lot") return null;
    const [first] = stock.allocate({
      variantId: head.variantId,
      warehouseId: shop(),
      quantity: quantity as Qty4,
      sellableOnly: true,
    }).parts;
    if (first !== undefined) return lotDay(first.lotId as string);
    // Nothing fit to sell is left: the day of what is, if that is why.
    return dayOf(
      `SELECT MIN(l.expires_on) AS day FROM stock_balance b JOIN stock_lot l ON l.id = b.lot_key
        WHERE b.variant_id = ? AND b.quantity > 0`,
      head.variantId
    );
  };
  const isPast = (day: string | null): boolean =>
    day !== null && day < clock.today();

  return {
    check: (handed) => {
      const { head } = handed;
      if (head.expiryKind !== "use_by" || !isPast(dayOfHanded(handed))) return;
      refuse(
        "RESTRICTED",
        `${head.name}: ${nameOf(head)} geçti, satılamaz. Fire yazın ya da tedarikçiye iade edin.`,
        { field: "code", details: { reason: "expired" } }
      );
    },
    notice: (handed) => {
      const { head } = handed;
      if (head.expiryKind === "use_by" || !isPast(dayOfHanded(handed)))
        return null;
      return head.expiryKind === "best_before"
        ? `${head.name}: ${nameOf(head)} geçti. Satmadan önce ürüne bakın ve müşteriye söyleyin.`
        : `${head.name}: ${nameOf(head)} geçti. Son tüketim tarihiyse satmayın; tarihin türünü ürünün sayfasından seçin.`;
    },
  };
};

export type { Expired };
export { createExpired };
