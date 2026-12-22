import type { ReportDefinition, ReportGroup } from "@handijitcom/report";

/** The engine's reports (Raporlar): the screen, printout and Excel of each come from it. */
const REPORTS: readonly ReportDefinition[] = Object.freeze([]);

/** Raporlar's headings: the modules that have reports, in order. */
const REPORT_GROUPS: readonly ReportGroup[] = Object.freeze([]);

export { REPORT_GROUPS, REPORTS };
