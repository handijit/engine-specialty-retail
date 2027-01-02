import { EVERY_DAY } from "@handijitcom/app-kit";
import type { Period } from "@handijitcom/app-kit";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  AccountState,
  ContentCard,
  StatementTable,
  TableCard,
  useNavigation,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import { CURRENCIES } from "@handijitcom/engine-specialty-retail";
import {
  ChipGroup,
  DataTable,
  formatDate,
  Modal,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { dateCell } from "@handijitcom/ui/table-cells";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog, CancelDialog } from "./action-dialog";
import { readColumns, useCellSave } from "./cells";
import { moneyOf } from "./kit";
import type { Route } from "./routes";
import { HandDebtDialog } from "./hand-debt";
import type { Balances } from "./settle";

type Debt = {
  readonly movement: string;
  readonly label: string;
  readonly date: string;
  readonly open: number;
  readonly dueOn: string | null;
  readonly isOverdue: boolean;
};
/** An account as `party.account.state` answers it. */
type Account = {
  readonly currency: string;
  readonly balance: number;
  readonly dueDate: string | null;
  readonly overdue: number;
  readonly debts: readonly Debt[];
};
type StatementLine = {
  readonly id: string;
  readonly date: string;
  readonly document: string;
  readonly documentId: string;
  readonly label: string;
  /** Its number alone, what it is and what it was for: a cell of the table each. */
  readonly no: string;
  readonly type: string;
  readonly description: string;
  readonly debit: number;
  readonly credit: number;
  readonly balance: number;
};

const NAMES: Readonly<Record<string, string>> = {
  TRY: "Lira",
  "HAS-G": "Has altın",
  USD: "Dolar",
  EUR: "Euro",
};

/** The accounts a person has, lira first, and what stands on each. */
const useAccounts = (
  contact: string,
  round: number
): {
  /** What a page and a form about the money wait for. */
  readonly read: FormRead;
  /** The accounts have been read: what is owed is known. */
  readonly isKnown: boolean;
  readonly accounts: readonly Account[];
  readonly balances: Balances;
} => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<readonly Account[]>("party.account.state", { contact }),
    [contact, round]
  );
  const accounts = [...(load.data ?? [])].sort(
    (a, b) =>
      (CURRENCIES as readonly string[]).indexOf(a.currency) -
      (CURRENCIES as readonly string[]).indexOf(b.currency)
  );
  const balances: Balances = Object.fromEntries(
    accounts.map(({ balance, currency }) => [currency, balance])
  );
  return {
    read: load,
    isKnown: load.data !== null,
    accounts,
    balances,
  };
};

/** Hesap: what stands on each of the person's accounts, and until when. */
const BalanceCard = ({
  accounts,
}: {
  readonly accounts: readonly Account[];
}): ReactElement => (
  <ContentCard title="Hesap">
    <div className="retail-chosen__actions">
      {accounts
        // "Borç yok" is of all of them: a lira account at nothing is not said beside a debt of gold.
        .filter(
          ({ balance, currency }) =>
            balance !== 0 ||
            (currency === "TRY" && accounts.every((each) => each.balance === 0))
        )
        .map(({ balance, currency, dueDate }) => (
          <AccountState
            key={currency}
            balance={{ balance, currency, dueDate, today: today() }}
          />
        ))}
    </div>
  </ContentCard>
);

/** A payment on the statement: its receipt, or the payment taken back when it was wrong. */
const MoneyLineDialog = ({
  currency,
  line,
  onClose,
  onPrint,
  onTakenBack,
}: {
  readonly line: StatementLine;
  readonly currency: string;
  readonly onClose: () => void;
  readonly onPrint: () => Promise<void>;
  readonly onTakenBack: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [isUndoing, setUndoing] = useState(false);
  const word = line.document === "collection" ? "Tahsilat" : "Ödeme";
  const said = `${formatDate(line.date)}, ${moneyOf(line.debit + line.credit, currency)}`;
  if (isUndoing)
    return (
      <ActionDialog
        testId="money-undo-dialog"
        title={`${word} iptal edilsin mi?`}
        description={`${said}. Para kasadan geri çıkar, hesap ödemeden önceki hâline döner.`}
        submitLabel={`${word === "Ödeme" ? "Ödemeyi" : "Tahsilatı"} iptal et`}
        isDirty={false}
        onClose={() => setUndoing(false)}
        onSubmit={async () => {
          await call("billing.collect.reverse", { movement: line.documentId });
          toast.success(`${word} iptal edildi.`);
          onTakenBack();
        }}
      >
        {() => null}
      </ActionDialog>
    );
  return (
    <Modal
      isOpen
      size="compact"
      testId="money-line-dialog"
      title={line.label}
      description={said}
      onClose={onClose}
      footer={
        <>
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => setUndoing(true)}
          >
            {`${word === "Ödeme" ? "Ödemeyi" : "Tahsilatı"} iptal et`}
          </WriteButton>
          <WriteButton isWrite={false} type="button" onClick={onPrint}>
            Makbuzu yazdır
          </WriteButton>
        </>
      }
    />
  );
};

