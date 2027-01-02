import { ProgramRefusalError } from "@handijitcom/app-kit";
import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  NewRecordPage,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  useOnScreen,
  useOpen,
  useTabState,
  useTabTitle,
} from "@handijitcom/app-kit/react";
import type { AcceptedAnswers } from "@handijitcom/app-kit/react";
import type {
  CartSummary,
  Payment,
  ReturnPreview,
} from "@handijitcom/domain-pos";
import {
  discountRows,
  SALE_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import {
  Alert,
  ChipGroup,
  ConfirmDialog,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  formatDateTime,
  formatMoney,
  Input,
  toast,
  TotalsList,
  formatPhone,
  SegmentedControl,
} from "@handijitcom/ui";
import type { ComponentProps, FC, ReactElement } from "react";
import { useRef, useState } from "react";

import { readColumns } from "../cells";
import {
  Badge,
  Fact,
  listFooter,
  price,
  ONE,
  quantity,
  QuantityField,
} from "../kit";
import type { Frame } from "../kit";
import { ActionDialog, CancelDialog } from "../action-dialog";
import { PersonField, StaffField, useKinds } from "../people";
import { ID_PAPERS, PapersCard } from "../papers";
import type { RegisterLine } from "../register/cart";
import { UsageDialog } from "../register/usage-dialog";
import type { Route } from "../routes";
import { ScanBox } from "../scan";
import { usePages, useRows } from "../use-rows";
import { useSettled } from "../use-settled";

/** How many sales `pos.return.find` answers at most, the last ones first. */
const MOST_FOUND = 50;

type SaleRow = {
  readonly id: string;
  readonly version: number;
  readonly number: string;
  readonly completed_at: string;
  readonly contact: string | null;
  readonly contact_name: string;
  readonly staff_name: string;
  readonly kind: "sale" | "return" | "purchase";
  readonly status: string;
  readonly total: number;
  readonly open_debt: number;
  readonly paid: number | null;
  /** The names of what it holds, and the ways it was paid. */
  readonly contents: string;
  readonly methods: string;
  readonly phone: string | null;
};
type SaleDetail = {
  readonly sale: SaleRow;
  readonly cart: {
    readonly version: number;
    readonly note: string;
    readonly voidReason: string;
    readonly returnReason: string;
    readonly totals: Parameters<typeof discountRows>[0]["totals"] & {
      readonly vat: number;
      readonly total: number;
    };
    readonly lines: readonly RegisterLine[];
  } & Omit<Parameters<typeof discountRows>[0], "totals">;
  readonly payments: readonly (Payment & { readonly label: string })[];
  readonly returns: readonly {
    readonly id: string;
    readonly number: string;
    readonly total: number;
    readonly day: string;
  }[];
  readonly returnOf: { readonly id: string; readonly number: string } | null;
  /** Why the sale is not cancelled any more; null while it can be. */
  readonly voidProblem: string | null;
  readonly canReturn: boolean;
  /** What may stay on the customer's account when it is cancelled, in kuruş. */
  readonly keepable: number;
  readonly identity: {
    readonly fullName: string;
    readonly photos: string | null;
  } | null;
};
type SaleInvoice = {
  readonly id: string;
  readonly number: string | null;
  readonly isDraft: boolean;
};

const TITLES = { sale: "Satış", return: "İade", purchase: "Alım" } as const;

/** The columns of a list of sales; on a person's own page their name is left out. */
const useSaleColumns = (
  isOfPerson = false
): ComponentProps<typeof DataTable<SaleRow>>["columns"] => {
  const { term } = useEngine();
  const open = useOpen<Route>();
  return [
    {
      key: "number",
      label: "No",
      isAlwaysVisible: true,
      render: ({ number }) => number,
    },
    ...(isOfPerson
      ? []
      : [
          {
            key: "contact",
            isWrapped: true,
            label: term("customer"),
            render: ({ contact, contact_name }: SaleRow) =>
              contact === null ? (
                contact_name
              ) : (
                <Reference
                  text={contact_name}
                  onOpen={open("person", contact)}
                />
              ),
          },
        ]),
    {
      key: "contents",
      isWrapped: true,
      label: "Ürünler",
      render: ({ contents }) => contents,
    },
    {
      key: "total",
      label: "Tutar",
      isMoney: true,
      isAlwaysVisible: true,
      render: ({ total }) => formatMoney(total),
    },
    {
      key: "paid",
      label: "Ödenen",
      isMoney: true,
      render: ({ paid }) => (paid ? formatMoney(paid) : ""),
    },
    {
      key: "debt",
      label: "Kalan borç",
      isMoney: true,
      render: ({ open_debt }) =>
        open_debt === 0 ? "" : <strong>{formatMoney(open_debt)}</strong>,
    },
    {
      key: "status",
      label: "Durum",
      render: ({ status }) => <Badge of={SALE_STATUSES} value={status} />,
    },
    {
      key: "at",
      label: "Tarih",
      render: ({ completed_at }) => formatDateTime(completed_at),
    },
    { key: "methods", label: "Ödeme", render: ({ methods }) => methods },
    ...(isOfPerson
      ? []
      : [
          {
            key: "phone",
            label: "Telefon",
            render: ({ phone }: SaleRow) =>
              phone === null ? "" : formatPhone(phone),
          },
          {
            key: "staff",
            label: term("cashier"),
            render: ({ staff_name }: SaleRow) => staff_name,
          },
        ]),
  ];
};

/** Satışlar: every finished sale, return and purchase, the newest first; or the day's alone. */
const SaleList = ({
  frame,
  isToday = false,
}: {
  readonly frame: Frame;
  readonly isToday?: boolean;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const every = useRows<SaleRow>("pos.sale", { search, isOn: !isToday });
  const settled = useSettled(search.trim());
  const ofToday = usePages<SaleRow>(
    isToday ? "pos.sales.today" : null,
    settled === "" ? {} : { search: settled }
  );
  const list = isToday ? ofToday : every;
  const columns = useSaleColumns();
  return (
    <ListPage
      {...frame}
      primaryAction={{
        label: "İade al",
        isNew: true,
        isWrite: true,
        onClick: () => navigation.navigate({ view: "return" }),
      }}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Satış no, ad ya da ürün",
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{
        title: isToday ? "Bugün satış yok." : "Henüz satış yok.",
        description: isToday
          ? "Bugün tamamlanan satışlar ve iadeler burada görünür."
          : "Tamamlanan satışlar, iadeler ve alımlar burada görünür.",
      }}
      {...listFooter(list)}
    >
      <DataTable<SaleRow>
        label="Satışlar"
        rows={list.rows}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) => navigation.navigate({ view: "sale", id })}
        columns={readColumns("final", columns)}
      />
    </ListPage>
  );
};

