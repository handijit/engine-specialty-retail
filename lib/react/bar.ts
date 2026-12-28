import type {
  BarFigureId,
  RetailProgramDefinition,
} from "@handijitcom/engine-specialty-retail";

import type { Route } from "./routes";

/** The list each figure of the bottom bar opens; the figure is that list's own total. */
const barRoutes = ({
  menu,
}: Pick<RetailProgramDefinition, "menu">): Readonly<
  Record<BarFigureId, Route>
> => ({
  "sold-today": { view: "till", tab: "sales-today" },
  cash: { view: "till", tab: "accounts", kind: "cash" },
  bank: { view: "till", tab: "accounts", kind: "bank" },
  receivable: { view: "people", tab: "debtors" },
  institutions: { view: "institutions" },
  // Where goods are not received by papers the wholesalers stand among the people.
  payable: menu.includes("receiving")
    ? { view: "suppliers" }
    : { view: "people", tab: "suppliers" },
  critical: { view: "products", tab: "critical" },
  expiring: { view: "products", tab: "expiring" },
});

export { barRoutes };
