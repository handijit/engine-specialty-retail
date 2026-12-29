import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  PatternState,
  TableCard,
  useNavigation,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import { SETTINGS_CHANNELS } from "@handijitcom/engine-kit";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import type { Cooler } from "@handijitcom/engine-specialty-retail";
import {
  DataTable,
  Field,
  FormGridItem,
  formatDateTime,
  formatNumber,
  Input,
  ScaledInput,
  Select,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableCellEdit } from "@handijitcom/ui";
import { numberCell } from "@handijitcom/ui/table-cells";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns, useCellSave } from "../cells";
import { ActionDialog } from "../action-dialog";
import { listFooter, useRun } from "../kit";
import type { Frame } from "../kit";
import { StaffField } from "../people";
import type { Route } from "../routes";
import { useRows } from "../use-rows";

/** A cooler as it stands today. */
type State = Cooler & {
  readonly last: { readonly at: string; readonly text: string } | null;
  readonly isMissing: boolean;
};
type Reading = {
  readonly id: string;
  readonly cooler: string;
  readonly value: string;
  readonly measured_at: string;
  readonly staff_name: string | null;
  readonly note: string | null;
  readonly is_out: boolean;
};

const degrees = (tenths: number): string =>
  `${formatNumber(tenths / 10, 1)} °C`;

/** A temperature typed in degrees, kept in tenths of one. */
const DegreesField = ({
  error,
  label,
  onChange,
  value,
}: {
  readonly label: string;
  readonly value: number | null;
  readonly onChange: (value: number | null) => void;
  readonly error?: string | undefined;
}): ReactElement => (
  <Field label={label} isRequired error={error}>
    {(props) => (
      <ScaledInput
        {...props}
        scaleDigits={1}
        minFractionDigits={0}
        min={-400}
        max={600}
        suffix="°C"
        value={value}
        onChange={onChange}
      />
    )}
  </Field>
);