const lineColumns: ComponentProps<typeof DataTable<RegisterLine>>["columns"] = [
  {
    key: "name",
    isWrapped: true,
    label: "Ürün",
    isAlwaysVisible: true,
    render: ({ detail, name }) => (
      <>
        {name}
        {detail === null ? null : <p className="retail-note">{detail}</p>}
      </>
    ),
  },
  {
    key: "quantity",
    label: "Miktar",
    isNumeric: true,
    render: (line) => quantity(line.quantity, line.unit),
  },
  {
    key: "price",
    label: "Birim fiyat",
    isMoney: true,
    render: ({ unitPrice }) => price(unitPrice),
  },
  {
    key: "discount",
    label: "İskonto",
    isMoney: true,
    render: (line) => {
      const off = line.lineDiscount + line.offerDiscount + line.cartDiscount;
      return off === 0 ? "–" : formatMoney(off);
    },
  },
  {
    key: "reason",
    label: "Neden",
    isWrapped: true,
    render: ({ reason }) => reason || "",
  },
  {
    key: "total",
    label: "Tutar",
    isMoney: true,
    isAlwaysVisible: true,
    render: ({ total }) => formatMoney(total),
  },
];

/** Satış: what was sold, how it was paid, its returns and its invoice. */
const SalePage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const [money, setMoney] = useState<"back" | "kept">("back");
  const [dialog, setDialog] = useState<"recipient" | "void" | "usage" | null>(
    null
  );
  const isOnScreen = useOnScreen();
  const load = useLoad(
    () =>
      Promise.all([
        call<SaleDetail>("pos.sale.detail", { sale: id }),
        call<SaleInvoice | null>("billing.invoice.of", { sale: id }),
      ]),
    [id]
  );
  const named = load.data?.[0].sale;
  useTabTitle(
    named === undefined
      ? null
      : [`${TITLES[named.kind]} ${named.number}`, named.contact_name]
          .filter(Boolean)
          .join(" · ")
  );
  if (load.data === null)
    return (
      <RecordPage
        testId="sale"
        title="Satış"
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const [detail, invoice] = load.data;
  const { cart, payments, returnOf, returns, sale } = detail;
  const isLive = sale.status !== "voided";
  const draftInvoice = async (contact?: string): Promise<void> => {
    const { id: made } = await call<{ id: string }>(
      sale.kind === "return"
        ? "billing.invoice.return"
        : "billing.invoice.draft",
      { sale: id, ...(contact === undefined ? {} : { contact }) }
    );
    setDialog(null);
    if (isOnScreen()) navigation.navigate({ view: "invoice", id: made });
  };
  const openInvoice = async (): Promise<void> => {
    // Nobody was chosen at the till: the invoice asks for a name.
    if (sale.kind === "sale" && sale.contact === null) {
      setDialog("recipient");
      return;
    }
    try {
      await draftInvoice();
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  const slip = sale.kind === "purchase" ? "buyback-slip" : "sale-slip";
  const medicines = cart.lines.filter(({ isMedicine }) => isMedicine);
  return (
    <>
      <RecordPage
        testId="sale"
        title={`${TITLES[sale.kind]} ${sale.number}`}
        status={
          SALE_STATUSES.find(({ value }) => value === sale.status) as never
        }
        meta={[formatDateTime(sale.completed_at), sale.staff_name]
          .filter(Boolean)
          .join(" · ")}
        {...(sale.kind === "purchase" || !isLive
          ? {}
          : {
              nextStep:
                invoice === null
                  ? {
                      label:
                        sale.kind === "return"
                          ? "İade faturası hazırla"
                          : "Fatura hazırla",
                      isWrite: true,
                      onClick: () => openInvoice(),
                    }
                  : {
                      label: "Faturayı aç",
                      onClick: () =>
                        navigation.navigate({
                          view: "invoice",
                          id: invoice.id,
                        }),
                    },
            })}
        actions={[
          {
            id: "print",
            label: "Fişi yazdır",
            onSelect: () => print({ output: slip, record: id }),
          },
          ...(isLive &&
          sale.kind === "sale" &&
          sale.contact !== null &&
          invoice === null
            ? [
                {
                  id: "recipient",
                  label: "Başkasına fatura kes",
                  isWrite: true,
                  onSelect: () => setDialog("recipient"),
                },
              ]
            : []),
          ...(detail.canReturn
            ? [
                {
                  id: "return",
                  label: "İade al",
                  isWrite: true,
                  onSelect: () =>
                    navigation.navigate({ view: "return", sale: id }),
                },
              ]
            : []),
          ...(medicines.length > 0 && isLive && sale.kind === "sale"
            ? [
                {
                  id: "usage",
                  label: "Kullanım etiketi",
                  isWrite: true,
                  onSelect: () => setDialog("usage"),
                },
              ]
            : []),
          ...(sale.status !== "voided"
            ? [
                {
                  id: "void",
                  label: "İptal et",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("void"),
                },
              ]
            : []),
        ]}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <ContentCard>
                  <FormGrid>
                    <Fact
                      label={term("customer")}
                      value={sale.contact_name}
                      onOpen={
                        sale.contact === null
                          ? undefined
                          : open("person", sale.contact)
                      }
                    />
                    <Fact
                      label="Kalan borç"
                      value={
                        sale.open_debt === 0
                          ? null
                          : formatMoney(sale.open_debt)
                      }
                    />
                    {returnOf === null ? null : (
                      <Fact
                        label="İade edilen satış"
                        value={returnOf.number}
                        onOpen={open("sale", returnOf.id)}
                      />
                    )}
                    {detail.identity === null ? null : (
                      <Fact
                        label="Kimliği alınan"
                        value={detail.identity.fullName}
                      />
                    )}
                    {[
                      ["Not", cart.note],
                      ["İade nedeni", cart.returnReason],
                      ["İptal nedeni", cart.voidReason],
                    ].map(([label, text]) =>
                      text === "" ? null : (
                        <Fact
                          key={label}
                          span={12}
                          label={label as string}
                          value={text}
                        />
                      )
                    )}
                  </FormGrid>
                </ContentCard>
                <TableCard title="Ürünler">
                  <DataTable<RegisterLine>
                    label="Ürünler"
                    rows={cart.lines}
                    getRowKey={(line) => line.id}
                    columns={readColumns("final", lineColumns)}
                  />
                </TableCard>
                <ContentCard title="Ödeme">
                  <TotalsList
                    items={[
                      ...discountRows(cart).map(({ amount, label }) => ({
                        term: label,
                        description: formatMoney(amount),
                      })),
                      {
                        term: "KDV",
                        description: formatMoney(cart.totals.vat),
                      },
                      {
                        term: "Toplam",
                        description: formatMoney(cart.totals.total),
                        isTotal: true,
                      },
                      ...payments.map((payment) => ({
                        term: [
                          payment.label,
                          payment.dueOn === null
                            ? null
                            : `ödeme tarihi ${formatDate(payment.dueOn)}`,
                          payment.reason || null,
                        ]
                          .filter(Boolean)
                          .join(" · "),
                        description: formatMoney(payment.amountBase),
                      })),
                    ]}
                  />
                </ContentCard>
                {typeof detail.identity?.photos === "string" ? (
                  <PapersCard
                    type={ID_PAPERS}
                    id={detail.identity.photos}
                    title="Kimliğin görüntüsü"
                  />
                ) : null}
                {returns.length === 0 ? null : (
                  <TableCard title="İadeler">
                    <DataTable
                      label="İadeler"
                      rows={returns}
                      getRowKey={(row) => row.id}
                      onRowActivate={(row) =>
                        navigation.navigate({ view: "sale", id: row.id })
                      }
                      columns={readColumns<SaleDetail["returns"][number]>(
                        "final",
                        [
                          {
                            key: "number",
                            label: "No",
                            isAlwaysVisible: true,
                            render: ({ number }) => number,
                          },
                          {
                            key: "day",
                            label: "Tarih",
                            render: ({ day }) => formatDate(day),
                          },
                          {
                            key: "total",
                            label: "Tutar",
                            isMoney: true,
                            render: ({ total }) => formatMoney(total),
                          },
                        ]
                      )}
                    />
                  </TableCard>
                )}
              </>
            ),
          },
        ]}
      />
      {dialog === "void" ? (
        detail.voidProblem === null ? (
          <CancelDialog
            submitLabel="İptal et"
            title={`${TITLES[sale.kind]} iptal edilsin mi?`}
            description={
              detail.keepable === 0
                ? VOID_TEXTS[sale.kind]
                : "Ürünler stoğa döner. Kayıt iptal olarak kalır."
            }
            onClose={() => setDialog(null)}
            onSubmit={async (reason, accept) => {
              await call("pos.cart.void", {
                cart: id,
                version: cart.version,
                reason,
                keepMoney: detail.keepable > 0 && money === "kept",
                accept,
              });
              toast.success("İptal edildi.");
              setDialog(null);
              load.reload();
            }}
          >
            {detail.keepable === 0 ? null : (
              <FormGridItem span={12}>
                <Field
                  label={`Alınan ${formatMoney(detail.keepable)}`}
                  hint={
                    money === "kept"
                      ? "Para sizde kalır, müşterinin alacağı olarak hesabına yazılır."
                      : "Para, alındığı kasadan ya da bankadan düşülür."
                  }
                >
                  {(props) => (
                    <SegmentedControl<"back" | "kept">
                      {...props}
                      label="Alınan para"
                      value={money}
                      onChange={setMoney}
                      options={[
                        { value: "back", label: "Geri verdim" },
                        { value: "kept", label: "Hesabında kalsın" },
                      ]}
                    />
                  )}
                </Field>
              </FormGridItem>
            )}
          </CancelDialog>
        ) : (
          <ConfirmDialog
            isOpen
            variant="warning"
            title={`${TITLES[sale.kind]} iptal edilemez`}
            description={detail.voidProblem}
            {...(detail.canReturn
              ? { confirmLabel: "İade al" }
              : { confirmLabel: "Tamam" })}
            onClose={() => setDialog(null)}
            onConfirm={() => {
              setDialog(null);
              if (detail.canReturn)
                navigation.navigate({
                  view: "return",
                  sale: id,
                  isWhole: true,
                });
            }}
          />
        )
      ) : null}
      {dialog === "recipient" ? (
        <RecipientDialog
          buyer={sale.contact_name}
          onClose={() => setDialog(null)}
          onPick={draftInvoice}
        />
      ) : null}
      {dialog === "usage" ? (
        <UsageDialog
          lines={medicines.map((line) => ({
            id: line.id,
            name: line.name,
            type: "pos.cart_line",
          }))}
          onSave={({ id: line }, usage) =>
            call("pos.lineUsage.save", { line, usage })
          }
          onClose={() => setDialog(null)}
        />
      ) : null}
    </>
  );
};

