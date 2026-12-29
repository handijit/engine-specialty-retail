import {
  ListPage,
  Reference,
  useNavigation,
  useOpen,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ITEM_DEBT_KINDS,
  LABEL_KINDS,
  LABEL_REASONS,
  OUTPUT,
} from "@handijitcom/engine-specialty-retail";
import {
  ConfirmDialog,
  DataTable,
  formatDate,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns, useRecordColumns, anyOf } from "../cells";
import { Link } from "../links";
import { useBulkPriceRun } from "../bulk-price-run";
import { usePrintLabels } from "../devices";
import { labelOf, listFooter, price, quantity, useRun } from "../kit";
import type { Frame } from "../kit";
import { GroupList, QuickKeyList, WarehouseList } from "../lists";
import { useSector } from "../program-context";
import type { Route } from "../routes";
import { ProductRules } from "../rules";
import { ChosenBar, useSelection } from "../selection";
import { useRows } from "../use-rows";
import { LoanDialog } from "./loan-dialog";
import { DiscountDialog, ReturnListDialog } from "./product-dialogs";
import type { ExpiringLot } from "./product-dialogs";

type Product = {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly barcode: string | null;
  readonly group: string;
  readonly unit: string;
  readonly sale_price: number | null;
  readonly purchase_price: number | null;
  readonly brand: string | null;
  readonly on_hand: number;
  readonly critical: number | null;
  readonly is_critical: boolean;
  readonly shelf: string | null;
};
type Label = {
  readonly id: string;
  readonly product: string;
  readonly product_name: string;
  readonly product_code: string;
  readonly kind: string;
  readonly version: number;
  readonly reason: string;
  readonly old_price: number | null;
  readonly new_price: number | null;
  readonly changed_on: string;
  readonly copies: number;
};
type Debt = {
  readonly id: string;
  readonly version: number;
  readonly contact: string;
  readonly contact_name: string;
  readonly product: string;
  readonly product_name: string;
  readonly quantity: number;
  readonly kind: string;
  readonly opened_on: string;
  readonly note: string | null;
};
type Today = {
  readonly products: number;
  readonly critical: number;
  readonly labels: number;
  readonly expiring: number;
};

type TabProps = { readonly frame: Frame; readonly onChanged?: () => void };

const CRITICAL = { critical: true } as const;
const WAITING = { printed: false } as const;
const OPEN = { open: true } as const;
const NONE = {} as const;

/** Tümü and Kritik stok: the products with their price and what the shop has. */
const ProductList = ({
  frame,
  isCritical,
}: TabProps & { readonly isCritical: boolean }): ReactElement => {
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const navigation = useNavigation<Route>();
  const { call } = useEngine();
  const list = useRows<Product>("catalog.product", {
    search,
    filters: isCritical ? CRITICAL : NONE,
  });
  const inCells = useRecordColumns<Product>("product", {
    onChanged: list.reload,
  });
  const groups = useLoad(
    () =>
      call<{ rows: readonly { id: string; name: string }[] }>(
        "catalog.group:list",
        { limit: 1_000 }
      ).then(({ rows }) => new Map(rows.map(({ id, name }) => [id, name]))),
    []
  );
  return (
    <ListPage
      {...frame}
      primaryAction={{
        label: "Yeni ürün",
        isWrite: true,
        onClick: () => navigation.navigate({ view: "new-product" }),
      }}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Ürün adı, kodu ya da barkodu",
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={
        isCritical
          ? {
              title: "Kritik seviyenin altında ürün yok.",
              description:
                "Ürünün kritik seviyesini yazın; stok altına inince burada görünür.",
            }
          : {
              title: "Henüz ürün yok.",
              description: "İlk ürünü ekleyin ya da barkodunu okutun.",
              action: {
                label: "Yeni ürün",
                isWrite: true,
                onClick: () => navigation.navigate({ view: "new-product" }),
              },
            }
      }
      {...listFooter(list)}
    >
      <DataTable<Product>
        label="Ürünler"
        rows={list.rows}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) => navigation.navigate({ view: "product", id })}
        columns={inCells(
          [
            {
              key: "name",
              label: "Ürün",
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            {
              key: "sale_price",
              label: "Satış fiyatı",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ sale_price }) => price(sale_price),
            },
            {
              key: "on_hand",
              label: "Stok",
              isNumeric: true,
              isAlwaysVisible: true,
              render: ({ on_hand, unit }) => quantity(on_hand, unit),
            },
            {
              key: "state",
              label: "Durum",
              render: ({ is_critical, on_hand }: Product) =>
                on_hand <= 0 ? (
                  <StatusBadge tone="danger">Bitti</StatusBadge>
                ) : is_critical ? (
                  <StatusBadge tone="warning">Kritik stok</StatusBadge>
                ) : (
                  <StatusBadge tone="success">Var</StatusBadge>
                ),
            },
            ...(isCritical
              ? [
                  {
                    key: "critical",
                    label: "Kritik seviye",
                    isNumeric: true,
                    render: ({ critical, unit }: Product) =>
                      quantity(critical ?? 0, unit),
                  },
                ]
              : []),
            {
              key: "purchase_price",
              label: "Alış fiyatı",
              isMoney: true,
              render: ({ purchase_price }) =>
                purchase_price === null ? "" : price(purchase_price),
            },
            {
              key: "group",
              label: "Grup",
              render: ({ group }) => groups.data?.get(group) ?? "",
            },
            ...(anyOf(list.rows, ({ brand }) => brand)
              ? [
                  {
                    key: "brand",
                    label: "Marka",
                    render: ({ brand }: Product) => brand ?? "",
                  },
                ]
              : []),
            {
              key: "barcode",
              label: "Barkod",
              readOnly: "page" as const,
              render: ({ barcode }) => barcode ?? "",
            },
            ...(anyOf(list.rows, ({ shelf }) => shelf)
              ? [
                  {
                    key: "shelf",
                    label: "Raf",
                    render: ({ shelf }: Product) => shelf ?? "",
                  },
                ]
              : []),
            { key: "code", label: "Kod", render: ({ code }) => code },
          ],
          { name: "page", state: "computed" }
        )}
      />
    </ListPage>
  );
};

