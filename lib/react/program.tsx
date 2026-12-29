import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  DayStart,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import type { GuidedTour, SearchHit } from "@handijitcom/app-kit/react";
import type {
  MenuItemId,
  RetailProgramDefinition,
} from "@handijitcom/engine-specialty-retail";
import { useMemo, useState } from "react";
import type { FC, ReactNode } from "react";

import { barOf } from "./bar";
import { DevicesProvider } from "./devices";
import { helpOf } from "./help";
import { MENU, SETTINGS_ITEM } from "./menu";
import { AccountPage } from "./pages/AccountPages";
import { BulkPricesPage } from "./pages/BulkPricesPage";
import { BuybackPage } from "./pages/BuybackPage";
import { CampaignPage, CampaignsPage } from "./pages/CampaignPages";
import { ClaimPage, ClaimsPage } from "./pages/ClaimPages";
import { CoolersPage } from "./pages/CoolersPage";
import { CountPage } from "./pages/CountPage";
import { CountsPage, NewCountPage } from "./pages/CountsPage";
import { InstitutionPage, InstitutionsPage } from "./pages/InstitutionPages";
import { InvoicePage } from "./pages/InvoicePages";
import { JobPage, JobsPage, NewJobPage } from "./pages/JobPages";
import { NewProductPage } from "./pages/NewProductPage";
import { OfficialPricesPage } from "./pages/OfficialPricesPage";
import { PeoplePage, PersonPage } from "./pages/PeoplePages";
import { PeriodPage, PeriodsPage } from "./pages/PeriodPages";
import { PricesPage } from "./pages/PricesPage";
import { ProductPage } from "./pages/ProductPage";
import { ProductsPage } from "./pages/ProductsPage";
import { ReceivingPage } from "./pages/ReceivingPage";
import { NewReceivingPage, ReceivingsPage } from "./pages/ReceivingsPage";
import { OrderPage, ReplenishPage } from "./pages/ReplenishPages";
import { ReportDetailScreen, ReportsScreen } from "./pages/ReportsScreen";
import {
  ReturnListPage,
  ReturnListsPage,
  SupplierReturnPage,
} from "./pages/ReturnPages";
import { ReturnPage, SalePage } from "./pages/SalePages";
import { SettingsScreen } from "./pages/SettingsScreen";
import { StaffPage } from "./pages/StaffPage";
import { SupplierPage, SuppliersPage } from "./pages/SupplierPages";
import { DayEndPage, TillPage } from "./pages/TillPage";
import { TodayPage } from "./pages/TodayPage";
import { UnitPage, UnitsPage } from "./pages/UnitPages";
import { ProgramContext } from "./program-context";
import { isWriteRoute } from "./routes";
import type { Route } from "./routes";
import { BulkPriceRunProvider, BulkPriceRunStart } from "./bulk-price-run";
import { GlobalScan, ScannerProvider } from "./scan";
import { toursOf } from "./tours";

type RetailProgramProps = {
  readonly program: RetailProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
  /** The guided tours of the tasks only this program has; Yardım lists them after the engine's. */
  readonly tours?: readonly GuidedTour<Route>[];
};

const NO_TOURS: readonly GuidedTour<Route>[] = [];

/** The tab a route names, for a page that keeps its own first tab otherwise. */
const tabOf = ({ tab }: { readonly tab?: string }): { tab?: string } =>
  tab === undefined ? {} : { tab };

/** A search result's page, by the kind the engine gives it. */
const PAGES = {
  sale: "sale",
  claim: "claim",
  job: "job",
  contact: "person",
  product: "product",
  unit: "unit",
  supplier: "supplier",
  count_session: "count",
  receiving: "receiving",
  purchase_order: "order",
  return_list: "return-list",
} as const;
const routeOf = ({ id, kind }: SearchHit): Route | null =>
  kind in PAGES
    ? { view: PAGES[kind as keyof typeof PAGES], id: String(id) }
    : null;

