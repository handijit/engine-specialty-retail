import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  useOpen,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  CARATS,
  COIN_PRICES,
  EXPIRY_KIND_OPTIONS,
  GOLD_KINDS,
  NO_VAT_REASONS,
  movementLabel,
  PRODUCT_FLAGS,
  TRACKING_OPTIONS,
} from "@handijitcom/engine-specialty-retail";
import { vatText } from "@handijitcom/domain-product";
import type { ProductVat } from "@handijitcom/domain-product";
import {
  ConfirmDialog,
  DataTable,
  formatDate,
  formatDateTime,
  FormGrid,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns, useRecordColumns } from "../cells";
import { useBulkPriceRun } from "../bulk-price-run";
import { usePrintLabels } from "../devices";
import { renderGroup } from "../groups-field";
import {
  Fact,
  labelOf,
  ONE,
  price,
  quantity,
  tableFooter,
  useRun,
} from "../kit";
import type { Page } from "../kit";
import { useProductFields } from "../product-fields";
import { useProgram } from "../program-context";
import type { Route } from "../routes";
import { usePages, useRows } from "../use-rows";
import {
  BarcodeDialog,
  CorrectStockDialog,
  EnterStockDialog,
  ScrapDialog,
  TransferDialog,
} from "./product-dialogs";
import type { StockLot } from "./product-dialogs";

type Product = {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly name: string;
  readonly group: string;
  readonly unit: string;
  readonly tracking: string;
  readonly expiry_kind: string | null;
  /** The card's own rate; null where its group's or the company's is taken. */
  readonly vat_rate: number | null;
  readonly exemption: string | null;
  readonly vat: { readonly sale: ProductVat };
  readonly sale_price: number | null;
  readonly purchase_price: number | null;
  readonly brand: string | null;
  readonly origin: string | null;
  readonly scale_plu: number | null;
  readonly net_weight: number | null;
  readonly gold: string | null;
  readonly carat: string | null;
  readonly fineness: number | null;
  readonly price_key: string | null;
  readonly alcohol: boolean;
  readonly tobacco: boolean;
  readonly medicine: boolean;
  readonly controlled: boolean;
  /** Null when it is not controlled, or always was. */
  readonly controlled_since: string | null;
  readonly cold_chain: boolean;
  readonly critical: number | null;
  readonly order_multiple: number | null;
  readonly shelf: string | null;
  readonly equivalent_group: string | null;
  readonly active: boolean;
};
type Stock = {
  readonly averageCost: number;
  readonly stock: { readonly onHand: number };
  readonly belowCritical: boolean;
  readonly locations: readonly {
    readonly warehouse: string;
    readonly shelf: string | null;
    readonly onHand: number;
  }[];
  readonly lots: readonly (StockLot & { readonly expiresOn: string | null })[];
};
/** A batch in stock with its künye (`stock.lot`). */
type Lot = {
  readonly id: string;
  readonly version: number;
  readonly lot_no: string;
  readonly expires_on: string | null;
  readonly quantity: number;
  readonly ref_no: string | null;
  readonly origin: string | null;
};
type Movement = {
  readonly id: string;
  readonly date: string;
  readonly kind: string;
  readonly direction: number;
  readonly quantity: number;
  readonly warehouse: string;
  readonly lotNo: string | null;
  readonly serialNo: string | null;
  readonly note: string | null;
  readonly document: {
    readonly view: "receiving" | "count" | "return-list" | "sale" | null;
    readonly id: string;
    readonly label: string;
  } | null;
};
type Barcode = {
  readonly code: string;
  readonly unit: string | null;
  readonly factor: number;
};
type PriceChange = {
  readonly at: string;
  readonly before: number | null;
  readonly after: number | null;
  readonly source: "card" | "official" | "discount";
  readonly lot: string | null;
};
type Equivalent = {
  readonly productId: string;
  readonly name: string;
  readonly unit: string;
  readonly salePrice: number | null;
  readonly onHand: number;
};
type Warehouse = { readonly id: string; readonly name: string };

/** The product's cards, each edited in a dialog of its own. */
const SECTIONS = {
  card: "Ürün bilgileri",
  gold: "Altın",
  stock: "Stok ayarları",
  label: "Etiket ve satış",
} as const;
type Section = keyof typeof SECTIONS;

