import type { MenuItemId } from "@handijitcom/engine-specialty-retail";
import type { ReactNode } from "react";
import {
  Bank,
  BarChart,
  BoxSeam,
  CalendarCheck,
  CartPlus,
  CashCoin,
  CurrencyExchange,
  FileMedical,
  Gear,
  Gem,
  House,
  People,
  PersonBadge,
  Recycle,
  Tag,
  ThermometerSnow,
  Tools,
  Truck,
} from "react-bootstrap-icons";

import type { Route } from "./routes";

type MenuItem = {
  /** The program's word for it, also its page's title. */
  readonly term: string;
  readonly route: Route;
  /** The other screens the item is current on (a record's page under its list). */
  readonly matches?: readonly Route["view"][];
  readonly icon: ReactNode;
};

/** Every item of the sidebar; the program's menu names those it has, in its order. */
const MENU: Readonly<Record<MenuItemId, MenuItem>> = {
  today: { term: "todayMenu", route: { view: "today" }, icon: <House /> },
  till: {
    term: "tillMenu",
    route: { view: "till" },
    matches: ["sale", "return", "invoice", "day-end", "account"],
    icon: <CashCoin />,
  },
  claims: {
    term: "claimsMenu",
    route: { view: "claims" },
    matches: ["claim"],
    icon: <FileMedical />,
  },
  buyback: {
    term: "buybackMenu",
    route: { view: "buyback" },
    icon: <Recycle />,
  },
  products: {
    term: "productsMenu",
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
    term: "receivingMenu",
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
    term: "replenishMenu",
    route: { view: "replenish" },
    matches: ["order"],
    icon: <CartPlus />,
  },
  prices: {
    term: "pricesMenu",
    route: { view: "prices" },
    icon: <CurrencyExchange />,
  },
  units: {
    term: "unitsMenu",
    route: { view: "units" },
    matches: ["unit"],
    icon: <Gem />,
  },
  repairs: {
    term: "repairsMenu",
    route: { view: "jobs" },
    matches: ["new-job", "job"],
    icon: <Tools />,
  },
  people: {
    term: "peopleMenu",
    route: { view: "people" },
    matches: ["person"],
    icon: <People />,
  },
  campaigns: {
    term: "campaignsMenu",
    route: { view: "campaigns" },
    matches: ["campaign"],
    icon: <Tag />,
  },
  periods: {
    term: "periodsMenu",
    route: { view: "periods" },
    matches: ["period"],
    icon: <CalendarCheck />,
  },
  institutions: {
    term: "institutionsMenu",
    route: { view: "institutions" },
    matches: ["institution"],
    icon: <Bank />,
  },
  coolers: {
    term: "coolersMenu",
    route: { view: "coolers" },
    icon: <ThermometerSnow />,
  },
  staff: { term: "staffMenu", route: { view: "staff" }, icon: <PersonBadge /> },
  reports: {
    term: "reportsMenu",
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