/** Hesap dökümü: the open debts, and every movement with its document, a currency at a time. */
const AccountTab = ({
  accounts,
  contact,
  isSupplier = false,
  name,
  onChanged,
}: {
  readonly contact: string;
  readonly name: string;
  readonly accounts: readonly Account[];
  readonly isSupplier?: boolean;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, excel, print } = useEngine();
  const navigation = useNavigation<Route>();
  const [chosen, setChosen] = useState<string | null>(null);
  const [range, setRange] = useTabState<Period>("period", EVERY_DAY);
  const period = {
    ...(range.from === null ? {} : { from: range.from }),
    ...(range.to === null ? {} : { to: range.to }),
  };
  const saveCell = useCellSave(onChanged);
  const [undone, setUndone] = useState<StatementLine | null>(null);
  const [money, setMoney] = useState<StatementLine | null>(null);
  const [debt, setDebt] = useState<string | null>(null);
  // The account that has something on it is shown first.
  const currency =
    chosen ?? accounts.find(({ balance }) => balance !== 0)?.currency ?? "TRY";
  const account = accounts.find((each) => each.currency === currency);
  const statement = useLoad(
    () =>
      call<{
        readonly opening: number;
        readonly rows: readonly StatementLine[];
      } | null>("party.account.statement", { contact, currency, ...period }),
    // A payment or a movement changes the balances: the statement is read again with them.
    [contact, currency, range, JSON.stringify(accounts)]
  );
  const paper = {
    output: "account-statement",
    record: contact,
    params: { currency, ...period },
  };
  const openerOf = (line: StatementLine): (() => void) | undefined => {
    const { document, documentId } = line;
    switch (document) {
      case "sale":
      case "invoice":
      case "receiving":
      case "return-list":
        return () => navigation.navigate({ view: document, id: documentId });
      // Scrap given for the debt has no receipt; it is taken back from here.
      case "movement":
      case "scrap":
        return () => setUndone(line);
      case "collection":
      case "payment":
        return () => setMoney(line);
      case "charge":
        return () => setDebt(documentId);
      default:
        return undefined;
    }
  };
  const debts = account?.debts ?? [];
  return (
    <>
      {accounts.length < 2 ? null : (
        <ChipGroup<string>
          label="Birim"
          value={currency}
          onChange={(next) => {
            if (next !== null) setChosen(next);
          }}
          options={accounts.map(({ currency: code }) => ({
            value: code,
            label: NAMES[code] ?? code,
          }))}
        />
      )}
      {debts.length === 0 ? null : (
        <TableCard title="Açık borçlar">
          <DataTable<Debt>
            label="Açık borçlar"
            rows={[...debts]}
            getRowKey={({ movement }) => movement}
            columns={readColumns<Debt>(
              "computed",
              [
                {
                  key: "date",
                  label: "Tarih",
                  render: ({ date }) => formatDate(date),
                },
                {
                  key: "label",
                  isWrapped: true,
                  label: "Belge",
                  isAlwaysVisible: true,
                  render: ({ label }) => label,
                },
                {
                  key: "due",
                  label: "Ödeme tarihi",
                  isAlwaysVisible: true,
                  render: ({ dueOn, isOverdue }) =>
                    dueOn === null
                      ? ""
                      : `${formatDate(dueOn)}${isOverdue ? " (geçti)" : ""}`,
                  edit: dateCell<Debt>({
                    min: today(),
                    value: ({ dueOn }) => dueOn,
                    onSave: ({ movement }, dueOn) =>
                      saveCell("party.account.due", { movement, dueOn }),
                  }),
                },
                {
                  key: "open",
                  label: "Kalan",
                  isMoney: true,
                  isAlwaysVisible: true,
                  render: ({ open }) => moneyOf(open, currency),
                },
              ],
              { date: "final", label: "final" }
            )}
          />
        </TableCard>
      )}
      <StatementTable
        isSupplier={isSupplier}
        currency={currency}
        opening={statement.data?.opening ?? 0}
        rows={(statement.data?.rows ?? []).map((line) => {
          const onOpen = openerOf(line);
          return {
            id: line.id,
            date: line.date,
            debit: line.debit,
            credit: line.credit,
            balance: line.balance,
            type: line.type,
            description: line.description,
            document: {
              label: line.no,
              ...(onOpen === undefined ? {} : { onOpen }),
            },
          };
        })}
        range={range}
        onRangeChange={setRange}
        onPrint={() => print(paper)}
        onExport={() => excel(paper)}
        isLoading={statement.isLoading && statement.data === null}
        error={statement.error}
        onRetry={statement.reload}
        emptyText={
          range.from === null && range.to === null
            ? "Henüz hareket yok."
            : "Bu tarihler arasında hareket yok."
        }
        footer={
          <WriteButton
            isWrite={false}
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.GHOST}
            disabled={account === undefined}
            onClick={() =>
              print({
                output: "reconciliation",
                record: contact,
                params: { currency, ...period },
              })
            }
          >
            Hesabı onaylatma yazısı
          </WriteButton>
        }
      />
      {money === null ? null : (
        <MoneyLineDialog
          line={money}
          currency={currency}
          onClose={() => setMoney(null)}
          onPrint={() => print({ output: "receipt", record: money.documentId })}
          onTakenBack={() => {
            setMoney(null);
            onChanged();
          }}
        />
      )}
      {debt === null ? null : (
        <HandDebtDialog
          owner={{ contact }}
          name={name}
          debt={debt}
          onClose={() => setDebt(null)}
          onDone={() => {
            setDebt(null);
            onChanged();
          }}
        />
      )}
      {undone === null ? null : (
        <CancelDialog
          title={`Hareketi geri al · ${undone.label}`}
          description={`${formatDate(undone.date)}, ${moneyOf(undone.debit + undone.credit, currency)}. Karşı kaydı bugüne yazılır.`}
          submitLabel="Geri al"
          onClose={() => setUndone(null)}
          onSubmit={async (reason) => {
            await call("party.movement.reverse", {
              movement: undone.id,
              reason,
            });
            toast.success("Hareket geri alındı.");
            setUndone(null);
            onChanged();
          }}
        />
      )}
    </>
  );
};

export type { Account };
export { AccountTab, BalanceCard, useAccounts };