const PRICE_SOURCES = {
  card: "Satış fiyatı",
  official: "Resmî fiyat",
  discount: "Son tarih indirimi",
} as const;

type Dialog =
  | Section
  | "enter"
  | "correct"
  | "scrap"
  | "transfer"
  | "barcode"
  | "close"
  | "remove"
  | null;

const EditButton = ({
  onClick,
}: {
  readonly onClick: () => void;
}): ReactElement => (
  <WriteButton
    type="button"
    size={UISize.SMALL}
    variant={UIVariant.GHOST}
    onClick={onClick}
  >
    Düzenle
  </WriteButton>
);

/** Fiyat geçmişi: every price it had, the newest first. */
const PriceHistory: FC<{ readonly product: string }> = ({ product }) => {
  const { call } = useEngine();
  const { round } = useBulkPriceRun();
  const load = useLoad(
    () => call<readonly PriceChange[]>("pricing.history", { product }),
    [product, round]
  );
  return (
    <DataTable<PriceChange>
      label="Fiyat geçmişi"
      rows={[...(load.data ?? [])]}
      getRowKey={({ at, source, lot, after }) =>
        `${at}|${source}|${lot ?? ""}|${String(after)}`
      }
      emptyMessage={load.error ?? "Bu ürüne henüz fiyat girilmemiş."}
      columns={readColumns<PriceChange>("log", [
        {
          key: "at",
          label: "Tarih",
          isAlwaysVisible: true,
          render: ({ at }) => formatDateTime(at),
        },
        {
          key: "source",
          label: "Neden",
          isAlwaysVisible: true,
          render: ({ lot, source }) =>
            lot === null
              ? PRICE_SOURCES[source]
              : `${PRICE_SOURCES[source]}, lot ${lot}`,
        },
        {
          key: "before",
          label: "Önceki fiyat",
          isMoney: true,
          render: ({ before }) => price(before),
        },
        {
          key: "after",
          label: "Yeni fiyat",
          isMoney: true,
          isAlwaysVisible: true,
          render: ({ after, source }) =>
            after === null && source === "discount"
              ? "İndirim bitti"
              : price(after),
        },
      ])}
    />
  );
};

/** Hareketler: what came and went, each with the paper that moved it. */
const Movements = ({
  rows,
  unit,
}: {
  readonly rows: readonly Movement[];
  readonly unit: string;
}): ReactElement => {
  const open = useOpen<Route>();
  const hasLots = useEngine().has("expiry");
  return (
    <DataTable<Movement>
      label="Hareketler"
      rows={[...rows]}
      getRowKey={({ id }) => id}
      emptyMessage="Henüz stok hareketi yok. Mal kabulle ya da stok girişiyle başlar."
      columns={readColumns<Movement>("log", [
        {
          key: "date",
          label: "Tarih",
          render: ({ date }) => formatDate(date),
        },
        {
          key: "kind",
          label: "Hareket",
          isAlwaysVisible: true,
          render: ({ document, kind }) => movementLabel(kind, document),
        },
        {
          key: "quantity",
          label: "Miktar",
          isNumeric: true,
          isAlwaysVisible: true,
          render: ({ direction, quantity: moved }) =>
            `${direction > 0 ? "+" : "−"}${quantity(moved, unit)}`,
        },
        {
          key: "warehouse",
          label: "Depo",
          render: ({ warehouse }) => warehouse,
        },
        {
          key: "lot",
          label: hasLots ? "Lot" : "Kod",
          render: ({ lotNo, serialNo }) => serialNo ?? lotNo ?? "",
        },
        {
          key: "document",
          label: "Belge",
          isAlwaysVisible: true,
          render: ({ document }) =>
            document === null ? (
              ""
            ) : (
              <Reference
                text={document.label}
                onOpen={
                  document.view === null
                    ? undefined
                    : open(document.view, document.id)
                }
              />
            ),
        },
        {
          key: "note",
          label: "Not",
          isWrapped: true,
          render: ({ note }) => note ?? "",
        },
      ])}
    />
  );
};