/** Etiket bekleyen: the labels to print, printed whole or chosen. */
const LabelList = ({ frame, onChanged }: TabProps): ReactElement => {
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const open = useOpen<Route>();
  const print = usePrintLabels();
  const { isBusy, run } = useRun();
  const list = useRows<Label>("labels.queue", { search, filters: WAITING });
  const inCells = useRecordColumns<Label>("label", { onChanged: list.reload });
  const selection = useSelection(
    list.rows,
    ({ id }) => id,
    ({ product_name }) => product_name
  );
  const changed = (): void => {
    selection.clear();
    list.reload();
    onChanged?.();
  };
  const remove = async (): Promise<void> => {
    await run(
      "labels.discard",
      { ids: selection.chosen.map(({ id }) => id) },
      { done: "Etiketler sıradan çıkarıldı.", onUndone: changed }
    );
    changed();
  };
  return (
    <ListPage
      {...frame}
      primaryAction={{
        label: "Etiketleri bas",
        isWrite: true,
        onClick: () => print([], changed),
      }}
      search={{ value: search, onChange: setSearch, placeholder: "Ürün adı" }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{
        title: "Basılacak etiket yok.",
        description:
          "Fiyatı değişen ve yeni eklenen ürünlerin etiketi buraya gelir.",
      }}
      {...listFooter(list)}
    >
      <DataTable<Label>
        label="Basılacak etiketler"
        rows={list.rows}
        getRowKey={({ id }) => id}
        bulkBar={
          selection.chosen.length === 0 ? undefined : (
            <ChosenBar count={selection.chosen.length}>
              <WriteButton
                type="button"
                size={UISize.SMALL}
                variant={UIVariant.SECONDARY}
                onClick={() =>
                  print(
                    selection.chosen.map(({ id }) => id),
                    changed
                  )
                }
              >
                Seçilenleri bas
              </WriteButton>
              <WriteButton
                type="button"
                size={UISize.SMALL}
                variant={UIVariant.GHOST}
                isLoading={isBusy}
                onClick={() => void remove()}
              >
                Sıradan çıkar
              </WriteButton>
            </ChosenBar>
          )
        }
        columns={inCells(
          [
            selection.column,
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
            { key: "code", label: "Kod", render: (row) => row.product_code },
            {
              key: "kind",
              label: "Etiket",
              render: ({ kind }) => labelOf(LABEL_KINDS, kind),
            },
            {
              key: "reason",
              label: "Neden",
              isWrapped: true,
              render: ({ reason }) => labelOf(LABEL_REASONS, reason),
            },
            {
              key: "old",
              label: "Eski fiyat",
              isMoney: true,
              render: ({ old_price }) => price(old_price),
            },
            {
              key: "new",
              label: "Yeni fiyat",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ new_price }) => price(new_price),
            },
            {
              key: "copies",
              label: "Adet",
              isNumeric: true,
              render: ({ copies }) => String(copies),
            },
          ],
          { product: "page" }
        )}
      />
    </ListPage>
  );
};