/** Sıcaklık gir: today's reading of a cooler; outside its limits, what was done about it. */
const ReadingDialog = ({
  coolers,
  onClose,
  onDone,
  reads,
}: {
  readonly reads: readonly FormRead[];
  readonly coolers: readonly State[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [name, setName] = useState(
    (coolers.find(({ isMissing }) => isMissing) ?? coolers[0])?.name ?? null
  );
  const [value, setValue] = useState<number | null>(null);
  const [staff, setStaff] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const cooler = coolers.find((each) => each.name === name);
  const isOut =
    cooler !== undefined &&
    value !== null &&
    (value < cooler.min || value > cooler.max);
  return (
    <ActionDialog
      testId="reading-dialog"
      title="Sıcaklık gir"
      description="Kaydedilen sıcaklık sonradan değişmez."
      submitLabel="Kaydet"
      isDirty={value !== null || note !== ""}
      reads={reads}
      fields={["cooler", "value", "note"]}
      check={(): Readonly<Record<string, string>> => ({
        ...(name === null ? { cooler: "Dolabı seçin." } : {}),
        ...(value === null ? { value: "Sıcaklığı yazın." } : {}),
        ...(isOut && note.trim() === ""
          ? { note: "Ne yaptığınızı yazın." }
          : {}),
      })}
      onClose={onClose}
      onSubmit={async () => {
        await call("cooler.reading.add", { cooler: name, value, staff, note });
        toast.success("Sıcaklık kaydedildi.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={6}>
            <DegreesField
              label="Sıcaklık"
              value={value}
              onChange={setValue}
              error={problem("value")}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Dolap" isRequired error={problem("cooler")}>
              {({ id }) => (
                <Select<string>
                  id={id}
                  label="Dolap"
                  placeholder="Seçin"
                  value={name}
                  onChange={setName}
                  options={coolers.map((each) => ({
                    value: each.name,
                    label: each.name,
                  }))}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <StaffField label="Ölçen" value={staff} onChange={setStaff} />
          </FormGridItem>
          <FormGridItem span={12}>
            <Field
              label={isOut ? "Ne yapıldı" : "Not"}
              isRequired={isOut}
              error={problem("note")}
              {...(isOut && cooler !== undefined
                ? {
                    hint: `Sıcaklık ${degrees(cooler.min)} ile ${degrees(cooler.max)} dışında.`,
                  }
                : {})}
            >
              {(props) => (
                <Input
                  {...props}
                  maxLength={300}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** Dolap ekle ya da düzenle: its name and the limits it is to stay between. */
const CoolerDialog = ({
  all,
  cooler,
  onClose,
  onDone,
}: {
  readonly all: readonly Cooler[];
  /** Undefined for a new one. */
  readonly cooler: Cooler | undefined;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [form, setForm] = useState<{
    readonly name: string;
    readonly min: number | null;
    readonly max: number | null;
  }>(cooler ?? { name: "", min: 20, max: 80 });
  const { max, min, name } = form;
  return (
    <ActionDialog
      testId="cooler-dialog"
      title={cooler === undefined ? "Yeni buzdolabı" : "Buzdolabını düzenle"}
      submitLabel="Kaydet"
      fields={["name", "min", "max"]}
      check={(): Readonly<Record<string, string>> => ({
        ...(name.trim() === ""
          ? { name: "Adını yazın." }
          : all.some((each) => each !== cooler && each.name === name.trim())
            ? { name: "Bu adda bir dolap var." }
            : {}),
        ...(min === null ? { min: "En düşüğü yazın." } : {}),
        ...(max === null
          ? { max: "En yükseği yazın." }
          : min !== null && max <= min
            ? { max: "En düşükten büyük olmalı." }
            : {}),
      })}
      onClose={onClose}
      onSubmit={async () => {
        const kept = { name: name.trim(), min, max };
        await call(SETTINGS_CHANNELS.save, {
          key: SETTING.coolers,
          value:
            cooler === undefined
              ? [...all, kept]
              : all.map((each) => (each === cooler ? kept : each)),
        });
        toast.success("Buzdolabı kaydedildi.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field label="Ad" isRequired error={problem("name")}>
              {(props) => (
                <Input
                  {...props}
                  maxLength={60}
                  value={name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <DegreesField
              label="En düşük"
              value={min}
              onChange={(next) => setForm({ ...form, min: next })}
              error={problem("min")}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <DegreesField
              label="En yüksek"
              value={max}
              onChange={(next) => setForm({ ...form, max: next })}
              error={problem("max")}
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** A limit in its cell, kept in tenths of a degree. */
const degreesCell = (
  value: (row: State) => number,
  onSave: (row: State, value: number) => Promise<string | null> | string
): DataTableCellEdit<State> =>
  numberCell<State>({
    value,
    scaleDigits: 1,
    min: -400,
    max: 600,
    suffix: "°C",
    onSave: (row, next) =>
      next === null ? "Sıcaklığı yazın." : onSave(row, next),
  });

const plain = ({ max, min, name }: Cooler): Cooler => ({ name, min, max });

/** Buzdolapları: the list the readings choose from. */
const CoolerList = ({
  coolers,
  edited,
  onChanged,
  onEdit,
}: {
  readonly coolers: readonly State[];
  readonly onChanged: () => void;
  /** The cooler whose dialog is open; the page's own button asks for a new one. */
  readonly edited: number | "new" | null;
  readonly onEdit: (edited: number | null) => void;
}): ReactElement => {
  const { run } = useRun();
  const all = coolers.map(plain);
  const saveCell = useCellSave(onChanged);
  const change = (
    row: State,
    values: Partial<Cooler>
  ): Promise<string | null> =>
    saveCell(SETTINGS_CHANNELS.save, {
      key: SETTING.coolers,
      value: coolers.map((each) =>
        each === row ? { ...plain(each), ...values } : plain(each)
      ),
    });
  return (
    <TableCard title="Buzdolapları">
      <DataTable<State>
        label="Buzdolapları"
        rows={[...coolers]}
        getRowKey={({ name }) => name}
        emptyMessage="Henüz buzdolabı yok."
        onRowActivate={(row) => onEdit(coolers.indexOf(row))}
        columns={readColumns<State>(
          "computed",
          [
            {
              key: "name",
              label: "Ad",
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            {
              key: "min",
              label: "En düşük",
              isNumeric: true,
              isAlwaysVisible: true,
              render: ({ min }) => degrees(min),
              edit: degreesCell(
                ({ min }) => min,
                (row, min) =>
                  min < row.max
                    ? change(row, { min })
                    : "En yüksekten küçük olmalı."
              ),
            },
            {
              key: "max",
              label: "En yüksek",
              isNumeric: true,
              isAlwaysVisible: true,
              render: ({ max }) => degrees(max),
              edit: degreesCell(
                ({ max }) => max,
                (row, max) =>
                  max > row.min
                    ? change(row, { max })
                    : "En düşükten büyük olmalı."
              ),
            },
            {
              key: "last",
              label: "Son ölçüm",
              render: ({ last }) =>
                last === null ? "" : `${last.text}, ${formatDateTime(last.at)}`,
            },
            {
              key: "today",
              label: "Bugün",
              render: ({ isMissing }) => (
                <StatusBadge tone={isMissing ? "warning" : "success"}>
                  {isMissing ? "Girilmedi" : "Girildi"}
                </StatusBadge>
              ),
            },
            {
              key: "remove",
              srLabel: "Sil",
              align: "end",
              render: (row) => (
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  aria-label={`Buzdolabını sil: ${row.name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    return run(
                      SETTINGS_CHANNELS.save,
                      {
                        key: SETTING.coolers,
                        value: all.filter(({ name }) => name !== row.name),
                      },
                      {
                        done: "Buzdolabı silindi; ölçümleri duruyor.",
                        onUndone: onChanged,
                      }
                    ).then(onChanged);
                  }}
                >
                  Sil
                </WriteButton>
              ),
            },
          ],
          { name: "page" }
        )}
      />
      {edited === null ? null : (
        <CoolerDialog
          all={all}
          cooler={edited === "new" ? undefined : all[edited]}
          onClose={() => onEdit(null)}
          onDone={() => {
            onEdit(null);
            onChanged();
          }}
        />
      )}
    </TableCard>
  );
};

/** Buzdolapları: the readings of every day, and the coolers themselves. */
const CoolersPage: FC<{ readonly tab?: string }> = ({ tab = "readings" }) => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const [isReading, setReading] = useState(false);
  const [edited, setEdited] = useState<number | "new" | null>(null);
  const state = useLoad(() => call<readonly State[]>("cooler.state"), []);
  const list = useRows<Reading>("cooler.reading", {
    search,
    isOn: tab === "readings",
  });
  const add = {
    label: "Sıcaklık gir",
    isNew: true,
    isWrite: true,
    onClick: () => setReading(true),
  };
  const frame: Frame = {
    title: term("coolersMenu"),
    testId: "coolers",
    tabs: {
      activeId: tab,
      onChange: (id) => navigation.replace({ view: "coolers", tab: id }),
      items: [
        { id: "readings", label: "Sıcaklık kayıtları" },
        { id: "coolers", label: "Buzdolapları" },
      ],
    },
  };
  return (
    <>
      {tab === "coolers" ? (
        <ListPage
          {...frame}
          // The coolers are written as one list: a new one is added only to the list that was read.
          {...(state.isLoading || state.data === null
            ? {}
            : {
                primaryAction: {
                  label: "Yeni buzdolabı",
                  isWrite: true,
                  onClick: () => setEdited("new"),
                },
              })}
          panel={
            <PatternState
              isLoading={state.isLoading && state.data === null}
              error={state.error}
              onRetry={state.reload}
            >
              {state.data === null ? null : (
                <CoolerList
                  coolers={state.data}
                  edited={edited}
                  onEdit={setEdited}
                  onChanged={state.reload}
                />
              )}
            </PatternState>
          }
        />
      ) : (
        <ListPage
          {...frame}
          primaryAction={add}
          search={{ value: search, onChange: setSearch, placeholder: "Dolap" }}
          isLoading={list.isLoading}
          error={list.error}
          onRetry={list.reload}
          isEmpty={list.rows.length === 0}
          isFiltered={search !== ""}
          onClearFilter={() => setSearch("")}
          empty={{
            title: "Henüz sıcaklık kaydı yok.",
            description: "Her gün buzdolabındaki sıcaklığı yazın.",
            action: add,
          }}
          {...listFooter(list)}
        >
          <DataTable<Reading>
            label="Sıcaklık kayıtları"
            rows={[...list.rows]}
            getRowKey={({ id }) => id}
            columns={readColumns<Reading>("log", [
              {
                key: "at",
                label: "Ölçüm",
                isAlwaysVisible: true,
                render: ({ measured_at }) => formatDateTime(measured_at),
              },
              {
                key: "cooler",
                label: "Dolap",
                isAlwaysVisible: true,
                render: ({ cooler }) => cooler,
              },
              {
                key: "value",
                label: "Sıcaklık",
                isAlwaysVisible: true,
                render: ({ is_out, value }) =>
                  is_out ? (
                    <StatusBadge tone="danger">{`${value} sınır dışı`}</StatusBadge>
                  ) : (
                    value
                  ),
              },
              {
                key: "staff",
                label: "Ölçen",
                render: ({ staff_name }) => staff_name ?? "",
              },
              {
                key: "note",
                label: "Not",
                isWrapped: true,
                render: ({ note }) => note ?? "",
              },
            ])}
          />
        </ListPage>
      )}
      {isReading ? (
        <ReadingDialog
          // The cooler to read next is chosen once they are known.
          key={String(state.data === null)}
          coolers={state.data ?? []}
          reads={[state]}
          onClose={() => setReading(false)}
          onDone={() => {
            setReading(false);
            state.reload();
            list.reload();
          }}
        />
      ) : null}
    </>
  );
};

export { CoolersPage };
