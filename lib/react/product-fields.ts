import type { PRODUCT } from "@handijitcom/engine-specialty-retail";

import { useProgram, useSector } from "./program-context";

type Field = keyof typeof PRODUCT.fields;

/** A product's fields by the card that shows them: only what the program's trade asks for. */
const useProductFields = (): Readonly<
  Record<"card" | "gold" | "stock" | "label", readonly Field[]>
> => {
  const { flags } = useProgram();
  const { hasGold, isLoose } = useSector();
  return {
    card: [
      "name",
      "code",
      "group",
      "brand",
      "vat_rate",
      "sale_price",
      "purchase_price",
    ],
    gold: hasGold ? ["gold", "carat", "fineness", "price_key"] : [],
    stock: ["shelf", "critical", "order_multiple"],
    label: [
      ...(isLoose
        ? (["origin", "net_weight", "scale_plu"] as const satisfies Field[])
        : []),
      ...(hasGold ? [] : (["equivalent_group"] as const)),
      ...flags,
    ],
  };
};

export { useProductFields };
