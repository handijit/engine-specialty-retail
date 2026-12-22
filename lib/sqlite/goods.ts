import type { Price4, Qty4 } from "@handijitcom/decimal";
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

import { refuse } from "./kit";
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
  readonly unitCost?: Price4;
  readonly lineId?: string | null;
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
const createGoods = ({
  sequences,
  stock,
}: Pick<RetailWorld, "sequences" | "stock">): GoodsMoves => {
  /** A movement written by hand has a number of its own, which takes it back. */
  const handSource = (): MovementSource => ({
    type: "retail.movement",
    id: sequences.next("retail.movement", { prefix: "SH", width: 6 }).text,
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
            kind,
            lineId = null,
            lotId = null,
            note = "",
            quantity,
            reasonId = null,
            serialId = null,
            unitCost,
            warehouse,
          }): MovementInput[] => {
            const base = {
              variantId: head.variantId,
              warehouseId: warehouse,
              direction: -1 as const,
              kind,
              note,
              reasonId: reasonId as ReasonId | null,
              sourceLineId: lineId,
              ...(unitCost === undefined ? {} : { unitCost }),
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
              returning: true,
              taken,
            });
            if (missing > 0)
              refuse(
                "INVALID",
                `${head.name}: depoda ${said(onHand, head.unit)} var.`,
                {
                  field: "quantity",
                  details: { reason: "shortage", onHand },
                }
              );
            return found.map((part) => {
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
