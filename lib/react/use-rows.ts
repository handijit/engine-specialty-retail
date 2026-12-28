import { useMoreList } from "@handijitcom/app-kit/program-react";
import type { MoreList, useEngine } from "@handijitcom/app-kit/program-react";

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
  /** The count stopped at its limit: there are more. */
  readonly isTotalCapped: boolean;
  /** How many of the rows only stay where they were written in: `total` does not count them. */
  readonly staying: number;
  /** Nothing has been read yet: the page shows its skeleton. */
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
  /** Reads the next page under the rows; undefined when all are there. */
  readonly more: (() => void) | undefined;
};

const MOST = 1_000;

const shown = <Row>({
  data,
  error,
  isLoading,
  more,
  reload,
}: MoreList<Row>): Rows<Row> => ({
  rows: data?.rows ?? [],
  total: data?.total ?? 0,
  isTotalCapped: data?.isTotalCapped ?? false,
  staying: data?.kept ?? 0,
  isLoading: isLoading && data === null,
  error,
  reload,
  more,
});

/**
 * A record's rows as a list shows them: searched as the user types, a page longer on demand. A row
 * that leaves its tab by what was written in its cell stays in its place until another is opened.
 */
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
  // A bulk price change ends on whatever screen is open: its prices are read again.
  const { round } = useBulkPriceRun();
  const settled = useSettled(search.trim());
  return shown(
    useMoreList<Row>(
      isOn ? `${channel}:list` : null,
      { ...(settled === "" ? {} : { search: settled }), filters },
      [round]
    )
  );
};

/** The rows an operation answers a page at a time (`offset`, `limit`). `round` reads them again. */
const usePages = <Row>(
  channel: string | null,
  input: Readonly<Record<string, unknown>> = {},
  round: unknown = 0
): Rows<Row> => shown(useMoreList<Row>(channel, input, [round]));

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
