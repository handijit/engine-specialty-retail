import { omit } from "@handijitcom/engine-specialty-retail";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useNavigation,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { CashClosePort } from "@handijitcom/domain-treasury/react";
import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import {
  Checkbox,
  ConfirmDialog,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  formatMoney,
  Input,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import { readColumns } from "../cells";
import {
  countText,
  listFooter,
  moneyOf,
  ONE,
  quantity,
  QuantityField,
  useRun,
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
  Record<
    string,
    {
      readonly counted: number | null;
      readonly note: string;
      /** The count the user said is right though it is far from what is held. */
      readonly sure?: number | null;
    }
  >
>;
const UNCOUNTED: Counted[string] = { counted: null, note: "" };

/** What was counted; goods the shop has none of are none unless something is written. */
const countOf = (entry: Counted[string], expected: number): number | null =>
  entry.counted ?? (expected === 0 ? 0 : null);
/** The engine asks about the same: a tenth off, and by more than a gram or a piece. */
const isFar = (count: number | null, expected: number): boolean =>
  count !== null &&
  Math.abs(count - expected) > ONE &&
  Math.abs(count - expected) * 10 > expected;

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
      const count = countOf(entry, expected);
      const isOff = count !== null && count !== expected;
      return (
        <FormGridItem key={product} span={6}>
          <QuantityField
            label={name}
            unit={unit}
            isRequired={expected !== 0}
            hint={
              expected === 0
                ? "Kayıtta yok; varsa yazın"
                : `Kayıtta ${quantity(expected, unit)}`
            }
            value={entry.counted}
            error={
              isChecked && count === null
                ? "Sayıp yazın; yoksa 0 yazın."
                : undefined
            }
            onChange={(value) =>
              onChange({ ...counted, [product]: { ...entry, counted: value } })
            }
          />
          {isFar(count, expected) ? (
            <Checkbox
              label={`Kayıtta ${quantity(expected, unit)}, sayılan ${quantity(count as number, unit)}. Sayım doğru.`}
              checked={entry.sure === count}
              onChange={(event) =>
                onChange({
                  ...counted,
                  [product]: {
                    ...entry,
                    sure: event.target.checked ? count : null,
                  },
                })
              }
            />
          ) : null}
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
      onDone={() => navigation.replace({ view: "till", tab: "day-ends" })}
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
        close: async (counts, yes) => {
          const goldCounts = items.map(({ expected, product }) => {
            const entry = counted[product] ?? UNCOUNTED;
            return {
              product,
              note: entry.note,
              counted: countOf(entry, expected),
            };
          });
          const { id } = await call<{ id: string }>("treasury.session.close", {
            counts: counts.map((count) =>
              omit(count, "handoverAccountId", "expected")
            ),
            items: goldCounts,
            // Every far count was said to be right on the screen before the day is closed.
            accept: ["gold_difference", ...(yes?.accept ?? [])],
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
                  const entries = items.map(({ expected, name, product }) => {
                    const entry = counted[product] ?? UNCOUNTED;
                    return {
                      ...entry,
                      name,
                      expected,
                      count: countOf(entry, expected),
                    };
                  });
                  if (entries.some(({ count }) => count === null))
                    return "Her altını sayıp yazın; yoksa 0 yazın.";
                  const doubted = entries.find(
                    ({ count, expected, sure }) =>
                      isFar(count, expected) && sure !== count
                  );
                  if (doubted !== undefined)
                    return `${doubted.name} sayımı kayıttan çok farklı: düzeltin ya da "Sayım doğru" deyin.`;
                  return entries.some(
                    ({ count, expected, note }) =>
                      count !== expected && note.trim() === ""
                  )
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
  readonly version: number;
  readonly day: string;
  readonly zTotal: number | null;
  readonly counted: number;
  /** What each currency's tills lacked or had over; empty when every till was right. */
  readonly differences: readonly {
    readonly currency: string;
    readonly amount: number;
  }[];
  /** The coins and the scrap that were not what was held. */
  readonly goods: readonly {
    readonly name: string;
    readonly unit: string;
    readonly amount: number;
  }[];
};

/** Gün sonları: the days closed before, each with its report to print again. */
const DayEndList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const { print } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const settled = useSettled(search.trim());
  const list = usePages<DayEnd>("treasury.day.list", { search: settled });
  const { rows } = list;
  const { isBusy, run } = useRun();
  const [reopened, setReopened] = useState<DayEnd | null>(null);
  // The newest day stands first; only that one can be opened again.
  const last = search === "" ? rows[0] : undefined;
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={{
          label: "Gün sonu yap",
          isWrite: true,
          onClick: () => navigation.navigate({ view: "day-end" }),
        }}
        {...(last === undefined
          ? {}
          : {
              actions: (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.MEDIUM}
                  disabled={isBusy}
                  onClick={() => setReopened(last)}
                >
                  Son gün sonunu geri al
                </WriteButton>
              ),
            })}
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
            print({ output: "cash-close", record: id })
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
                zTotal === null ? "" : formatMoney(zTotal),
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
              render: ({ differences, goods }) => {
                const wayOf = (amount: number): string =>
                  amount > 0 ? "Fazla" : "Eksik";
                return (
                  [
                    ...differences.map(
                      ({ amount, currency }) =>
                        `${wayOf(amount)} ${moneyOf(Math.abs(amount), currency)}`
                    ),
                    ...goods.map(
                      ({ amount, name, unit }) =>
                        `${wayOf(amount)} ${name} ${quantity(Math.abs(amount), unit)}`
                    ),
                  ].join(", ") || "Fark yok"
                );
              },
            },
          ])}
        />
      </ListPage>
      {reopened === null ? null : (
        <ConfirmDialog
          isOpen
          variant="neutral"
          title={`${formatDate(reopened.day)} gün sonu geri alınsın mı?`}
          description="Kasa o günden devam eder, sayım farkları silinir. Bitince kasayı yeniden sayıp gün sonu yapın."
          confirmLabel="Gün sonunu geri al"
          onClose={() => setReopened(null)}
          onConfirm={async () => {
            await run(
              "treasury.day.reopen",
              { id: reopened.id, version: reopened.version },
              { done: "Gün sonu geri alındı." }
            );
            setReopened(null);
            list.reload();
          }}
        />
      )}
    </>
  );
};

export { DayEndList, DayEndWizard };
