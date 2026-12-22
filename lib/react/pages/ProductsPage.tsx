import {
  ListPage,
  Reference,
  useNavigation,
  useOpen,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ITEM_DEBT_KINDS,
  LABEL_KINDS,
  LABEL_REASONS,
} from "@handijitcom/engine-specialty-retail";
import {
  ConfirmDialog,
  DataTable,
  formatDate,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ComponentProps, FC, ReactElement } from "react";
import { useState } from "react";

import { usePrintLabels } from "../devices";
import { labelOf, listFooter, price, quantity, useRun } from "../kit";
import type { Route } from "../routes";
import { ChosenBar, useSelection } from "../selection";
import { useRows } from "../use-rows";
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
  readonly reason: string;
  readonly old_price: number | null;
  readonly new_price: number | null;
  readonly changed_on: string;
  readonly copies: number;
};
type Debt = {
  readonly id: string;
  readonly version: number;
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

type TabId = "all" | "critical" | "labels" | "expiring" | "debts";
/** What every tab's list shares: the title, the tabs, the search and the ⋯ menu. */
type Frame = Pick<
  ComponentProps<typeof ListPage>,
  "title" | "primaryAction" | "tabs" | "moreActions"
> & { readonly search: string; readonly setSearch: (text: string) => void };
type TabProps = { readonly frame: Frame; readonly onChanged: () => void };

const CRITICAL = { critical: true } as const;
const WAITING = { printed: false } as const;
const OPEN = { open: true } as const;
const NONE = {} as const;

/** Tümü and Kritik stok: the products with their price and what the shop has. */
const ProductList = ({
  frame: { search, setSearch, ...frame },
  isCritical,
}: TabProps & { readonly isCritical: boolean }): ReactElement => {
  const navigation = useNavigation<Route>();
  const { call } = useEngine();
  const list = useRows<Product>("catalog.product", {
    search,
    filters: isCritical ? CRITICAL : NONE,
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
        columns={[
          {
            key: "name",
            label: "Ürün",
            isAlwaysVisible: true,
            render: ({ name }) => name,
          },
          { key: "code", label: "Kod", render: ({ code }) => code },
          {
            key: "group",
            label: "Grup",
            render: ({ group }) => groups.data?.get(group) ?? "–",
          },
          { key: "shelf", label: "Raf", render: ({ shelf }) => shelf ?? "–" },
          {
            key: "on_hand",
            label: "Stok",
            isNumeric: true,
            isAlwaysVisible: true,
            render: ({ on_hand, unit }) => quantity(on_hand, unit),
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
            : [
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
              ]),
          {
            key: "price",
            label: "Satış fiyatı",
            isMoney: true,
            isAlwaysVisible: true,
            render: ({ sale_price }) => price(sale_price),
          },
        ]}
      />
    </ListPage>
  );
};

/** Etiket bekleyen: the labels to print, printed whole or chosen. */
const LabelList = ({
  frame: { search, setSearch, ...frame },
  onChanged,
}: TabProps): ReactElement => {
  const open = useOpen<Route>();
  const print = usePrintLabels();
  const { isBusy, run } = useRun();
  const list = useRows<Label>("labels.queue", { search, filters: WAITING });
  const selection = useSelection(
    list.rows,
    ({ id }) => id,
    ({ product_name }) => product_name
  );
  const changed = (): void => {
    selection.clear();
    list.reload();
    onChanged();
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
        onClick: () => void print([], changed),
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
                size={UISize.SMALL}
                variant={UIVariant.SECONDARY}
                onClick={() =>
                  void print(
                    selection.chosen.map(({ id }) => id),
                    changed
                  )
                }
              >
                Seçilenleri bas
              </WriteButton>
              <WriteButton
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
        columns={[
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
        ]}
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
const ExpiringList = ({
  frame: { search, setSearch, ...frame },
  onChanged,
}: TabProps): ReactElement => {
  const { call } = useEngine();
  const open = useOpen<Route>();
  const navigation = useNavigation<Route>();
  const print = usePrintLabels();
  const { isBusy, run } = useRun();
  const [dialog, setDialog] = useState<"discount" | "return" | "scrap" | null>(
    null
  );
  const list = useLoad(
    () => call<{ rows: readonly ExpiringLot[] }>("expiry.list", {}),
    []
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
    onChanged();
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
          description:
            "Kaç gün kala uyarılacağını Ayarlar > Sınırlar'dan değiştirebilirsiniz.",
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
                  size={UISize.SMALL}
                  variant={UIVariant.SECONDARY}
                  onClick={() => setDialog("discount")}
                >
                  İndirim uygula
                </WriteButton>
                {chosen.some(({ discounted }) => discounted !== null) ? (
                  <WriteButton
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    isLoading={isBusy}
                    onClick={() => void endDiscount()}
                  >
                    İndirimi kaldır
                  </WriteButton>
                ) : null}
                <WriteButton
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  onClick={() => setDialog("return")}
                >
                  İade listesine ekle
                </WriteButton>
                <WriteButton
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  onClick={() => setDialog("scrap")}
                >
                  Fire yaz
                </WriteButton>
              </ChosenBar>
            )
          }
          columns={[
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
          ]}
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
          onDone={(id) => navigation.navigate({ view: "return-list", id })}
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
const DebtList = ({
  frame: { search, setSearch, ...frame },
}: TabProps): ReactElement => {
  const open = useOpen<Route>();
  const { run } = useRun();
  const [isAdding, setAdding] = useState(false);
  const [closing, setClosing] = useState<Debt | null>(null);
  const list = useRows<Debt>("stock.item-debt", { search, filters: OPEN });
  const close = async (row: Debt, returned: boolean): Promise<void> => {
    await run(
      "stock.item-debt.close",
      { id: row.id, version: row.version, returned },
      { done: "Kayıt kapandı." }
    );
    setClosing(null);
    list.reload();
  };
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={{
          label: "Emanet ya da borç ekle",
          isWrite: true,
          onClick: () => setAdding(true),
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Müşteri ya da ürün adı",
        }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Açık emanet ya da borç yok.",
          description:
            "Müşteri için ayrılan ya da eksik verilen ürünü buraya yazın.",
        }}
        {...listFooter(list)}
      >
        <DataTable<Debt>
          label="Emanet ve borç"
          rows={list.rows}
          getRowKey={({ id }) => id}
          columns={[
            {
              key: "contact",
              label: "Müşteri",
              isAlwaysVisible: true,
              render: ({ contact_name }) => contact_name,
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
            { key: "note", label: "Not", render: ({ note }) => note ?? "–" },
            {
              key: "close",
              srLabel: "Kaydı kapat",
              align: "end",
              render: (row) => (
                <WriteButton
                  size={UISize.SMALL}
                  variant={UIVariant.SECONDARY}
                  onClick={() => setClosing(row)}
                >
                  Kapat
                </WriteButton>
              ),
            },
          ]}
        />
      </ListPage>
      {isAdding ? (
        <ProgramRecordDialog
          record="item_debt"
          title="Emanet ya da borç ekle"
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            list.reload();
          }}
        />
      ) : null}
      {closing === null ? null : (
        <ConfirmDialog
          isOpen
          variant="neutral"
          title={
            closing.kind === "short_given"
              ? "Müşteri ürünü geri getirdi mi?"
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

const LISTS: Readonly<Record<TabId, FC<TabProps>>> = {
  all: (props) => <ProductList {...props} isCritical={false} />,
  critical: (props) => <ProductList {...props} isCritical />,
  labels: LabelList,
  expiring: ExpiringList,
  debts: DebtList,
};

/** Ürünler: the products and what waits for someone about them. */
const ProductsPage: FC<{ readonly tab?: string }> = ({ tab = "all" }) => {
  const navigation = useNavigation<Route>();
  const { call, has, saveFile } = useEngine();
  const [search, setSearch] = useState("");
  const counts = useLoad(
    () =>
      Promise.all([
        call<Today>("dashboard.today"),
        call<{ total: number }>("stock.item-debt:list", {
          filters: OPEN,
          limit: 1,
        }),
      ]).then(([today, debts]) => ({ ...today, debts: debts.total })),
    []
  );
  const current = tab in LISTS ? (tab as TabId) : "all";
  const List = LISTS[current];
  const go = (route: Route) => () => navigation.navigate(route);
  const { critical, debts, expiring, labels, products } = counts.data ?? {};
  return (
    <List
      key={current}
      onChanged={counts.reload}
      frame={{
        title: "Ürünler",
        search,
        setSearch,
        primaryAction: {
          label: "Yeni ürün",
          isWrite: true,
          onClick: go({ view: "new-product" }),
        },
        tabs: {
          activeId: current,
          onChange: (id) => {
            setSearch("");
            navigation.replace({ view: "products", tab: id });
          },
          items: [
            { id: "all", label: "Tümü", count: products ?? null },
            { id: "critical", label: "Kritik stok", count: critical ?? null },
            { id: "labels", label: "Etiket bekleyen", count: labels ?? null },
            {
              id: "expiring",
              label: "Miadı yaklaşan",
              count: expiring ?? null,
            },
            { id: "debts", label: "Emanet ve borç", count: debts ?? null },
          ],
        },
        moreActions: [
          ...(has("count")
            ? [
                {
                  id: "count",
                  label: "Sayım başlat",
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
            onSelect: go({ view: "bulk-prices" }),
          },
          {
            id: "suggest",
            label: "Hedef kâra göre fiyat öner",
            onSelect: go({ view: "bulk-prices", tab: "suggest" }),
          },
          {
            id: "official",
            label: "Fiyat listesi içe al",
            onSelect: go({ view: "official-prices" }),
          },
          {
            id: "returns",
            label: "İade listeleri",
            onSelect: go({ view: "return-lists" }),
          },
          {
            id: "scale",
            label: "Terazi listesini kaydet",
            onSelect: () =>
              void saveFile({
                channel: "labels.scale.export",
                title: "Terazi listesi",
              }),
          },
        ],
      }}
    />
  );
};

export { ProductsPage };
