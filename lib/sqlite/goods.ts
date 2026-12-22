import type { Qty4 } from "@handijitcom/decimal";
import type {
  LotId,
  MovementInput,
  MovementKind,
  MovementSource,
  ReasonId,
  SerialId,
  WarehouseId,
} from "@handijitcom/domain-stock";
import { isStockError } from "@handijitcom/domain-stock";

import type { Expired } from "./expired";
import { refuse } from "./kit";
import { HAND_SOURCE } from "./sources";
import type { RetailWorld, VariantHead } from "./world";

const ONE = 10_000;

/** Goods leaving a warehouse: how many, or which batch or piece. */
type Leaving = {
  readonly head: VariantHead;
  readonly warehouse: WarehouseId;
  readonly quantity: number;
  readonly lotId?: string | null;
  readonly serialId?: string | null;
  readonly kind: MovementKind;
  readonly reasonId?: string | null;
  readonly note?: string;
  readonly lineId?: string | null;
  /**
   * A sale: only goods fit to sell, and what the records do not show leaves all the same. The
   * customer holds it; a count puts the records right. A batch and a piece must be there.
   */
  readonly isSale?: boolean;
};

type Part = {
  readonly lotId: LotId | null;
  readonly serialId: SerialId | null;
  readonly quantity: Qty4;
};

type GoodsMoves = {
  /** A movement written by hand has a number of its own, which takes it back. */
  readonly handSource: () => MovementSource;
  /** Takes goods out of a warehouse, all of them or none; what left, batch by batch. */
  readonly leave: (
    source: MovementSource,
    lines: readonly Leaving[]
  ) => readonly Part[];
};

/** The quantity as a sentence writes it: 1,5 kg. */
const said = (quantity: number, unit: string): string =>
  `${(quantity / ONE).toLocaleString("tr-TR", { maximumFractionDigits: 4 })} ${unit}`;

/** domain-stock's refusal of a piece that has left already, in the engine's word for it. */
const soldRefusal = (error: unknown): unknown => {
  if (!isStockError(error) || error.details.reason !== "already_sold")
    return error;
  try {
    return refuse("ALREADY_SOLD", error.message, { field: "serial" });
  } catch (own) {
    return own;
  }
};

/**
 * Stock movements every module makes the same way: the batch that expires first leaves first, a
 * piece leaves by its number, and nothing leaves a warehouse that does not hold it.
 */
const createGoods = (
  { sequences, stock }: Pick<RetailWorld, "sequences" | "stock">,
  { expired }: { readonly expired: Expired }
): GoodsMoves => {
  /** A movement written by hand has a number of its own, which takes it back. */
  const handSource = (): MovementSource => ({
    type: HAND_SOURCE,
    id: sequences.next(HAND_SOURCE, { prefix: "SH", width: 6 }).text,
  });
  const leave = (
    source: MovementSource,
    lines: readonly Leaving[]
  ): readonly Part[] => {
    // What earlier lines of the same post took is not there for the next.
    const taken = new Map<string, number>();
    const parts: Part[] = [];
    try {
      stock.post(
        source,
        lines.flatMap(
          ({
            head,
            isSale = false,
            kind,
            lineId = null,
            lotId = null,
            note = "",
            quantity,
            reasonId = null,
            serialId = null,
            warehouse,
          }): MovementInput[] => {
            // Whether it is sold or lent, a customer gets nothing past its day.
            const isForCustomer = isSale || kind === "custody_out";
            if (isForCustomer)
              expired.check({ head, quantity, lotId, serialId });
            const base = {
              variantId: head.variantId,
              warehouseId: warehouse,
              direction: -1 as const,
              kind,
              note,
              reasonId: reasonId as ReasonId | null,
              sourceLineId: lineId,
            };
            if (head.tracking === "serial") {
              if (serialId === null)
                return refuse(
                  "INVALID",
                  `${head.name} tek tek izleniyor: çıkan parçayı okutun.`,
                  { field: "serial" }
                );
              parts.push({
                lotId: null,
                serialId: serialId as SerialId,
                quantity: ONE as Qty4,
              });
              return [
                {
                  ...base,
                  quantity: ONE as Qty4,
                  serialId: serialId as SerialId,
                  locationId: stock.serials.locationOf(
                    serialId as SerialId,
                    warehouse
                  ),
                },
              ];
            }
            const {
              missing,
              onHand,
              parts: found,
            } = stock.allocate({
              variantId: head.variantId,
              warehouseId: warehouse,
              quantity: quantity as Qty4,
              lotId: lotId as LotId | null,
              ...(isForCustomer ? { sellableOnly: true } : { returning: true }),
              taken,
            });
            const isShortSale = isSale && head.tracking === "none";
            if (missing > 0 && !isShortSale)
              refuse(
                "INVALID",
                `${head.name}: depoda ${said(onHand, head.unit)} var.`,
                {
                  field: "quantity",
                  details: { reason: "shortage", onHand },
                }
              );
            const all =
              missing > 0
                ? [
                    ...found,
                    { lotId: null, locationId: null, quantity: missing },
                  ]
                : found;
            return all.map((part) => {
              parts.push({ ...part, serialId: null });
              return {
                ...base,
                quantity: part.quantity,
                lotId: part.lotId,
                locationId: part.locationId,
              };
            });
          }
        )
      );
    } catch (error) {
      throw soldRefusal(error);
    }
    return parts;
  };
  return { handSource, leave };
};

export type { GoodsMoves, Leaving, Part };
export { createGoods, said };
