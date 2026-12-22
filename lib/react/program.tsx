import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  createHelpScreenOf,
  EngineProvider,
  FirstStart,
  ImportPage,
  ProgramFrame,
  ProgramSearch,
} from "@handijitcom/app-kit/program-react";
import type { ProgramFrameProps } from "@handijitcom/app-kit/program-react";
import type { SearchHit } from "@handijitcom/app-kit/react";
import { ALL_RECORDS } from "@handijitcom/engine-specialty-retail";
import type { RetailProgramDefinition } from "@handijitcom/engine-specialty-retail";
import { useMemo, useState } from "react";
import type { FC, ReactNode } from "react";

import { DevicesProvider } from "./devices";
import { HELP } from "./help";
import { MENU, SETTINGS_ITEM } from "./menu";
import { BulkPricesPage } from "./pages/BulkPricesPage";
import { CountPage } from "./pages/CountPage";
import { CountsPage, NewCountPage } from "./pages/CountsPage";
import { NewProductPage } from "./pages/NewProductPage";
import { OfficialPricesPage } from "./pages/OfficialPricesPage";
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
import { SettingsScreen } from "./pages/SettingsScreen";
import { SupplierPage, SuppliersPage } from "./pages/SupplierPages";
import { TodayPage } from "./pages/TodayPage";
import { UnitPage, UnitsPage } from "./pages/UnitPages";
import type { Route } from "./routes";
import { GlobalScan, ScannerProvider } from "./scan";

type RetailProgramProps = {
  readonly program: RetailProgramDefinition;
  /** The page's `window.desktop` as a client (`createClient()` of electron/renderer). */
  readonly bridge: ProgramBridge;
};

/** The tab a route names, for a page that keeps its own first tab otherwise. */
const tabOf = ({ tab }: { readonly tab?: string }): { tab?: string } =>
  tab === undefined ? {} : { tab };

/** A search result's page, by the kind the engine gives it. */
const PAGES = {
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

/** A whole program on the engine: app-kit's frame with the program's menu and screens. */
const RetailProgram: FC<RetailProgramProps> = ({ program, bridge }) => {
  const glyph = program.glyph as ProgramFrameProps<Route>["glyph"];
  // An import may be taken back from its message while another screen is open: that screen is
  // then drawn again and reads what is left.
  const [imports, setImports] = useState(0);
  const items = useMemo(
    () => program.menu.map((id) => ({ id, ...MENU[id] })),
    [program]
  );
  const helpScreenOf = useMemo(
    () => createHelpScreenOf([...items, SETTINGS_ITEM]),
    [items]
  );
  const kindLabels = {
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
        return <ReceivingPage key={route.id} id={route.id} />;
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
        return <UnitPage key={route.id} id={route.id} />;
      case "prices":
        return <PricesPage />;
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
    <ProgramFrame<Route>
      name={program.name}
      glyph={glyph}
      bridge={bridge}
      initial={{ view: "today" }}
      items={items}
      settings={SETTINGS_ITEM}
      search={
        <ProgramSearch<Route>
          routeOf={routeOf}
          placeholder="Ürün adı, barkod ya da belge no"
          kindLabels={kindLabels}
        />
      }
      help={HELP}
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
          records={ALL_RECORDS}
        >
          <DevicesProvider bridge={bridge}>
            <ScannerProvider>
              <GlobalScan />
              {screenOf(route)}
            </ScannerProvider>
          </DevicesProvider>
        </EngineProvider>
      )}
    </ProgramFrame>
  );
};

export type { RetailProgramProps };
export { RetailProgram };