const lifeOf = (
  days: number
): { label: string; tone: "danger" | "warning" | "info" } =>
  days < 0
    ? { label: `${String(-days)} gün geçti`, tone: "danger" }
    : days === 0
      ? { label: "Bugün son gün", tone: "danger" }
      : { label: `${String(days)} gün kaldı`, tone: "warning" };

/** Miadı yaklaşan: the batches by their last day; reduced, sent back or written off. */
const ExpiringList = ({ frame, onChanged }: TabProps): ReactElement => {
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const { call } = useEngine();
  const open = useOpen<Route>();
  const navigation = useNavigation<Route>();
  const print = usePrintLabels();
  const { isBusy, run } = useRun();
  const { round } = useBulkPriceRun();
  const [dialog, setDialog] = useState<"discount" | "return" | "scrap" | null>(
    null
  );
  const list = useLoad(
    () => call<{ rows: readonly ExpiringLot[] }>("expiry.list", {}),
    [round]
  );
  const wanted = search.trim().toLocaleLowerCase("tr-TR");
  const rows = (list.data?.rows ?? []).filter(({ code, lotNo, name }) =>
    `${name} ${code} ${lotNo}`.toLocaleLowerCase("tr-TR").includes(wanted)
  );
  const selection = useSelection(
    rows,
    ({ lot }) => lot,
    ({ lotNo, name }) => `${name}, ${lotNo}`
  );
  const { chosen } = selection;
  const changed = (): void => {
    setDialog(null);
    selection.clear();
    list.reload();
    onChanged?.();
  };
  const endDiscount = async (): Promise<void> => {
    await run(
      "expiry.discount.end",
      { lots: chosen.map(({ lot }) => lot) },
      { done: "İndirim kaldırıldı.", onUndone: changed }
    );
    changed();
  };
  const printDiscounts = async (labels: readonly string[]): Promise<void> => {
    changed();
    await print(labels, changed);
  };
  return (
    <>
      <ListPage
        {...frame}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ürün adı, kodu ya da lot",
        }}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Son tarihi yaklaşan ürün yok.",
          description: "Kaç gün kala uyarılacağı Kurallar sekmesindedir.",
        }}
      >
        <DataTable<ExpiringLot>
          label="Miadı yaklaşan ürünler"
          rows={rows}
          getRowKey={({ lot }) => lot}
          bulkBar={
            chosen.length === 0 ? undefined : (
              <ChosenBar count={chosen.length}>
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.SECONDARY}
                  onClick={() => setDialog("discount")}
                >
                  İndirim uygula
                </WriteButton>
                {chosen.some(({ discounted }) => discounted !== null) ? (
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    isLoading={isBusy}
                    onClick={() => void endDiscount()}
                  >
                    İndirimi kaldır
                  </WriteButton>
                ) : null}
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  onClick={() => setDialog("return")}
                >
                  İade listesine ekle
                </WriteButton>
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  onClick={() => setDialog("scrap")}
                >
                  Fire yaz
                </WriteButton>
              </ChosenBar>
            )
          }
          columns={readColumns<ExpiringLot>("computed", [
            selection.column,
            {
              key: "product",
              label: "Ürün",
              isAlwaysVisible: true,
              render: ({ name, product }) => (
                <Reference text={name} onOpen={open("product", product)} />
              ),
            },
            { key: "lot", label: "Lot", render: ({ lotNo }) => lotNo },
            {
              key: "expires",
              label: "Son tarih",
              render: ({ expiresOn }) => formatDate(expiresOn),
            },
            {
              key: "life",
              label: "Durum",
              isAlwaysVisible: true,
              render: ({ daysLeft }) => {
                const { label, tone } = lifeOf(daysLeft);
                return <StatusBadge tone={tone}>{label}</StatusBadge>;
              },
            },
            {
              key: "quantity",
              label: "Stok",
              isNumeric: true,
              render: (row) => quantity(row.quantity, row.unit),
            },
            {
              key: "price",
              label: "Fiyat",
              isMoney: true,
              render: (row) => price(row.price),
            },
            {
              key: "discounted",
              label: "İndirimli",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ discounted }) => price(discounted),
            },
          ])}
        />
      </ListPage>
      {dialog === "discount" ? (
        <DiscountDialog
          lots={chosen}
          onClose={() => setDialog(null)}
          onDone={(labels) => void printDiscounts(labels)}
        />
      ) : null}
      {dialog === "return" ? (
        <ReturnListDialog
          lots={chosen}
          onClose={() => setDialog(null)}
          onDone={(id) => {
            setDialog(null);
            navigation.navigate({ view: "return-list", id });
          }}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "scrap"}
        variant="destructive"
        title={`${String(chosen.length)} lot fire yazılsın mı?`}
        description="Seçilen lotların tamamı stoktan düşer ve fire raporuna yazılır."
        confirmLabel="Fire yaz"
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          await run(
            "expiry.scrap",
            {
              rows: chosen.map(({ lot, quantity: qty }) => ({
                lot,
                quantity: qty,
              })),
            },
            { done: "Fire yazıldı." }
          );
          changed();
        }}
      />
    </>
  );
};