/** The sidebar in the program's words; a page with no item of its own is under its nearest. */
const itemsOf = ({ currencies, menu, term }: RetailProgramDefinition) => {
  // A goldsmith's wholesalers and workshops are on the people's list, not a tab of the deliveries.
  const isGold = currencies.includes("HAS-G");
  const matchesOf = (id: MenuItemId) => [
    ...(MENU[id].matches ?? []).filter(
      (view) => view !== "supplier" || !isGold
    ),
    ...(isGold && id === "people" ? (["supplier"] as const) : []),
  ];
  const homeless = (id: MenuItemId, home: MenuItemId) =>
    menu.includes(id)
      ? []
      : [
          {
            home,
            views: [MENU[id].route.view, ...matchesOf(id)],
          },
        ];
  const moved = [
    ...homeless("products", "units"),
    ...homeless("receiving", "units"),
    ...homeless("replenish", "receiving"),
  ];
  return menu.map((id) => {
    const { icon, route, term: word } = MENU[id];
    return {
      id,
      label: term(word),
      icon,
      route,
      matches: [
        ...matchesOf(id),
        ...moved.flatMap(({ home, views }) => (home === id ? views : [])),
      ],
    };
  });
};

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const RetailProgram: FC<RetailProgramProps> = ({
  program,
  bridge,
  tours = NO_TOURS,
}) => {
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  // An import may be taken back from its message while another screen is open: that screen is
  // then drawn again and reads what is left.
  const [imports, setImports] = useState(0);
  const bar = useMemo(() => barOf(program), [program]);
  const items = useMemo(() => itemsOf(program), [program]);
  const help = useMemo(() => helpOf(program), [program]);
  const guides = useMemo(() => toursOf(program, tours), [program, tours]);
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  const kindLabels = {
    sale: program.term("sale"),
    claim: program.term("claim"),
    job: program.term("job"),
    contact: program.term("contact"),
    product: program.term("product"),
    unit: program.term("unit"),
    supplier: program.term("supplier"),
    count_session: program.term("countSession"),
    receiving: program.term("receiving"),
    purchase_order: program.term("purchaseOrder"),
    return_list: program.term("returnList"),
  };
  const screenOf = (route: Route): ReactNode => {
    switch (route.view) {
      case "today":
        return <TodayPage key={imports} />;
      case "till":
        return (
          <TillPage
            {...(route.kind === undefined ? {} : { kind: route.kind })}
            {...tabOf(route)}
            {...(route.exchange === undefined
              ? {}
              : { exchange: route.exchange })}
          />
        );
      case "sale":
        return <SalePage key={route.id} id={route.id} />;
      case "return":
        return (
          <ReturnPage
            {...(route.sale === undefined ? {} : { sale: route.sale })}
            isWhole={route.isWhole === true}
          />
        );
      case "invoice":
        return <InvoicePage key={route.id} id={route.id} />;
      case "day-end":
        return <DayEndPage />;
      case "account":
        return <AccountPage key={route.id} id={route.id} />;
      case "buyback":
        return <BuybackPage />;
      case "people":
        return <PeoplePage key={imports} {...tabOf(route)} />;
      case "person":
        return <PersonPage key={route.id} id={route.id} {...tabOf(route)} />;
      case "campaigns":
        return <CampaignsPage {...tabOf(route)} />;
      case "campaign":
        return <CampaignPage key={route.id} id={route.id} />;
      case "staff":
        return <StaffPage {...tabOf(route)} />;
      case "jobs":
        return <JobsPage {...tabOf(route)} />;
      case "new-job":
        return (
          <NewJobPage
            {...(route.contact === undefined ? {} : { contact: route.contact })}
          />
        );
      case "job":
        return <JobPage key={route.id} id={route.id} />;
      case "claims":
        return (
          <ClaimsPage
            {...tabOf(route)}
            isNew={route.isNew === true}
            {...(route.patient === undefined ? {} : { patient: route.patient })}
          />
        );
      case "claim":
        return <ClaimPage key={route.id} id={route.id} />;
      case "periods":
        return <PeriodsPage {...tabOf(route)} />;
      case "period":
        return <PeriodPage key={route.id} id={route.id} />;
      case "institutions":
        return <InstitutionsPage />;
      case "institution":
        return <InstitutionPage key={route.id} id={route.id} />;
      case "coolers":
        return <CoolersPage {...tabOf(route)} />;
      case "products":
        return <ProductsPage key={imports} {...tabOf(route)} />;
      case "product":
        return <ProductPage key={route.id} id={route.id} {...tabOf(route)} />;
      case "new-product":
        return (
          <NewProductPage
            {...(route.barcode === undefined ? {} : { barcode: route.barcode })}
          />
        );
      case "bulk-prices":
        return <BulkPricesPage {...tabOf(route)} />;
      case "official-prices":
        return <OfficialPricesPage />;
      case "counts":
        return <CountsPage />;
      case "new-count":
        return <NewCountPage />;
      case "count":
        return <CountPage key={route.id} id={route.id} {...tabOf(route)} />;
      case "receivings":
        return <ReceivingsPage key={imports} {...tabOf(route)} />;
      case "new-receiving":
        return (
          <NewReceivingPage
            {...(route.order === undefined ? {} : { order: route.order })}
            {...(route.supplier === undefined
              ? {}
              : { supplier: route.supplier })}
          />
        );
      case "receiving":
        return <ReceivingPage key={route.id} id={route.id} {...tabOf(route)} />;
      case "supplier-return":
        return <SupplierReturnPage />;
      case "return-lists":
        return <ReturnListsPage />;
      case "return-list":
        return <ReturnListPage key={route.id} id={route.id} />;
      case "replenish":
        return <ReplenishPage key={imports} {...tabOf(route)} />;
      case "order":
        return <OrderPage key={route.id} id={route.id} />;
      case "suppliers":
        return <SuppliersPage key={imports} />;
      case "supplier":
        return <SupplierPage key={route.id} id={route.id} {...tabOf(route)} />;
      case "units":
        return <UnitsPage key={imports} {...tabOf(route)} />;
      case "unit":
        return <UnitPage key={route.id} id={route.id} {...tabOf(route)} />;
      case "prices":
        return <PricesPage {...tabOf(route)} />;
      case "reports":
        return <ReportsScreen />;
      case "report":
        return <ReportDetailScreen key={route.id} id={route.id} />;
      case "import":
        return <ImportPage onDone={() => setImports((count) => count + 1)} />;
      case "settings":
        // Not keyed by the section: a screen drawn anew would lose its unsaved fields.
        return (
          <SettingsScreen
            bridge={bridge}
            {...(route.section === undefined ? {} : { section: route.section })}
          />
        );
    }
  };
  return (
    <BulkPriceRunProvider>
      <ProgramFrame<Route>
        name={program.name}
        glyph={glyph}
        bridge={bridge}
        initial={{ view: "today" }}
        items={items}
        settings={SETTINGS_ITEM}
        tabs
        bar={bar}
        isWriteRoute={isWriteRoute}
        search={
          <ProgramSearch<Route>
            routeOf={routeOf}
            placeholder="Ürün adı, barkod ya da belge no"
            kindLabels={kindLabels}
          />
        }
        help={help}
        tours={guides}
        helpScreenOf={helpScreenOf}
        firstRun={(done) => (
          <FirstStart
            name={program.name}
            glyph={glyph}
            objects="ürünler"
            done={done}
          />
        )}
      >
        {(route) => (
          <EngineProvider
            profile={program}
            terms={program.lookup}
            records={program.records}
          >
            <ProgramContext.Provider value={program}>
              <DevicesProvider bridge={bridge}>
                <ScannerProvider>
                  <GlobalScan />
                  <BulkPriceRunStart />
                  {program.isModuleOn("messaging") ? (
                    <DayStart channel="messaging.reminders.scan">
                      {screenOf(route)}
                    </DayStart>
                  ) : (
                    screenOf(route)
                  )}
                </ScannerProvider>
              </DevicesProvider>
            </ProgramContext.Provider>
          </EngineProvider>
        )}
      </ProgramFrame>
    </BulkPriceRunProvider>
  );
};

export type { RetailProgramProps };
export { RetailProgram };
