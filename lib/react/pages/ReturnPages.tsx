import {
  sayError,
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
  useOnScreen,
  useOpen,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  OUTPUT,
  RETURN_LIST_KINDS,
  RETURN_LIST_STATUSES,
  unpricedText,
} from "@handijitcom/engine-specialty-retail";
import {
  Alert,
  ConfirmDialog,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  formatMoney,
  formatNumber,
  Input,
  Select,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { textCell } from "@handijitcom/ui/table-cells";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns, priceCell, quantityCell, useCellSave } from "../cells";
import { Link } from "../links";
import { ActionDialog } from "../action-dialog";
import {
  Badge,
  Fact,
  labelOf,
  listFooter,
  ONE,
  price,
  PriceField,
  ProductPicker,
  quantity,
  QuantityField,
  statusOf,
  useRun,
  knownTotal,
  totalOf,
} from "../kit";
import { SupplierPicker } from "../people";
import type { Route } from "../routes";
import { useRows } from "../use-rows";

type StockLot = {
  readonly id: string;
  readonly lotNo: string;
  readonly expiresOn: string | null;
  readonly onHand: number;
};
type Picked = {
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: number;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly code: string;
  readonly unitPrice: number | null;
};

/** One thing that goes back: a product, its lot or its own code, how much and for how much. */
const GoingBackDialog = ({
  hasPrice,
  onClose,
  onPicked,
}: {
  /** A return written at once has its price; a list takes the last cost. */
  readonly hasPrice: boolean;
  readonly onClose: () => void;
  readonly onPicked: (picked: Picked) => Promise<void> | void;
}): ReactElement => {
  const { call } = useEngine();
  const [product, setProduct] = useState<string | null>(null);
  const [lot, setLot] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [unitPrice, setUnitPrice] = useState<number | null>(null);
  const load = useLoad(
    () =>
      product === null
        ? Promise.resolve(null)
        : Promise.all([
            call<{ name: string; unit: string; tracking: string }>(
              "catalog.product:get",
              product
            ),
            call<{ lots: readonly StockLot[] }>("stock.item.view", {
              product,
            }),
          ]).then(([card, { lots }]) => ({ ...card, lots })),
    [product]
  );
  const card = product === null ? null : load.data;
  const hasLots = card?.tracking === "lot" || card?.tracking === "box";
  /** On its own code: a box or a piece, one at a time; a list takes a whole lot instead. */
  const isSingle =
    card?.tracking === "serial" || (card?.tracking === "box" && hasPrice);
  const chosenLot = card?.lots.find(({ id }) => id === lot);
  return (
    <ActionDialog
      title="Ürün ekle"
      submitLabel="Ekle"
      isDirty={product !== null}
      reads={[load]}
      fields={["product", "quantity", "lot", "code", "unitPrice"]}
      onClose={onClose}
      check={() => ({
        ...(card === null ? { product: "Ürünü seçin." } : {}),
        ...(isSingle && code.trim() === ""
          ? { code: "Ürünün karekodunu okutun ya da kodunu yazın." }
          : {}),
        ...(hasLots && !isSingle && lot === null ? { lot: "Lotu seçin." } : {}),
        ...(!isSingle && (count === null || count === 0)
          ? { quantity: "Geri gidecek miktarı yazın." }
          : {}),
      })}
      onSubmit={async () => {
        if (card === null || product === null) return;
        const box = isSingle
          ? await call<{ serialNo: string }>("stock.box", { product, code })
          : null;
        await onPicked({
          product,
          name: card.name,
          unit: card.unit,
          quantity: isSingle ? ONE : (count as number),
          lot: isSingle ? null : lot,
          lotNo: box?.serialNo ?? chosenLot?.lotNo ?? null,
          code: isSingle ? code.trim() : "",
          unitPrice,
        });
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <ProductPicker
              isRequired
              value={product}
              onChange={(id) => {
                setProduct(id);
                setLot(null);
              }}
              error={problem("product")}
            />
          </FormGridItem>
          {isSingle ? (
            <FormGridItem span={12}>
              <Field label="Ürünün kodu" isRequired error={problem("code")}>
                {(props) => (
                  <Input
                    {...props}
                    maxLength={500}
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
          ) : (
            <>
              {hasLots ? (
                <FormGridItem span={12}>
                  <Field label="Lot" isRequired error={problem("lot")}>
                    {(props) => (
                      <Select
                        {...props}
                        label="Lot"
                        placeholder="Lot seçin"
                        value={lot}
                        onChange={(id) => {
                          setLot(id);
                          setCount(
                            card.lots.find((each) => each.id === id)?.onHand ??
                              null
                          );
                        }}
                        options={card.lots.map((each) => ({
                          value: each.id,
                          label: `${each.lotNo} · ${each.expiresOn === null ? "" : `${formatDate(each.expiresOn)} · `}${quantity(each.onHand, card.unit)}`,
                        }))}
                      />
                    )}
                  </Field>
                </FormGridItem>
              ) : null}
              <FormGridItem span={12}>
                <QuantityField
                  isRequired
                  unit={card?.unit}
                  value={count}
                  onChange={setCount}
                  error={problem("quantity")}
                />
              </FormGridItem>
            </>
          )}
          {hasPrice ? (
            <FormGridItem span={12}>
              <PriceField
                label="Birim fiyat (KDV hariç)"
                hint="Boş bırakılırsa son alış maliyeti yazılır."
                value={unitPrice}
                onChange={setUnitPrice}
                error={problem("unitPrice")}
              />
            </FormGridItem>
          ) : null}
        </>
      )}
    </ActionDialog>
  );
};

type Returned = {
  readonly document: string;
  readonly number: string;
  readonly payable: number;
  readonly unpriced: number;
};

/** Tedarikçiye iade: goods go back at once and leave the stock. */
const SupplierReturnPage: FC = () => {
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  const { call, term } = useEngine();
  const [isBusy, setBusy] = useState(false);
  const [supplier, setSupplier] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<readonly Picked[]>([]);
  const [isAdding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = (
    row: Picked,
    values: Partial<Pick<Picked, "quantity" | "unitPrice">>
  ): Promise<null> => {
    setLines(
      lines.map((line) => (line === row ? { ...row, ...values } : line))
    );
    return Promise.resolve(null);
  };
  const save = async (): Promise<void> => {
    setError(
      supplier === null
        ? "Ürünleri kime iade ettiğinizi seçin."
        : lines.length === 0
          ? "İade edilecek ürün ekleyin."
          : null
    );
    if (supplier === null || lines.length === 0) return;
    setBusy(true);
    try {
      const { number, unpriced } = await call<Returned>(
        "purchase.return.create",
        {
          supplier,
          note,
          lines: lines.map(
            ({ code, lot, product, quantity: count, unitPrice }) => ({
              product,
              quantity: count,
              lot,
              code,
              ...(unitPrice === null ? {} : { unitPrice }),
            })
          ),
        }
      );
      const said = `${number} numaralı iade yazıldı, ürünler stoktan düştü.`;
      if (unpriced === 0) toast.success(said);
      else toast.warning(`${said} ${unpricedText(unpriced)}, tutara girmedi.`);
      if (isOnScreen())
        navigation.replace({
          view: "supplier",
          id: supplier,
          tab: "documents",
        });
    } catch (failure) {
      if (!isOnScreen()) toast.error(sayError(failure));
      setError(sayError(failure));
      setBusy(false);
    }
  };
  return (
    <>
      <RecordPage
        testId="supplier-return"
        title="Tedarikçiye iade"
        back={{
          label: term("receivingMenu"),
          onClick: () => navigation.navigate({ view: "receivings" }),
        }}
        nextStep={{
          label: "İadeyi kaydet",
          isWrite: true,
          onClick: () => (isBusy ? undefined : save()),
        }}
        tabs={[
          {
            id: "goods",
            label: "İade",
            frame: "cards",
            content: (
              <>
                {error === null ? null : <Alert tone="danger">{error}</Alert>}
                <ContentCard title="Kime gidiyor">
                  <FormGrid>
                    <FormGridItem span={4}>
                      <SupplierPicker
                        isRequired
                        value={supplier}
                        onChange={setSupplier}
                      />
                    </FormGridItem>
                    <FormGridItem span={6}>
                      <Field label="Not">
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
                  </FormGrid>
                </ContentCard>
                <TableCard
                  title="Geri giden ürünler"
                  toolbar={
                    <WriteButton
                      type="button"
                      variant={UIVariant.SECONDARY}
                      onClick={() => setAdding(true)}
                    >
                      Ürün ekle
                    </WriteButton>
                  }
                >
                  <DataTable<Picked>
                    label="Geri giden ürünler"
                    rows={[...lines]}
                    getRowKey={({ code, lot, product }) =>
                      `${product}|${lot ?? ""}|${code}`
                    }
                    emptyMessage="Henüz ürün eklenmedi."
                    columns={readColumns<Picked>("page", [
                      {
                        key: "name",
                        isWrapped: true,
                        label: "Ürün",
                        isAlwaysVisible: true,
                        render: ({ name }) => name,
                      },
                      {
                        key: "lot",
                        label: "Lot",
                        render: ({ lotNo }) => lotNo ?? "",
                      },
                      {
                        key: "quantity",
                        label: "Miktar",
                        isNumeric: true,
                        isAlwaysVisible: true,
                        render: (row) => quantity(row.quantity, row.unit),
                        // A piece read by its own code goes back as one.
                        edit: quantityCell<Picked>({
                          canEdit: ({ code }) => code === "",
                          value: (row) => row.quantity,
                          onSave: (row, value) =>
                            change(row, { quantity: value }),
                        }),
                      },
                      {
                        key: "price",
                        label: "Birim fiyat",
                        isMoney: true,
                        render: ({ unitPrice }) =>
                          unitPrice === null ? "Son maliyet" : price(unitPrice),
                        edit: priceCell<Picked>({
                          value: ({ unitPrice }) => unitPrice,
                          onSave: (row, unitPrice) =>
                            change(row, { unitPrice }),
                        }),
                      },
                      {
                        key: "remove",
                        srLabel: "Çıkar",
                        align: "end",
                        render: (row) => (
                          <WriteButton
                            type="button"
                            size={UISize.SMALL}
                            variant={UIVariant.GHOST}
                            aria-label={`Çıkar: ${row.name}`}
                            onClick={() =>
                              setLines(lines.filter((line) => line !== row))
                            }
                          >
                            Çıkar
                          </WriteButton>
                        ),
                      },
                    ])}
                  />
                </TableCard>
              </>
            ),
          },
        ]}
      />
      {isAdding ? (
        <GoingBackDialog
          hasPrice
          onClose={() => setAdding(false)}
          onPicked={(picked) => {
            setLines([
              ...lines.filter(
                ({ code, lot, product }) =>
                  product !== picked.product ||
                  lot !== picked.lot ||
                  code !== picked.code
              ),
              picked,
            ]);
            setAdding(false);
          }}
        />
      ) : null}
    </>
  );
};

type ReturnList = {
  readonly id: string;
  readonly version: number;
  readonly no: string;
  readonly kind: string;
  readonly supplier: string;
  readonly supplier_name: string;
  readonly line_count: number;
  readonly status: string;
  readonly document: string | null;
  readonly note: string | null;
  readonly created_at: string;
};

const NewListDialog = ({
  onClose,
  onDone,
}: {
  readonly onClose: () => void;
  readonly onDone: (id: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [supplier, setSupplier] = useState<string | null>(null);
  const [note, setNote] = useState("");
  return (
    <ActionDialog
      title="Yeni iade listesi"
      submitLabel="Listeyi aç"
      isDirty={supplier !== null || note !== ""}
      fields={["supplier", "note"]}
      onClose={onClose}
      check={() =>
        supplier === null
          ? { supplier: "Ürünlerin kime gideceğini seçin." }
          : {}
      }
      onSubmit={async () => {
        const { id } = await call<{ id: string }>("expiry.return-list:save", {
          supplier,
          note,
        });
        onDone(id);
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <SupplierPicker
              isRequired
              value={supplier}
              onChange={setSupplier}
              error={problem("supplier")}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <Field label="Not" error={problem("note")}>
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

/** İade listeleri: what waits to go back, by supplier. */
const ReturnListsPage: FC = () => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const [isOpening, setOpening] = useState(false);
  const list = useRows<ReturnList>("expiry.return-list", { search });
  const start = {
    label: "Yeni iade listesi",
    isWrite: true,
    onClick: () => setOpening(true),
  };
  return (
    <>
      <ListPage
        title="İade listeleri"
        testId="return-lists"
        primaryAction={start}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: `${term("supplier")} ya da liste no`,
        }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Henüz iade listesi yok.",
          description:
            "Son tarihi yaklaşan ürünleri tedarikçisine göre listeleyin, birlikte geri gönderin.",
          action: start,
        }}
        {...listFooter(list)}
      >
        <DataTable<ReturnList>
          label="İade listeleri"
          rows={list.rows}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "return-list", id })
          }
          columns={readColumns<ReturnList>(
            "final",
            [
              {
                key: "no",
                label: "No",
                isAlwaysVisible: true,
                render: ({ no }) => no,
              },
              {
                key: "supplier",
                isWrapped: true,
                label: term("supplier"),
                isAlwaysVisible: true,
                render: ({ supplier, supplier_name }) => (
                  <Link view="supplier" id={supplier} text={supplier_name} />
                ),
              },
              {
                key: "kind",
                label: "Tür",
                render: ({ kind }) => labelOf(RETURN_LIST_KINDS, kind),
              },
              {
                key: "count",
                label: "Ürün",
                isNumeric: true,
                render: ({ line_count }) => formatNumber(line_count),
              },
              {
                key: "status",
                label: "Durum",
                isAlwaysVisible: true,
                render: ({ status }) => (
                  <Badge of={RETURN_LIST_STATUSES} value={status} />
                ),
              },
            ],
            { count: "computed" }
          )}
        />
      </ListPage>
      {isOpening ? (
        <NewListDialog
          onClose={() => setOpening(false)}
          onDone={(id) => {
            setOpening(false);
            navigation.navigate({ view: "return-list", id });
          }}
        />
      ) : null}
    </>
  );
};

type ListLine = {
  readonly line: string;
  readonly version: number;
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: number;
  readonly lotNo: string | null;
  readonly expiresOn: string | null;
  readonly serialNo: string | null;
  readonly reason: string;
  readonly unitPrice: number | null;
  readonly amount: number | null;
};

/** An iade listesi: filled, made final, printed, and sent back in one go. */
const ReturnListPage: FC<{ readonly id: string }> = ({ id }) => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, print, term } = useEngine();
  const { run } = useRun();
  const [dialog, setDialog] = useState<"add" | "convert" | "cancel" | null>(
    null
  );
  const load = useLoad(
    () =>
      Promise.all([
        call<ReturnList>("expiry.return-list:get", id),
        call<readonly ListLine[]>("expiry.returnList.lines", { list: id }),
      ]).then(([list, lines]) => ({ list, lines })),
    [id]
  );
  const saveCell = useCellSave(load.reload);
  const saveLine = (
    { line, version }: ListLine,
    values: object
  ): Promise<string | null> =>
    saveCell("expiry.returnList.change", {
      list: id,
      line,
      version,
      ...values,
    });
  const back = {
    label: "İade listeleri",
    onClick: () => navigation.navigate({ view: "return-lists" }),
  };
  if (load.data === null)
    return (
      <RecordPage
        title="İade listesi"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[{ id: "goods", label: "Ürünler", content: null }]}
      />
    );
  const { lines, list } = load.data;
  const total = totalOf(lines);
  const isDraft = list.status === "draft";
  const isFinal = list.status === "final";
  const setStatus = async (status: string, done: string): Promise<void> => {
    setDialog(null);
    await run(
      "expiry.returnList.status",
      { id, version: list.version, status },
      { done, onUndone: load.reload }
    );
    load.reload();
  };
  const { label, tone } = statusOf(RETURN_LIST_STATUSES, list.status);
  const printList = {
    id: "print",
    label: "Yazdır",
    onSelect: () => print({ output: OUTPUT.returnList, record: id }),
  };
  return (
    <>
      <RecordPage
        testId="return-list"
        title={`İade listesi ${list.no}`}
        status={{ label, tone }}
        meta={[
          list.supplier_name,
          `${formatNumber(lines.length)} ürün`,
          knownTotal(total.amount, total.unpriced),
        ].join(" · ")}
        back={back}
        nextStep={
          isDraft
            ? {
                label: "Listeyi kesinleştir",
                isWrite: true,
                onClick: () => setStatus("final", "İade listesi kesinleşti."),
              }
            : isFinal
              ? {
                  label: "İade et",
                  isWrite: true,
                  onClick: () => setDialog("convert"),
                }
              : { label: "Yazdır", onClick: printList.onSelect }
        }
        actions={isDraft || isFinal ? [printList] : []}
        secondaryActions={
          isDraft || isFinal
            ? [
                ...(isFinal
                  ? [
                      {
                        id: "reopen",
                        label: "Yeniden aç",
                        isWrite: true,
                        onSelect: () =>
                          setStatus("draft", "İade listesi açıldı."),
                      },
                    ]
                  : []),
                {
                  id: "cancel",
                  label: "İptal et",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("cancel"),
                },
              ]
            : []
        }
        tabs={[
          {
            id: "goods",
            label: "Ürünler",
            frame: "cards",
            content: (
              <>
                <ContentCard title="Liste">
                  <FormGrid>
                    <Fact
                      label={term("supplier")}
                      value={list.supplier_name}
                      onOpen={open("supplier", list.supplier)}
                    />
                    <Fact
                      label="Tür"
                      value={labelOf(RETURN_LIST_KINDS, list.kind)}
                    />
                    <Fact label="İade belgesi" value={list.document} />
                    <Fact label="Not" value={list.note} span={12} />
                  </FormGrid>
                </ContentCard>
                <TableCard
                  title="Geri gidecek ürünler"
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
                  <DataTable<ListLine>
                    label="Geri gidecek ürünler"
                    rows={[...lines]}
                    getRowKey={({ line }) => line}
                    emptyMessage="Henüz ürün yok. Ürünler sayfasının Miadı yaklaşan sekmesinden de eklenir."
                    columns={readColumns<ListLine>(
                      "computed",
                      [
                        {
                          key: "name",
                          isWrapped: true,
                          label: "Ürün",
                          isAlwaysVisible: true,
                          render: ({ name, product }) => (
                            <Reference
                              text={name}
                              onOpen={open("product", product)}
                            />
                          ),
                        },
                        {
                          key: "lot",
                          label: "Lot",
                          render: ({ lotNo, serialNo }) =>
                            serialNo ?? lotNo ?? "–",
                        },
                        {
                          key: "expires",
                          label: "Son tarih",
                          render: ({ expiresOn }) =>
                            expiresOn === null ? "–" : formatDate(expiresOn),
                        },
                        {
                          key: "reason",
                          label: "Neden",
                          isWrapped: true,
                          render: ({ reason }) =>
                            reason === "" ? "–" : reason,
                          edit: textCell<ListLine>({
                            canEdit: () => isDraft,
                            maxLength: 200,
                            value: ({ reason }) => reason,
                            onSave: (row, reason) => saveLine(row, { reason }),
                          }),
                        },
                        {
                          key: "quantity",
                          label: "Miktar",
                          isNumeric: true,
                          isAlwaysVisible: true,
                          render: (row) => quantity(row.quantity, row.unit),
                          edit: quantityCell<ListLine>({
                            canEdit: ({ serialNo }) =>
                              isDraft && serialNo === null,
                            value: (row) => row.quantity,
                            onSave: (row, value) =>
                              saveLine(row, { quantity: value }),
                          }),
                        },
                        {
                          key: "amount",
                          label: "Tutar",
                          isMoney: true,
                          render: ({ amount }) =>
                            amount === null ? "–" : formatMoney(amount),
                        },
                        ...(isDraft
                          ? [
                              {
                                key: "remove",
                                srLabel: "Çıkar",
                                align: "end" as const,
                                render: ({ line, name }: ListLine) => (
                                  <WriteButton
                                    type="button"
                                    size={UISize.SMALL}
                                    variant={UIVariant.GHOST}
                                    aria-label={`Çıkar: ${name}`}
                                    onClick={() =>
                                      run(
                                        "expiry.returnList.remove",
                                        { list: id, line },
                                        {
                                          done: "Ürün listeden çıktı.",
                                          onUndone: load.reload,
                                        }
                                      ).then(load.reload)
                                    }
                                  >
                                    Çıkar
                                  </WriteButton>
                                ),
                              },
                            ]
                          : []),
                      ],
                      { name: "page" }
                    )}
                  />
                </TableCard>
              </>
            ),
          },
        ]}
      />
      {dialog === "add" ? (
        <GoingBackDialog
          hasPrice={false}
          onClose={() => setDialog(null)}
          onPicked={async ({ lot, product, quantity: count }) => {
            await call("expiry.returnList.add", {
              list: id,
              rows: [
                lot === null
                  ? { product, quantity: count }
                  : { lot, quantity: count },
              ],
            });
            setDialog(null);
            load.reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "convert"}
        variant="neutral"
        title="Ürünler geri gitsin mi?"
        description={`${formatNumber(lines.length)} ürün stoktan düşer ve ${list.supplier_name} için iade belgesi yazılır.`}
        confirmLabel="İade et"
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          setDialog(null);
          await run(
            "expiry.returnList.convert",
            { id, version: list.version },
            { done: "İade belgesi yazıldı, ürünler stoktan düştü." }
          );
          load.reload();
        }}
      />
      <ConfirmDialog
        isOpen={dialog === "cancel"}
        variant="destructive"
        title="İade listesi iptal edilsin mi?"
        description="Listedeki ürünler stokta kalır."
        confirmLabel="İptal et"
        onClose={() => setDialog(null)}
        onConfirm={() => setStatus("cancelled", "İade listesi iptal edildi.")}
      />
    </>
  );
};

export { ReturnListPage, ReturnListsPage, SupplierReturnPage };