/** Emanet ve borç: goods kept for a customer, or given short and owed. */
const DebtList = ({ frame, onChanged }: TabProps): ReactElement => {
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const open = useOpen<Route>();
  const { print, term } = useEngine();
  const { run } = useRun();
  const [isAdding, setAdding] = useState(false);
  const [closing, setClosing] = useState<Debt | null>(null);
  const list = useRows<Debt>("stock.item-debt", { search, filters: OPEN });
  const changed = (): void => {
    list.reload();
    onChanged?.();
  };
  const inCells = useRecordColumns<Debt>("item_debt", {
    onChanged: list.reload,
  });
  const close = async (row: Debt, returned: boolean): Promise<void> => {
    await run(
      "stock.item-debt.close",
      { id: row.id, version: row.version, returned },
      { done: "Kayıt kapandı." }
    );
    setClosing(null);
    changed();
  };
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={{
          label: "Yeni emanet ya da borç",
          isWrite: true,
          onClick: () => setAdding(true),
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: `${term("customer")} ya da ürün adı`,
        }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Açık emanet ya da borç yok.",
          description: `${term("customer")} için ayrılan ya da eksik verilen ürünü buraya yazın.`,
        }}
        {...listFooter(list)}
      >
        <DataTable<Debt>
          label="Emanet ve borç"
          rows={list.rows}
          getRowKey={({ id }) => id}
          columns={inCells(
            [
              {
                key: "contact",
                label: term("customer"),
                isAlwaysVisible: true,
                render: ({ contact, contact_name }) => (
                  <Link view="person" id={contact} text={contact_name} />
                ),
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
                key: "kind",
                label: "Tür",
                render: ({ kind }) => labelOf(ITEM_DEBT_KINDS, kind),
              },
              {
                key: "quantity",
                label: "Miktar",
                isNumeric: true,
                render: (row) => quantity(row.quantity),
              },
              {
                key: "opened",
                label: "Tarih",
                render: ({ opened_on }) => formatDate(opened_on),
              },
              {
                key: "note",
                label: "Not",
                isWrapped: true,
                render: ({ note }) => note ?? "",
              },
              {
                key: "slip",
                srLabel: "Emanet fişi",
                align: "end",
                render: ({ id, kind }) =>
                  kind === "held_for_customer" ? (
                    <WriteButton
                      isWrite={false}
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.SECONDARY}
                      onClick={() =>
                        print({ output: OUTPUT.depositSlip, record: id })
                      }
                    >
                      Fiş yazdır
                    </WriteButton>
                  ) : null,
              },
              {
                key: "close",
                srLabel: "Kaydı kapat",
                align: "end",
                render: (row) => (
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.SECONDARY}
                    onClick={() => setClosing(row)}
                  >
                    Kapat
                  </WriteButton>
                ),
              },
            ],
            {
              contact: "page",
              product: "page",
              kind: "final",
              opened: "computed",
            }
          )}
        />
      </ListPage>
      {isAdding ? (
        <LoanDialog
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            changed();
          }}
        />
      ) : null}
      {closing === null ? null : (
        <ConfirmDialog
          isOpen
          variant="neutral"
          title={
            closing.kind === "short_given"
              ? `${term("customer")} ürünü geri getirdi mi?`
              : "Emanet teslim edildi mi?"
          }
          description={
            closing.kind === "short_given"
              ? `${closing.contact_name}, ${closing.product_name}: ürün stoğa geri girer ve borç kapanır.`
              : `${closing.contact_name}, ${closing.product_name}: emanet kapanır, stok değişmez.`
          }
          confirmLabel={
            closing.kind === "short_given"
              ? "Geri geldi, kapat"
              : "Teslim edildi"
          }
          onClose={() => setClosing(null)}
          onConfirm={() => close(closing, closing.kind === "short_given")}
        />
      )}
    </>
  );
};

