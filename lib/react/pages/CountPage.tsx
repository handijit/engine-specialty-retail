import {
  sayError,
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
  useOnScreen,
} from "@handijitcom/app-kit/react";
import { COUNT_STATUSES, OUTPUT } from "@handijitcom/engine-specialty-retail";
import {
  Alert,
  Checkbox,
  ConfirmDialog,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatDateTime,
  formatMoney,
  formatNumber,
  Input,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns } from "../cells";
import { ActionDialog } from "../action-dialog";
import {
  Fact,
  ProductPicker,
  quantity,
  QuantityField,
  statusOf,
  useRun,
  cutFooter,
} from "../kit";
import type { Route } from "../routes";
import { ScanBox, useAsked } from "../scan";
import { useSheet } from "../use-sheet";

type Session = {
  readonly id: string;
  readonly version: number;
  readonly no: string;
  readonly scope_name: string;
  readonly warehouse_name: string;
  readonly status: string;
  readonly counted: number;
  readonly opened_at: string;
  readonly approved_at: string | null;
  readonly reason: string | null;
};
type Line = {
  readonly variantId: string;
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly lotId: string | null;
  readonly lotNo: string | null;
  readonly serialId: string | null;
  readonly serialNo: string | null;
  readonly expected: number;
  readonly counted: number;
  readonly difference: number;
  readonly value: number;
};
type Difference = {
  readonly lines: readonly Line[];
  readonly missing: readonly Line[];
  readonly missingCount: number;
  /** How many products were counted, and how many of them came out different. */
  readonly lineCount: number;
  readonly differing: number;
  readonly totals: {
    readonly surplus: number;
    readonly shortage: number;
    /** What taking the uncounted as gone would add to each side. */
    readonly missing: number;
    readonly missingSurplus: number;
  };
  readonly limit: number;
  readonly needsReason: boolean;
  readonly needsReasonForMissing: boolean;
};
type Reading = {
  readonly entry: string;
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: number;
  readonly at: string;
  readonly serialNo: string | null;
  readonly isUndone: number;
};
type Said = {
  readonly name: string;
  readonly unit: string;
  readonly total: number;
};

/** A difference with its sign: a shortage's value is said as one, never as negative money. */
const signed = (value: number, unit: string): string =>
  value === 0
    ? "–"
    : `${value > 0 ? "+" : "−"}${quantity(Math.abs(value), unit)}`;
const valueOf = ({ value }: Pick<Line, "value">): string =>
  value === 0
    ? "–"
    : `${formatMoney(Math.abs(value))} ${value > 0 ? "fazla" : "eksik"}`;

const LineTable = ({
  emptyMessage,
  label,
  rows,
}: {
  readonly label: string;
  readonly rows: readonly Line[];
  readonly emptyMessage: string;
}): ReactElement => {
  const open = useOpen<Route>();
  return (
    <DataTable<Line>
      label={label}
      rows={[...rows]}
      getRowKey={({ lotId, serialId, variantId }) =>
        `${variantId}|${lotId ?? ""}|${serialId ?? ""}`
      }
      emptyMessage={emptyMessage}
      columns={readColumns<Line>("computed", [
        {
          key: "name",
          isWrapped: true,
          label: "Ürün",
          isAlwaysVisible: true,
          render: ({ name, product }) => (
            <Reference text={name} onOpen={open("product", product)} />
          ),
        },
        {
          key: "code",
          label: "Kod",
          render: ({ code, lotNo, serialNo }) => serialNo ?? lotNo ?? code,
        },
        {
          key: "expected",
          label: "Kayıtlı",
          isNumeric: true,
          render: (row) => quantity(row.expected, row.unit),
        },
        {
          key: "counted",
          label: "Sayılan",
          isNumeric: true,
          isAlwaysVisible: true,
          render: (row) => quantity(row.counted, row.unit),
        },
        {
          key: "difference",
          label: "Fark",
          isNumeric: true,
          isAlwaysVisible: true,
          render: (row) => signed(row.difference, row.unit),
        },
        {
          key: "value",
          label: "Farkın değeri",
          isNumeric: true,
          render: valueOf,
        },
      ])}
    />
  );
};

