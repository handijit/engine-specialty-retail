import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  EditableGrid,
  RecordPage,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import { DAILY_PRICES } from "@handijitcom/engine-specialty-retail";
import {
  Checkbox,
  ConfirmDialog,
  DateField,
  Field,
  FormGridItem,
  formatDate,
  formatDateTime,
  Input,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { cellText, parseCell } from "../grid-cells";
import { price, PriceField, useRun } from "../kit";
import { LabourList } from "../lists";
import { useSector } from "../program-context";
import { questionIn } from "../question";
import { PriceRules } from "../rules";

type Daily = {
  readonly key: string;
  readonly buy: number | null;
  readonly sell: number | null;
  readonly pinned: number;
  readonly updatedAt: string;
  readonly reason: string;
};
type Row = {
  readonly key: string;
  readonly label: string;
  readonly hint: string | null;
  readonly buy: number | null;
  readonly sell: number | null;
  readonly isPinned: boolean;
  readonly at: string | null;
  readonly reason: string;
};

/** Sabitle: one price held on purpose, with why. */
const PinDialog = ({
  onClose,
  onDone,
  row,
}: {
  readonly row: Row;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [isPinned, setPinned] = useState(true);
  const [sell, setSell] = useState(row.sell);
  const [reason, setReason] = useState(row.reason);
  return (
    <ActionDialog
      title={`${row.label} fiyatını sabitle`}
      submitLabel="Kaydet"
      fields={["sell", "reason"]}
      asked={[isPinned, sell]}
      onClose={onClose}
      check={() => ({
        ...(isPinned && sell === null ? { sell: "Satış fiyatını yazın." } : {}),
        ...(isPinned && reason.trim() === ""
          ? { reason: "Neden sabitlediğinizi yazın." }
          : {}),
      })}
      onSubmit={async (accept) => {
        await call("pricing.rate.pin", {
          accept,
          key: row.key,
          pinned: isPinned,
          reason,
          ...(sell === null ? {} : { sell }),
        });
        toast.success(
          isPinned ? "Fiyat sabitlendi." : "Fiyat artık sabit değil."
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Checkbox
              label="Fiyat sabit kalsın"
              checked={isPinned}
              onChange={(event) => setPinned(event.target.checked)}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <PriceField
              isRequired={isPinned}
              label="Satış fiyatı"
              value={sell}
              onChange={setSell}
              error={problem("sell")}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <Field
              label="Neden"
              isRequired={isPinned}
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

/** Fiyatlar › Günün fiyatı: gold, coins and currencies of a day, typed into the table. */
const PricesPage: FC<{ readonly tab?: string }> = ({ tab = "day" }) => {
  const { call, term } = useEngine();
  const { run } = useRun();
  const [day, setDay] = useState<string>(today());
  const [current, setCurrent] = useState(tab);
  const { hasGold } = useSector();
  const [pinning, setPinning] = useState<Row | null>(null);
  const [doubt, setDoubt] = useState<{
    readonly text: string;
    readonly onYes: () => Promise<void>;
  } | null>(null);
  const load = useLoad(
    async () => ({
      day,
      rows: await call<readonly Daily[]>("pricing.daily.list", { day }),
    }),
    [day]
  );
  // The prices of the day before are not this one's: a cell typed over them would write them here.
  const read = load.data?.day === day ? load.data.rows : null;
  const known = new Map((read ?? []).map((row) => [row.key, row]));
  const rows = DAILY_PRICES.map(({ key, label, ...more }): Row => {
    const row = known.get(key);
    return {
      key,
      label,
      hint: "hint" in more ? more.hint : null,
      buy: row?.buy ?? null,
      sell: row?.sell ?? null,
      isPinned: row?.pinned === 1,
      at: row?.updatedAt ?? null,
      reason: row?.reason ?? "",
    };
  });
  const isToday = day === today();
  const last = rows.reduce<string | null>(
    (latest, { at }) => (at !== null && at > (latest ?? "") ? at : latest),
    null
  );
  const save = async (
    changed: readonly Row[],
    accept: readonly string[] = []
  ): Promise<void> => {
    try {
      await call("pricing.daily.save", {
        day,
        rows: changed.map(({ buy, key, sell }) => ({ key, buy, sell })),
        accept,
      });
    } catch (error) {
      const question = questionIn(error);
      if (question === null) toast.error(sayError(error));
      else
        setDoubt({
          text: question.text,
          onYes: () => save(changed, [...accept, ...question.words]),
        });
    }
    load.reload();
  };
  return (
    <>
      <RecordPage
        testId="prices"
        title={term("pricesMenu")}
        // Nothing is said of a day that is still read; the line stays, or the tabs would move.
        meta={
          read === null
            ? load.isLoading
              ? "Fiyatlar okunuyor"
              : "Fiyatlar okunamadı"
            : last === null
              ? `${formatDate(day)} fiyatı girilmedi`
              : `Son değişiklik ${formatDateTime(last)}`
        }
        nextStep={{
          label: "Önceki günü kopyala",
          isWrite: true,
          isDisabled: read === null,
          disabledReason: "Fiyatlar okunuyor.",
          onClick: () =>
            run(
              "pricing.daily.copyPrevious",
              { day },
              {
                done: "Yazılmamış fiyatlar önceki günden alındı.",
                onUndone: load.reload,
              }
            ).then(load.reload),
        }}
        activeTabId={current}
        onTabChange={setCurrent}
        tabs={[
          {
            id: "day",
            label: "Günün fiyatı",
            frame: "cards",
            content: (
              <TableCard
                title={isToday ? "Bugünün fiyatı" : formatDate(day)}
                toolbar={
                  <Field label="Gün" isLabelHidden>
                    {(props) => (
                      <DateField
                        {...props}
                        max={today()}
                        value={day}
                        onChange={(event) => {
                          if (event.target.value !== "")
                            setDay(event.target.value);
                        }}
                      />
                    )}
                  </Field>
                }
              >
                <EditableGrid<Row>
                  label="Günün fiyatı"
                  rows={rows}
                  rowKey={({ key }) => key}
                  isLoading={load.isLoading && read === null}
                  error={load.error}
                  onRetry={load.reload}
                  onChange={(changes) =>
                    save(
                      rows.flatMap((row) => {
                        const own = changes.filter(
                          ({ rowKey }) => rowKey === row.key
                        );
                        return own.length === 0
                          ? []
                          : [
                              own.reduce<Row>(
                                (edited, { columnKey, value }) => ({
                                  ...edited,
                                  [columnKey]: value,
                                }),
                                row
                              ),
                            ];
                      })
                    )
                  }
                  columns={[
                    {
                      key: "label",
                      label: "Altın türü",
                      width: "minmax(180px, 2fr)",
                      isRowHeader: true,
                      render: ({ hint, label }) =>
                        hint === null ? (
                          label
                        ) : (
                          <span>
                            {label} <span className="retail-note">{hint}</span>
                          </span>
                        ),
                    },
                    ...(["buy", "sell"] as const).map((key) => ({
                      key,
                      label: key === "buy" ? "Alış" : "Satış",
                      width: "minmax(120px, 1fr)",
                      align: "end" as const,
                      render: (row: Row) => price(row[key]),
                      edit: {
                        text: (row: Row) => cellText(row[key], 2),
                        parse: (text: string) => parseCell(text),
                      },
                    })),
                    {
                      key: "pin",
                      label: "Sabit",
                      width: "minmax(180px, 1fr)",
                      align: "end",
                      render: (row) =>
                        !isToday ? (
                          row.isPinned ? (
                            "Sabitti"
                          ) : (
                            "–"
                          )
                        ) : (
                          <>
                            {row.isPinned ? (
                              <StatusBadge tone="info">Sabit</StatusBadge>
                            ) : null}
                            <WriteButton
                              type="button"
                              size={UISize.SMALL}
                              variant={UIVariant.GHOST}
                              aria-label={`${row.isPinned ? "Sabiti değiştir" : "Sabitle"}: ${row.label}`}
                              onClick={() => setPinning(row)}
                            >
                              {row.isPinned ? "Değiştir" : "Sabitle"}
                            </WriteButton>
                          </>
                        ),
                    },
                  ]}
                />
              </TableCard>
            ),
          },
          ...(hasGold
            ? [
                {
                  id: "labour",
                  label: "İşçilik tablosu",
                  frame: "cards" as const,
                  content: <LabourList />,
                },
                {
                  id: "rules",
                  label: "Kurallar",
                  frame: "cards" as const,
                  content: <PriceRules />,
                },
              ]
            : []),
        ]}
      />
      <ConfirmDialog
        isOpen={doubt !== null}
        title="Fiyat doğru mu?"
        description={doubt?.text ?? ""}
        confirmLabel="Evet, doğru"
        cancelLabel="Hayır, düzelteceğim"
        onClose={() => setDoubt(null)}
        onConfirm={async () => {
          const { onYes } = doubt as NonNullable<typeof doubt>;
          setDoubt(null);
          await onYes();
        }}
      />
      {pinning === null ? null : (
        <PinDialog
          row={pinning}
          onClose={() => setPinning(null)}
          onDone={() => {
            setPinning(null);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { PricesPage };
