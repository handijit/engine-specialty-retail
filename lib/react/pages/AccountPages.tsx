import { today } from "@handijitcom/date";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  RecordPage,
  TableCard,
  useNavigation,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { MovementListRow } from "@handijitcom/domain-treasury";
import {
  ExpenseDialog,
  ReverseMovementDialog,
  TransferDialog,
  TreasuryTextsProvider,
} from "@handijitcom/domain-treasury/react";
import { CASH_ACCOUNT } from "@handijitcom/engine-specialty-retail";
import {
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  formatMoney,
  MoneyInput,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns } from "../cells";
import { ActionDialog } from "../action-dialog";
import { useProgram } from "../program-context";
import { Fact, labelOf, moneyOf, tableFooter } from "../kit";
import type { Frame, Page } from "../kit";
import { usePages } from "../use-rows";
import type { Route } from "../routes";
import { ChosenBar, useSelection } from "../selection";

type Account = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: "cash" | "bank" | "pos";
  readonly currency: string;
  readonly bank_name: string | null;
  readonly iban: string | null;
  readonly balance: number;
  readonly is_active: boolean;
};
const KINDS = CASH_ACCOUNT.fields.kind.options;
const FIELDS = [
  "name",
  "kind",
  "currency",
  "bank_name",
  "iban",
  "commission_ppm",
  "settlement_days",
  "settlement_account_id",
  "opening_balance",
  "opening_rate",
] as const;
/** Asked only where money of more than one country is kept. */
const FOREIGN_FIELDS: readonly string[] = ["currency", "opening_rate"];
const EDIT_FIELDS = [
  "name",
  "bank_name",
  "iban",
  "commission_ppm",
  "settlement_days",
  "settlement_account_id",
  "is_active",
] as const;

type Moving = "expense" | "income" | "transfer";
/** The windows carry the words of the buttons that open them. */
const WORDS = {
  screens: {
    expense: {
      title: "Gider yaz",
      account: "Nereden ödendi",
      save: "Gideri kaydet",
    },
    income: { title: "Gelir yaz", account: "Nereye yattı" },
    transfer: {
      title: "Para yatır ya da aktar",
      from: "Nereden",
      to: "Nereye",
      toAmount: "Geçen tutar",
      save: "Kaydet",
    },
    takeBack: {
      account: "Paranın döneceği kasa ya da banka",
      refundAccount: "İadenin ödeneceği kasa ya da banka",
    },
  },
} as const;