/** A product: its card, its stock and lots, its prices and its movements. */
const ProductPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab = "summary",
}) => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, has, term } = useEngine();
  const hasLots = has("expiry");
  const { run } = useRun();
  const { flags, isLoose, menu } = useProgram();
  const fields = useProductFields();
  const print = usePrintLabels();
  const [dialog, setDialog] = useState<Dialog>(null);
  const movements = usePages<Movement>("stock.item.movements", { product: id });
  const lots = useRows<Lot>("stock.lot", { filters: { product: [id] } });
  const inCells = useRecordColumns<Lot>("lot", { onChanged: lots.reload });
  const { round } = useBulkPriceRun();
  const load = useLoad(async () => {
    const [product, stock, barcodes, equivalents, warehouses] =
      await Promise.all([
        call<Product>("catalog.product:get", id),
        call<Stock>("stock.item.view", { product: id }),
        call<readonly Barcode[]>("catalog.product.barcodes", { product: id }),
        call<readonly Equivalent[]>("catalog.equivalents", { product: id }),
        call<Page<Warehouse>>("stock.warehouse:list", { limit: 50 }),
      ]);
    const group = await call<{ name: string }>(
      "catalog.group:get",
      product.group
    );
    return {
      product,
      stock,
      barcodes,
      equivalents,
      warehouses: warehouses.rows,
      group: group.name,
    };
  }, [id, round]);
  const { data } = load;
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
    movements.reload();
    lots.reload();
  };
  const list: Route = menu.includes("products")
    ? { view: "products" }
    : { view: "units", tab: "products" };
  const back = {
    label: term(list.view === "units" ? "unitsMenu" : "productsMenu"),
    onClick: () => navigation.navigate(list),
  };
  if (data === null)
    return (
      <RecordPage
        title={term("product")}
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[{ id: "summary", label: "Özet", content: null }]}
      />
    );
  const { barcodes, equivalents, group, product, stock } = data;
  const { unit } = product;
  const onHand = stock.stock.onHand;
  const isCostUnknown =
    stock.averageCost === 0 && product.purchase_price === null;
  const isCounted = product.tracking === "none" || product.tracking === "lot";
  const removeBarcode = async (code: string): Promise<void> => {
    await run(
      "catalog.product.removeBarcode",
      { product: id, code },
      { done: "Barkod silindi.", onUndone: load.reload }
    );
    load.reload();
  };
  const printLabel = async (): Promise<void> => {
    const asked = await run<{ labels: readonly string[] }>("labels.enqueue", {
      products: [id],
    });
    if (asked !== undefined) await print(asked.labels, load.reload);
  };
  const setActive = async (active: boolean): Promise<void> => {
    await run(
      "catalog.product:save",
      { id, version: product.version, active },
      { done: active ? "Ürün satışa açıldı." : "Ürün satışa kapatıldı." }
    );
    changed();
  };
  return (
    <>
      <RecordPage
        testId="product"
        title={product.name}
        status={
          !product.active
            ? { label: "Satışa kapalı", tone: "neutral" }
            : {
                label:
                  onHand <= 0
                    ? "Stok bitti"
                    : `Stokta ${quantity(onHand, unit)}`,
                tone:
                  onHand <= 0
                    ? "danger"
                    : stock.belowCritical
                      ? "warning"
                      : "success",
              }
        }
        meta={[
          `Ürün kodu ${product.code}`,
          ...(product.sale_price === null ? [] : [price(product.sale_price)]),
          ...(product.critical !== null && stock.belowCritical
            ? [`Kritik seviye ${quantity(product.critical, unit)}`]
            : []),
        ].join(" · ")}
        back={back}
        nextStep={{
          label: "Etiket bas",
          isWrite: true,
          onClick: () => printLabel(),
        }}
        actions={[
          ...(isCounted
            ? [
                {
                  id: "enter",
                  label: "Stok gir",
                  isWrite: true,
                  onSelect: () => setDialog("enter"),
                },
                {
                  id: "correct",
                  label: "Stoğu düzelt",
                  isWrite: true,
                  onSelect: () => setDialog("correct"),
                },
              ]
            : product.tracking === "serial"
              ? [
                  {
                    id: "units",
                    label: "Parçaları aç",
                    onSelect: () => navigation.navigate({ view: "units" }),
                  },
                ]
              : []),
        ]}
        secondaryActions={[
          {
            id: "barcode",
            label: "Yeni barkod",
            isWrite: true,
            onSelect: () => setDialog("barcode"),
          },
          ...(isCounted && onHand > 0
            ? [
                {
                  id: "scrap",
                  label: "Fire yaz",
                  isWrite: true,
                  onSelect: () => setDialog("scrap"),
                },
                ...(data.warehouses.length > 1
                  ? [
                      {
                        id: "transfer",
                        label: "Depolar arası taşı",
                        isWrite: true,
                        onSelect: () => setDialog("transfer"),
                      },
                    ]
                  : []),
              ]
            : []),
          ...(product.tracking === "box" && onHand > 0
            ? [
                {
                  id: "scrap",
                  label: "Fire yaz",
                  isWrite: true,
                  onSelect: () => setDialog("scrap"),
                },
              ]
            : []),
          product.active
            ? {
                id: "close",
                label: "Satışa kapat",
                isWrite: true,
                onSelect: () => setDialog("close"),
              }
            : {
                id: "open",
                label: "Satışa aç",
                isWrite: true,
                onSelect: () => setActive(true),
              },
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
          navigation.replace({ view: "product", id, tab: next })
        }
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <ContentCard
                  title={SECTIONS.card}
                  actions={<EditButton onClick={() => setDialog("card")} />}
                >
                  <FormGrid>
                    <Fact label="Ürün grubu" value={group} />
                    <Fact label="Marka" value={product.brand} />
                    <Fact
                      label="İzleme"
                      value={labelOf(TRACKING_OPTIONS, product.tracking)}
                    />
                    {product.expiry_kind === null ? null : (
                      <Fact
                        label="Tarihin türü"
                        value={labelOf(
                          EXPIRY_KIND_OPTIONS,
                          product.expiry_kind
                        )}
                      />
                    )}
                    <Fact
                      label="Satış fiyatı (KDV dahil)"
                      value={price(product.sale_price)}
                    />
                    <Fact
                      label="Alış fiyatı (KDV dahil)"
                      value={price(product.purchase_price)}
                    />
                    <Fact label="KDV oranı" value={vatText(product.vat.sale)} />
                    {product.vat.sale.rate !== 0 ? null : (
                      <Fact
                        label="KDV'siz satış nedeni"
                        value={
                          product.vat.sale.exemptionCode === null
                            ? "Seçilmedi; faturadan önce seçin"
                            : labelOf(
                                NO_VAT_REASONS,
                                product.vat.sale.exemptionCode
                              )
                        }
                        span={12}
                      />
                    )}
                  </FormGrid>
                </ContentCard>
                <TableCard
                  title="Barkodlar"
                  toolbar={
                    <WriteButton
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.GHOST}
                      onClick={() => setDialog("barcode")}
                    >
                      Yeni barkod
                    </WriteButton>
                  }
                >
                  <DataTable<Barcode>
                    label="Barkodlar"
                    rows={[...barcodes]}
                    getRowKey={({ code }) => code}
                    emptyMessage="Barkodu yok. Barkod ekleyince okutularak bulunur."
                    columns={readColumns<Barcode>("page", [
                      {
                        key: "code",
                        label: "Barkod",
                        isAlwaysVisible: true,
                        render: ({ code }) => code,
                      },
                      {
                        key: "unit",
                        label: "Neyin üstünde",
                        isAlwaysVisible: true,
                        render: ({ factor, unit: carton }) =>
                          carton === null
                            ? "Tek ürün"
                            : `${carton}, içinde ${quantity(factor, unit)}`,
                      },
                      {
                        key: "remove",
                        srLabel: "Barkodu sil",
                        align: "end",
                        render: ({ code }) => (
                          <WriteButton
                            type="button"
                            size={UISize.SMALL}
                            variant={UIVariant.GHOST}
                            aria-label={`Barkodu sil: ${code}`}
                            onClick={() => removeBarcode(code)}
                          >
                            Sil
                          </WriteButton>
                        ),
                      },
                    ])}
                  />
                </TableCard>
                {fields.gold.length === 0 ? null : (
                  <ContentCard
                    title={SECTIONS.gold}
                    actions={<EditButton onClick={() => setDialog("gold")} />}
                  >
                    <FormGrid>
                      <Fact
                        label="Altın türü"
                        value={labelOf(GOLD_KINDS, product.gold)}
                      />
                      {product.gold === "coin" ? (
                        <Fact
                          label="Günün fiyatı"
                          value={labelOf(COIN_PRICES, product.price_key)}
                        />
                      ) : (
                        <>
                          <Fact
                            label="Ayar"
                            value={labelOf(CARATS, product.carat)}
                          />
                          <Fact
                            label="Milyem"
                            value={
                              product.fineness === null
                                ? null
                                : String(product.fineness)
                            }
                          />
                        </>
                      )}
                    </FormGrid>
                  </ContentCard>
                )}
                {fields.label.length === 0 ? null : (
                  <ContentCard
                    title={SECTIONS.label}
                    actions={<EditButton onClick={() => setDialog("label")} />}
                  >
                    <FormGrid>
                      {isLoose ? (
                        <>
                          <Fact label="Menşe" value={product.origin} />
                          <Fact
                            label="Net ağırlık"
                            value={
                              product.net_weight === null
                                ? null
                                : `${String(product.net_weight)} g`
                            }
                          />
                          <Fact
                            label="Terazi kodu (PLU)"
                            value={
                              product.scale_plu === null
                                ? null
                                : String(product.scale_plu)
                            }
                          />
                        </>
                      ) : null}
                      {flags.length === 0 ? null : (
                        <Fact
                          label="Özellikler"
                          value={
                            PRODUCT_FLAGS.filter(
                              ({ value }) =>
                                flags.includes(value) && product[value]
                            )
                              .map(({ label }) => label)
                              .join(", ") || "Yok"
                          }
                        />
                      )}
                      {product.controlled_since === null ? null : (
                        <Fact
                          label="Kontrole tabi olduğu gün"
                          value={formatDate(product.controlled_since)}
                        />
                      )}
                      {fields.label.includes("equivalent_group") ? (
                        <Fact
                          label="Eşdeğer grubu"
                          value={product.equivalent_group}
                        />
                      ) : null}
                    </FormGrid>
                  </ContentCard>
                )}
                {equivalents.length === 0 ? null : (
                  <TableCard title="Eşdeğer ürünler">
                    <DataTable<Equivalent>
                      label="Eşdeğer ürünler"
                      rows={[...equivalents]}
                      getRowKey={({ productId }) => productId}
                      columns={readColumns<Equivalent>("computed", [
                        {
                          key: "name",
                          isWrapped: true,
                          label: "Ürün",
                          isAlwaysVisible: true,
                          render: ({ name, productId }) => (
                            <Reference
                              text={name}
                              onOpen={open("product", productId)}
                            />
                          ),
                        },
                        {
                          key: "stock",
                          label: "Stok",
                          isNumeric: true,
                          render: (row) => quantity(row.onHand, row.unit),
                        },
                        {
                          key: "price",
                          label: "Satış fiyatı",
                          isMoney: true,
                          render: ({ salePrice }) => price(salePrice),
                        },
                      ])}
                    />
                  </TableCard>
                )}
              </>
            ),
          },
          {
            id: "stock",
            label: hasLots ? "Stok ve lotlar" : "Stok",
            frame: "cards",
            content: (
              <>
                <ContentCard
                  title={SECTIONS.stock}
                  actions={<EditButton onClick={() => setDialog("stock")} />}
                >
                  <FormGrid>
                    <Fact label="Raf yeri" value={product.shelf} />
                    <Fact
                      label="Kritik seviye"
                      value={
                        product.critical === null
                          ? null
                          : quantity(product.critical, unit)
                      }
                    />
                    <Fact
                      label="Sipariş katı"
                      value={
                        product.order_multiple === null
                          ? null
                          : quantity(product.order_multiple, unit)
                      }
                    />
                  </FormGrid>
                </ContentCard>
                <ContentCard title="Stok değeri">
                  <FormGrid>
                    <Fact
                      label="Ortalama maliyet (KDV hariç)"
                      value={isCostUnknown ? "–" : price(stock.averageCost)}
                    />
                    <Fact
                      label="Eldeki stok (KDV hariç)"
                      value={
                        isCostUnknown
                          ? "–"
                          : price(
                              Math.round((stock.averageCost * onHand) / ONE)
                            )
                      }
                    />
                  </FormGrid>
                </ContentCard>
                <TableCard title="Depolar">
                  <DataTable<Stock["locations"][number]>
                    label="Depolar"
                    rows={[...stock.locations]}
                    getRowKey={({ shelf, warehouse }) =>
                      `${warehouse}|${shelf ?? ""}`
                    }
                    emptyMessage="Stokta yok."
                    columns={readColumns<Stock["locations"][number]>(
                      "computed",
                      [
                        {
                          key: "warehouse",
                          label: "Depo",
                          isAlwaysVisible: true,
                          render: ({ warehouse }) => warehouse,
                        },
                        {
                          key: "shelf",
                          label: "Raf",
                          render: ({ shelf }) => shelf ?? "",
                        },
                        {
                          key: "quantity",
                          label: "Miktar",
                          isNumeric: true,
                          isAlwaysVisible: true,
                          render: (row) => quantity(row.onHand, unit),
                        },
                      ]
                    )}
                  />
                </TableCard>
                {product.tracking === "lot" || product.tracking === "box" ? (
                  <TableCard title="Lotlar" {...tableFooter(lots)}>
                    <DataTable<Lot>
                      label="Lotlar"
                      rows={[...lots.rows]}
                      getRowKey={(lot) => lot.id}
                      emptyMessage="Stokta lot yok."
                      columns={inCells([
                        {
                          key: "lot",
                          label: "Lot no",
                          isAlwaysVisible: true,
                          render: ({ lot_no }) => lot_no,
                        },
                        {
                          key: "expires",
                          label: "Son tarih",
                          isAlwaysVisible: true,
                          render: ({ expires_on }) =>
                            expires_on === null ? "–" : formatDate(expires_on),
                        },
                        ...(isLoose
                          ? [
                              {
                                key: "ref_no",
                                label: "Künye no",
                                render: ({ ref_no }: Lot) => ref_no ?? "",
                              },
                              {
                                key: "origin",
                                label: "Menşe",
                                render: ({ origin }: Lot) => origin ?? "",
                              },
                            ]
                          : []),
                        {
                          key: "quantity",
                          label: "Miktar",
                          isNumeric: true,
                          isAlwaysVisible: true,
                          render: (lot) => quantity(lot.quantity, unit),
                        },
                      ])}
                    />
                  </TableCard>
                ) : null}
              </>
            ),
          },
          {
            id: "prices",
            label: "Fiyat geçmişi",
            frame: "cards",
            content: (
              <TableCard title="Fiyat geçmişi">
                <PriceHistory key={String(product.version)} product={id} />
              </TableCard>
            ),
          },
          {
            id: "movements",
            label: "Hareketler",
            count: movements.total,
            frame: "cards",
            content: (
              <TableCard title="Hareketler" {...tableFooter(movements)}>
                <Movements rows={movements.rows} unit={unit} />
              </TableCard>
            ),
          },
        ]}
      />
      {dialog !== null && dialog in SECTIONS ? (
        <ProgramRecordDialog
          record="product"
          title={SECTIONS[dialog as Section]}
          fields={fields[dialog as Section]}
          {...(dialog === "card"
            ? {
                more: ["vat_rate", "exemption"],
                renderField: { group: renderGroup },
              }
            : {})}
          row={product}
          onClose={close}
          onSaved={changed}
        />
      ) : null}
      {dialog === "enter" ? (
        <EnterStockDialog product={product} onClose={close} onDone={changed} />
      ) : null}
      {dialog === "correct" ? (
        <CorrectStockDialog
          product={product}
          lots={stock.lots}
          onHand={data.warehouses.length === 1 ? onHand : null}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog === "scrap" ? (
        <ScrapDialog
          product={product}
          lots={stock.lots}
          isBox={product.tracking === "box"}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog === "transfer" ? (
        <TransferDialog
          product={product}
          lots={stock.lots}
          warehouses={data.warehouses}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog === "barcode" ? (
        <BarcodeDialog product={product} onClose={close} onDone={changed} />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "close"}
        variant="neutral"
        title="Ürün satışa kapatılsın mı?"
        description={`Ürün listede kalır; ${has("replenish") ? "sipariş önerisine ve " : ""}toplu fiyat değişikliğine girmez. İstediğinizde yeniden açabilirsiniz.`}
        confirmLabel="Satışa kapat"
        onClose={close}
        onConfirm={() => setActive(false)}
      />
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${product.name} silinsin mi?`}
        description="Stokta hareketi ya da belgesi olan ürün silinmez; onu satışa kapatabilirsiniz."
        confirmLabel="Ürünü sil"
        onClose={close}
        onConfirm={async () => {
          const gone = await run(
            "catalog.product:remove",
            { id, version: product.version },
            { done: "Ürün silindi." }
          );
          close();
          if (gone !== undefined) navigation.replace(list);
        }}
      />
    </>
  );
};

export { ProductPage };
