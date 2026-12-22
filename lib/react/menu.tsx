import type { MenuItemId } from "@handijitcom/engine-specialty-retail";
import type { ReactNode } from "react";
import {
  BarChart,
  BoxSeam,
  CartPlus,
  CurrencyExchange,
  Gear,
  Gem,
  House,
  Truck,
} from "react-bootstrap-icons";

import type { Route } from "./routes";

type MenuItem = {
  readonly label: string;
  readonly route: Route;
  /** The other screens the item is current on (a record's page under its list). */
  readonly matches?: readonly Route["view"][];
  readonly icon: ReactNode;
};

/** Every item of the sidebar; the program's menu names those it has, in its order. */
const MENU: Readonly<Record<MenuItemId, MenuItem>> = {
  today: { label: "Bugün", route: { view: "today" }, icon: <House /> },
  products: {
    label: "Ürünler",
    route: { view: "products" },
    matches: [
      "product",
      "new-product",
      "bulk-prices",
      "official-prices",
      "counts",
      "new-count",
      "count",
      "return-lists",
      "return-list",
    ],
    icon: <BoxSeam />,
  },
  receiving: {
    label: "Mal kabul",
    route: { view: "receivings" },
    matches: [
      "new-receiving",
      "receiving",
      "supplier-return",
      "suppliers",
      "supplier",
    ],
    icon: <Truck />,
  },
  replenish: {
    label: "Sipariş önerisi",
    route: { view: "replenish" },
    matches: ["order"],
    icon: <CartPlus />,
  },
  units: {
    label: "Takılar",
    route: { view: "units" },
    matches: ["unit"],
    icon: <Gem />,
  },
  prices: {
    label: "Fiyatlar",
    route: { view: "prices" },
    icon: <CurrencyExchange />,
  },
  reports: {
    label: "Raporlar",
    route: { view: "reports" },
    matches: ["report"],
    icon: <BarChart />,
  },
};

const SETTINGS_ITEM = {
  id: "settings",
  route: { view: "settings" } as Route,
  matches: ["import"] as const,
  icon: <Gear />,
};

export { MENU, SETTINGS_ITEM };