/** Gider, Gelir and money between accounts: money moved by hand, from the list or from one account's page. */
const MoneyDialog = ({
  accounts,
  from,
  kind,
  onClose,
  onDone,
}: {
  readonly kind: Moving;
  readonly accounts: readonly Account[];
  /** The account of the page it was opened from. */
  readonly from?: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const own = accounts.filter(
    ({ is_active, kind: type }) => is_active && type !== "pos"
  );
  return (
    <TreasuryTextsProvider texts={WORDS}>
      {kind === "transfer" ? (
        <TransferDialog
          isOpen
          today={today()}
          accounts={own as never}
          fromAccountId={(from ?? null) as never}
          onClose={onClose}
          port={{
            transfer: async ({ fromAccountId, toAccountId, ...input }) => {
              await call("treasury.transfer", {
                ...input,
                description: input.description ?? "",
                from: fromAccountId,
                to: toAccountId,
              });
              toast.success("Para aktarıldı.");
              onDone();
            },
          }}
        />
      ) : (
        <ExpenseDialog
          kind={kind}
          today={today()}
          accounts={[...own].sort(
            (a, b) =>
              Number(b.id === from) - Number(a.id === from) ||
              Number(b.currency === "TRY") - Number(a.currency === "TRY")
          )}
          onClose={onClose}
          onSaved={() => {
            onClose();
            onDone();
          }}
          port={{
            save: async ({
              accept,
              accountId,
              amount,
              date,
              description,
              documentRef,
              rate,
            }) => {
              await call("treasury.expense", {
                account: accountId,
                accept,
                amount,
                date,
                kind,
                description: [description, documentRef]
                  .filter(Boolean)
                  .join(" · "),
                ...(rate === undefined ? {} : { rate }),
              });
              toast.success(
                kind === "expense" ? "Gider kaydedildi." : "Gelir kaydedildi."
              );
            },
          }}
        />
      )}
    </TreasuryTextsProvider>
  );
};

/** A till, a bank or another currency's drawer. */
const NEW_ACCOUNT = "Yeni kasa ya da banka";

/** Kasalar: the tills, the banks and what card companies are still to pay out. */
const AccountList = ({
  frame,
  kind: only,
}: {
  readonly frame: Frame;
  readonly kind?: "cash" | "bank" | undefined;
}): ReactElement => {
  const { call } = useEngine();
  const { currencies } = useProgram();
  const navigation = useNavigation<Route>();
  const showAll = (): void =>
    navigation.replace({ view: "till", tab: "accounts" });
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const [dialog, setDialog] = useState<Moving | "new" | null>(null);
  const list = useLoad(
    () => call<Page<Account>>("treasury.account:list", { limit: 200 }),
    []
  );
  const wanted = search.trim().toLocaleLowerCase("tr-TR");
  const accounts = list.data?.rows ?? [];
  const rows = accounts.filter(
    (row) =>
      (only === undefined || row.kind === only) &&
      row.name.toLocaleLowerCase("tr-TR").includes(wanted)
  );
  const close = (): void => setDialog(null);
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={{
          label: "Gider yaz",
          isNew: true,
          isWrite: true,
          onClick: () => setDialog("expense"),
        }}
        {...(only === undefined
          ? {}
          : {
              subtitle: only === "cash" ? "Yalnız kasalar" : "Yalnız bankalar",
            })}
        moreActions={[
          ...(only === undefined
            ? []
            : [
                {
                  id: "every",
                  label: "Bütün kasa ve bankaları göster",
                  onSelect: showAll,
                },
              ]),
          {
            id: "transfer",
            label: "Para yatır ya da aktar",
            isWrite: true,
            onSelect: () => setDialog("transfer"),
          },
          {
            id: "income",
            label: "Gelir yaz",
            isWrite: true,
            onSelect: () => setDialog("income"),
          },
          {
            id: "new",
            label: NEW_ACCOUNT,
            isWrite: true,
            onSelect: () => setDialog("new"),
          },
        ]}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Kasa ya da banka adı",
        }}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={rows.length === 0}
        isFiltered={search !== "" || only !== undefined}
        onClearFilter={() => {
          setSearch("");
          showAll();
        }}
        empty={{
          title: "Henüz kasa yok.",
          description: "İlk satışla kasa kendiliğinden açılır.",
        }}
        footer={{ count: `${String(rows.length)} kasa` }}
      >
        <DataTable<Account>
          label="Kasalar"
          rows={rows}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "account", id })
          }
          columns={readColumns<Account>(
            "computed",
            [
              {
                key: "name",
                isWrapped: true,
                label: "Ad",
                isAlwaysVisible: true,
                render: ({ name }) => name,
              },
              {
                key: "kind",
                label: "Tür",
                render: ({ is_active, kind }) =>
                  `${labelOf(KINDS, kind)}${is_active ? "" : " (kapalı)"}`,
              },
              {
                key: "balance",
                label: "Bakiye",
                // Gold stands in grams among the liras: a figure, not always money.
                isNumeric: true,
                isAlwaysVisible: true,
                render: ({ balance, currency }) => moneyOf(balance, currency),
              },
            ],
            { name: "page", kind: "page" }
          )}
        />
      </ListPage>
      {dialog === "new" ? (
        <ProgramRecordDialog
          record="account"
          title={NEW_ACCOUNT}
          fields={
            currencies.length > 1
              ? FIELDS
              : FIELDS.filter((field) => !FOREIGN_FIELDS.includes(field))
          }
          onClose={close}
          onSaved={() => {
            close();
            list.reload();
          }}
        />
      ) : dialog === null || list.data === null ? null : (
        <MoneyDialog
          kind={dialog}
          accounts={accounts}
          onClose={close}
          onDone={list.reload}
        />
      )}
    </>
  );
};

type Movement = Pick<
  MovementListRow,
  "id" | "number" | "kind" | "amount" | "currency" | "date" | "accountName"
> & {
  readonly kindLabel: string;
  readonly party: string | null;
  readonly description: string | null;
  readonly undo: MovementListRow["undo"];
  readonly isCollection: boolean;
  readonly isTakenBack: boolean;
};
type Pending = {
  readonly movementId: string;
  readonly date: string;
  readonly valueDate: string | null;
  readonly amount: number;
  readonly expectedCommission: number;
  readonly description: string | null;
};
type Claims = {
  readonly account: string;
  readonly rows: readonly Pending[];
};