/** The tabs beside the lists: the small lists and the rules of the products. */
const useProductPanels = (): readonly {
  readonly id: string;
  readonly label: string;
  readonly panel: ReactElement;
}[] => {
  const { isLoose } = useSector();
  return [
    { id: "groups", label: "Ürün grupları", panel: <GroupList /> },
    ...(isLoose
      ? [{ id: "quick-keys", label: "Hızlı tuşlar", panel: <QuickKeyList /> }]
      : []),
    { id: "warehouses", label: "Depolar", panel: <WarehouseList /> },
    { id: "rules", label: "Kurallar", panel: <ProductRules /> },
  ];
};

/** The ⋯ menu of the products: what is done to many of them at once. */
const useProductActions = (): NonNullable<Frame["moreActions"]> => {
  const { has, saveFile } = useEngine();
  const { hasClaims, isLoose } = useSector();
  const navigation = useNavigation<Route>();
  const go = (route: Route) => () => navigation.navigate(route);
  return [
    ...(has("count")
      ? [
          {
            id: "count",
            label: "Sayım başlat",
            isWrite: true,
            onSelect: go({ view: "new-count" }),
          },
          {
            id: "counts",
            label: "Sayımlar",
            onSelect: go({ view: "counts" }),
          },
        ]
      : []),
    {
      id: "bulk",
      label: "Toplu fiyat değiştir",
      isWrite: true,
      onSelect: go({ view: "bulk-prices" }),
    },
    ...(isLoose
      ? [
          {
            id: "suggest",
            label: "Hedef kâra göre fiyat öner",
            isWrite: true,
            onSelect: go({ view: "bulk-prices", tab: "suggest" }),
          },
        ]
      : []),
    ...(hasClaims
      ? [
          {
            id: "official",
            label: "Fiyat listesi içe al",
            isWrite: true,
            onSelect: go({ view: "official-prices" }),
          },
        ]
      : []),
    ...(has("expiry")
      ? [
          {
            id: "returns",
            label: "İade listeleri",
            onSelect: go({ view: "return-lists" }),
          },
        ]
      : []),
    ...(isLoose
      ? [
          {
            id: "scale",
            label: "Terazi listesini kaydet",
            onSelect: () =>
              saveFile({
                channel: "labels.scale.export",
                title: "Terazi listesi",
              }),
          },
        ]
      : []),
  ];
};

const LISTS: Readonly<Record<string, FC<TabProps>>> = {
  critical: (props) => <ProductList {...props} isCritical />,
  labels: LabelList,
  expiring: ExpiringList,
  debts: DebtList,
  all: (props) => <ProductList {...props} isCritical={false} />,
};

/** Ürünler: the products and what waits for someone about them. */
const ProductsPage: FC<{ readonly tab?: string }> = ({ tab = "all" }) => {
  const navigation = useNavigation<Route>();
  const { call, has, term } = useEngine();
  const { hasClaims } = useSector();
  const panels = useProductPanels();
  const moreActions = useProductActions();
  const { round } = useBulkPriceRun();
  const counts = useLoad(
    () =>
      Promise.all([
        call<Today>("dashboard.today"),
        call<{ total: number }>("stock.item-debt:list", {
          filters: OPEN,
          limit: 1,
        }),
      ]).then(([today, debts]) => ({ ...today, debts: debts.total })),
    [round]
  );
  const { critical, debts, expiring, labels, products } = counts.data ?? {};
  const tabs = {
    activeId: tab,
    onChange: (id: string) => navigation.replace({ view: "products", tab: id }),
    items: [
      { id: "all", label: "Tümü", count: products ?? null },
      { id: "critical", label: "Kritik stok", count: critical ?? null },
      { id: "labels", label: "Etiket bekleyen", count: labels ?? null },
      ...(has("expiry")
        ? [
            {
              id: "expiring",
              label: "Miadı yaklaşan",
              count: expiring ?? null,
            },
          ]
        : []),
      ...(hasClaims
        ? [{ id: "debts", label: "Emanet ve borç", count: debts ?? null }]
        : []),
      ...panels.map(({ id, label }) => ({ id, label })),
    ],
  };
  const title = term("productsMenu");
  const panel = panels.find(({ id }) => id === tab);
  if (panel !== undefined)
    return (
      <ListPage
        title={title}
        testId="products"
        tabs={tabs}
        panel={panel.panel}
      />
    );
  const List = LISTS[tab] as FC<TabProps>;
  return (
    <List
      key={tab}
      onChanged={counts.reload}
      frame={{ title, testId: "products", tabs, moreActions }}
    />
  );
};

export {
  DebtList,
  ProductList,
  ProductsPage,
  useProductActions,
  useProductPanels,
};
