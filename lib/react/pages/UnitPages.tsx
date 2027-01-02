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
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  movementLabel,
  UNIT_HOLDS,
  UNIT_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import {
  ConfirmDialog,
  DataTable,
  FormGrid,
  formatDate,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ComponentProps, FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns, useRecordColumns } from "../cells";
import { usePrintLabels } from "../devices";
import { Fact, labelOf, listFooter, ONE, price, useRun } from "../kit";
import type { Frame, Page } from "../kit";
import { PapersCard } from "../papers";
import { useProgram } from "../program-context";
import type { Route } from "../routes";
import { useRows } from "../use-rows";
import {
  ProductList,
  useProductActions,
  useProductPanels,
} from "./ProductsPage";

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

const grams = (value: number): string =>
  `${(value / ONE).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} g`;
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

/** Vitrinde, Satıldı, Eritmeye ayrılan, Tümü: the pieces of one state. */
const UnitList = ({
  frame,
  tab: current,
}: {
  readonly frame: Frame;
  readonly tab: TabId;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { term } = useEngine();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const [isAdding, setAdding] = useState(false);
  const list = useRows<Unit>("stock.unit", {
    search,
    filters: TABS[current].filters,
  });
  const inCells = useRecordColumns<Unit>("unit", { onChanged: list.reload });
  const add = {
    label: `Yeni ${term("unit").toLocaleLowerCase("tr-TR")}`,
    isWrite: true,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={add}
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
          columns={inCells(
            [
              {
                key: "code",
                label: "Kod",
                isAlwaysVisible: true,
                render: ({ code }) => code,
              },
              {
                key: "product",
                isWrapped: true,
                label: "Ürün",
                isAlwaysVisible: true,
                // The name opens the piece itself; its model is a click further, on the piece's page.
                render: ({ id, product_name }) => (
                  <Reference text={product_name} onOpen={open("unit", id)} />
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
                render: ({ shelf }) => shelf ?? "",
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
            ],
            { code: "page", product: "page", gross: "page", net: "page" }
          )}
        />
      </ListPage>
      {isAdding ? (
        <ProgramRecordDialog
          record="unit"
          title={add.label}
          fields={NEW_FIELDS}
          onClose={() => setAdding(false)}
          onSaved={({ id }) => {
            setAdding(false);
            navigation.navigate({ view: "unit", id });
          }}
        />
      ) : null}
    </>
  );
};

/**
 * Takılar: the pieces, each with its own code and weight. Where the program has no Ürünler of its
 * own the models, their groups, the warehouses and the rules stand here too.
 */
const UnitsPage: FC<{ readonly tab?: string }> = ({ tab = "shown" }) => {
  const navigation = useNavigation<Route>();
  const { call, term } = useEngine();
  const { menu } = useProgram();
  const panels = useProductPanels();
  const moreActions = useProductActions();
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
  const holdsProducts = !menu.includes("products");
  const frame: Frame = {
    title: term("unitsMenu"),
    testId: "units",
    ...(holdsProducts ? { moreActions } : {}),
    tabs: {
      activeId: tab,
      onChange: (id) => navigation.replace({ view: "units", tab: id }),
      items: [
        ...TAB_IDS.map((id) => ({
          id,
          label: TABS[id].label,
          count: counts.data?.get(id) ?? null,
        })),
        ...(holdsProducts
          ? [
              { id: "products", label: term("product.plural") },
              ...panels.map(({ id, label }) => ({ id, label })),
            ]
          : []),
      ],
    },
  };
  const panel = panels.find(({ id }) => id === tab);
  return tab === "products" ? (
    <ProductList frame={frame} isCritical={false} />
  ) : panel !== undefined ? (
    <ListPage {...frame} panel={panel.panel} />
  ) : (
    <UnitList key={tab} frame={frame} tab={tab as TabId} />
  );
};

type Movement = {
  readonly id: string;
  readonly date: string;
  readonly kind: string;
  readonly warehouse: string;
  readonly document: {
    readonly view: "receiving" | "count" | "return-list" | "sale" | null;
    readonly id: string;
    readonly label: string;
  } | null;
};

/** One piece: its weight and cost, whether it can be sold, and where it has been. */
const UnitPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab = "summary",
}) => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, term } = useEngine();
  const { run } = useRun();
  const print = usePrintLabels();
  const [dialog, setDialog] = useState<"edit" | "remove" | null>(null);
  const load = useLoad(async () => {
    const unit = await call<Unit>("stock.unit:get", id);
    const { rows } = await call<Page<Movement>>("stock.item.movements", {
      product: unit.product,
      unit: id,
      limit: 500,
    });
    return { unit, movements: rows };
  }, [id]);
  const back = {
    label: term("unitsMenu"),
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
          onClick: () => printLabel(),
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
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "unit", id, tab: next })
        }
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
                    type="button"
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
            id: "photos",
            label: "Fotoğraf",
            frame: "cards",
            content: (
              <PapersCard type="stock.unit" id={id} title="Fotoğraflar" />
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
                  columns={readColumns<Movement>("log", [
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
                      render: ({ document, kind }) =>
                        movementLabel(kind, document),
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
                  ])}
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