/** Bankaya yattı: the chosen card payments, less what the card company kept. */
const SettleDialog = ({
  account,
  onClose,
  onDone,
  rows,
}: {
  readonly account: string;
  readonly rows: readonly Pending[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const total = rows.reduce((sum, { amount }) => sum + amount, 0);
  const expected = rows.reduce(
    (sum, { expectedCommission }) => sum + expectedCommission,
    0
  );
  const [commission, setCommission] = useState<number | null>(expected);
  return (
    <ActionDialog
      title="Bankaya yattı"
      description={`${String(rows.length)} ödeme, toplam ${formatMoney(total)}.`}
      submitLabel="Kaydet"
      testId="settle-dialog"
      isDirty={commission !== expected}
      fields={["commission"]}
      onClose={onClose}
      onSubmit={async () => {
        await call("treasury.intermediary.settle", {
          account,
          movements: rows.map(({ movementId }) => movementId),
          commission: commission ?? 0,
        });
        toast.success(
          `${formatMoney(total - (commission ?? 0))} bankaya işlendi.`
        );
        onDone();
      }}
    >
      {(problem) => (
        <FormGridItem span={6}>
          <Field
            label="Kesilen komisyon"
            hint={`Bankaya yatan ${formatMoney(total - (commission ?? 0))}`}
            error={problem("commission")}
          >
            {(props) => (
              <MoneyInput
                {...props}
                minorDigits={2}
                currency="TL"
                value={commission}
                onChange={setCommission}
              />
            )}
          </Field>
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

/** Kart alacağı: the payments the card company is still to pay out. */
const PendingTable = ({
  account,
  onChanged,
  rows,
}: {
  readonly account: string;
  readonly rows: readonly Pending[];
  readonly onChanged: () => void;
}): ReactElement => {
  const [isSettling, setSettling] = useState(false);
  const selection = useSelection(
    rows,
    ({ movementId }) => movementId,
    ({ amount, date }) => `${formatDate(date)}, ${formatMoney(amount)}`
  );
  return (
    <TableCard title="Bankaya yatmayı bekleyen">
      <DataTable<Pending>
        label="Bankaya yatmayı bekleyen"
        rows={[...rows]}
        getRowKey={({ movementId }) => movementId}
        emptyMessage="Bekleyen ödeme yok."
        bulkBar={
          selection.chosen.length === 0 ? undefined : (
            <ChosenBar count={selection.chosen.length}>
              <WriteButton
                type="button"
                size={UISize.SMALL}
                variant={UIVariant.SECONDARY}
                onClick={() => setSettling(true)}
              >
                Bankaya yattı
              </WriteButton>
            </ChosenBar>
          )
        }
        columns={readColumns<Pending>("log", [
          selection.column,
          {
            key: "date",
            label: "Tarih",
            isAlwaysVisible: true,
            render: ({ date }) => formatDate(date),
          },
          {
            key: "due",
            label: "Beklenen gün",
            render: ({ valueDate }) =>
              valueDate === null ? "–" : formatDate(valueDate),
          },
          {
            // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
            key: "text",
            isWrapped: true,
            label: "Açıklama",
            render: ({ description }) => description || "",
          },
          {
            key: "commission",
            label: "Komisyon",
            isMoney: true,
            render: ({ expectedCommission }) => formatMoney(expectedCommission),
          },
          {
            key: "amount",
            label: "Tutar",
            isMoney: true,
            isAlwaysVisible: true,
            render: ({ amount }) => formatMoney(amount),
          },
        ])}
      />
      {isSettling ? (
        <SettleDialog
          account={account}
          rows={selection.chosen}
          onClose={() => setSettling(false)}
          onDone={() => {
            setSettling(false);
            selection.clear();
            onChanged();
          }}
        />
      ) : null}
    </TableCard>
  );
};

/** Bir kasa: what it holds and every movement of it. */
const AccountPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<Moving | "edit" | null>(null);
  const [undone, setUndone] = useState<Movement | null>(null);
  const movements = usePages<Movement>("treasury.movements", { account: id });
  const load = useLoad(
    () =>
      Promise.all([
        call<Account>("treasury.account:get", id),
        call<Page<Account>>("treasury.account:list", { limit: 200 }),
        call<readonly Claims[]>("treasury.intermediary.statement"),
      ]),
    [id]
  );
  const back = {
    label: "Kasalar",
    onClick: () => navigation.navigate({ view: "till", tab: "accounts" }),
  };
  if (load.data === null)
    return (
      <RecordPage
        testId="account"
        title="Kasa"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const [account, accounts, claims] = load.data;
  const changed = (): void => {
    load.reload();
    movements.reload();
  };
  const pending = claims.find((each) => each.account === id);
  const close = (): void => setDialog(null);
  const { currency } = account;
  return (
    <>
      <RecordPage
        testId="account"
        title={account.name}
        meta={labelOf(KINDS, account.kind)}
        back={back}
        {...(account.kind === "pos"
          ? {}
          : {
              nextStep: {
                label: "Gider yaz",
                isWrite: true,
                onClick: () => setDialog("expense" as const),
              },
            })}
        actions={
          account.kind === "pos"
            ? []
            : [
                {
                  id: "transfer",
                  label: "Para yatır ya da aktar",
                  isWrite: true,
                  onSelect: () => setDialog("transfer"),
                },
                {
                  id: "income",
                  label: "Gelir yaz",
                  isWrite: true,
                  onSelect: () => setDialog("income"),
                },
              ]
        }
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <ContentCard
                  title="Bilgiler"
                  actions={
                    <WriteButton
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.GHOST}
                      onClick={() => setDialog("edit")}
                    >
                      Düzenle
                    </WriteButton>
                  }
                >
                  <FormGrid>
                    <Fact
                      label="Bakiye"
                      value={moneyOf(account.balance, currency)}
                    />
                    {account.kind === "bank" ? (
                      <>
                        <Fact
                          label="Banka"
                          value={account.bank_name}
                          span={6}
                        />
                        <Fact label="IBAN" value={account.iban} span={6} />
                      </>
                    ) : null}
                  </FormGrid>
                </ContentCard>
                {pending === undefined ? null : (
                  <PendingTable
                    account={id}
                    rows={pending.rows}
                    onChanged={changed}
                  />
                )}
                <TableCard title="Hareketler" {...tableFooter(movements)}>
                  <DataTable<Movement>
                    label="Hareketler"
                    rows={movements.rows}
                    getRowKey={(row) => row.id}
                    emptyMessage="Henüz hareket yok."
                    columns={readColumns<Movement>("log", [
                      {
                        key: "date",
                        label: "Tarih",
                        isAlwaysVisible: true,
                        render: ({ date }) => formatDate(date),
                      },
                      {
                        key: "kind",
                        label: "İşlem",
                        isAlwaysVisible: true,
                        render: ({ isTakenBack, kindLabel }) =>
                          `${kindLabel}${isTakenBack ? " (geri alındı)" : ""}`,
                      },
                      {
                        // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
                        key: "text",
                        isWrapped: true,
                        label: "Açıklama",
                        render: ({ description, party }) =>
                          [party, description].filter(Boolean).join(" · ") ||
                          "–",
                      },
                      {
                        key: "amount",
                        label: "Tutar",
                        isMoney: true,
                        isAlwaysVisible: true,
                        render: ({ amount }) => moneyOf(amount, currency),
                      },
                      {
                        key: "undo",
                        srLabel: "Geri al",
                        align: "end",
                        render: (row) =>
                          row.undo === null ? null : (
                            <WriteButton
                              type="button"
                              size={UISize.SMALL}
                              variant={UIVariant.GHOST}
                              onClick={() => setUndone(row)}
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
          },
        ]}
      />
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="account"
          title="Bilgileri düzenle"
          fields={EDIT_FIELDS}
          row={account}
          onClose={close}
          onSaved={() => {
            close();
            changed();
          }}
        />
      ) : dialog === null ? null : (
        <MoneyDialog
          kind={dialog}
          from={id}
          accounts={accounts.rows}
          onClose={close}
          onDone={changed}
        />
      )}
      {undone === null || undone.undo === null ? null : (
        <TreasuryTextsProvider texts={WORDS}>
          <ReverseMovementDialog
            isReasonRequired={false}
            movement={{ ...undone, undo: undone.undo }}
            onClose={() => setUndone(null)}
            onDone={() => {
              setUndone(null);
              changed();
            }}
            port={{
              takeBack: (movement, { reason }) =>
                call(
                  undone.isCollection
                    ? "billing.collect.reverse"
                    : "treasury.movement.reverse",
                  { movement, reason }
                ),
            }}
          />
        </TreasuryTextsProvider>
      )}
    </>
  );
};

export { AccountList, AccountPage };
