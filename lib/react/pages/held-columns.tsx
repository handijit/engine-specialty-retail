import { Reference } from "@handijitcom/app-kit/react";
import type { useOpen } from "@handijitcom/app-kit/react";
import { ITEM_DEBT_KINDS } from "@handijitcom/engine-specialty-retail";
import { formatDate } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";

import { labelOf, quantity } from "../kit";
import type { Route } from "../routes";

type HeldRow = {
  readonly product: string;
  readonly product_name: string;
  readonly kind: string;
  readonly quantity: number;
  readonly opened_on: string;
};

/** What is kept for somebody or was given short, as its list and the person's page both show it. */
const heldColumns = <Each extends HeldRow>(
  open: ReturnType<typeof useOpen<Route>>
): readonly DataTableColumn<Each>[] => [
  {
    key: "product",
    isWrapped: true,
    label: "Ürün",
    isAlwaysVisible: true,
    render: ({ product, product_name }) => (
      <Reference text={product_name} onOpen={open("product", product)} />
    ),
  },
  {
    key: "kind",
    label: "Tür",
    render: ({ kind }) => labelOf(ITEM_DEBT_KINDS, kind),
  },
  {
    key: "quantity",
    label: "Miktar",
    isNumeric: true,
    render: (row) => quantity(row.quantity),
  },
  {
    key: "opened",
    label: "Tarih",
    render: ({ opened_on }) => formatDate(opened_on),
  },
];

export { heldColumns };
