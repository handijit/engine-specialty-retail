import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  RecordPage,
  TableCard,
  useNavigation,
  useOpen,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import {
  CLAIM_STAGES,
  claimStageOf,
  PERIOD_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import {
  Alert,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  formatMoney,
  Input,
  MoneyInput,
  Select,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns } from "../cells";
import { Link } from "../links";
import { ActionDialog } from "../action-dialog";
import { Badge, Fact, listFooter, statusOf, useRun } from "../kit";
import type { Frame, Page } from "../kit";
import type { Route } from "../routes";
import { useRows } from "../use-rows";

type Period = {
  readonly id: string;
  readonly version: number;
  readonly period: string;
  readonly group: string | null;
  readonly institution: string;
  readonly institution_name: string;
  readonly claim_count: number;
  readonly total: number;
  readonly institution_total: number;
  readonly open_debt: number;
  readonly finalize_ref: string | null;
  readonly status: string;
};
type Claim = {
  readonly id: string;
  readonly number: string;
  readonly seq_no: number | null;
  readonly claim_on: string;
  readonly patient_name: string;
  readonly institution_share: number;
  readonly status: string;
  readonly is_completed: boolean;
};
type Detail = {
  readonly period: Period;
  readonly issues: readonly {
    readonly kind: string;
    readonly claim: string | null;
    readonly text: string;
  }[];
  readonly claims: readonly Claim[];
  readonly deductions: readonly {
    readonly id: string;
    readonly amount: number;
    readonly reason: string;
    readonly at: string;
    readonly claim: string | null;
    readonly isUndone: number;
  }[];
  readonly invoice: {
    readonly id: string;
    readonly number: string;
    readonly isCancelled: boolean;
  } | null;
};

const TABS = [
  { id: "open", label: "Açık" },
  { id: "checked", label: "Kontrol edildi" },
  { id: "finalized", label: "Faturalandı" },
  { id: "paid", label: "Ödendi" },
] as const;

/** "2026-12" as it is read: "12.2026". */
const monthOf = (period: string): string =>
  period.split("-").toReversed().join(".");
const nameOf = ({ group, period }: Period): string =>
  `${monthOf(period)}${group === null ? "" : ` ${group} grubu`}`;

/** The months of institutions, of one of them on its own page. */
const PeriodTable = ({
  institution,
  rows,
}: {
  readonly rows: readonly Period[];
  /** The page is this institution's: its name is not said again. */
  readonly institution?: string;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  return (
    <DataTable<Period>
      label="Dönemler"
      rows={[...rows]}
      getRowKey={({ id }) => id}
      emptyMessage="Henüz dönem yok."
      onRowActivate={({ id }) => navigation.navigate({ view: "period", id })}
      columns={readColumns<Period>("computed", [
        {
          key: "period",
          label: "Dönem",
          isAlwaysVisible: true,
          render: nameOf,
        },
        ...(institution === undefined
          ? [
              {
                key: "institution",
                isWrapped: true,
                label: "Kurum",
                isAlwaysVisible: true,
                render: ({ institution: id, institution_name }: Period) => (
                  <Link view="institution" id={id} text={institution_name} />
                ),
              },
            ]
          : []),
        {
          key: "count",
          label: "Reçete",
          isNumeric: true,
          render: ({ claim_count }) => String(claim_count),
        },
        {
          key: "total",
          label: "Kurum alacağı",
          isMoney: true,
          render: ({ institution_total }) => formatMoney(institution_total),
        },
        {
          key: "open",
          label: "Kalan",
          isMoney: true,
          render: ({ open_debt }) =>
            open_debt === 0 ? "–" : formatMoney(open_debt),
        },
        {
          key: "status",
          label: "Durum",
          isAlwaysVisible: true,
          render: ({ status }) => <Badge of={PERIOD_STATUSES} value={status} />,
        },
      ])}
    />
  );
};

/** Dönem sonu: each institution's month, from open to paid. */
const PeriodsPage: FC<{ readonly tab?: string }> = ({ tab = "open" }) => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const list = useRows<Period>("claims.period", {
    search,
    filters: { status: [tab] },
  });
  const counts = useLoad(
    () =>
      Promise.all(
        TABS.map(async ({ id }) => {
          const { total } = await call<Page<Period>>("claims.period:list", {
            filters: { status: [id] },
            limit: 1,
          });
          return [id, total] as const;
        })
      ).then((pairs) => new Map<string, number>(pairs)),
    []
  );
  const frame: Frame = {
    title: term("periodsMenu"),
    testId: "periods",
    tabs: {
      activeId: tab,
      onChange: (id) => {
        setSearch("");
        navigation.replace({ view: "periods", tab: id });
      },
      items: TABS.map(({ id, label }) => ({
        id,
        label,
        count: counts.data?.get(id) ?? null,
      })),
    },
  };
  return (
    <ListPage
      {...frame}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Kurum ya da ay",
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{
        title: "Burada dönem yok.",
        ...(tab === "open"
          ? {
              description:
                "Reçete onaylanınca kurumun o aydaki dönemi kendiliğinden açılır.",
            }
          : {}),
      }}
      {...listFooter(list)}
    >
      <PeriodTable rows={list.rows} />
    </ListPage>
  );
};

