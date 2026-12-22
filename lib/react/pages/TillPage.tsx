import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useNavigation,
  useReadOnly,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { UISize, UIVariant } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";

import type { Frame } from "../kit";
import { RegisterPanel } from "../register/register-panel";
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
  invoices: InvoiceList,
  "day-ends": DayEndList,
  accounts: AccountList,
};

/** Kasa: the register, and what was sold, invoiced, counted and kept. */
const TillPage: FC<{ readonly tab?: string; readonly exchange?: Exchange }> = ({
  exchange,
  tab = "register",
}) => {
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
        { id: "sales", label: "Satışlar" },
        { id: "invoices", label: "Faturalar" },
        { id: "day-ends", label: "Gün sonları" },
        { id: "accounts", label: "Kasalar" },
        ...(has("idcheck") ? [{ id: "rules", label: "Kurallar" }] : []),
      ],
    },
  };
  const List = LISTS[tab];
  if (List !== undefined) return <List key={tab} frame={frame} />;
  if (tab === "rules") return <ListPage {...frame} panel={<IdentityRules />} />;
  return (
    <ListPage
      {...frame}
      actions={
        <WriteButton
          type="button"
          size={UISize.MEDIUM}
          variant={UIVariant.SECONDARY}
          onClick={() => navigation.navigate({ view: "day-end" })}
        >
          Gün sonu
        </WriteButton>
      }
      panel={
        <RegisterPanel {...(exchange === undefined ? {} : { exchange })} />
      }
    />
  );
};

/** Gün sonu; reading the tills opens their day, so a read-only program shows the closed ones. */
const DayEndPage: FC = () =>
  useReadOnly() === null ? <DayEndWizard /> : <TillPage tab="day-ends" />;

export { DayEndPage, TillPage };
