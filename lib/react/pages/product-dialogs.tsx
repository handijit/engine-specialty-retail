import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { expiryName } from "@handijitcom/engine-specialty-retail";
import {
  DateField,
  Field,
  FormGridItem,
  Input,
  ScaledInput,
  SegmentedControl,
  Select,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import {
  ONE,
  price,
  PriceField,
  quantity as said,
  QuantityField,
} from "../kit";
import type { Page } from "../kit";
import { SupplierPicker } from "../people";

type StockProduct = {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly tracking: string;
  readonly expiry_kind: string | null;
};
/** A batch as `expiry.list` answers it. */
type ExpiringLot = {
  readonly lot: string;
  readonly lotNo: string;
  readonly expiresOn: string;
  readonly daysLeft: number;
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: number;
  readonly price: number | null;
  readonly discounted: number | null;
  readonly cost: number;
};
type Done = { readonly onClose: () => void; readonly onDone: () => void };

/** Says a movement written by hand is done, with "Geri al" beside it. */
const useSaidWithUndo = (
  onDone: () => void
): ((text: string, source: string | null) => void) => {
  const { call } = useEngine();
  return (text, source) =>
    void toast.success(
      text,
      source === null
        ? {}
        : {
            action: {
              label: "Geri al",
              onClick: () =>
                void call("stock.movement.reverse", { source }).then(
                  onDone,
                  (error: unknown) => toast.error(sayError(error))
                ),
            },
          }
    );
};

/** Stoğu düzelt: what is really on the shelf is written over what the program says. */
const CorrectStockDialog = ({
  lots,
  onClose,
  onDone,
  onHand,
  product,
}: Done & {
  readonly product: StockProduct;
  readonly lots: readonly StockLot[];
  /** What the shop holds; null when a part of it stands in another warehouse. */
  readonly onHand: number | null;
}): ReactElement => {
  const { call } = useEngine();
  const saidWithUndo = useSaidWithUndo(onDone);
  const [lot, setLot] = useState<string | null>(
    lots.length === 1 ? (lots[0] as StockLot).id : null
  );
  const [total, setTotal] = useState<number | null>(null);
  const now =
    onHand === null || lots.length === 0
      ? onHand
      : (lots.find(({ id }) => id === lot)?.onHand ?? null);
  return (
    <ActionDialog
      title={`Stoğu düzelt · ${product.name}`}
      description="Yanlış girilen stok için. Bozulan ya da çöpe giden ürüne Fire yazın."
      submitLabel="Stoğu düzelt"
      testId="correct-stock"
      isDirty={total !== null}
      fields={["total", "lot"]}
      onClose={onClose}
      check={() => ({
        ...(total === null
          ? { total: "Gerçekte kaç tane olduğunu yazın." }
          : {}),
        ...(lots.length > 0 && lot === null ? { lot: "Lotu seçin." } : {}),
      })}
      onSubmit={async () => {
        const { source } = await call<{ source: string | null }>(
          "stock.correct",
          { product: product.id, lot, total }
        );
        saidWithUndo("Stok düzeltildi.", source);
        onDone();
      }}
    >
      {(problem) => (
        <>
          {lots.length === 0 ? null : (
            <FormGridItem span={12}>
              <Field label="Lot" isRequired error={problem("lot")}>
                {(props) => (
                  <Select
                    {...props}
                    label="Lot"
                    placeholder="Lot seçin"
                    value={lot}
                    onChange={setLot}
                    options={lots.map((each) => ({
                      value: each.id,
                      label: `${each.lotNo} · ${said(each.onHand, product.unit)}`,
                    }))}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <QuantityField
              isRequired
              label={onHand === null ? "Mağazadaki gerçek stok" : "Gerçek stok"}
              unit={product.unit}
              {...(now === null
                ? {}
                : { hint: `Programda ${said(now, product.unit)} görünüyor` })}
              value={total}
              onChange={setTotal}
              error={problem("total")}
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** Stok gir: goods found on the shelf, without a supplier's document. */
const EnterStockDialog = ({
  onClose,
  onDone,
  product,
}: Done & { readonly product: StockProduct }): ReactElement => {
  const { call } = useEngine();
  const saidWithUndo = useSaidWithUndo(onDone);
  const [quantity, setQuantity] = useState<number | null>(null);
  const [lot, setLot] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [note, setNote] = useState("");
  const hasLot = product.tracking === "lot";
  const dayName = expiryName({
    expiryKind: product.expiry_kind,
    isBox: false,
  });
  return (
    <ActionDialog
      title={`Stok gir · ${product.name}`}
      submitLabel="Stoğa ekle"
      isDirty={quantity !== null || lot !== "" || note !== ""}
      fields={["quantity", "lot", "expires_on"]}
      onClose={onClose}
      check={() => ({
        ...(quantity === null || quantity === 0
          ? { quantity: "Kaç tane girdiğini yazın." }
          : {}),
        ...(hasLot && lot.trim() === ""
          ? { lot: "Lot numarasını yazın." }
          : {}),
        ...(hasLot && expiresOn === ""
          ? { expires_on: `${dayName}ni seçin.` }
          : {}),
      })}
      onSubmit={async () => {
        const { source } = await call<{ source: string }>("stock.enter", {
          product: product.id,
          quantity,
          note,
          ...(hasLot ? { lot, expires_on: expiresOn } : {}),
        });
        saidWithUndo("Stok girildi.", source);
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <QuantityField
              isRequired
              unit={product.unit}
              value={quantity}
              onChange={setQuantity}
              error={problem("quantity")}
            />
          </FormGridItem>
          {hasLot ? (
            <>
              <FormGridItem span={12}>
                <Field label="Lot no" isRequired error={problem("lot")}>
                  {(props) => (
                    <Input
                      {...props}
                      value={lot}
                      onChange={(event) => setLot(event.target.value)}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={12}>
                <Field label={dayName} isRequired error={problem("expires_on")}>
                  {(props) => (
                    <DateField
                      {...props}
                      value={expiresOn}
                      onChange={(event) => setExpiresOn(event.target.value)}
                    />
                  )}
                </Field>
              </FormGridItem>
            </>
          ) : null}
          <FormGridItem span={12}>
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
        </>
      )}
    </ActionDialog>
  );
};

type StockLot = {
  readonly id: string;
  readonly lotNo: string;
  readonly onHand: number;
};
type Reason = { readonly id: string; readonly name: string };

/** Fire yaz: goods that left without being sold, with their reason. */
const ScrapDialog = ({
  isBox = false,
  lots,
  onClose,
  onDone,
  product,
}: Done & {
  readonly product: StockProduct;
  readonly lots: readonly StockLot[];
  /** Followed box by box: the one that goes is read. */
  readonly isBox?: boolean;
}): ReactElement => {
  const { call } = useEngine();
  const saidWithUndo = useSaidWithUndo(onDone);
  const [code, setCode] = useState("");
  const reasons = useLoad(
    () => call<readonly Reason[]>("stock.reasons", { scope: "scrap" }),
    []
  );
  const [quantity, setQuantity] = useState<number | null>(null);
  const [lot, setLot] = useState<string | null>(
    lots.length === 1 && !isBox ? (lots[0] as StockLot).id : null
  );
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState("");
  return (
    <ActionDialog
      title={`Fire yaz · ${product.name}`}
      submitLabel="Fire yaz"
      isDirty={
        quantity !== null || code !== "" || reason !== null || note !== ""
      }
      reads={[reasons]}
      fields={["quantity", "lot", "code", "reason"]}
      onClose={onClose}
      check={() => ({
        ...(!isBox && (quantity === null || quantity === 0)
          ? { quantity: "Fire miktarını yazın." }
          : {}),
        ...(isBox && code.trim() === ""
          ? { code: "Kutunun karekodunu okutun." }
          : {}),
        ...(!isBox && lots.length > 0 && lot === null
          ? { lot: "Lotu seçin." }
          : {}),
        ...(reason === null ? { reason: "Nedenini seçin." } : {}),
      })}
      onSubmit={async () => {
        const { source } = await call<{ source: string }>("stock.scrap", {
          product: product.id,
          quantity: isBox ? ONE : quantity,
          code: isBox ? code : "",
          reason,
          note,
          ...(lot === null ? {} : { lot }),
        });
        saidWithUndo("Fire yazıldı.", source);
        onDone();
      }}
    >
      {(problem) => (
        <>
          {isBox ? (
            <FormGridItem span={12}>
              <Field
                label="Kutunun karekodu"
                hint="Okutun ya da seri numarasını yazın"
                isRequired
                error={problem("code")}
              >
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
          ) : null}
          {isBox || lots.length === 0 ? null : (
            <FormGridItem span={12}>
              <Field label="Lot" isRequired error={problem("lot")}>
                {(props) => (
                  <Select
                    {...props}
                    label="Lot"
                    placeholder="Lot seçin"
                    value={lot}
                    onChange={setLot}
                    options={lots.map((each) => ({
                      value: each.id,
                      label: `${each.lotNo} · ${said(each.onHand, product.unit)}`,
                    }))}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          {isBox ? null : (
            <FormGridItem span={12}>
              <QuantityField
                isRequired
                unit={product.unit}
                value={quantity}
                onChange={setQuantity}
                error={problem("quantity")}
              />
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <Field label="Neden" isRequired error={problem("reason")}>
              {(props) => (
                <Select
                  {...props}
                  label="Neden"
                  placeholder="Neden seçin"
                  value={reason}
                  onChange={setReason}
                  options={(reasons.data ?? []).map(({ id, name }) => ({
                    value: id,
                    label: name,
                  }))}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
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
        </>
      )}
    </ActionDialog>
  );
};

const CARTONS = [
  { value: "none", label: "Tek ürün" },
  { value: "koli", label: "Koli" },
  { value: "paket", label: "Paket" },
  { value: "kutu", label: "Kutu" },
  { value: "palet", label: "Palet" },
] as const;

/** Yeni barkod: one more code of a product, or its carton's with the pieces in it. */
const BarcodeDialog = ({
  onClose,
  onDone,
  product,
}: Done & { readonly product: StockProduct }): ReactElement => {
  const { call } = useEngine();
  const [code, setCode] = useState("");
  const [unit, setUnit] = useState<(typeof CARTONS)[number]["value"]>("none");
  const [factor, setFactor] = useState<number | null>(null);
  return (
    <ActionDialog
      title={`Yeni barkod · ${product.name}`}
      submitLabel="Barkodu ekle"
      isDirty={code !== ""}
      fields={["code", "factor", "barcodes", "barcode"]}
      onClose={onClose}
      check={() => ({
        ...(code.trim() === "" ? { code: "Barkodu okutun ya da yazın." } : {}),
        ...(unit !== "none" && (factor === null || factor <= ONE)
          ? { factor: "İçinde birden çok ürün olmalı." }
          : {}),
      })}
      onSubmit={async () => {
        await call("catalog.product.addBarcode", {
          product: product.id,
          code,
          ...(unit === "none" ? {} : { unit, factor }),
        });
        toast.success("Barkod eklendi.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field
              label="Barkod"
              isRequired
              error={
                problem("code") ?? problem("barcodes") ?? problem("barcode")
              }
            >
              {(props) => (
                <Input
                  {...props}
                  autoComplete="off"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <Field label="Barkod neyin üstünde">
              {(props) => (
                <Select
                  {...props}
                  label="Barkod neyin üstünde"
                  value={unit}
                  onChange={setUnit}
                  options={[...CARTONS]}
                />
              )}
            </Field>
          </FormGridItem>
          {unit === "none" ? null : (
            <FormGridItem span={12}>
              <QuantityField
                isRequired
                label="İçindeki miktar"
                unit={product.unit}
                value={factor}
                onChange={setFactor}
                error={problem("factor")}
              />
            </FormGridItem>
          )}
        </>
      )}
    </ActionDialog>
  );
};

/** Son tarih indirimi: a percent off or one new price, for the chosen batches. */
const DiscountDialog = ({
  lots,
  onClose,
  onDone,
}: {
  readonly lots: readonly ExpiringLot[];
  readonly onClose: () => void;
  /** Given the labels that wait for the new prices. */
  readonly onDone: (labels: readonly string[]) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [kind, setKind] = useState<"percent" | "price">("percent");
  const [percent, setPercent] = useState<number | null>(3_000);
  const [value, setValue] = useState<number | null>(null);
  const [first] = lots;
  const isAlone = lots.length === 1 && first !== undefined;
  const preview =
    isAlone && kind === "percent" && first.price !== null && percent !== null
      ? Math.round((first.price * (10_000 - percent)) / 10_000)
      : null;
  return (
    <ActionDialog
      title={isAlone ? `İndirim uygula · ${first.name}` : "İndirim uygula"}
      description={
        isAlone
          ? `Son tarih ${first.expiresOn.split("-").reverse().join(".")}, ${said(first.quantity, first.unit)}, fiyatı ${price(first.price)}.`
          : `${String(lots.length)} lotun fiyatı düşer; ürünlerin öteki lotları aynı fiyattan satılır.`
      }
      submitLabel="Uygula ve etiketleri bas"
      isDirty={value !== null || percent !== 3_000}
      fields={["percent", "price"]}
      onClose={onClose}
      check={() =>
        kind === "percent"
          ? percent === null || percent <= 0 || percent >= 10_000
            ? { percent: "0 ile 100 arasında bir oran yazın." }
            : {}
          : value === null
            ? { price: "Yeni fiyatı yazın." }
            : {}
      }
      onSubmit={async () => {
        const { labels } = await call<{ labels: readonly string[] }>(
          "expiry.discount",
          {
            lots: lots.map(({ lot }) => lot),
            ...(kind === "percent" ? { percent } : { price: value }),
          }
        );
        onDone(labels);
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <SegmentedControl
              label="İndirim biçimi"
              value={kind}
              onChange={setKind}
              options={[
                { value: "percent", label: "Yüzde indirim" },
                { value: "price", label: "Yeni fiyat" },
              ]}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            {kind === "percent" ? (
              <Field
                label="İndirim oranı"
                isRequired
                error={problem("percent")}
                {...(preview === null
                  ? {}
                  : { hint: `Yeni fiyat yaklaşık ${price(preview)}` })}
              >
                {(props) => (
                  <ScaledInput
                    {...props}
                    scaleDigits={2}
                    minFractionDigits={0}
                    min={0}
                    value={percent}
                    onChange={setPercent}
                    prefix="%"
                  />
                )}
              </Field>
            ) : (
              <PriceField
                isRequired
                label="Yeni fiyat"
                value={value}
                onChange={setValue}
                error={problem("price")}
              />
            )}
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

type DraftList = {
  readonly id: string;
  readonly no: string;
  readonly supplier_name: string;
};
const NEW_LIST = "new";
const DRAFTS = { status: ["draft"] } as const;

/** İade listesine ekle: to a list still open, or to a new one for a supplier. */
const ReturnListDialog = ({
  lots,
  onClose,
  onDone,
}: {
  readonly lots: readonly ExpiringLot[];
  readonly onClose: () => void;
  readonly onDone: (list: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const drafts = useLoad(
    () => call<Page<DraftList>>("expiry.return-list:list", { filters: DRAFTS }),
    []
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [supplier, setSupplier] = useState<string | null>(null);
  const lists = drafts.data?.rows ?? [];
  const list = chosen ?? lists[0]?.id ?? NEW_LIST;
  return (
    <ActionDialog
      title="İade listesine ekle"
      description={`${String(lots.length)} lot tedarikçiye geri gidecek ürünlerin listesine yazılır; stok, liste iade edilince düşer.`}
      submitLabel="Listeye ekle"
      reads={[drafts]}
      isDirty={supplier !== null}
      fields={["supplier"]}
      onClose={onClose}
      check={() =>
        list === NEW_LIST && supplier === null
          ? { supplier: "Ürünlerin gideceği tedarikçiyi seçin." }
          : {}
      }
      onSubmit={async () => {
        const id =
          list === NEW_LIST
            ? (
                await call<{ id: string }>("expiry.return-list:save", {
                  supplier,
                })
              ).id
            : list;
        await call("expiry.returnList.add", {
          list: id,
          rows: lots.map(({ daysLeft, lot, quantity }) => ({
            lot,
            quantity,
            reason: daysLeft < 0 ? "Son tarihi geçti" : "Son tarihi yaklaştı",
          })),
        });
        onDone(id);
      }}
    >
      {(problem) => (
        <>
          {lists.length === 0 ? null : (
            <FormGridItem span={12}>
              <Field label="Liste">
                {(props) => (
                  <Select
                    {...props}
                    label="Liste"
                    value={list}
                    onChange={setChosen}
                    options={[
                      ...lists.map(({ id, no, supplier_name }) => ({
                        value: id,
                        label: `${no} · ${supplier_name}`,
                      })),
                      { value: NEW_LIST, label: "Yeni liste" },
                    ]}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          {list === NEW_LIST ? (
            <FormGridItem span={12}>
              <SupplierPicker
                isRequired
                value={supplier}
                onChange={setSupplier}
                error={problem("supplier")}
              />
            </FormGridItem>
          ) : null}
        </>
      )}
    </ActionDialog>
  );
};

type Warehouse = { readonly id: string; readonly name: string };

/** Depolar arası taşı: from the shop to another warehouse, or back. */
const TransferDialog = ({
  lots,
  onClose,
  onDone,
  product,
  warehouses,
}: Done & {
  readonly product: StockProduct;
  readonly lots: readonly StockLot[];
  readonly warehouses: readonly Warehouse[];
}): ReactElement => {
  const { call } = useEngine();
  const [from, setFrom] = useState<string | null>(warehouses[0]?.id ?? null);
  const [to, setTo] = useState<string | null>(warehouses[1]?.id ?? null);
  const [lot, setLot] = useState<string | null>(lots[0]?.id ?? null);
  const [quantity, setQuantity] = useState<number | null>(null);
  const options = warehouses.map(({ id, name }) => ({
    value: id,
    label: name,
  }));
  return (
    <ActionDialog
      title={`Depolar arası taşı · ${product.name}`}
      submitLabel="Taşı"
      isDirty={quantity !== null}
      fields={["quantity", "to", "lot"]}
      onClose={onClose}
      check={() =>
        quantity === null || quantity === 0
          ? { quantity: "Taşınacak miktarı yazın." }
          : {}
      }
      onSubmit={async () => {
        await call("stock.transfer", {
          product: product.id,
          quantity,
          warehouse: from,
          to,
          ...(lot === null ? {} : { lot }),
        });
        toast.success("Ürün taşındı.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field label="Nereden">
              {(props) => (
                <Select
                  {...props}
                  label="Nereden"
                  value={from}
                  onChange={setFrom}
                  options={options}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <Field label="Nereye" error={problem("to")}>
              {(props) => (
                <Select
                  {...props}
                  label="Nereye"
                  value={to}
                  onChange={setTo}
                  options={options}
                />
              )}
            </Field>
          </FormGridItem>
          {lots.length === 0 ? null : (
            <FormGridItem span={12}>
              <Field label="Lot" error={problem("lot")}>
                {(props) => (
                  <Select
                    {...props}
                    label="Lot"
                    value={lot}
                    onChange={setLot}
                    options={lots.map((each) => ({
                      value: each.id,
                      label: `${each.lotNo} · ${said(each.onHand, product.unit)}`,
                    }))}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <QuantityField
              isRequired
              unit={product.unit}
              value={quantity}
              onChange={setQuantity}
              error={problem("quantity")}
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

export type { ExpiringLot, StockLot, StockProduct };
export {
  BarcodeDialog,
  CorrectStockDialog,
  DiscountDialog,
  EnterStockDialog,
  ReturnListDialog,
  ScrapDialog,
  TransferDialog,
};
