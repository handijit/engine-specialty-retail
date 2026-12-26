import type { PRODUCT } from "@handijitcom/engine-specialty-retail";

import { useProgram } from "./program-context";

type Field = keyof typeof PRODUCT.fields;

/** A product's fields by the card that shows them: only what the program's trade asks for. */
const useProductFields = (): Readonly<
  Record<"card" | "gold" | "stock" | "label", readonly Field[]>
> => {
  const { product } = useProgram();
  const only = (...fields: readonly Field[]): readonly Field[] =>
    fields.filter((field) => field in product.fields);
  return {
    card: [
      "name",
      "group",
      "code",
      "brand",
      "sale_price",
      "purchase_price",
      "vat_rate",
      "exemption",
    ],
    gold: only("gold", "carat", "fineness", "price_key"),
    stock: ["shelf", "critical", "order_multiple"],
    label: only(
      "origin",
      "net_weight",
      "scale_plu",
      "equivalent_group",
      "alcohol",
      "tobacco",
      "medicine",
      "controlled",
      "controlled_from",
      "cold_chain"
    ),
  };
};

export { useProductFields };
