import { Text } from "@handijitcom/ui";
import { TableCheckbox } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

type Selection<Row> = {
  /** The chosen rows that are still in the list. */
  readonly chosen: readonly Row[];
  /** The checkbox column, the first of the table. */
  readonly column: DataTableColumn<Row>;
  readonly clear: () => void;
};

/** Rows chosen with a checkbox before an action on all of them. */
const useSelection = <Row,>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
  nameOf: (row: Row) => string
): Selection<Row> => {
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set());
  const chosen = rows.filter((row) => keys.has(keyOf(row)));
  const toggle = (row: Row): void => {
    const next = new Set(keys);
    if (!next.delete(keyOf(row))) next.add(keyOf(row));
    setKeys(next);
  };
  return {
    chosen,
    clear: () => setKeys(new Set()),
    column: {
      key: "select",
      title: "Seç",
      isAlwaysVisible: true,
      isPrintHidden: true,
      label: (
        <TableCheckbox
          label="Hepsini seç"
          checked={rows.length > 0 && chosen.length === rows.length}
          isIndeterminate={chosen.length > 0 && chosen.length < rows.length}
          onChange={() =>
            setKeys(
              chosen.length === rows.length
                ? new Set()
                : new Set(rows.map(keyOf))
            )
          }
        />
      ),
      render: (row) => (
        <TableCheckbox
          label={`Seç: ${nameOf(row)}`}
          checked={keys.has(keyOf(row))}
          onChange={() => toggle(row)}
          onClick={(event) => event.stopPropagation()}
        />
      ),
    },
  };
};

/** The line over the table while rows are chosen: how many, and what can be done with them. */
const ChosenBar = ({
  children,
  count,
}: {
  readonly count: number;
  readonly children: ReactNode;
}): ReactElement => (
  <div className="retail-chosen">
    <Text>{`${String(count)} seçildi`}</Text>
    <div className="retail-chosen__actions">{children}</div>
  </div>
);

export { ChosenBar, useSelection };