/** Miktar yaz: what the shelf holds of a product in all, without scanning each piece. */
const SetTotalDialog = ({
  onClose,
  onDone,
  session,
}: {
  readonly session: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [product, setProduct] = useState<string | null>(null);
  const [unit, setUnit] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  return (
    <ActionDialog
      title="Miktar yaz"
      description="Rafta bu üründen toplam kaç tane olduğunu yazın. Daha önce okutulanların yerine geçer."
      submitLabel="Kaydet"
      isDirty={product !== null}
      fields={["product", "total"]}
      onClose={onClose}
      check={() => ({
        ...(product === null ? { product: "Ürünü seçin." } : {}),
        ...(total === null ? { total: "Sayılan miktarı yazın." } : {}),
      })}
      onSubmit={async () => {
        await call("count.entry.set", { session, product, total });
        toast.success("Sayım yazıldı.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <ProductPicker
              isRequired
              value={product}
              onChange={(id, row) => {
                setProduct(id);
                setUnit((row?.unit as string | undefined) ?? null);
              }}
              error={problem("product")}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <QuantityField
              isRequired
              label="Toplam miktar"
              unit={unit}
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

/** Onayla: the difference goes to the stock; what nobody counted only when it is said so. */
const ApproveDialog = ({
  difference,
  onClose,
  onDone,
  session,
}: {
  readonly session: Session;
  readonly difference: Difference;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [zeroMissing, setZeroMissing] = useState(false);
  const [reason, setReason] = useState("");
  const { limit, missingCount, totals } = difference;
  const needsReason =
    difference.needsReason || (zeroMissing && difference.needsReasonForMissing);
  const surplus = totals.surplus + (zeroMissing ? totals.missingSurplus : 0);
  const shortage = Math.abs(
    totals.shortage + (zeroMissing ? totals.missing : 0)
  );
  return (
    <ActionDialog
      title="Sayımı onayla"
      description={`${zeroMissing ? `Sayılmayan ${formatNumber(missingCount)} ürünün stoğu sıfırlanacak. ` : ""}Fazla ${formatMoney(surplus)}, eksik ${formatMoney(shortage)}. Onaylanınca farklar stoğa yazılır ve sayım kapanır.`}
      submitLabel="Onayla ve stoğa yaz"
      isDirty={reason !== "" || zeroMissing}
      fields={["reason"]}
      onClose={onClose}
      check={() =>
        needsReason && reason.trim() === ""
          ? {
              reason: `Farkı ${formatMoney(limit)} sınırını aşan ürün var, nedenini yazın.`,
            }
          : {}
      }
      onSubmit={async () => {
        await call("count.session.approve", {
          id: session.id,
          version: session.version,
          zeroMissing,
          reason,
        });
        toast.success(`${session.no} onaylandı, stok düzeltildi.`);
        onDone();
      }}
    >
      {(problem) => (
        <>
          {missingCount === 0 ? null : (
            <FormGridItem span={12}>
              <Checkbox
                label={`Sayılmayan ${formatNumber(missingCount)} ürünün stoğunu sıfırla`}
                hint="İşaretlemezseniz sayılmayan ürünlerin stoğu olduğu gibi kalır."
                checked={zeroMissing}
                onChange={(event) => setZeroMissing(event.target.checked)}
              />
            </FormGridItem>
          )}
          <FormGridItem span={12}>
            <Field
              label="Farkın nedeni"
              isRequired={needsReason}
              error={problem("reason")}
            >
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

/** A count: scanning, the difference, the approval. */
const CountPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, excel, print } = useEngine();
  const { isBusy, run } = useRun();
  const { isReading, readLines } = useSheet();
  const isOnScreen = useOnScreen();
  const showTab = (next: string): void =>
    navigation.replace({ view: "count", id, tab: next });
  const {
    ask,
    asked: dialog,
    close,
    closed,
  } = useAsked<"set" | "approve" | "cancel" | "reopen">();
  const load = useLoad(
    () =>
      Promise.all([
        call<Session>("count.session:get", id),
        call<Difference>("count.session.diff", { session: id }),
        call<readonly Reading[]>("count.entry.last", { session: id }),
      ]).then(([session, difference, readings]) => ({
        session,
        difference,
        readings,
      })),
    [id]
  );
  const { data } = load;
  const changed = (): void => {
    close();
    load.reload();
  };
  const back = {
    label: "Sayımlar",
    onClick: () => navigation.navigate({ view: "counts" }),
  };
  if (data === null)
    return (
      <RecordPage
        title="Sayım"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[{ id: "scan", label: "Okutma", content: null }]}
      />
    );
  const { difference, readings, session } = data;
  const { label, tone } = statusOf(COUNT_STATUSES, session.status);
  const isOpen = session.status === "open";
  const isDone =
    session.status === "approved" || session.status === "cancelled";
  const read = async (code: string): Promise<string> => {
    const { name, total, unit } = await call<Said>("count.entry.add", {
      session: id,
      code,
    });
    load.reload();
    return `${name}: ${quantity(total, unit)}`;
  };
  const takeBack = async (entry: string): Promise<void> => {
    await run(
      "count.entry.remove",
      { session: id, entry },
      { done: "Okutma geri alındı." }
    );
    load.reload();
  };
  const fromFile = async (): Promise<void> => {
    const file = await readLines("quantity");
    if (file === null) return;
    try {
      const { added, refused, refusedCount } = await call<{
        added: number;
        refusedCount: number;
        refused: readonly { code: string; message: string }[];
      }>("count.entry.import", {
        session: id,
        rows: file.lines.map(({ code, quantity: counted }) => ({
          code,
          quantity: counted,
        })),
      });
      if (refusedCount === 0)
        toast.success(`${formatNumber(added)} satır sayıma eklendi.`);
      else
        toast.warning(
          `${formatNumber(added)} satır eklendi, ${formatNumber(refusedCount)} satır alınmadı. İlki ${refused[0]?.code ?? ""}: ${refused[0]?.message ?? ""}`
        );
    } catch (error) {
      toast.error(sayError(error));
    }
    load.reload();
  };
  const setStatus = async (
    status: "open" | "reviewing" | "cancelled",
    done: string
  ): Promise<void> => {
    await run(
      "count.session.status",
      { id, version: session.version, status },
      { done, onUndone: load.reload }
    );
    changed();
    if (status === "reviewing" && isOnScreen()) showTab("difference");
  };
  const scanTab = {
    id: "scan",
    label: "Okutma",
    frame: "cards" as const,
    content: (
      <>
        <ContentCard title="Ürünleri okutun">
          <ScanBox
            label="Barkod"
            hint="Her okutma bir tane sayar; koli barkodu içindeki kadar sayar."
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
                onClick={() => ask("set")}
              >
                Miktar yaz
              </WriteButton>
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                isLoading={isReading}
                onClick={() => void fromFile()}
              >
                Dosyadan ekle
              </WriteButton>
            </>
          }
        >
          <DataTable<Reading>
            label="Son okutmalar"
            rows={[...readings]}
            getRowKey={({ entry }) => entry}
            emptyMessage="Henüz ürün okutulmadı."
            columns={readColumns<Reading>("log", [
              {
                key: "name",
                isWrapped: true,
                label: "Ürün",
                isAlwaysVisible: true,
                render: ({ name, product }) => (
                  <Reference text={name} onOpen={open("product", product)} />
                ),
              },
              {
                key: "code",
                label: "Kod",
                render: ({ code, serialNo }) => serialNo ?? code,
              },
              {
                key: "quantity",
                label: "Miktar",
                isNumeric: true,
                isAlwaysVisible: true,
                render: (row) => quantity(row.quantity, row.unit),
              },
              {
                key: "at",
                label: "Zaman",
                render: ({ at }) => formatDateTime(at),
              },
              {
                key: "undo",
                srLabel: "Okutmayı geri al",
                align: "end",
                render: ({ entry, isUndone, name }) =>
                  isUndone === 1 ? (
                    "Geri alındı"
                  ) : (
                    <WriteButton
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.GHOST}
                      isLoading={isBusy}
                      aria-label={`Okutmayı geri al: ${name}`}
                      onClick={() => void takeBack(entry)}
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
        testId="count"
        title={`Sayım ${session.no}`}
        status={{ label, tone }}
        meta={`${session.scope_name} · ${session.warehouse_name} · ${formatNumber(session.counted)} ürün sayıldı`}
        back={back}
        {...(isDone
          ? {
              nextStep: {
                label: "Tutanağı yazdır",
                onClick: () =>
                  print({ output: OUTPUT.countDifference, record: id }),
              },
            }
          : isOpen
            ? {
                nextStep: {
                  label: "Saymayı bitir",
                  isWrite: true,
                  onClick: () =>
                    setStatus("reviewing", "Sayım onayı bekliyor."),
                },
              }
            : {
                nextStep: {
                  label: "Sayımı onayla",
                  isWrite: true,
                  onClick: () => ask("approve"),
                },
              })}
        actions={
          session.status === "reviewing"
            ? [
                {
                  id: "print",
                  label: "Farkları yazdır",
                  onSelect: () =>
                    print({ output: OUTPUT.countDifference, record: id }),
                },
              ]
            : []
        }
        secondaryActions={[
          {
            id: "excel",
            label: "Excel'e aktar",
            onSelect: () =>
              excel({ output: OUTPUT.countDifference, record: id }),
          },
          ...(session.status === "reviewing"
            ? [
                {
                  id: "reopen",
                  label: "Saymaya devam et",
                  isWrite: true,
                  onSelect: () => setStatus("open", "Sayıma devam ediliyor."),
                },
              ]
            : []),
          ...(session.status === "approved"
            ? [
                {
                  id: "take-back",
                  label: "Onayı geri al",
                  isWrite: true,
                  onSelect: () => ask("reopen"),
                },
              ]
            : []),
          ...(isDone
            ? []
            : [
                {
                  id: "cancel",
                  label: "Sayımı iptal et",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => ask("cancel"),
                },
              ]),
        ]}
        activeTabId={tab ?? (isOpen ? "scan" : "difference")}
        onTabChange={showTab}
        tabs={[
          ...(isOpen ? [scanTab] : []),
          {
            id: "difference",
            label: "Farklar",
            count: difference.differing,
            frame: "cards",
            content: (
              <>
                {difference.needsReason && !isDone ? (
                  <Alert tone="warning">
                    {`Farkı ${formatMoney(difference.limit)} sınırını aşan ürün var. Onaylarken nedenini yazacaksınız.`}
                  </Alert>
                ) : null}
                <ContentCard title="Toplam">
                  <FormGrid>
                    <Fact
                      label="Fazla çıkan"
                      value={formatMoney(difference.totals.surplus)}
                    />
                    <Fact
                      label="Eksik çıkan"
                      value={formatMoney(Math.abs(difference.totals.shortage))}
                    />
                    <Fact
                      label="Farklı çıkan ürün"
                      value={formatNumber(difference.differing)}
                    />
                    {session.reason === null ? null : (
                      <Fact
                        label="Farkın nedeni"
                        span={12}
                        value={session.reason}
                      />
                    )}
                  </FormGrid>
                </ContentCard>
                <TableCard
                  title="Sayılan ürünler"
                  {...cutFooter(difference.lines.length, difference.lineCount)}
                >
                  <LineTable
                    label="Sayılan ürünler"
                    rows={difference.lines}
                    emptyMessage="Henüz ürün okutulmadı."
                  />
                </TableCard>
              </>
            ),
          },
          ...(isDone
            ? []
            : [
                {
                  id: "missing",
                  label: "Sayılmayanlar",
                  count: difference.missingCount,
                  frame: "cards" as const,
                  content: (
                    <TableCard
                      title="Sayılmayan ürünler"
                      {...cutFooter(
                        difference.missing.length,
                        difference.missingCount
                      )}
                    >
                      <LineTable
                        label="Sayılmayan ürünler"
                        rows={difference.missing}
                        emptyMessage="Kapsamdaki bütün ürünler sayıldı."
                      />
                    </TableCard>
                  ),
                },
              ]),
        ]}
      />
      {dialog === "set" ? (
        <SetTotalDialog session={id} onClose={close} onDone={changed} />
      ) : null}
      {dialog === "approve" ? (
        <ApproveDialog
          session={session}
          difference={difference}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "cancel"}
        variant="destructive"
        title={`${session.no} iptal edilsin mi?`}
        description="Okutulan ürünler stoğa yazılmaz, stok olduğu gibi kalır."
        confirmLabel="Sayımı iptal et"
        onClose={close}
        onConfirm={() => setStatus("cancelled", "Sayım iptal edildi.")}
      />
      <ConfirmDialog
        isOpen={dialog === "reopen"}
        variant="warning"
        title={`${session.no} onayı geri alınsın mı?`}
        description="Sayımın stokta yaptığı değişiklik geri alınır, sayım yeniden onay bekler. Okutulanlar durur."
        confirmLabel="Onayı geri al"
        onClose={close}
        onConfirm={async () => {
          await run(
            "count.session.reopen",
            { id, version: session.version },
            { done: "Onay geri alındı, stok eski hâline döndü." }
          );
          changed();
        }}
      />
    </>
  );
};

export { CountPage };
