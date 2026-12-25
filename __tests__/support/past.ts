// A past day's report is the report of a file that knows nothing of the days after it.
import { REPORTS } from "@handijitcom/engine-specialty-retail";

/** Reports that ask for a day and still show what is there now, each with why. */
const SHOWS_NOW: Readonly<Record<string, string>> = {
  "stock.idle": "the owner is asked whether the day stays",
  "idcheck.gold-stock": "the owner is asked whether the day stays",
  "repairs.jobs": "the period picks the jobs by their arrival, not a day",
  "claims.notices": "what is still to be told, by the day it came up",
  "expiry.soon": "the period is of the use-by dates",
};
const DATED = REPORTS.filter(
  ({ filters = [], id }) =>
    !(id in SHOWS_NOW) &&
    filters.some(({ type }) => type === "date" || type === "dateRange")
);
const FIRST_DAY = "2026-01-01";

type Caller = {
  readonly call: <T>(channel: string, input?: unknown) => T;
};

/** Every row of every dated report as it reads on `day`, by the report's id. */
const reportsOn = (
  { call }: Caller,
  day: string
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    DATED.map(({ filters = [], id }) => {
      const { rows } = call<{ rows: { values: object }[] }>(
        "dashboard.report.page",
        {
          id,
          request: {
            filters: Object.fromEntries(
              filters
                .filter(({ type }) => type === "date" || type === "dateRange")
                .map(({ key, type }): [string, unknown] => [
                  key,
                  type === "date" ? day : { from: FIRST_DAY, to: day },
                ])
            ),
            limit: 500,
            grouping: null,
          },
        }
      );
      return [
        id,
        rows
          .map(({ values }) => JSON.stringify(values))
          .sort()
          .join("\n"),
      ];
    })
  );
/** The reports of `day` that no longer read as they did, each with both readings. */
const changedSince = (
  caller: Caller,
  day: string,
  before: Readonly<Record<string, string>>
): string[] =>
  Object.entries(reportsOn(caller, day)).flatMap(([id, rows]) =>
    rows === before[id]
      ? []
      : [`${id} of ${day}: ${before[id] ?? ""} → ${rows}`]
  );

export { changedSince, reportsOn, SHOWS_NOW };