/** What is undone with each: the goods and the money go back the way they came. */
const VOID_TEXTS = {
  sale: "Ürünler stoğa döner, alınan ödeme kasadan geri verilir. Kayıt iptal olarak kalır.",
  return:
    "Geri alınan ürünler stoktan düşer, geri verilen para kasaya döner. Kayıt iptal olarak kalır.",
  purchase:
    "Alınan ürünler stoktan düşer, ödenen para kasaya döner. Kayıt iptal olarak kalır.",
} as const;

type Returnable = {
  readonly line: RegisterLine;
  readonly returnable: number;
  readonly amount: number;
};
type Way = "plan" | "cash" | "exchange";

/** İade al: the sale, what comes back and how its worth is given, on one screen. */
const ReturnPage: FC<{
  readonly sale?: string;
  readonly isWhole?: boolean;
}> = ({ isWhole = false, sale: given }) => {
  const { call, print } = useEngine();
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  const requestId = useRef(crypto.randomUUID());
  const [sale, setSale] = useState<string | null>(given ?? null);
  const [found, setFound] = useState<readonly CartSummary[]>([]);
  const [typed, setBack] = useState<Readonly<
    Record<string, number | null>
  > | null>(null);
  const [way, setWay] = useState<Way>("plan");
  const [reason, setReason] = useState("");
  const [staff, setStaff] = useState<string | null>(null);
  const chosen = useLoad(
    () =>
      sale === null
        ? Promise.resolve(null)
        : Promise.all([
            call<SaleRow>("pos.sale:get", sale),
            call<readonly Returnable[]>("pos.return.lines", { sale }),
          ]),
    [sale]
  );
  // The lines of the sale chosen before are not this one's.
  const [sold, rows] = (chosen.isLoading ? null : chosen.data) ?? [null, []];
  const back: Readonly<Record<string, number | null>> =
    typed ??
    // One piece is all there is to give back: nothing to write.
    (isWhole || (rows.length === 1 && rows[0]?.returnable === ONE)
      ? Object.fromEntries(
          rows.map(({ line, returnable }) => [line.id, returnable])
        )
      : {});
  const asked = rows.flatMap(({ line }) => {
    const wanted = back[line.id] ?? 0;
    return wanted > 0 ? [{ line: line.id, quantity: wanted }] : [];
  });
  const preview = useLoad(
    () =>
      sale === null || asked.length === 0
        ? Promise.resolve(null)
        : call<ReturnPreview>("pos.return.preview", { sale, lines: asked }),
    [sale, JSON.stringify(asked)]
  );
  // What the quantities before came to is not what these do.
  const isCounting = asked.length > 0 && preview.isLoading;
  const worth = asked.length === 0 || isCounting ? null : preview.data;
  const choose = (id: string | null): void => {
    setSale(id);
    setBack(null);
  };
  const save = async (yes: AcceptedAnswers): Promise<void> => {
    if (way === "exchange") {
      navigation.navigate({
        view: "till",
        tab: "register",
        exchange: { sale: sale as string, lines: asked },
      });
      return;
    }
    // What goes back in cash is the worth of what is asked now, not of the look before it.
    const { due } =
      way === "cash"
        ? await call<ReturnPreview>("pos.return.preview", {
            sale,
            lines: asked,
          })
        : { due: 0 };
    const input = {
      requestId: requestId.current,
      sale,
      lines: asked,
      reason: reason.trim(),
      staff,
      ...(due > 0 ? { payments: [{ method: "cash", amount: due }] } : {}),
    };
    const { id, number } = await call<{ id: string; number: string }>(
      "pos.return.create",
      { ...input, ...yes }
    );
    toast.success(`İade ${number} alındı.`, {
      action: {
        label: "Fişi yazdır",
        onClick: () => void print({ output: "sale-slip", record: id }),
      },
    });
    if (isOnScreen()) navigation.replace({ view: "sale", id });
  };
  return (
    <NewRecordPage
      title="İade al"
      testId="return-page"
      isDirty={asked.length > 0}
      saveLabel={way === "exchange" ? "Yeni satışa geç" : "İadeyi al"}
      hasQuestions
      onSave={save}
      reads={[chosen, preview]}
      onCancel={() => navigation.back()}
      validate={() =>
        sale === null
          ? "İade edilecek satışı seçin."
          : asked.length === 0
            ? "Geri gelen ürünün miktarını yazın."
            : rows.some(
                  ({ line, returnable }) => (back[line.id] ?? 0) > returnable
                )
              ? "Satılandan fazlası geri alınamaz."
              : null
      }
      {...(isCounting
        ? {
            summary: (
              <TotalsList
                items={[
                  {
                    term: "İade tutarı",
                    description: "Hesaplanıyor",
                    isTotal: true,
                  },
                ]}
              />
            ),
          }
        : worth === null
          ? {}
          : {
              summary: (
                <TotalsList
                  items={[
                    ...(worth.debt === 0
                      ? []
                      : [
                          {
                            term: "Borcundan düşülür",
                            description: formatMoney(worth.debt),
                          },
                        ]),
                    ...(worth.due === 0
                      ? []
                      : [
                          {
                            term: "Geri verilir",
                            description: formatMoney(worth.due),
                          },
                        ]),
                    {
                      term: "İade tutarı",
                      description: formatMoney(worth.total),
                      isTotal: true,
                    },
                  ]}
                />
              ),
            })}
      {...(way === "exchange"
        ? {}
        : {
            more: (
              <FormGrid>
                <FormGridItem span={12}>
                  <Field label="Neden">
                    {(props) => (
                      <Input
                        {...props}
                        maxLength={300}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                      />
                    )}
                  </Field>
                </FormGridItem>
                <FormGridItem span={6}>
                  <StaffField value={staff} onChange={setStaff} />
                </FormGridItem>
              </FormGrid>
            ),
          })}
    >
      {given === undefined ? (
        <ScanBox
          label="Satış no ya da ürün"
          hint="Fişteki numarayı yazın ya da ürünün barkodunu okutun."
          onCode={async (text) => {
            const all = await call<readonly CartSummary[]>("pos.return.find", {
              text,
            });
            setFound(all.length === 1 ? [] : all);
            choose(all.length === 1 ? (all[0]?.id ?? null) : null);
            if (all.length === 0)
              throw new ProgramRefusalError({
                ok: false,
                code: "NOT_FOUND",
                message: "Satış bulunamadı.",
              });
            return all.length === 1
              ? `Satış ${all[0]?.receiptNo ?? ""} seçildi.`
              : all.length === MOST_FOUND
                ? `Son ${String(MOST_FOUND)} satış bulundu; aradığınız yoksa fişteki numarayı yazın.`
                : `${String(all.length)} satış bulundu; birini seçin.`;
          }}
        />
      ) : null}
      {found.length === 0 || sale !== null ? null : (
        <DataTable<CartSummary>
          label="Bulunan satışlar"
          rows={found}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) => choose(id)}
          columns={readColumns<CartSummary>("final", [
            {
              key: "number",
              label: "No",
              isAlwaysVisible: true,
              render: ({ receiptNo }) => receiptNo,
            },
            {
              key: "at",
              label: "Tarih",
              render: ({ completedAt }) =>
                formatDateTime(completedAt as string),
            },
            {
              key: "customer",
              isWrapped: true,
              label: "Kime",
              render: ({ customerName }) => customerName || "",
            },
            {
              key: "total",
              label: "Toplam",
              isMoney: true,
              render: ({ total }) => formatMoney(total),
            },
          ])}
        />
      )}
      {sale === null || sold === null ? null : (
        <FormGrid>
          <Fact
            label="Satış"
            span={12}
            value={[
              sold.number,
              formatDateTime(sold.completed_at),
              sold.contact_name,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
          {rows.length === 0 ? (
            <FormGridItem span={12}>
              <Alert tone="warning">
                Bu satışta geri alınacak ürün kalmadı.
              </Alert>
            </FormGridItem>
          ) : (
            <>
              {rows.map(({ line, returnable }) => (
                <FormGridItem key={line.id} span={6}>
                  <QuantityField
                    label={line.name}
                    unit={line.unit}
                    hint={`En çok ${quantity(returnable, line.unit)}`}
                    value={back[line.id] ?? null}
                    onChange={(value) => setBack({ ...back, [line.id]: value })}
                  />
                </FormGridItem>
              ))}
              <FormGridItem span={12}>
                <Field label="Nasıl geri verilir">
                  {({ id }) => (
                    <ChipGroup<Way>
                      id={id}
                      label="Nasıl geri verilir"
                      value={way}
                      onChange={(next) => {
                        if (next !== null) setWay(next);
                      }}
                      options={[
                        { value: "plan", label: "Ödendiği gibi" },
                        { value: "cash", label: "Nakit" },
                        {
                          value: "exchange",
                          label: "Değişim: yeni satışa say",
                        },
                      ]}
                    />
                  )}
                </Field>
              </FormGridItem>
            </>
          )}
        </FormGrid>
      )}
    </NewRecordPage>
  );
};

