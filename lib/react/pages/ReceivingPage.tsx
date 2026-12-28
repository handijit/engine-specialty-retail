import {
  sayError,
  useCompanyVatRate,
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
  useReadOnly,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  expiryName,
  OUTPUT,
  RECEIVING_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import type { Pct2 } from "@handijitcom/decimal";
import type { CalculationInput } from "@handijitcom/domain-commercial-document";
import { VatSection } from "@handijitcom/domain-commercial-document/react";
import {
  Alert,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  formatMoney,
  formatNumber,
  Input,
  ScaledInput,
  Select,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns, priceCell, quantityCell, useCellSave } from "../cells";
import { ActionDialog, CancelDialog } from "../action-dialog";
import { questionIn } from "../question";
import { usePrintLabels } from "../devices";
import { GroupField } from "../groups-field";
import {
  Fact,
  ONE,
  price,
  PriceField,
  ProductPicker,
  quantity,
  QuantityField,
  refusalDetails,
  statusOf,
  useRun,
  knownTotal,
} from "../kit";
import { everyRow } from "../use-rows";
import type { Route } from "../routes";
import { ScanBox, useAsked } from "../scan";

type Receiving = {
  readonly id: string;
  readonly version: number;
  readonly number: string | null;
  readonly date: string;
  readonly supplier: string;
  readonly supplier_name: string;
  readonly source: string;
  readonly status: string;
};
type Line = {
  readonly line: string;
  readonly product: string | null;
  readonly name: string;
  readonly unit: string | null;
  readonly supplierName: string | null;
  readonly supplierCode: string | null;
  readonly factor: number;
  readonly quantity: number;
  readonly unitPrice: number | null;
  readonly discountRate: number;
  readonly amount: number | null;
  readonly expected: number;
  readonly received: number;
  readonly state: "ok" | "missing" | "surplus" | "unmapped";
};
type Extra = {
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly received: number;
  readonly unitPrice: number | null;
};
type Compared = {
  readonly lines: readonly Line[];
  readonly extras: readonly Extra[];
  readonly totals: {
    readonly subtotal: number;
    readonly vat: number;
    /** The taxes beside VAT, by name; a withheld one below zero. */
    readonly otherTaxes: readonly {
      readonly name: string;
      readonly amount: number;
    }[];
    readonly withholding: number;
    readonly payable: number;
  };
  /** The document as it is made final with, for its VAT. */
  readonly draft: CalculationInput;
  /** The VAT rate of each card on it, by its variant. */
  readonly cardRates: Readonly<Record<string, Pct2>>;
  /** How many of the lines the totals are of have no price. */
  readonly unpriced: number;
  readonly unmapped: number;
  readonly differences: number;
  /** What did not come, kept when the receipt was made final. */
  readonly shortNote: string | null;
};
type Reading = {
  readonly scan: string;
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: number;
  readonly lotNo: string | null;
  readonly expiresOn: string | null;
  readonly serialNo: string | null;
  readonly isUndone: number;
};
type Said = {
  readonly name: string;
  readonly unit: string;
  readonly total: number;
};

const STATES = {
  ok: { label: "Tamam", tone: "success" },
  missing: { label: "Eksik", tone: "warning" },
  surplus: { label: "Fazla", tone: "warning" },
  unmapped: { label: "Ürünü seçilmedi", tone: "danger" },
} as const;

/** A read code the program does not know: its product is made here, and the reading goes on. */
const QuickProductDialog = ({
  code,
  onClose,
  onDone,
}: {
  readonly code: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [name, setName] = useState("");
  const [salePrice, setSalePrice] = useState<number | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  return (
    <ActionDialog
      title="Yeni ürün"
      description={`${code} barkodlu ürün kayıtlı değil. Ekleyince okutma sürer.`}
      submitLabel="Ürünü ekle ve say"
      isDirty={name !== "" || salePrice !== null}
      fields={["name", "sale_price", "barcode"]}
      onClose={onClose}
      check={() => ({
        ...(name.trim() === "" ? { name: "Ürünün adını yazın." } : {}),
        ...(salePrice === null ? { sale_price: "Satış fiyatını yazın." } : {}),
      })}
      onSubmit={async () => {
        await call("catalog.product.quickCreate", {
          barcode: code,
          name,
          sale_price: salePrice,
          ...(group === null ? {} : { group }),
        });
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field
              label="Ürün adı"
              isRequired
              error={problem("name") ?? problem("barcode")}
            >
              {(props) => (
                <Input
                  {...props}
                  maxLength={200}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <PriceField
              isRequired
              label="Satış fiyatı (KDV dahil)"
              value={salePrice}
              onChange={setSalePrice}
              error={problem("sale_price")}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <GroupField
              hasVat
              placeholder="Diğer"
              value={group}
              onChange={setGroup}
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** What is read by hand: a product and how much came, with its batch when it has one. */
const HandDialog = ({
  code,
  onClose,
  onDone,
  product: given = null,
  receiving,
}: {
  readonly receiving: string;
  /** The code that asked for its batch; none for a product chosen by hand. */
  readonly code?: string;
  readonly product?: string | null;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [product, setProduct] = useState(given);
  const card = useLoad(
    () =>
      product === null
        ? Promise.resolve(null)
        : call<{
            name: string;
            unit: string;
            tracking: string;
            expiry_kind: string | null;
          }>("catalog.product:get", product),
    [product]
  );
  const [count, setCount] = useState<number | null>(ONE);
  const [lot, setLot] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  // How the product before was tracked says nothing of this one.
  const known = card.isLoading ? null : card.data;
  const hasLot = known?.tracking === "lot";
  const dayName = expiryName({
    expiryKind: known?.expiry_kind ?? null,
    isBox: false,
  });
  return (
    <ActionDialog
      title={code === undefined ? "Ürün ekle" : "Lotu yazın"}
      {...(card.data === null || code === undefined
        ? {}
        : { description: `${card.data.name} lot ve son tarihle izleniyor.` })}
      submitLabel="Ekle"
      isDirty={product !== given || lot !== "" || expiresOn !== ""}
      reads={[card]}
      fields={["product", "quantity", "lot", "expiresOn"]}
      onClose={onClose}
      check={() => ({
        ...(product === null ? { product: "Ürünü seçin." } : {}),
        ...(count === null || count === 0
          ? { quantity: "Kaç tane geldiğini yazın." }
          : {}),
        ...(hasLot && lot.trim() === ""
          ? { lot: "Lot numarasını yazın." }
          : {}),
        ...(hasLot && expiresOn === ""
          ? { expiresOn: `${dayName}ni seçin.` }
          : {}),
      })}
      asked={[product, count, lot, expiresOn]}
      onSubmit={async (accept) => {
        await call("purchase.receiving.scan", {
          id: receiving,
          accept,
          ...(code === undefined ? { product } : { code }),
          quantity: count,
          ...(hasLot ? { lot, expiresOn } : {}),
        });
        onDone();
      }}
    >
      {(problem) => (
        <>
          {code === undefined ? (
            <FormGridItem span={12}>
              <ProductPicker
                isRequired
                value={product}
                onChange={(next) => {
                  setProduct(next);
                  setLot("");
                  setExpiresOn("");
                }}
                error={problem("product")}
              />
            </FormGridItem>
          ) : null}
          <FormGridItem span={12}>
            <QuantityField
              isRequired
              label={
                code === undefined
                  ? "Gelen miktar"
                  : "Kaç kez okutulmuş sayılsın"
              }
              unit={code === undefined ? known?.unit : null}
              value={count}
              onChange={setCount}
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
                      maxLength={64}
                      value={lot}
                      onChange={(event) => setLot(event.target.value)}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={12}>
                <Field label={dayName} isRequired error={problem("expiresOn")}>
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
        </>
      )}
    </ActionDialog>
  );
};

type Barcode = {
  readonly unit: string | null;
  readonly factor: number;
  readonly productUnit: string | null;
};
const SINGLE = "single";

/** Ürünü seç: the shop's product behind a supplier's line, remembered for the next invoice. */
const MapDialog = ({
  line,
  onClose,
  onDone,
  receiving,
}: {
  readonly receiving: string;
  readonly line: Line;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [product, setProduct] = useState<string | null>(line.product);
  const [unit, setUnit] = useState(SINGLE);
  const cartons = useLoad(
    () =>
      product === null
        ? Promise.resolve([])
        : call<readonly Barcode[]>("catalog.product.barcodes", {
            product,
          }).then((codes) => codes.filter((code) => code.productUnit !== null)),
    [product]
  );
  return (
    <ActionDialog
      title="Ürünü seç"
      description={`Faturadaki satır: ${line.supplierName ?? line.name}. Seçiminiz bu tedarikçinin sonraki faturalarında hatırlanır.`}
      submitLabel="Eşle"
      isDirty={product !== line.product}
      reads={[cartons]}
      fields={["product", "productUnit"]}
      onClose={onClose}
      check={() => (product === null ? { product: "Ürünü seçin." } : {})}
      onSubmit={async () => {
        await call("purchase.receiving.mapItem", {
          id: receiving,
          line: line.line,
          product,
          productUnit: unit === SINGLE ? null : unit,
        });
        toast.success("Satır eşlendi.");
        onDone();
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
                setUnit(SINGLE);
              }}
              error={problem("product")}
            />
          </FormGridItem>
          {(cartons.data ?? []).length === 0 ? null : (
            <FormGridItem span={12}>
              <Field label="Faturadaki birim" error={problem("productUnit")}>
                {(props) => (
                  <Select
                    {...props}
                    label="Faturadaki birim"
                    value={unit}
                    onChange={setUnit}
                    options={[
                      { value: SINGLE, label: "Tek ürün" },
                      ...(cartons.data ?? []).map((code) => ({
                        value: code.productUnit as string,
                        label: `${code.unit ?? ""}, içinde ${quantity(code.factor)}`,
                      })),
                    ]}
                  />
                )}
              </Field>
            </FormGridItem>
          )}
        </>
      )}
    </ActionDialog>
  );
};

/** A line of the document: its quantity, price and discount as the supplier wrote them. */
const LineDialog = ({
  isCounted,
  line,
  onClose,
  onDone,
  receiving,
}: {
  readonly receiving: string;
  readonly line: Line | Extra;
  /** Without the supplier's document the quantity is what came, not one to write. */
  readonly isCounted: boolean;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const isNew = !("line" in line);
  const [count, setCount] = useState<number | null>(
    isNew ? line.received : line.quantity
  );
  const [unitPrice, setUnitPrice] = useState<number | null>(line.unitPrice);
  const [discount, setDiscount] = useState<number | null>(
    isNew ? 0 : line.discountRate
  );
  return (
    <ActionDialog
      title={line.name}
      submitLabel="Kaydet"
      fields={["quantity", "unitPrice"]}
      onClose={onClose}
      check={() => ({
        ...(count === null || count === 0
          ? { quantity: "Miktarı yazın." }
          : {}),
        ...(unitPrice === null ? { unitPrice: "Birim fiyatı yazın." } : {}),
      })}
      onSubmit={async () => {
        await call("purchase.receiving.line", {
          id: receiving,
          ...(isNew ? { product: line.product } : { line: line.line }),
          ...(isCounted ? {} : { quantity: count }),
          unitPrice,
          discountRate: discount ?? 0,
        });
        onDone();
      }}
    >
      {(problem) => (
        <>
          {isCounted ? null : (
            <FormGridItem span={12}>
              <QuantityField
                isRequired
                label="Belgedeki miktar"
                value={count}
                onChange={setCount}
                error={problem("quantity")}
              />
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <PriceField
              isRequired
              label="Birim fiyat (KDV hariç)"
              value={unitPrice}
              onChange={setUnitPrice}
              error={problem("unitPrice")}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <Field label="İskonto">
              {(props) => (
                <ScaledInput
                  {...props}
                  scaleDigits={2}
                  minFractionDigits={0}
                  min={0}
                  max={10_000}
                  prefix="%"
                  value={discount}
                  onChange={setDiscount}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** The VAT at the end of the document: the cards' rates, put as the supplier's invoice has them. */
const ReceiptVat = ({
  compared,
  isReadOnly,
  onSaved,
  receiving,
}: {
  readonly receiving: string;
  readonly compared: Compared;
  readonly isReadOnly: boolean;
  readonly onSaved: () => void;
}): ReactElement => {
  const { run } = useRun();
  const company = useCompanyVatRate();
  /** What was just chosen stays on the page while it is written. */
  const [chosen, setChosen] = useState<{
    readonly of: Compared;
    readonly draft: CalculationInput;
  } | null>(null);
  const draft = chosen?.of === compared ? chosen.draft : compared.draft;
  const save = async (next: CalculationInput): Promise<void> => {
    setChosen({ of: compared, draft: next });
    const saved = await run(
      "purchase.receiving.vat",
      {
        id: receiving,
        lines: next.lines.map((line) => ({
          line: line.id ?? line.item?.id,
          vatRate: line.vatRate ?? 0,
          exemptionCode: line.exemptionCode ?? null,
          withholding: line.withholding ?? null,
        })),
        vatCorrections: next.vatCorrections ?? [],
      },
      { done: "KDV değişti.", onUndone: onSaved }
    );
    if (saved === undefined) setChosen(null);
    else onSaved();
  };
  return (
    <VatSection
      value={draft}
      onChange={(next) => void save(next)}
      {...(company === null ? {} : { defaultVatRate: company as Pct2 })}
      isInTotals
      rateOf={({ item }) => compared.cardRates[item?.id ?? ""] ?? null}
      isSupplier
      hasReasons={!isReadOnly}
      isReadOnly={isReadOnly}
    />
  );
};

/** Kesinleştir: the goods go to the stock; labels of what came back to the shelf are printed. */
const PostDialog = ({
  compared,
  onClose,
  onDone,
  receiving,
}: {
  readonly receiving: Receiving;
  readonly compared: Compared;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [shelfLabels, setShelfLabels] = useState(true);
  const [acceptExtras, setAcceptExtras] = useState(false);
  const isOfOrder = receiving.source === "order";
  const hasExtras = receiving.source === "file" && compared.extras.length > 0;
  /** What came over what the order waits for, by name for the first few. */
  const surplus = compared.lines
    .filter(({ state }) => state === "surplus")
    .map(
      ({ expected, name, received, unit }) =>
        `${name}: ${isOfOrder ? "siparişte" : "belgede"} ${quantity(expected, unit)}, gelen ${quantity(received, unit)}`
    );
  /** What was written and did not come in full, by name for the first few. */
  const missing = compared.lines
    .filter(({ state }) => state === "missing")
    .map(
      ({ expected, name, received, unit }) =>
        `${name}: ${quantity(expected, unit)} yazıldı, ${quantity(received, unit)} geldi`
    );
  const missingText =
    missing.length === 0
      ? ""
      : `${formatNumber(missing.length)} ürün eksik geldi (${missing.slice(0, 3).join("; ")}${missing.length > 3 ? "; …" : ""}). ${
          isOfOrder
            ? "Gelmeyen, siparişte beklemeye devam eder."
            : receiving.source === "file"
              ? "Belge tedarikçinin yazdığı gibi kalır."
              : "Eksik, mal kabulün sayfasında yazılı kalır."
        }`;
  const surplusText =
    surplus.length === 0
      ? ""
      : ` Fazla gelen${isOfOrder ? " ayrı satır yazılır" : ""} (${surplus.slice(0, 3).join("; ")}${surplus.length > 3 ? "; …" : ""}).`;
  return (
    <ActionDialog
      title="Mal kabulü kesinleştir"
      description={
        missingText + surplusText === ""
          ? "Okutulan ürünler stoğa girer. Kesinleşen mal kabul değiştirilmez, gerekirse iptal edilir."
          : `Stoğa gelen miktar girer. ${missingText}${surplusText}`.trim()
      }
      submitLabel="Kesinleştir"
      isDirty={false}
      fields={["extras"]}
      onClose={onClose}
      check={() =>
        hasExtras && !acceptExtras
          ? {
              extras:
                "Belgede olmayan ürünleri kabul edin ya da okutmayı geri alın.",
            }
          : {}
      }
      onSubmit={async () => {
        await call("purchase.receiving.post", {
          id: receiving.id,
          version: receiving.version,
          shelfLabels,
          acceptExtras,
        });
        toast.success("Ürünler stoğa girdi.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Checkbox
              label="Rafta kalmamış ürünlerin etiketini sıraya ekle"
              checked={shelfLabels}
              onChange={(event) => setShelfLabels(event.target.checked)}
            />
          </FormGridItem>
          {hasExtras ? (
            <FormGridItem span={12}>
              <Checkbox
                label={`Belgede olmayan ${formatNumber(compared.extras.length)} ürünü maliyetsiz al`}
                checked={acceptExtras}
                onChange={(event) => setAcceptExtras(event.target.checked)}
                {...(problem("extras") === undefined
                  ? {}
                  : { error: problem("extras") as string })}
              />
            </FormGridItem>
          ) : null}
        </>
      )}
    </ActionDialog>
  );
};

type Dialog =
  | {
      readonly kind: "past";
      readonly code: string;
      readonly text: string;
      readonly accept: readonly string[];
    }
  | { readonly kind: "quick"; readonly code: string }
  | { readonly kind: "lot"; readonly code: string; readonly product: string }
  | { readonly kind: "hand" | "post" | "cancel" }
  | { readonly kind: "map"; readonly line: Line }
  | { readonly kind: "line"; readonly line: Line | Extra };

/** A delivery: its goods are read, compared with the document and taken into the stock. */
const ReceivingPage: FC<{ readonly id: string }> = ({ id }) => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, print, term } = useEngine();
  const printLabels = usePrintLabels();
  const readOnly = useReadOnly();
  const { isBusy, run } = useRun();
  const [tab, setTab] = useState<string | null>(null);
  const { ask, asked: dialog, close, closed, round } = useAsked<Dialog>();
  /** The shelf labels these goods still wait for. */
  const labelsOf = async (compared: Compared): Promise<readonly string[]> => {
    const goods = new Set(
      [...compared.lines, ...compared.extras].map(({ product }) => product)
    );
    const rows = await everyRow<{
      id: string;
      product: string;
      reason: string;
    }>(call, "labels.queue", { printed: false });
    return rows
      .filter(
        ({ product, reason }) => reason === "receiving" && goods.has(product)
      )
      .map((row) => row.id);
  };
  const load = useLoad(
    () =>
      Promise.all([
        call<Receiving>("purchase.receiving:get", id),
        call<Compared>("purchase.receiving.compare", { id }),
        call<readonly Reading[]>("purchase.receiving.scans", { id }),
      ]).then(async ([receiving, compared, readings]) => ({
        receiving,
        compared,
        readings,
        labels: receiving.status === "posted" ? await labelsOf(compared) : [],
      })),
    [id]
  );
  const saveCell = useCellSave(load.reload);
  const { data } = load;
  const changed = (): void => {
    close();
    load.reload();
  };
  const back = {
    label: term("receivingMenu"),
    onClick: () => navigation.navigate({ view: "receivings" }),
  };
  if (data === null)
    return (
      <RecordPage
        title="Mal kabul"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[{ id: "scan", label: "Okutma", content: null }]}
      />
    );
  const { compared, labels, readings, receiving } = data;
  const isOpen =
    receiving.status === "scanning" || receiving.status === "checked";
  const isByHand = receiving.source === "manual";
  const isUnknown =
    compared.unpriced > 0 && compared.unpriced === compared.draft.lines.length;
  const total = knownTotal(
    isUnknown ? null : compared.totals.payable,
    compared.unpriced
  );
  /** What a line's quantity is compared with. */
  const isOfOrder = receiving.source === "order";
  const read = async (code: string): Promise<string> => {
    try {
      const value = await call<Said>("purchase.receiving.scan", { id, code });
      load.reload();
      return `${value.name}: ${quantity(value.total, value.unit)}`;
    } catch (error) {
      const { product, reason } = refusalDetails(error);
      const question = questionIn(error);
      if (question !== null)
        ask({
          kind: "past",
          code,
          text: question.text,
          accept: question.words,
        });
      if (reason === "unknownCode") ask({ kind: "quick", code });
      if (
        (reason === "lotMissing" || reason === "expiryMissing") &&
        product !== undefined
      )
        ask({ kind: "lot", code, product });
      throw error;
    }
  };
  /** Goods past their day are taken only when the user says so. */
  const takePast = async (
    asked: Extract<Dialog, { kind: "past" }>
  ): Promise<void> => {
    await run(
      "purchase.receiving.scan",
      { id, code: asked.code, accept: asked.accept },
      { done: "Ürün yazıldı." }
    );
    changed();
  };
  const takeBack = async (scan: string): Promise<void> => {
    await run(
      "purchase.receiving.unscan",
      { id, scan },
      { done: "Okutma geri alındı." }
    );
    load.reload();
  };
  const fill = async (): Promise<void> => {
    const answer = await run<{ filled: number; waiting: number }>(
      "purchase.receiving.fill",
      { id }
    );
    if (answer !== undefined)
      toast[answer.waiting > 0 ? "warning" : "success"](
        answer.waiting > 0
          ? `${formatNumber(answer.filled)} ürün tamamlandı. ${formatNumber(answer.waiting)} ürünün lotunu okutun.`
          : `${formatNumber(answer.filled)} ürün belgedeki miktarla tamamlandı.`
      );
    load.reload();
  };
  const removeLine = async (line: string): Promise<void> => {
    await run(
      "purchase.receiving.line",
      { id, line, remove: true },
      { done: "Satır çıkarıldı.", onUndone: load.reload }
    );
    load.reload();
  };
  const slip = {
    label: "Fişi yazdır",
    onClick: () => print({ output: OUTPUT.receivingSlip, record: id }),
  };
  const { label, tone } = statusOf(RECEIVING_STATUSES, receiving.status);
  const scanTab = {
    id: "scan",
    label: "Okutma",
    count: readings.filter(({ isUndone }) => isUndone === 0).length,
    frame: "cards" as const,
    content: (
      <>
        <ContentCard title="Gelen ürünleri okutun">
          <ScanBox
            label="Barkod"
            hint="Koli barkodu içindeki kadar sayar; karekod lotu ve son tarihi kendisi yazar."
            onCode={read}
            until={closed}
          />
        </ContentCard>
        <TableCard
          title="Son okutmalar"
          toolbar={
            <>
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => ask({ kind: "hand" })}
              >
                Elle ekle
              </WriteButton>
              {isByHand ? null : (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  isLoading={isBusy}
                  onClick={() => void fill()}
                >
                  Hepsi geldi
                </WriteButton>
              )}
            </>
          }
        >
          <DataTable<Reading>
            label="Son okutmalar"
            rows={[...readings]}
            getRowKey={({ scan }) => scan}
            emptyMessage="Henüz ürün okutulmadı."
            columns={readColumns<Reading>("log", [
              {
                key: "name",
                label: "Ürün",
                isAlwaysVisible: true,
                render: ({ name, product }) => (
                  <Reference text={name} onOpen={open("product", product)} />
                ),
              },
              {
                key: "lot",
                label: "Lot",
                render: ({ lotNo, serialNo }) =>
                  [lotNo, serialNo].filter(Boolean).join(" · ") || "–",
              },
              {
                key: "expires",
                label: "Son tarih",
                render: ({ expiresOn }) =>
                  expiresOn === null ? "–" : formatDate(expiresOn),
              },
              {
                key: "quantity",
                label: "Miktar",
                isNumeric: true,
                isAlwaysVisible: true,
                render: (row) => quantity(row.quantity, row.unit),
              },
              {
                key: "undo",
                srLabel: "Okutmayı geri al",
                align: "end",
                render: ({ isUndone, name, scan }) =>
                  isUndone === 1 ? (
                    "Geri alındı"
                  ) : (
                    <WriteButton
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.GHOST}
                      aria-label={`Okutmayı geri al: ${name}`}
                      onClick={() => takeBack(scan)}
                    >
                      Geri al
                    </WriteButton>
                  ),
              },
            ])}
          />
        </TableCard>
      </>
    ),
  };
  return (
    <>
      <RecordPage
        testId="receiving"
        title={`Mal kabul · ${receiving.supplier_name}`}
        status={{ label, tone }}
        meta={[
          receiving.number ?? "Belgesiz",
          formatDate(receiving.date),
          total,
        ].join(" · ")}
        back={back}
        nextStep={
          isOpen
            ? {
                label: "Kesinleştir",
                isWrite: true,
                onClick: () => ask({ kind: "post" }),
              }
            : labels.length > 0
              ? {
                  label: "Etiketleri bas",
                  isWrite: true,
                  onClick: () => printLabels(labels, load.reload),
                }
              : slip
        }
        actions={
          isOpen || labels.length > 0
            ? [{ id: "print", label: slip.label, onSelect: slip.onClick }]
            : []
        }
        secondaryActions={
          receiving.status === "cancelled"
            ? []
            : [
                {
                  id: "cancel",
                  label: "İptal et",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => ask({ kind: "cancel" }),
                },
              ]
        }
        activeTabId={tab ?? (isOpen ? "scan" : "document")}
        onTabChange={setTab}
        tabs={[
          ...(isOpen ? [scanTab] : []),
          {
            id: "document",
            label: isByHand
              ? "Belge"
              : isOfOrder
                ? "Sipariş ve fark"
                : "Belge ve fark",
            count: compared.lines.length + compared.extras.length,
            frame: "cards",
            content: (
              <>
                {compared.shortNote === null ? null : (
                  <Alert tone="warning" title="Eksik gelen">
                    {compared.shortNote}
                  </Alert>
                )}
                {isOpen && compared.unmapped > 0 ? (
                  <Alert tone="warning">
                    {`${formatNumber(compared.unmapped)} satırın ürünü belli değil. Satırın ürününü bir kez seçin, sonraki faturalarda hatırlanır.`}
                  </Alert>
                ) : null}
                <ContentCard title="Belge">
                  <FormGrid>
                    <Fact
                      label={term("supplier")}
                      value={receiving.supplier_name}
                      onOpen={open("supplier", receiving.supplier)}
                    />
                    <Fact label="Belge no" value={receiving.number} />
                    <Fact label="Tarih" value={formatDate(receiving.date)} />
                  </FormGrid>
                </ContentCard>
                <TableCard title="Ürünler">
                  <DataTable<Line>
                    label="Belgedeki ürünler"
                    rows={[...compared.lines]}
                    getRowKey={({ line }) => line}
                    emptyMessage={
                      isByHand
                        ? "Okutulan ürünler kesinleşince buraya yazılır."
                        : "Belgede ürün yok."
                    }
                    columns={readColumns<Line>(
                      "computed",
                      [
                        {
                          key: "name",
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
                          key: "expected",
                          label: isOfOrder && isOpen ? "Siparişte" : "Belgede",
                          isNumeric: true,
                          render: (row) => quantity(row.expected, row.unit),
                          // Written by the supplier's document, in the product's own unit.
                          edit: quantityCell<Line>({
                            canEdit: (row) =>
                              isOpen &&
                              receiving.source === "file" &&
                              row.quantity === row.expected,
                            value: (row) => row.quantity,
                            onSave: ({ line }, value) =>
                              saveCell("purchase.receiving.line", {
                                id,
                                line,
                                quantity: value,
                              }),
                          }),
                        },
                        {
                          key: "received",
                          label: "Gelen",
                          isNumeric: true,
                          isAlwaysVisible: true,
                          render: (row) => quantity(row.received, row.unit),
                        },
                        {
                          key: "state",
                          label: "Durum",
                          isAlwaysVisible: true,
                          render: ({ state }) => (
                            <StatusBadge tone={STATES[state].tone}>
                              {STATES[state].label}
                            </StatusBadge>
                          ),
                        },
                        {
                          key: "price",
                          label: "Birim fiyat",
                          isMoney: true,
                          render: ({ unitPrice }) => price(unitPrice),
                          edit: priceCell<Line>({
                            canEdit: () => isOpen,
                            value: ({ unitPrice }) => unitPrice,
                            onSave: ({ line }, unitPrice) =>
                              saveCell("purchase.receiving.line", {
                                id,
                                line,
                                unitPrice,
                              }),
                          }),
                        },
                        {
                          key: "amount",
                          label: "Tutar",
                          isMoney: true,
                          render: ({ amount }) =>
                            amount === null ? "–" : formatMoney(amount),
                        },
                        ...(isOpen
                          ? [
                              {
                                key: "actions",
                                srLabel: "Satır işlemleri",
                                align: "end" as const,
                                render: (line: Line) => (
                                  <div className="retail-row__actions">
                                    {line.supplierName === null ? null : (
                                      <WriteButton
                                        type="button"
                                        size={UISize.SMALL}
                                        variant={
                                          line.state === "unmapped"
                                            ? UIVariant.SECONDARY
                                            : UIVariant.GHOST
                                        }
                                        aria-label={`Ürünü seç: ${line.name}`}
                                        onClick={() =>
                                          ask({ kind: "map", line })
                                        }
                                      >
                                        Ürünü seç
                                      </WriteButton>
                                    )}
                                    <WriteButton
                                      type="button"
                                      size={UISize.SMALL}
                                      variant={UIVariant.GHOST}
                                      aria-label={`Düzenle: ${line.name}`}
                                      onClick={() =>
                                        ask({ kind: "line", line })
                                      }
                                    >
                                      Düzenle
                                    </WriteButton>
                                    <WriteButton
                                      type="button"
                                      size={UISize.SMALL}
                                      variant={UIVariant.GHOST}
                                      aria-label={`Çıkar: ${line.name}`}
                                      onClick={() => removeLine(line.line)}
                                    >
                                      Çıkar
                                    </WriteButton>
                                  </div>
                                ),
                              },
                            ]
                          : []),
                      ],
                      { name: "page" }
                    )}
                  />
                </TableCard>
                {compared.extras.length === 0 ? null : (
                  <TableCard
                    title={
                      isByHand
                        ? "Okutulan ürünler"
                        : isOfOrder
                          ? "Siparişte olmayan ürünler"
                          : "Belgede olmayan ürünler"
                    }
                  >
                    <DataTable<Extra>
                      label="Belgede olmayan ürünler"
                      rows={[...compared.extras]}
                      getRowKey={({ product }) => product}
                      columns={readColumns<Extra>("computed", [
                        {
                          key: "name",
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
                          key: "received",
                          label: "Gelen",
                          isNumeric: true,
                          isAlwaysVisible: true,
                          render: (row) => quantity(row.received, row.unit),
                        },
                        {
                          key: "price",
                          label: "Birim fiyat",
                          isMoney: true,
                          render: ({ unitPrice }) => price(unitPrice),
                        },
                        ...(isOpen
                          ? [
                              {
                                key: "add",
                                srLabel: "Fiyatını yaz",
                                align: "end" as const,
                                render: (line: Extra) => (
                                  <WriteButton
                                    type="button"
                                    size={UISize.SMALL}
                                    variant={UIVariant.SECONDARY}
                                    aria-label={`Belgeye ekle: ${line.name}`}
                                    onClick={() => ask({ kind: "line", line })}
                                  >
                                    {isByHand || isOfOrder
                                      ? "Alış fiyatını yaz"
                                      : "Belgeye ekle"}
                                  </WriteButton>
                                ),
                              },
                            ]
                          : []),
                      ])}
                    />
                  </TableCard>
                )}
                <ContentCard title="Toplam">
                  <ReceiptVat
                    receiving={id}
                    compared={compared}
                    isReadOnly={!isOpen || readOnly !== null}
                    onSaved={load.reload}
                  />
                  <FormGrid>
                    <Fact
                      label="Ara toplam"
                      value={
                        isUnknown ? "–" : formatMoney(compared.totals.subtotal)
                      }
                    />
                    <Fact
                      label="KDV"
                      value={isUnknown ? "–" : formatMoney(compared.totals.vat)}
                    />
                    {compared.totals.otherTaxes.map(({ name, amount }) => (
                      <Fact
                        key={name}
                        label={name}
                        value={formatMoney(amount)}
                      />
                    ))}
                    {compared.totals.withholding === 0 ? null : (
                      <Fact
                        label="KDV tevkifatı"
                        value={formatMoney(-compared.totals.withholding)}
                      />
                    )}
                    <Fact label="Toplam" value={total} />
                  </FormGrid>
                </ContentCard>
              </>
            ),
          },
        ]}
      />
      {dialog?.kind === "quick" ? (
        <QuickProductDialog
          key={round}
          code={dialog.code}
          onClose={close}
          onDone={() => {
            close();
            read(dialog.code).then(
              (said) => toast.success(`${said}.`),
              (error: unknown) => toast.error(sayError(error))
            );
          }}
        />
      ) : null}
      {dialog?.kind === "lot" ? (
        <HandDialog
          key={round}
          receiving={id}
          code={dialog.code}
          product={dialog.product}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog?.kind === "hand" ? (
        <HandDialog receiving={id} onClose={close} onDone={changed} />
      ) : null}
      {dialog?.kind === "map" ? (
        <MapDialog
          receiving={id}
          line={dialog.line}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog?.kind === "line" ? (
        <LineDialog
          receiving={id}
          isCounted={receiving.source !== "file"}
          line={dialog.line}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog?.kind === "post" ? (
        <PostDialog
          receiving={receiving}
          compared={compared}
          onClose={close}
          onDone={() => {
            setTab("document");
            changed();
          }}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog?.kind === "past"}
        title="Son tarihi geçmiş"
        description={dialog?.kind === "past" ? dialog.text : ""}
        confirmLabel="Yine de al"
        onClose={close}
        onConfirm={() =>
          dialog?.kind === "past" ? takePast(dialog) : undefined
        }
      />
      {dialog?.kind === "cancel" ? (
        <CancelDialog
          title="Mal kabulü iptal et"
          description={
            isOpen
              ? "Okutulan ürünler stoğa girmez."
              : "Giren ürünler stoktan çıkar ve belge iptal edilir."
          }
          submitLabel="İptal et"
          onClose={close}
          onSubmit={async (reason) => {
            await call("purchase.receiving.cancel", {
              id,
              version: receiving.version,
              reason,
            });
            toast.success("Mal kabul iptal edildi.");
            changed();
          }}
        />
      ) : null}
    </>
  );
};

export { ReceivingPage };
