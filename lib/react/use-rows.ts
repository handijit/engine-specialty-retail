import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { useState } from "react";

import { useBulkPriceRun } from "./bulk-price-run";
import { useSettled } from "./use-settled";

type Listed<Row> = {
  readonly rows: readonly Row[];
  readonly total: number;
  readonly nextCursor?: string | null;
};

type Rows<Row> = {
  readonly rows: readonly Row[];
  readonly total: number;
  /** Nothing has been read yet: the page shows its skeleton. */
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
  /** Reads the next page under the rows; undefined when all are there. */
  readonly more: (() => void) | undefined;
};

const PAGE = 100;
const MOST = 1_000;

/** A record's rows as a list shows them: searched as the user types, a page longer on demand. */
const useRows = <Row>(
  channel: string,
  {
    filters = {},
    isOn = true,
    search = "",
  }: {
    readonly search?: string;
    readonly filters?: Readonly<Record<string, unknown>>;
    /** Another tab is open: nothing is read. */
    readonly isOn?: boolean;
  } = {}
): Rows<Row> => {
  const { call } = useEngine();
  // A bulk price change ends on whatever screen is open: its prices are read again.
  const { round } = useBulkPriceRun();
  const settled = useSettled(search.trim());
  const key = JSON.stringify([channel, settled, filters]);
  const [asked, setAsked] = useState({ key, limit: PAGE });
  const limit = asked.key === key ? asked.limit : PAGE;
  const load = useLoad(
    () =>
      isOn
        ? call<Listed<Row>>(`${channel}:list`, {
            ...(settled === "" ? {} : { search: settled }),
            filters,
            limit,
          })
        : Promise.resolve(null),
    [key, limit, isOn, round]
  );
  const rows = load.data?.rows ?? [];
  const total = load.data?.total ?? 0;
  return {
    rows,
    total,
    isLoading: load.isLoading && load.data === null,
    error: load.error,
    reload: load.reload,
    more:
      rows.length < total && limit < MOST
        ? () => setAsked({ key, limit: Math.min(limit + PAGE * 2, MOST) })
        : undefined,
  };
};

/**
 * The rows an operation answers a page at a time (`offset`, `limit`): the first page, and one more
 * on demand until all are there. `load` reads them again.
 */
const usePages = <Row>(
  channel: string,
  input: Readonly<Record<string, unknown>> = {},
  round: unknown = 0
): Rows<Row> => {
  const { call } = useEngine();
  const key = JSON.stringify([channel, input]);
  const [asked, setAsked] = useState({ key, pages: 1 });
  const pages = asked.key === key ? asked.pages : 1;
  const load = useLoad(async () => {
    const read = await Promise.all(
      Array.from({ length: pages }, (_, index) =>
        call<Listed<Row>>(channel, {
          ...input,
          offset: index * PAGE,
          limit: PAGE,
        })
      )
    );
    return {
      rows: read.flatMap(({ rows }) => rows),
      total: read[0]?.total ?? 0,
    };
  }, [key, pages, round]);
  const { rows = [], total = 0 } = load.data ?? {};
  return {
    rows,
    total,
    isLoading: load.isLoading && load.data === null,
    error: load.error,
    reload: load.reload,
    more:
      rows.length < total
        ? () => setAsked({ key, pages: pages + 1 })
        : undefined,
  };
};

/** Every row of a record's list, read to its end: what is worked with, not only shown. */
const everyRow = async <Row>(
  call: ReturnType<typeof useEngine>["call"],
  channel: string,
  filters: Readonly<Record<string, unknown>>
): Promise<readonly Row[]> => {
  const rows: Row[] = [];
  let cursor: string | null = null;
  do {
    const page: Listed<Row> = await call<Listed<Row>>(`${channel}:list`, {
      filters,
      limit: MOST,
      ...(cursor === null ? {} : { cursor }),
    });
    rows.push(...page.rows);
    cursor = page.nextCursor ?? null;
  } while (cursor !== null);
  return rows;
};

export type { Rows };
export { everyRow, usePages, useRows };
