import { useEngine } from "@handijitcom/app-kit/program-react";
import { useNavigation } from "@handijitcom/app-kit/react";
import type {
  CatalogueModule,
  OpenedReport,
  ReportPage as ReportRows,
} from "@handijitcom/report";
import { ReportScreen, ReportsPage } from "@handijitcom/report/react";
import type { FC } from "react";

import type { Route } from "../routes";

/** Raporlar (TASARIM section 3): reports by subject, each a name and one sentence. */
const ReportsScreen: FC = () => {
  const navigation = useNavigation<Route>();
  const { call } = useEngine();
  return (
    <ReportsPage
      load={() => call<readonly CatalogueModule[]>("dashboard.report.list")}
      onOpen={(id) => navigation.navigate({ view: "report", id })}
    />
  );
};

/** A report on its own page: filters, the table, Yazdır and Excel, all from its definition. */
const ReportDetailScreen: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print, excel } = useEngine();
  return (
    <ReportScreen
      id={id}
      load={(report) =>
        call<OpenedReport>("dashboard.report.get", { id: report })
      }
      fetchPage={(report, request) =>
        call<ReportRows>("dashboard.report.page", { id: report, request })
      }
      onPrint={print}
      onExport={excel}
    />
  );
};

export { ReportDetailScreen, ReportsScreen };
