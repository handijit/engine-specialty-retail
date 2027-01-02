import {
  ProgramRecordDialog,
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  EditableGrid,
  ListPage,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  useOnScreen,
  useOpen,
  useTabState,
  WholeNumberInput,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { searchText } from "@handijitcom/data";
import {
  ORDER_STATUSES,
  OUTPUT,
  SHORTAGE_STATUSES,
  unpricedText,
} from "@handijitcom/engine-specialty-retail";
import {
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  formatMoney,
  formatNumber,
  SegmentedControl,
  toast,
  UISize,
  UIVariant,
  formatPhone,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns, useRecordColumns } from "../cells";
import { Link } from "../links";
import { ActionDialog, CancelDialog } from "../action-dialog";
import { cellText, parseCell } from "../grid-cells";
import { GroupField, Outcome } from "../groups-field";
import {
  Badge,
  Fact,
  type Frame,
  knownTotal,
  listFooter,
  ONE,
  price,
  ProductPicker,
  quantity,
  QuantityField,
  statusOf,
  totalOf,
  useRun,
  countText,
} from "../kit";
import { SupplierPicker } from "../people";
import type { Route } from "../routes";
import { useRows } from "../use-rows";
import { TermDialog, TermsTable } from "./SupplierPages";
import type { Term } from "./SupplierPages";

type Suggested = {
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly onHand: number;
  readonly onOrder: number;
  readonly sold: number;
  readonly noted: number;
  readonly quantity: number;
  readonly supplier: string | null;
  readonly supplierName: string | null;
  readonly unitPrice: number | null;
};
type Basis = {
  readonly method: "critical" | "speed";
  /** The days the speed is read from, and the days the order is to last. */
  readonly sold: number;
  readonly cover: number;
  readonly group: string | null;
};
type TabId = "suggestion" | "shortages" | "orders" | "terms";
const TABS: readonly { readonly id: TabId; readonly label: string }[] = [
  { id: "suggestion", label: "Öneri" },
  { id: "shortages", label: "Eksikler" },
  { id: "orders", label: "Siparişler" },
  { id: "terms", label: "Alış koşulları" },
];
type TabProps = { readonly frame: Frame; readonly onChanged: () => void };

const NO_SUPPLIER = "none";

/** Öneri: what to order, one table per supplier; the user corrects it and makes the orders. */
const Suggestion = ({ frame, onChanged }: TabProps): ReactElement => {
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  const open = useOpen<Route>();
  const { call, term } = useEngine();
  const { isBusy, run } = useRun();
  const [basis, setBasis] = useState<Basis>({
    method: "critical",
    sold: 30,
    cover: 14,
    group: null,
  });
  const [isFiltering, setFiltering] = useState(false);
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const [edits, setEdits] = useState<
    Readonly<Record<string, Partial<Pick<Suggested, "quantity" | "unitPrice">>>>
  >({});
  const [chosen, setChosen] = useState<
    Readonly<Record<string, { id: string; name: string }>>
  >({});
  const [asking, setAsking] = useState<Suggested | null>(null);
  const load = useLoad(
    () =>
      call<{ total: number; rows: readonly Suggested[] }>("replenish.suggest", {
        method: basis.method,
        window: basis.sold,
        cover: basis.cover,
        groups: basis.group === null ? [] : [basis.group],
      }),
    [basis]
  );
  const all = (load.data?.rows ?? []).map((row) => ({
    ...row,
    ...(chosen[row.product] === undefined
      ? {}
      : {
          supplier: chosen[row.product]?.id as string,
          supplierName: chosen[row.product]?.name as string,
        }),
    ...edits[row.product],
  }));
  const wanted = searchText(search);
  const rows = all.filter(({ name }) => searchText(name).includes(wanted));
  const suppliers = [
    ...new Map(
      rows.map(({ supplier, supplierName }) => [
        supplier ?? NO_SUPPLIER,
        supplierName ?? "Tedarikçisi belli olmayanlar",
      ])
    ),
  ].sort(
    ([a, first], [b, second]) =>
      Number(a === NO_SUPPLIER) - Number(b === NO_SUPPLIER) ||
      first.localeCompare(second, "tr")
  );
  const ready = all.filter((row) => row.supplier !== null && row.quantity > 0);
  const create = async (): Promise<void> => {
    if (ready.length === 0) {
      toast.warning("Önce ürünlerin tedarikçisini seçin.");
      return;
    }
    const made = await run<{ orders: readonly string[] }>(
      "replenish.createOrders",
      {
        rows: ready.map(
          ({ product, quantity: count, supplier, unitPrice }) => ({
            product,
            supplier,
            quantity: count,
            unitPrice,
          })
        ),
      },
      {
        done: "Sipariş taslağı hazır.",
        onUndone: () => navigation.navigate({ view: "replenish" }),
      }
    );
    const [first] = made?.orders ?? [];
    if (made === undefined || first === undefined) return;
    onChanged();
    if (isOnScreen())
      navigation.navigate(
        made.orders.length === 1
          ? { view: "order", id: first }
          : { view: "replenish", tab: "orders" }
      );
  };
  return (
    <>
      <ListPage
        {...frame}
        // An order is made of the list on the screen: until the one asked for has come there is no button.
        {...(load.isLoading || load.data === null
          ? {}
          : {
              primaryAction: {
                label: "Siparişi oluştur",
                isWrite: true,
                onClick: () => (isBusy ? undefined : create()),
              },
            })}
        onOpenFilter={() => setFiltering(true)}
        search={{ value: search, onChange: setSearch, placeholder: "Ürün adı" }}
        isFiltered={search !== "" || basis.group !== null}
        onClearFilter={() => {
          setSearch("");
          setBasis({ ...basis, group: null });
        }}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={rows.length === 0}
        empty={{
          title: "Sipariş edilecek ürün yok.",
          description:
            basis.method === "critical"
              ? "Kritik seviyesinin altına inen ürünler ve not edilen eksikler burada görünür."
              : "Satış hızına göre elinizdeki ürünler yetiyor.",
        }}
        {...((load.data?.total ?? 0) > all.length
          ? {
              footer: {
                count: countText(all.length, load.data?.total ?? 0),
                hint: "Sipariş bunlarla oluşur; kalanlar sonraki öneride gelir.",
              },
            }
          : {})}
      >
        {suppliers.map(([id, name]) => {
          const own = rows.filter(
            ({ supplier }) => (supplier ?? NO_SUPPLIER) === id
          );
          const { amount, unpriced } = totalOf(
            own.map(({ quantity: count, unitPrice }) => ({
              amount:
                unitPrice === null
                  ? null
                  : Math.round(((count / ONE) * unitPrice) / 100),
            }))
          );
          return (
            <TableCard
              key={id}
              title={name}
              toolbar={
                <Outcome>
                  {[
                    `${formatNumber(own.length)} ürün`,
                    ...(amount === null
                      ? []
                      : [`${formatMoney(amount)} (KDV hariç)`]),
                    ...(unpriced === 0 ? [] : [unpricedText(unpriced)]),
                  ].join(", ")}
                </Outcome>
              }
            >
              <EditableGrid<Suggested>
                label={`Sipariş önerisi: ${name}`}
                rows={own}
                rowKey={({ product }) => product}
                onChange={(changes) =>
                  setEdits((before) =>
                    changes.reduce(
                      (all, { columnKey, rowKey, value }) => ({
                        ...all,
                        [rowKey]: { ...all[rowKey], [columnKey]: value },
                      }),
                      before
                    )
                  )
                }
                columns={[
                  {
                    key: "name",
                    label: "Ürün",
                    width: "minmax(180px, 3fr)",
                    isRowHeader: true,
                    render: ({ name: product, product: productId }) => (
                      <Reference
                        text={product}
                        onOpen={open("product", productId)}
                      />
                    ),
                  },
                  {
                    key: "onHand",
                    label: "Eldeki",
                    width: "minmax(80px, 1fr)",
                    align: "end",
                    render: (row) => quantity(row.onHand, row.unit),
                  },
                  {
                    key: "onOrder",
                    label: "Yolda",
                    width: "minmax(80px, 1fr)",
                    align: "end",
                    render: (row) =>
                      row.onOrder === 0 ? "" : quantity(row.onOrder, row.unit),
                  },
                  {
                    key: "quantity",
                    label: "Sipariş",
                    width: "minmax(100px, 1fr)",
                    align: "end",
                    render: (row) => quantity(row.quantity, row.unit),
                    edit: {
                      text: (row) => cellText(row.quantity),
                      parse: (text) => parseCell(text, { isRequired: true }),
                    },
                  },
                  {
                    key: "unitPrice",
                    label: "Birim fiyat (KDV hariç)",
                    width: "minmax(120px, 1fr)",
                    align: "end",
                    render: ({ unitPrice }) => price(unitPrice),
                    edit: {
                      text: ({ unitPrice }) => cellText(unitPrice, 2),
                      parse: (text) => parseCell(text),
                    },
                  },
                  {
                    key: "supplier",
                    label: term("supplier"),
                    width: "minmax(130px, 1fr)",
                    align: "end",
                    render: (row) => (
                      <WriteButton
                        type="button"
                        size={UISize.SMALL}
                        variant={
                          row.supplier === null
                            ? UIVariant.SECONDARY
                            : UIVariant.GHOST
                        }
                        aria-label={`Tedarikçiyi seç: ${row.name}`}
                        onClick={() => setAsking(row)}
                      >
                        {row.supplier === null ? "Seç" : "Değiştir"}
                      </WriteButton>
                    ),
                  },
                ]}
              />
            </TableCard>
          );
        })}
      </ListPage>
      {isFiltering ? (
        <BasisDialog
          basis={basis}
          onClose={() => setFiltering(false)}
          onChosen={(next) => {
            setBasis(next);
            setFiltering(false);
          }}
        />
      ) : null}
      {asking === null ? null : (
        <SupplierDialog
          product={asking.name}
          onClose={() => setAsking(null)}
          onChosen={(supplier) => {
            setChosen({ ...chosen, [asking.product]: supplier });
            setAsking(null);
          }}
        />
      )}
    </>
  );
};

/** Neye göre: the level the shop set, or how fast each product sells. */
const BasisDialog = ({
  basis,
  onChosen,
  onClose,
}: {
  readonly basis: Basis;
  readonly onClose: () => void;
  readonly onChosen: (basis: Basis) => void;
}): ReactElement => {
  const [method, setMethod] = useState(basis.method);
  const [group, setGroup] = useState(basis.group);
  const [sold, setSold] = useState(String(basis.sold));
  const [cover, setCover] = useState(String(basis.cover));
  return (
    <ActionDialog
      title="Öneri neye göre hazırlansın"
      submitLabel="Uygula"
      isDirty={false}
      onClose={onClose}
      check={() => ({
        ...(sold === "" ? { sold: "Gün sayısını yazın." } : {}),
        ...(cover === "" ? { cover: "Gün sayısını yazın." } : {}),
      })}
      onSubmit={() => {
        onChosen({
          method,
          group,
          sold: Number(sold),
          cover: Number(cover),
        });
        return Promise.resolve();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <SegmentedControl
              label="Neye göre"
              value={method}
              onChange={setMethod}
              options={[
                { value: "critical", label: "Kritik seviye" },
                { value: "speed", label: "Satış hızı" },
              ]}
            />
          </FormGridItem>
          {method === "speed" ? (
            <>
              <FormGridItem span={12}>
                <Field label="Son kaç günün satışı" error={problem("sold")}>
                  {(props) => (
                    <WholeNumberInput
                      {...props}
                      min={1}
                      max={365}
                      unit="gün"
                      value={sold}
                      onChange={setSold}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={12}>
                <Field label="Kaç gün yetsin" error={problem("cover")}>
                  {(props) => (
                    <WholeNumberInput
                      {...props}
                      min={1}
                      max={365}
                      unit="gün"
                      value={cover}
                      onChange={setCover}
                    />
                  )}
                </Field>
              </FormGridItem>
            </>
          ) : null}
          <FormGridItem span={12}>
            <GroupField value={group} onChange={setGroup} />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

const SupplierDialog = ({
  onChosen,
  onClose,
  product,
}: {
  readonly product: string;
  readonly onClose: () => void;
  readonly onChosen: (supplier: { id: string; name: string }) => void;
}): ReactElement => {
  const [supplier, setSupplier] = useState<{
    id: string;
    name: string;
  } | null>(null);
  return (
    <ActionDialog
      title="Tedarikçiyi seç"
      description={`${product} kimden sipariş edilecek?`}
      submitLabel="Seç"
      isDirty={supplier !== null}
      onClose={onClose}
      check={() =>
        supplier === null ? { supplier: "Tedarikçiyi seçin." } : {}
      }
      onSubmit={() => {
        if (supplier !== null) onChosen(supplier);
        return Promise.resolve();
      }}
    >
      {(problem) => (
        <FormGridItem span={12}>
          <SupplierPicker
            isRequired
            value={supplier?.id ?? null}
            onChange={(_, row) => setSupplier(row)}
            error={problem("supplier")}
          />
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

type Shortage = {
  readonly id: string;
  readonly version: number;
  readonly product: string;
  readonly product_name: string;
  readonly quantity: number;
  readonly note: string | null;
  readonly status: string;
};
const SHORTAGE_FIELDS = ["product", "quantity", "note"] as const;

/** Eksikler: what was asked for and was not there; the suggestion takes them in. */
const Shortages = ({ frame, onChanged }: TabProps): ReactElement => {
  const open = useOpen<Route>();
  const { run } = useRun();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const [edited, setEdited] = useState<Shortage | "new" | null>(null);
  const list = useRows<Shortage>("replenish.shortage", { search });
  const changed = (): void => {
    setEdited(null);
    list.reload();
    onChanged();
  };
  const inCells = useRecordColumns<Shortage>("shortage", {
    canEdit: ({ status }) => status === "open",
    onChanged: changed,
  });
  const add = {
    label: "Yeni eksik notu",
    isWrite: true,
    onClick: () => setEdited("new"),
  };
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={add}
        search={{ value: search, onChange: setSearch, placeholder: "Ürün adı" }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Eksik notu yok.",
          description:
            "Sorulan ama bulunmayan ürünü not edin; sipariş önerisine girer.",
          action: add,
        }}
        {...listFooter(list)}
      >
        <DataTable<Shortage>
          label="Eksik notları"
          rows={list.rows}
          getRowKey={({ id }) => id}
          onRowActivate={(row) => {
            if (row.status === "open") setEdited(row);
          }}
          columns={inCells(
            [
              {
                key: "product",
                isWrapped: true,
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
                key: "quantity",
                label: "Miktar",
                isNumeric: true,
                isAlwaysVisible: true,
                render: (row) => quantity(row.quantity),
              },
              {
                key: "note",
                label: "Not",
                isWrapped: true,
                render: ({ note }) => note ?? "",
              },
              {
                key: "status",
                label: "Durum",
                isAlwaysVisible: true,
                render: ({ status }) => (
                  <Badge of={SHORTAGE_STATUSES} value={status} />
                ),
              },
              {
                key: "close",
                srLabel: "Notu kapat",
                align: "end",
                render: ({ id, product_name, status, version }) =>
                  status === "open" ? (
                    <WriteButton
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.GHOST}
                      aria-label={`Notu kapat: ${product_name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        return run(
                          "replenish.shortage.close",
                          { id, version },
                          { done: "Eksik notu kapandı.", onUndone: changed }
                        ).then(changed);
                      }}
                    >
                      Kapat
                    </WriteButton>
                  ) : null,
              },
            ],
            { product: "page" }
          )}
        />
      </ListPage>
      {edited === null ? null : (
        <ProgramRecordDialog
          record="shortage"
          title={edited === "new" ? "Yeni eksik notu" : "Eksik notu"}
          fields={SHORTAGE_FIELDS}
          row={edited === "new" ? null : edited}
          onClose={() => setEdited(null)}
          onSaved={changed}
        />
      )}
    </>
  );
};

type Order = {
  readonly id: string;
  /** The names of what it holds. */
  readonly contents: string;
  readonly phone: string | null;
  readonly version: number;
  readonly number: string | null;
  readonly date: string;
  readonly delivery_date: string | null;
  readonly party_name: string;
  readonly supplier: string;
  readonly payable: number | null;
  readonly unpriced: number;
  readonly status: string;
  readonly note: string | null;
};

const NO_FILTERS = {} as const;

const Orders = ({
  filters = NO_FILTERS,
  frame,
}: Pick<TabProps, "frame"> & {
  readonly filters?: Readonly<Record<string, unknown>>;
}): ReactElement => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const list = useRows<Order>("replenish.order", { search, filters });
  return (
    <ListPage
      {...frame}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: `${term("supplier")} ya da sipariş no`,
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{
        title: "Henüz sipariş yok.",
        description: "Öneri sekmesindeki ürünlerden sipariş oluşturun.",
        action: {
          label: "Öneriyi aç",
          onClick: () =>
            navigation.replace({ view: "replenish", tab: "suggestion" }),
        },
      }}
      {...listFooter(list)}
    >
      <DataTable<Order>
        label="Siparişler"
        rows={list.rows}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) => navigation.navigate({ view: "order", id })}
        columns={readColumns<Order>("final", [
          {
            key: "supplier",
            isWrapped: true,
            label: term("supplier"),
            isAlwaysVisible: true,
            render: ({ party_name, supplier }) => (
              <Link view="supplier" id={supplier} text={party_name} />
            ),
          },
          {
            key: "contents",
            isWrapped: true,
            label: "Ürünler",
            render: ({ contents }) => contents,
          },
          {
            key: "payable",
            label: "Tutar",
            isMoney: true,
            render: ({ payable, unpriced }) => knownTotal(payable, unpriced),
          },
          {
            key: "status",
            label: "Durum",
            isAlwaysVisible: true,
            render: ({ status }) => (
              <Badge of={ORDER_STATUSES} value={status} />
            ),
          },
          {
            key: "number",
            label: "Sipariş no",
            render: ({ number }) => number ?? "",
          },
          {
            key: "date",
            label: "Tarih",
            render: ({ date }) => formatDate(date),
          },
          {
            key: "delivery",
            label: "Teslim",
            render: ({ delivery_date }) =>
              delivery_date === null ? "" : formatDate(delivery_date),
          },
          {
            key: "phone",
            label: "Telefon",
            render: ({ phone }) => (phone === null ? "" : formatPhone(phone)),
          },
        ])}
      />
    </ListPage>
  );
};

const Terms = ({ frame, onChanged }: TabProps): ReactElement => {
  const { term } = useEngine();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const [isAdding, setAdding] = useState(false);
  const list = useRows<Term>("replenish.supplier-term", { search });
  const changed = (): void => {
    setAdding(false);
    list.reload();
    onChanged();
  };
  const add = {
    label: "Yeni alış koşulu",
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
          placeholder: `Ürün ya da ${term("supplier").toLocaleLowerCase("tr-TR")}`,
        }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Henüz alış koşulu yok.",
          description:
            "Tedarikçinin liste fiyatını, iskontosunu ve mal fazlasını yazın; öneri en ucuz olanı seçer.",
          action: add,
        }}
        {...listFooter(list)}
      >
        <TermsTable rows={list.rows} onChanged={changed} />
      </ListPage>
      {isAdding ? (
        <TermDialog onClose={() => setAdding(false)} onSaved={changed} />
      ) : null}
    </>
  );
};

const CONTENT = {
  suggestion: Suggestion,
  shortages: Shortages,
  orders: Orders,
  terms: Terms,
} as const;

/** Sipariş önerisi: what to buy, what is missing, the orders and the suppliers' prices. */
const ReplenishPage: FC<{ readonly tab?: string }> = ({ tab }) => {
  const navigation = useNavigation<Route>();
  const { call, term } = useEngine();
  const current = TABS.find(({ id }) => id === tab)?.id ?? "suggestion";
  const counts = useLoad(async () => {
    const total = async (channel: string, input: object): Promise<number> =>
      (await call<{ total: number }>(channel, input)).total;
    const [suggestion, shortages, orders, terms] = await Promise.all([
      total("replenish.suggest", {}),
      total("replenish.shortage:list", {
        filters: { status: ["open"] },
        limit: 1,
      }),
      total("replenish.order:list", { limit: 1 }),
      total("replenish.supplier-term:list", { limit: 1 }),
    ]);
    return { suggestion, shortages, orders, terms };
  }, []);
  const Content = CONTENT[current];
  return (
    <Content
      onChanged={counts.reload}
      frame={{
        title: term("replenishMenu"),
        testId: "replenish",
        tabs: {
          activeId: current,
          onChange: (id) => navigation.replace({ view: "replenish", tab: id }),
          items: TABS.map((each) => ({
            ...each,
            count: counts.data?.[each.id] ?? null,
          })),
        },
      }}
    />
  );
};

type OrderLine = {
  readonly line: string;
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: number;
  readonly waiting: number;
  readonly unitPrice: number | null;
  readonly amount: number | null;
};

/** A product put on a draft order. */
const OrderProductDialog = ({
  onAdd,
  onClose,
}: {
  readonly onClose: () => void;
  readonly onAdd: (row: { product: string; quantity: number }) => Promise<void>;
}): ReactElement => {
  const [product, setProduct] = useState<string | null>(null);
  const [count, setCount] = useState<number | null>(null);
  return (
    <ActionDialog
      title="Ürün ekle"
      submitLabel="Ekle"
      isDirty={product !== null}
      fields={["product", "quantity"]}
      onClose={onClose}
      check={() => ({
        ...(product === null ? { product: "Ürünü seçin." } : {}),
        ...(count === null || count === 0
          ? { quantity: "Miktarı yazın." }
          : {}),
      })}
      onSubmit={() =>
        onAdd({ product: product as string, quantity: count as number })
      }
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <ProductPicker
              isRequired
              value={product}
              onChange={setProduct}
              error={problem("product")}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <QuantityField
              isRequired
              value={count}
              onChange={setCount}
              error={problem("quantity")}
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** A supplier order: corrected while a draft, given, printed or saved, then received. */
const OrderPage: FC<{ readonly id: string }> = ({ id }) => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, print, saveFile, term } = useEngine();
  const { run } = useRun();
  const [dialog, setDialog] = useState<"add" | "day" | "cancel" | null>(null);
  const load = useLoad(
    () =>
      Promise.all([
        call<Order>("replenish.order:get", id),
        call<readonly OrderLine[]>("replenish.order.lines", { id }),
      ]).then(([order, lines]) => ({ order, lines })),
    [id]
  );
  const back = {
    label: "Siparişler",
    onClick: () => navigation.navigate({ view: "replenish", tab: "orders" }),
  };
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  if (load.data === null)
    return (
      <RecordPage
        title="Sipariş"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[{ id: "goods", label: "Ürünler", content: null }]}
      />
    );
  const { lines, order } = load.data;
  const isDraft = order.status === "draft";
  const isWaiting = order.status === "final" || order.status === "partial";
  const saveLines = async (
    rows: readonly {
      readonly product: string;
      readonly quantity: number;
      /** Null for goods without a price; left out, what they cost us. */
      readonly unitPrice?: number | null;
    }[]
  ): Promise<void> => {
    await call("replenish.order.saveLines", {
      id,
      version: order.version,
      rows: rows.map(({ product, quantity: count, unitPrice }) => ({
        product,
        quantity: count,
        ...(unitPrice === undefined ? {} : { unitPrice }),
      })),
    });
    changed();
  };
  const saveCells = async (rows: readonly OrderLine[]): Promise<void> => {
    try {
      await saveLines(rows);
    } catch (error) {
      toast.error(sayError(error));
      load.reload();
    }
  };
  const { label, tone } = statusOf(ORDER_STATUSES, order.status);
  const printOrder = () => print({ output: OUTPUT.purchaseOrder, record: id });
  return (
    <>
      <RecordPage
        testId="order"
        title={`Sipariş ${order.number ?? "taslağı"} · ${order.party_name}`}
        status={{ label, tone }}
        meta={[
          formatDate(order.date),
          `${formatNumber(lines.length)} ürün`,
          knownTotal(order.payable, order.unpriced),
        ].join(" · ")}
        back={back}
        nextStep={
          isDraft
            ? {
                label: "Siparişi ver",
                isWrite: true,
                onClick: () =>
                  run(
                    "replenish.order.finalize",
                    { id, version: order.version },
                    {
                      done: "Sipariş verildi. Yazdırıp ya da dosyasını kaydedip gönderin.",
                    }
                  ).then(load.reload),
              }
            : isWaiting
              ? {
                  label: "Mal kabul başlat",
                  isWrite: true,
                  onClick: () =>
                    navigation.navigate({ view: "new-receiving", order: id }),
                }
              : { label: "Yazdır", onClick: printOrder }
        }
        actions={
          isDraft || isWaiting
            ? [{ id: "print", label: "Yazdır", onSelect: printOrder }]
            : []
        }
        secondaryActions={[
          {
            id: "file",
            label: "Dosyaya kaydet (CSV)",
            onSelect: () =>
              saveFile({
                channel: "replenish.export",
                input: { id },
                title: "Siparişi kaydet",
              }),
          },
          ...(isDraft || isWaiting
            ? [
                {
                  id: "cancel",
                  label: "İptal et",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("cancel"),
                },
              ]
            : []),
        ]}
        tabs={[
          {
            id: "goods",
            label: "Ürünler",
            frame: "cards",
            content: (
              <>
                <ContentCard
                  title="Sipariş"
                  actions={
                    isDraft ? (
                      <WriteButton
                        type="button"
                        size={UISize.SMALL}
                        variant={UIVariant.GHOST}
                        onClick={() => setDialog("day")}
                      >
                        Düzenle
                      </WriteButton>
                    ) : undefined
                  }
                >
                  <FormGrid>
                    <Fact
                      label={term("supplier")}
                      value={order.party_name}
                      onOpen={open("supplier", order.supplier)}
                    />
                    <Fact
                      label="Sipariş tarihi"
                      value={formatDate(order.date)}
                    />
                    <Fact
                      label="Teslim tarihi"
                      value={
                        order.delivery_date === null
                          ? null
                          : formatDate(order.delivery_date)
                      }
                    />
                    <Fact label="Not" value={order.note} span={12} />
                  </FormGrid>
                </ContentCard>
                <TableCard
                  title="Ürünler"
                  toolbar={
                    isDraft ? (
                      <WriteButton
                        type="button"
                        variant={UIVariant.SECONDARY}
                        onClick={() => setDialog("add")}
                      >
                        Ürün ekle
                      </WriteButton>
                    ) : undefined
                  }
                >
                  <EditableGrid<OrderLine>
                    label="Siparişteki ürünler"
                    rows={lines}
                    rowKey={({ line }) => line}
                    isReadOnly={!isDraft}
                    {...(isDraft && lines.length > 1
                      ? {
                          onRemoveRow: (row: OrderLine) =>
                            void saveCells(
                              lines.filter(({ line }) => line !== row.line)
                            ),
                        }
                      : {})}
                    onChange={(changes) =>
                      saveCells(
                        lines.map((row) =>
                          changes
                            .filter(({ rowKey }) => rowKey === row.line)
                            .reduce<OrderLine>(
                              (edited, { columnKey, value }) => ({
                                ...edited,
                                [columnKey]: value,
                              }),
                              row
                            )
                        )
                      )
                    }
                    columns={[
                      {
                        key: "name",
                        label: "Ürün",
                        width: "minmax(180px, 3fr)",
                        isRowHeader: true,
                        render: ({ name, product }) => (
                          <Reference
                            text={name}
                            onOpen={open("product", product)}
                          />
                        ),
                      },
                      {
                        key: "quantity",
                        label: "Miktar",
                        width: "minmax(100px, 1fr)",
                        align: "end",
                        render: (row) => quantity(row.quantity, row.unit),
                        edit: {
                          text: (row) => cellText(row.quantity),
                          parse: (text) =>
                            parseCell(text, { isRequired: true }),
                        },
                      },
                      ...(isWaiting
                        ? [
                            {
                              key: "waiting",
                              label: "Beklenen",
                              width: "minmax(100px, 1fr)",
                              align: "end" as const,
                              render: (row: OrderLine) =>
                                quantity(row.waiting, row.unit),
                            },
                          ]
                        : []),
                      {
                        key: "unitPrice",
                        label: "Birim fiyat (KDV hariç)",
                        width: "minmax(130px, 1fr)",
                        align: "end",
                        render: ({ unitPrice }) => price(unitPrice),
                        edit: {
                          text: ({ unitPrice }) => cellText(unitPrice, 2),
                          parse: (text) => parseCell(text),
                        },
                      },
                      {
                        key: "amount",
                        label: "Tutar",
                        width: "minmax(110px, 1fr)",
                        align: "end",
                        render: ({ amount }) =>
                          amount === null ? "" : formatMoney(amount),
                      },
                    ]}
                  />
                </TableCard>
              </>
            ),
          },
        ]}
      />
      {dialog === "add" ? (
        <OrderProductDialog
          onClose={close}
          onAdd={async ({ product, quantity: count }) => {
            const known = lines.find((line) => line.product === product);
            await saveLines(
              known === undefined
                ? [...lines, { product, quantity: count }]
                : lines.map((line) =>
                    line === known
                      ? { ...line, quantity: line.quantity + count }
                      : line
                  )
            );
          }}
        />
      ) : null}
      {dialog === "day" ? (
        <ProgramRecordDialog
          record="purchase_order"
          title="Bilgileri düzenle"
          fields={["delivery_date", "note"]}
          spans={{ delivery_date: 12, note: 12 }}
          row={order}
          onClose={close}
          onSaved={changed}
        />
      ) : null}
      {dialog === "cancel" ? (
        <CancelDialog
          title="Siparişi iptal et"
          description="Gelmeyen ürünler artık beklenmez."
          submitLabel="Siparişi iptal et"
          onClose={close}
          onSubmit={async (reason) => {
            await call("replenish.order.cancel", { id, reason });
            changed();
          }}
        />
      ) : null}
    </>
  );
};

export { OrderPage, Orders, ReplenishPage };
