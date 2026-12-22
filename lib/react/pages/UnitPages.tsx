import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  useOpen,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  MOVEMENT_KINDS,
  UNIT_HOLDS,
  UNIT_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import {
  ConfirmDialog,
  DataTable,
  FormGrid,
  formatDate,
  formatNumber,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ComponentProps, FC } from "react";
import { useState } from "react";

import { usePrintLabels } from "../devices";
import { Fact, labelOf, listFooter, ONE, price, useRun } from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";
import { useRows } from "../use-rows";

type Unit = {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly product: string;
  readonly product_name: string;
  readonly gross: number;
  readonly net: number;
  readonly unit_cost: number | null;
  readonly shelf: string | null;
  readonly hold: string;
  readonly note: string | null;
  readonly status: string;
};
const TABS = {
  shown: {
    label: "Vitrinde",
    filters: { status: ["in_stock"], hold: ["none"] },
  },
  sold: { label: "Satıldı", filters: { status: ["sold"] } },
  melting: {
    label: "Eritmeye ayrılan",
    filters: { status: ["in_stock"], hold: ["melt_reserved"] },
  },
  all: { label: "Tümü", filters: {} },
} as const;
type TabId = keyof typeof TABS;
const TAB_IDS = Object.keys(TABS) as TabId[];

const grams = (value: number): string => `${formatNumber(value / ONE, 4)} g`;
/** Where a piece is, with what keeps it from being sold. */
const stateOf = ({
  hold,
  status,
}: Unit): {
  readonly label: string;
  readonly tone: ComponentProps<typeof StatusBadge>["tone"];
} =>
  status === "in_stock" && hold !== "none"
    ? { label: labelOf(UNIT_HOLDS, hold), tone: "warning" }
    : {
        label: labelOf(UNIT_STATUSES, status),
        tone: status === "in_stock" ? "success" : "neutral",
      };

const NEW_FIELDS = [
  "product",
  "code",
  "gross",
  "net",
  "unit_cost",
  "shelf",
  "note",
] as const;
const EDIT_FIELDS = ["shelf", "hold", "note"] as const;

/** Takılar: the pieces, each with its own code and weight. */
const UnitsPage: FC<{ readonly tab?: string }> = ({ tab }) => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, term } = useEngine();
  const [search, setSearch] = useState("");
  const [isAdding, setAdding] = useState(false);
  const current = TAB_IDS.find((id) => id === tab) ?? "shown";
  const list = useRows<Unit>("stock.unit", {
    search,
    filters: TABS[current].filters,
  });
  const counts = useLoad(
    () =>
      Promise.all(
        TAB_IDS.map(async (id) => {
          const { total } = await call<Page<Unit>>("stock.unit:list", {
            filters: TABS[id].filters,
            limit: 1,
          });
          return [id, total] as const;
        })
      ).then((pairs) => new Map(pairs)),
    []
  );
  const add = {
    label: `Yeni ${term("unit").toLocaleLowerCase("tr-TR")}`,
    isWrite: true,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        title={term("unit.plural")}
        testId="units"
        primaryAction={add}
        tabs={{
          activeId: current,
          onChange: (id) => navigation.replace({ view: "units", tab: id }),
          items: TAB_IDS.map((id) => ({
            id,
            label: TABS[id].label,
            count: counts.data?.get(id) ?? null,
          })),
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Kod ya da ürün adı",
        }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={
          current === "shown" || current === "all"
            ? {
                title: "Burada parça yok.",
                description:
                  "Tekil izlenen bir ürünün her parçasını kodu ve gramıyla ekleyin.",
                action: add,
              }
            : { title: "Burada parça yok." }
        }
        {...listFooter(list)}
      >
        <DataTable<Unit>
          label={term("unit.plural")}
          rows={list.rows}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) => navigation.navigate({ view: "unit", id })}
          columns={[
            {
              key: "code",
              label: "Kod",
              isAlwaysVisible: true,
              render: ({ code }) => code,
            },
            {
              key: "product",
              label: "Ürün",
              isAlwaysVisible: true,
              render: ({ product, product_name }) => (
                <Reference
                  text={product_name}
                  onOpen={open("product", product)}
                />
              ),
            },
            {
              key: "gross",
              label: "Brüt",
              isNumeric: true,
              render: ({ gross }) => grams(gross),
            },
            {
              key: "net",
              label: "Net",
              isNumeric: true,
              render: ({ net }) => grams(net),
            },
            {
              key: "shelf",
              label: "Raf",
              render: ({ shelf }) => shelf ?? "–",
            },
            {
              key: "status",
              label: "Durum",
              isAlwaysVisible: true,
              render: (row) => {
                const { label, tone } = stateOf(row);
                return <StatusBadge tone={tone}>{label}</StatusBadge>;
              },
            },
          ]}
        />
      </ListPage>
      {isAdding ? (
        <ProgramRecordDialog
          record="unit"
          title={add.label}
          fields={NEW_FIELDS}
          onClose={() => setAdding(false)}
          onSaved={({ id }) => navigation.navigate({ view: "unit", id })}
        />
      ) : null}
    </>
  );
};

