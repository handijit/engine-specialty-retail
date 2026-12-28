import {
  sayError,
  useEngine,
  useProgramRecordCells,
} from "@handijitcom/app-kit/program-react";
import type {
  DataTableCellEdit,
  DataTableColumn,
  DataTableReadOnlyReason,
} from "@handijitcom/ui";
import { numberCell } from "@handijitcom/ui/table-cells";

type Reasons = Readonly<Record<string, DataTableReadOnlyReason>>;

/**
 * The columns of a table nobody types into: each says why its values are read only. A column that
 * gives its own `edit` or `readOnly` keeps it, one of buttons has none; `own` names the columns
 * whose reason is another than the table's.
 */
const readColumns = <Each,>(
  reason: DataTableReadOnlyReason,
  columns: readonly DataTableColumn<Each>[],
  own: Reasons = {}
): DataTableColumn<Each>[] =>
  columns.map((column) =>
    column.edit !== undefined ||
    column.readOnly !== undefined ||
    column.srLabel !== undefined
      ? column
      : { ...column, readOnly: own[column.key] ?? reason }
  );

/** Edited only in the rows `canEdit` answers for; in the others the cell is read. */
const editIn = <Each,>(
  { draw }: DataTableCellEdit<Each>,
  canEdit: (row: Each) => boolean
): DataTableCellEdit<Each> => ({
  draw: (slot) => (canEdit(slot.row) ? draw(slot) : slot.render(slot.row)),
});

/**
 * A record's columns in its lists: one named after a field of the record is edited in its cell as
 * the record's form writes it, the others are worked out. `own` closes a column for its own
 * reason; `canEdit` leaves the rows the engine no longer changes to be read.
 */
const useRecordColumns = <
  Each extends Readonly<Record<string, unknown>> & { readonly id: string },
>(
  record: string,
  {
    canEdit = () => true,
    onChanged,
  }: {
    readonly onChanged: () => void;
    readonly canEdit?: (row: Each) => boolean;
  }
): ((
  columns: readonly DataTableColumn<Each>[],
  own?: Reasons
) => DataTableColumn<Each>[]) => {
  const cells = useProgramRecordCells<Each>(record, { onChanged });
  return (columns, own = {}) =>
    readColumns(
      "computed",
      columns.map((column) => {
        if (
          column.edit !== undefined ||
          column.readOnly !== undefined ||
          column.srLabel !== undefined ||
          own[column.key] !== undefined
        )
          return column;
        const { edit, readOnly } = cells(column.key);
        return edit === undefined
          ? { ...column, ...(readOnly === undefined ? {} : { readOnly }) }
          : { ...column, edit: editIn(edit, canEdit) };
      }),
      own
    );
};

/** Saves a cell through an operation of its own: null when it is written, else what to say. */
const useCellSave = (
  onChanged: () => void
): ((channel: string, input: object) => Promise<string | null>) => {
  const { call } = useEngine();
  return async (channel, input) => {
    try {
      await call(channel, input);
      onChanged();
      return null;
    } catch (error) {
      return sayError(error);
    }
  };
};

type ScaledCell<Each> = {
  readonly value: (row: Each) => number | null;
  readonly onSave: (row: Each, value: number) => Promise<string | null>;
  readonly canEdit?: (row: Each) => boolean;
};

/** A line's quantity, kept in ten-thousandths; a line without any is taken out, not emptied. */
const quantityCell = <Each,>({
  onSave,
  ...cell
}: ScaledCell<Each>): DataTableCellEdit<Each> =>
  numberCell<Each>({
    ...cell,
    scaleDigits: 4,
    min: 0,
    onSave: (row, value) =>
      value === null || value === 0 ? "Miktarı yazın." : onSave(row, value),
  });

/** A line's unit price, kept in ten-thousandths of a lira. */
const priceCell = <Each,>({
  onSave,
  ...cell
}: ScaledCell<Each>): DataTableCellEdit<Each> =>
  numberCell<Each>({
    ...cell,
    scaleDigits: 4,
    minFractionDigits: 2,
    min: 0,
    suffix: "TL",
    onSave: (row, value) =>
      value === null ? "Birim fiyatı yazın." : onSave(row, value),
  });

/** Whether any row says something in a field: a column nobody fills is not drawn. */
const anyOf = <Each,>(
  rows: readonly Each[],
  value: (row: Each) => unknown
): boolean => rows.some((row) => Boolean(value(row)));

export {
  anyOf,
  readColumns,
  editIn,
  priceCell,
  quantityCell,
  useCellSave,
  useRecordColumns,
};
