import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useNavigation,
  useReadOnly,
} from "@handijitcom/app-kit/react";
import type { FC, ReactElement } from "react";

import type { Frame } from "../kit";
import { RegisterPage } from "../register/register-page";
import type { Exchange, Route } from "../routes";
import { IdentityRules } from "../rules";
import { AccountList } from "./AccountPages";
import { DayEndList, DayEndWizard } from "./DayEndPage";
import { InvoiceList } from "./InvoicePages";
import { SaleList } from "./SalePages";

const LISTS: Readonly<
  Record<string, (props: { readonly frame: Frame }) => ReactElement>
> = {
  sales: SaleList,
  "sales-today": ({ frame }) => <SaleList frame={frame} isToday />,
  invoices: InvoiceList,
  "day-ends": DayEndList,
};

/** Kasa: the register, and what was sold, invoiced, counted and kept. */
const TillPage: FC<{
  readonly tab?: string;
  readonly exchange?: Exchange;
  /** The one kind of account the bottom bar opened Kasalar for. */
  readonly kind?: "cash" | "bank";
}> = ({ exchange, kind, tab = "register" }) => {
  const { has, term } = useEngine();
  const navigation = useNavigation<Route>();
  const frame: Frame = {
    title: term("tillMenu"),
    testId: "till",
    tabs: {
      activeId: tab,
      onChange: (id) => navigation.replace({ view: "till", tab: id }),
      items: [
        { id: "register", label: "Satış" },
        { id: "sales-today", label: "Bugünkü satışlar" },
        { id: "sales", label: "Satışlar" },
        { id: "invoices", label: "Faturalar" },
        { id: "day-ends", label: "Gün sonları" },
        { id: "accounts", label: "Kasalar" },
        ...(has("idcheck") ? [{ id: "rules", label: "Kurallar" }] : []),
      ],
    },
  };
  if (tab === "accounts")
    return <AccountList key={kind ?? "all"} frame={frame} kind={kind} />;
  const List = LISTS[tab];
  if (List !== undefined) return <List key={tab} frame={frame} />;
  if (tab === "rules") return <ListPage {...frame} panel={<IdentityRules />} />;
  return <RegisterPage frame={frame} exchange={exchange} />;
};

/** Gün sonu; reading the tills opens their day, so a read-only program shows the closed ones. */
const DayEndPage: FC = () =>
  useReadOnly() === null ? <DayEndWizard /> : <TillPage tab="day-ends" />;

export { DayEndPage, TillPage };