/** Whom a sale's invoice is made out to, when not who bought: a company, or a passer-by who asks for one. */
const RecipientDialog = ({
  buyer,
  onClose,
  onPick,
}: {
  readonly buyer: string;
  readonly onClose: () => void;
  readonly onPick: (contact: string) => Promise<void>;
}): ReactElement => {
  const { customers } = useKinds();
  const [contact, setContact] = useState<string | null>(null);
  return (
    <ActionDialog
      testId="recipient-dialog"
      title="Fatura kime kesilsin?"
      {...(buyer === ""
        ? {}
        : {
            description: `Satışın borcu ve ödemesi ${buyer} adına kalır.`,
          })}
      submitLabel="Fatura hazırla"
      isDirty={contact !== null}
      fields={["contact"]}
      check={(): Readonly<Record<string, string>> =>
        contact === null ? { contact: "Fatura alıcısını seçin." } : {}
      }
      onClose={onClose}
      onSubmit={() => onPick(contact as string)}
    >
      {(problem) => (
        <FormGridItem span={12}>
          <PersonField
            label="Fatura alıcısı"
            kinds={customers}
            isRequired
            error={problem("contact")}
            value={contact}
            onChange={setContact}
          />
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

export type { SaleRow };
export { ReturnPage, SaleList, SalePage, useSaleColumns };
