import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { useState } from "react";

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
    [key, limit, isOn]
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

export type { Rows };
export { useRows };