type Movement = {
  readonly id: string;
  readonly date: string;
  readonly kind: string;
  readonly serialNo: string | null;
  readonly warehouse: string;
  readonly document: {
    readonly view: "receiving" | "count" | "return-list" | null;
    readonly id: string;
    readonly label: string;
  } | null;
};

/** One piece: its weight and cost, whether it can be sold, and where it has been. */
const UnitPage: FC<{ readonly id: string }> = ({ id }) => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, term } = useEngine();
  const { run } = useRun();
  const print = usePrintLabels();
  const [current, setCurrent] = useState("summary");
  const [dialog, setDialog] = useState<"edit" | "remove" | null>(null);
  const load = useLoad(async () => {
    const unit = await call<Unit>("stock.unit:get", id);
    const { rows } = await call<Page<Movement>>("stock.item.movements", {
      product: unit.product,
    });
    return {
      unit,
      movements: rows.filter(({ serialNo }) => serialNo === unit.code),
    };
  }, [id]);
  const back = {
    label: term("unit.plural"),
    onClick: () => navigation.navigate({ view: "units" }),
  };
  if (load.data === null)
    return (
      <RecordPage
        title={term("unit")}
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[{ id: "summary", label: "Özet", content: null }]}
      />
    );
  const { movements, unit } = load.data;
  const printLabel = async (): Promise<void> => {
    const asked = await run<{ labels: readonly string[] }>("labels.enqueue", {
      units: [id],
    });
    if (asked !== undefined) await print(asked.labels, load.reload);
  };
  return (
    <>
      <RecordPage
        testId="unit"
        title={`${unit.product_name} · ${unit.code}`}
        status={stateOf(unit)}
        meta={`Brüt ${grams(unit.gross)} · Net ${grams(unit.net)}`}
        back={back}
        nextStep={{
          label: "Etiket bas",
          isWrite: true,
          onClick: () => void printLabel(),
        }}
        secondaryActions={[
          {
            id: "remove",
            label: "Sil",
            isWrite: true,
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        activeTabId={current}
        onTabChange={setCurrent}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <ContentCard
                title="Bilgiler"
                actions={
                  <WriteButton
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    onClick={() => setDialog("edit")}
                  >
                    Düzenle
                  </WriteButton>
                }
              >
                <FormGrid>
                  <Fact
                    label="Ürün"
                    value={unit.product_name}
                    onOpen={open("product", unit.product)}
                  />
                  <Fact label="Birim maliyet" value={price(unit.unit_cost)} />
                  <Fact label="Raf" value={unit.shelf} />
                  <Fact
                    label="Satışa engel"
                    value={labelOf(UNIT_HOLDS, unit.hold)}
                  />
                  <Fact label="Not" value={unit.note} />
                </FormGrid>
              </ContentCard>
            ),
          },
          {
            id: "movements",
            label: "Hareketler",
            count: movements.length,
            frame: "cards",
            content: (
              <TableCard title="Hareketler">
                <DataTable<Movement>
                  label="Hareketler"
                  rows={[...movements]}
                  getRowKey={({ id: key }) => key}
                  emptyMessage="Henüz hareket yok."
                  columns={[
                    {
                      key: "date",
                      label: "Tarih",
                      isAlwaysVisible: true,
                      render: ({ date }) => formatDate(date),
                    },
                    {
                      key: "kind",
                      label: "Hareket",
                      isAlwaysVisible: true,
                      render: ({ kind }) => labelOf(MOVEMENT_KINDS, kind),
                    },
                    {
                      key: "warehouse",
                      label: "Depo",
                      render: ({ warehouse }) => warehouse,
                    },
                    {
                      key: "document",
                      label: "Belge",
                      isAlwaysVisible: true,
                      render: ({ document }) => (
                        <Reference
                          text={document?.label ?? "–"}
                          onOpen={
                            document === null || document.view === null
                              ? undefined
                              : open(document.view, document.id)
                          }
                        />
                      ),
                    },
                  ]}
                />
              </TableCard>
            ),
          },
        ]}
      />
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="unit"
          title={unit.code}
          fields={EDIT_FIELDS}
          row={unit}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            load.reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${unit.code} silinsin mi?`}
        description="Satılan ya da belgesi olan parça silinmez."
        confirmLabel="Sil"
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          const gone = await run(
            "stock.unit:remove",
            { id, version: unit.version },
            { done: `${unit.code} silindi.` }
          );
          setDialog(null);
          if (gone !== undefined) navigation.replace({ view: "units" });
        }}
      />
    </>
  );
};

export { UnitPage, UnitsPage };
