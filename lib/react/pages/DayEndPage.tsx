import { omit } from "@handijitcom/engine-specialty-retail";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { ListPage, useNavigation } from "@handijitcom/app-kit/react";
import type { CashClosePort } from "@handijitcom/domain-treasury/react";
import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import {
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  formatMoney,
  Input,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import { readColumns } from "../cells";
import {
  countText,
  listFooter,
  moneyOf,
  quantity,
  QuantityField,
} from "../kit";
import type { Frame } from "../kit";
import { usePages } from "../use-rows";
import { useSettled } from "../use-settled";
import type { Route } from "../routes";

type Item = {
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly kind: "coin" | "scrap";
  readonly expected: number;
};
type ReadDay = Omit<Awaited<ReturnType<CashClosePort["read"]>>, "blockers"> & {
  readonly items: readonly Item[];
  readonly blockers: readonly {
    readonly text: string;
    readonly action: string;
  }[];
};
type Counted = Readonly<
  Record<string, { readonly counted: number | null; readonly note: string }>
>;
const UNCOUNTED = { counted: null, note: "" };

/** Altın kasası: the coins and the scrap, counted by hand beside the money. */
const GoldCount = ({
  counted,
  isChecked,
  items,
  onChange,
}: {
  readonly items: readonly Item[];
  readonly counted: Counted;
  /** The day was asked to close: what is missing says so under its box. */
  readonly isChecked: boolean;
  readonly onChange: (counted: Counted) => void;
}): ReactElement => (
  <FormGrid>
    {items.map(({ expected, name, product, unit }) => {
      const entry = counted[product] ?? UNCOUNTED;
      const isOff = entry.counted !== null && entry.counted !== expected;
      return (
        <FormGridItem key={product} span={6}>
          <QuantityField
            label={name}
            unit={unit}
            isRequired
            hint={`Kayıtta ${quantity(expected, unit)}`}
            value={entry.counted}
            error={
              isChecked && entry.counted === null
                ? "Sayıp yazın; yoksa 0 yazın."
                : undefined
            }
            onChange={(value) =>
              onChange({ ...counted, [product]: { ...entry, counted: value } })
            }
          />
          {isOff ? (
            <Field
              label={`${name}: farkın nedeni`}
              isRequired
              {...(isChecked && entry.note.trim() === ""
                ? { error: "Farkın nedenini yazın." }
                : {})}
            >
              {(props) => (
                <Input
                  {...props}
                  maxLength={300}
                  value={entry.note}
                  onChange={(event) =>
                    onChange({
                      ...counted,
                      [product]: { ...entry, note: event.target.value },
                    })
                  }
                />
              )}
            </Field>
          ) : null}
        </FormGridItem>
      );
    })}
  </FormGrid>
);

/** Gün sonu: every till counted once, the gold beside the money, the difference explained. */
const DayEndWizard = (): ReactElement => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const [counted, setCounted] = useState<Counted>({});
  const [isGoldChecked, setGoldChecked] = useState(false);
  const closed = useRef<string | null>(null);
  // The gold is known before the screen is drawn: its sections do not change under the user.
  const day = useLoad(() => call<ReadDay>("treasury.session.read"), []);
  if (day.data === null)
    return (
      <ListPage
        title="Gün sonu"
        isLoading={day.isLoading}
        error={day.error}
        onRetry={day.reload}
        panel={null}
      />
    );
  const { items } = day.data;
  return (
    <CashCloseWizard
      onDone={() => navigation.navigate({ view: "till", tab: "day-ends" })}
      port={{
        read: async () => {
          const { blockers, tills } = await call<ReadDay>(
            "treasury.session.read"
          );
          return {
            tills,
            blockers: blockers.map(({ action, text }) => ({
              text,
              ...(action === "held"
                ? {
                    action: {
                      label: "Kasayı aç",
                      onClick: () => navigation.navigate({ view: "till" }),
                    },
                  }
                : {}),
            })),
          };
        },
        // Reading the day opens its tills.
        open: () => Promise.resolve(),
        close: async (counts) => {
          const { id } = await call<{ id: string }>("treasury.session.close", {
            counts: counts.map((count) =>
              omit(count, "handoverAccountId", "expected")
            ),
            items: items.map(({ product }) => ({
              product,
              ...(counted[product] ?? UNCOUNTED),
            })),
          });
          closed.current = id;
        },
        print: () =>
          print({ output: "cash-close", record: closed.current as string }),
      }}
      {...(items.length === 0
        ? {}
        : {
            extraSteps: [
              {
                id: "gold",
                label: "Sarrafiye ve hurda",
                validate: () => {
                  setGoldChecked(true);
                  return items.some(
                    ({ product }) => counted[product]?.counted == null
                  )
                    ? "Her altını sayıp yazın; yoksa 0 yazın."
                    : items.some(({ expected, product }) => {
                          const entry = counted[product] ?? UNCOUNTED;
                          return (
                            entry.counted !== expected &&
                            entry.note.trim() === ""
                          );
                        })
                      ? "Farkın nedenini yazın."
                      : null;
                },
                render: () => (
                  <GoldCount
                    items={items}
                    counted={counted}
                    isChecked={isGoldChecked}
                    onChange={setCounted}
                  />
                ),
              },
            ],
          })}
    />
  );
};

type DayEnd = {
  readonly id: string;
  readonly day: string;
  readonly zTotal: number | null;
  readonly counted: number;
  /** What each currency's tills lacked or had over; empty when every till was right. */
  readonly differences: readonly {
    readonly currency: string;
    readonly amount: number;
  }[];
};

/** Gün sonları: the days closed before, each with its report to print again. */
const DayEndList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const { print } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const settled = useSettled(search.trim());
  const list = usePages<DayEnd>("treasury.day.list", { search: settled });
  const { rows } = list;
  return (
    <ListPage
      {...frame}
      primaryAction={{
        label: "Gün sonu yap",
        isWrite: true,
        onClick: () => navigation.navigate({ view: "day-end" }),
      }}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Tarih (21.12.2026)",
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{ title: "Henüz kapanmış gün yok." }}
      {...(list.more === undefined
        ? {
            footer: {
              count: countText(rows.length, list.total),
              hint: "Satıra tıklayınca gün sonu tutanağı açılır",
            },
          }
        : listFooter(list))}
    >
      <DataTable<DayEnd>
        label="Gün sonları"
        rows={rows}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) =>
          void print({ output: "cash-close", record: id })
        }
        columns={readColumns<DayEnd>("final", [
          {
            key: "day",
            label: "Gün",
            isAlwaysVisible: true,
            render: ({ day }) => formatDate(day),
          },
          {
            key: "z",
            label: "Z raporu",
            isMoney: true,
            render: ({ zTotal }) =>
              zTotal === null ? "–" : formatMoney(zTotal),
          },
          {
            key: "counted",
            label: "Sayılan",
            isMoney: true,
            render: (row) => formatMoney(row.counted),
          },
          {
            key: "difference",
            label: "Fark",
            isNumeric: true,
            isAlwaysVisible: true,
            render: ({ differences }) =>
              differences.length === 0
                ? "Fark yok"
                : differences
                    .map(
                      ({ amount, currency }) =>
                        `${amount > 0 ? "Fazla" : "Eksik"} ${moneyOf(Math.abs(amount), currency)}`
                    )
                    .join(", "),
          },
        ])}
      />
    </ListPage>
  );
};

export { DayEndList, DayEndWizard };