type DialogProps = {
  readonly detail: Detail;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

/** Sonlandır ve faturala: the number MEDULA gave, then the institution's invoice. */
const FinalizeDialog = ({
  detail: { issues, period },
  onClose,
  onDone,
}: DialogProps): ReactElement => {
  const { call } = useEngine();
  const [reference, setReference] = useState("");
  return (
    <ActionDialog
      testId="finalize-dialog"
      title={`Sonlandır ve faturala · ${nameOf(period)}`}
      description={`${String(period.claim_count)} reçete, kurum alacağı ${formatMoney(period.institution_total)}. Sonra bu dönemin reçeteleri değişmez.`}
      submitLabel="Faturayı kes"
      isDirty={reference !== ""}
      fields={["reference"]}
      check={(): Readonly<Record<string, string>> =>
        reference.trim() === ""
          ? { reference: "MEDULA'nın verdiği sonlandırma numarasını yazın." }
          : {}
      }
      onClose={onClose}
      onSubmit={async (accept) => {
        await call("claims.period.finalize", {
          period: period.id,
          version: period.version,
          reference,
          accept,
        });
        toast.success("Dönem sonlandı, faturası kesildi.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          {issues.length === 0 ? null : (
            <FormGridItem span={12}>
              <Alert tone="warning" variant="inline">
                {`Kontrolde ${String(issues.length)} uyarı duruyor.`}
              </Alert>
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <Field
              label="Sonlandırma no"
              isRequired
              error={problem("reference")}
            >
              {(props) => (
                <Input
                  {...props}
                  maxLength={40}
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** Ödeme geldi: what the institution sent to the bank, and when. */
const PaidDialog = ({
  detail: { period },
  onClose,
  onDone,
}: DialogProps): ReactElement => {
  const { call } = useEngine();
  const [amount, setAmount] = useState<number | null>(period.open_debt);
  const [date, setDate] = useState<string>(today());
  return (
    <ActionDialog
      testId="period-paid"
      title={`Ödeme geldi · ${nameOf(period)}`}
      submitLabel="Kaydet"
      isDirty={amount !== period.open_debt || date !== today()}
      fields={["amount", "date"]}
      check={(): Readonly<Record<string, string>> =>
        (amount ?? 0) > 0 ? {} : { amount: "Tutarı yazın." }
      }
      onClose={onClose}
      onSubmit={async () => {
        await call("claims.period.markPaid", {
          period: period.id,
          amount,
          date,
        });
        toast.success("Kurum ödemesi kaydedildi.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={6}>
            <Field label="Tutar" isRequired error={problem("amount")}>
              {(props) => (
                <MoneyInput
                  {...props}
                  minorDigits={2}
                  currency="TL"
                  value={amount}
                  onChange={setAmount}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Bankaya yattığı gün" error={problem("date")}>
              {(props) => (
                <DateField
                  {...props}
                  max={today()}
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

const WHOLE = "whole";

/** Kesinti yaz: what the institution held back, of one prescription or of the month. */
const DeductionDialog = ({
  detail: { claims, period },
  onClose,
  onDone,
}: DialogProps): ReactElement => {
  const { call } = useEngine();
  const [amount, setAmount] = useState<number | null>(null);
  const [claim, setClaim] = useState(WHOLE);
  const [reason, setReason] = useState("");
  return (
    <ActionDialog
      testId="deduction-dialog"
      title={`Kesinti yaz · ${nameOf(period)}`}
      submitLabel="Kaydet"
      isDirty={amount !== null || reason !== ""}
      fields={["amount", "reason"]}
      check={(): Readonly<Record<string, string>> => ({
        ...((amount ?? 0) > 0 ? {} : { amount: "Tutarı yazın." }),
        ...(reason.trim() === "" ? { reason: "Nedenini yazın." } : {}),
      })}
      onClose={onClose}
      onSubmit={async () => {
        await call("claims.period.deduction", {
          period: period.id,
          claim: claim === WHOLE ? null : claim,
          amount,
          reason,
        });
        toast.success("Kesinti kaydedildi.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={6}>
            <Field label="Tutar" isRequired error={problem("amount")}>
              {(props) => (
                <MoneyInput
                  {...props}
                  minorDigits={2}
                  currency="TL"
                  value={amount}
                  onChange={setAmount}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Reçete">
              {({ id }) => (
                <Select<string>
                  id={id}
                  label="Reçete"
                  value={claim}
                  onChange={setClaim}
                  options={[
                    { value: WHOLE, label: "Dönemin tamamı" },
                    ...claims.map((each) => ({
                      value: each.id,
                      label: `${each.number}, ${each.patient_name}`,
                    })),
                  ]}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <Field label="Neden" isRequired error={problem("reason")}>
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
        </>
      )}
    </ActionDialog>
  );
};

const DIALOGS = {
  finalize: FinalizeDialog,
  paid: PaidDialog,
  deduction: DeductionDialog,
} as const;

/** Bir dönem: the checklist, the prescriptions, the invoice and what came for it. */
const PeriodPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { run } = useRun();
  const [dialog, setDialog] = useState<keyof typeof DIALOGS | null>(null);
  const load = useLoad(
    () => call<Detail>("claims.period.detail", { period: id }),
    [id]
  );
  const back = {
    label: term("periodsMenu"),
    onClick: () => navigation.navigate({ view: "periods" }),
  };
  if (load.data === null)
    return (
      <RecordPage
        testId="period"
        title={term("claimPeriod")}
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const { claims, deductions, invoice, issues, period } = load.data;
  const { status, version } = period;
  const Dialog = dialog === null ? null : DIALOGS[dialog];
  const isInvoiceCancelled = invoice?.isCancelled === true;
  const nextStep =
    status === "open"
      ? {
          label: "Kontrol et",
          isWrite: true,
          onClick: () =>
            run<{ issues: readonly unknown[] }>(
              "claims.period.check",
              { period: id, version },
              { done: "Dönem kontrol edildi." }
            ).then(load.reload),
        }
      : status === "checked"
        ? {
            label: "Sonlandır ve faturala",
            isWrite: true,
            onClick: () => setDialog("finalize"),
          }
        : isInvoiceCancelled
          ? {
              label: "Faturayı yeniden kes",
              isWrite: true,
              onClick: () =>
                run(
                  "claims.period.invoice",
                  { period: id, version },
                  { done: "Fatura kesildi." }
                ).then(load.reload),
            }
          : status === "finalized"
            ? {
                label: "Ödeme geldi",
                isWrite: true,
                onClick: () => setDialog("paid"),
              }
            : undefined;
  const reopen = (): Promise<void> =>
    run(
      "claims.period.reopen",
      { period: id, version },
      { done: "Dönem yeniden açıldı." }
    ).then(load.reload);
  const takeBack = (deduction: string): Promise<void> =>
    run(
      "claims.period.deduction.reverse",
      { deduction },
      { done: "Kesinti geri alındı." }
    ).then(load.reload);
  const isBilled = status === "finalized" || status === "paid";
  return (
    <>
      <RecordPage
        testId="period"
        title={nameOf(period)}
        status={statusOf(PERIOD_STATUSES, status)}
        meta={period.institution_name}
        back={back}
        {...(nextStep === undefined ? {} : { nextStep })}
        actions={[
          ...(status === "checked"
            ? [
                {
                  id: "uncheck",
                  label: "Kontrolü geri al",
                  isWrite: true,
                  onSelect: reopen,
                },
              ]
            : []),
          ...(isBilled && (invoice === null || isInvoiceCancelled)
            ? [
                {
                  id: "reopen",
                  label: "Dönemi yeniden aç",
                  isWrite: true,
                  onSelect: reopen,
                },
              ]
            : []),
          ...(isBilled
            ? [
                {
                  id: "print",
                  label: "İcmali yazdır",
                  onSelect: () =>
                    print({ output: "period-summary", record: id }),
                },
              ]
            : []),
          ...(status === "finalized" && isInvoiceCancelled
            ? [
                {
                  id: "paid",
                  label: "Ödeme geldi",
                  isWrite: true,
                  onSelect: () => setDialog("paid"),
                },
              ]
            : []),
          ...(status === "finalized"
            ? [
                {
                  id: "deduction",
                  label: "Kesinti yaz",
                  isWrite: true,
                  onSelect: () => setDialog("deduction"),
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
                {isInvoiceCancelled ? (
                  <Alert tone="info">
                    Fatura iptal edildi. Faturayı yeniden kesin ya da reçete
                    eklemek için Diğer işlemler&apos;den dönemi yeniden açın.
                  </Alert>
                ) : null}
                {status === "checked" && issues.length === 0 ? (
                  <Alert tone="success">Kontrolde eksik çıkmadı.</Alert>
                ) : null}
                {issues.length === 0 ? null : (
                  <TableCard title="Düzeltilecekler">
                    <DataTable<Detail["issues"][number]>
                      label="Düzeltilecekler"
                      rows={[...issues]}
                      getRowKey={({ text }) => text}
                      onRowActivate={({ claim }) => {
                        if (claim !== null)
                          navigation.navigate({ view: "claim", id: claim });
                      }}
                      columns={readColumns<Detail["issues"][number]>("log", [
                        {
                          key: "text",
                          label: "Ne eksik",
                          isAlwaysVisible: true,
                          render: ({ text }) => text,
                        },
                      ])}
                    />
                  </TableCard>
                )}
                <ContentCard>
                  <FormGrid>
                    <Fact
                      label="Kurum"
                      value={period.institution_name}
                      onOpen={open("institution", period.institution)}
                    />
                    <Fact label="Reçete" value={String(period.claim_count)} />
                    <Fact label="Toplam" value={formatMoney(period.total)} />
                    <Fact
                      label="Kurum alacağı"
                      value={formatMoney(period.institution_total)}
                    />
                    <Fact
                      label="Kalan"
                      value={isBilled ? formatMoney(period.open_debt) : null}
                    />
                    <Fact label="Sonlandırma no" value={period.finalize_ref} />
                    <Fact
                      label="Fatura"
                      value={
                        invoice === null
                          ? null
                          : `${invoice.number}${isInvoiceCancelled ? " (iptal)" : ""}`
                      }
                      onOpen={
                        invoice === null
                          ? undefined
                          : open("invoice", invoice.id)
                      }
                    />
                  </FormGrid>
                </ContentCard>
                {deductions.length === 0 ? null : (
                  <TableCard title="Kesintiler">
                    <DataTable<Detail["deductions"][number]>
                      label="Kesintiler"
                      rows={[...deductions]}
                      getRowKey={(row) => row.id}
                      columns={readColumns<Detail["deductions"][number]>(
                        "log",
                        [
                          {
                            key: "at",
                            label: "Tarih",
                            render: ({ at }) => formatDate(at.slice(0, 10)),
                          },
                          {
                            key: "claim",
                            label: "Reçete",
                            render: ({ claim }) => claim ?? "Dönemin tamamı",
                          },
                          {
                            key: "reason",
                            label: "Neden",
                            isWrapped: true,
                            isAlwaysVisible: true,
                            render: ({ reason }) => reason,
                          },
                          {
                            key: "amount",
                            label: "Tutar",
                            isMoney: true,
                            isAlwaysVisible: true,
                            render: ({ amount }) => formatMoney(amount),
                          },
                          {
                            key: "undo",
                            srLabel: "Kesintiyi geri al",
                            align: "end",
                            render: ({ id: key, isUndone, reason }) =>
                              isUndone === 1 ? (
                                "Geri alındı"
                              ) : (
                                <WriteButton
                                  type="button"
                                  size={UISize.SMALL}
                                  variant={UIVariant.GHOST}
                                  aria-label={`Kesintiyi geri al: ${reason}`}
                                  onClick={() => takeBack(key)}
                                >
                                  Geri al
                                </WriteButton>
                              ),
                          },
                        ]
                      )}
                    />
                  </TableCard>
                )}
              </>
            ),
          },
          {
            id: "claims",
            label: term("claim.plural"),
            count: claims.length,
            frame: "cards",
            content: (
              <TableCard title={term("claim.plural")}>
                <DataTable<Claim>
                  label={term("claim.plural")}
                  rows={[...claims]}
                  getRowKey={(row) => row.id}
                  emptyMessage="Bu dönemde tamamlanan reçete yok."
                  onRowActivate={(row) =>
                    navigation.navigate({ view: "claim", id: row.id })
                  }
                  columns={readColumns<Claim>("computed", [
                    {
                      key: "seq",
                      label: "Sıra no",
                      isNumeric: true,
                      render: ({ seq_no }) => String(seq_no ?? ""),
                    },
                    {
                      key: "number",
                      label: "No",
                      isAlwaysVisible: true,
                      render: ({ number }) => number,
                    },
                    {
                      key: "date",
                      label: "Tarih",
                      render: ({ claim_on }) => formatDate(claim_on),
                    },
                    {
                      key: "patient",
                      isWrapped: true,
                      label: "Hasta",
                      render: ({ patient_name }) => patient_name,
                    },
                    {
                      key: "share",
                      label: "Kurum payı",
                      isMoney: true,
                      isAlwaysVisible: true,
                      render: ({ institution_share }) =>
                        formatMoney(institution_share),
                    },
                    {
                      key: "status",
                      label: "Durum",
                      render: (row) => (
                        <Badge of={CLAIM_STAGES} value={claimStageOf(row)} />
                      ),
                    },
                  ])}
                />
              </TableCard>
            ),
          },
        ]}
      />
      {Dialog === null ? null : (
        <Dialog
          detail={load.data}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export type { Period };
export { PeriodPage, PeriodsPage, PeriodTable };
