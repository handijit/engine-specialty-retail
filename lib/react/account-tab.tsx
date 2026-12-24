import {
  ReasonDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  AccountState,
  AppKitProvider,
  ContentCard,
  StatementTable,
  TableCard,
  useAppKit,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { StatementRange } from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import { CURRENCIES } from "@handijitcom/engine-specialty-retail";
import {
  Button,
  ChipGroup,
  DataTable,
  DateField,
  Field,
  FormGridItem,
  formatDate,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "./action-dialog";
import { moneyOf } from "./kit";
import type { Route } from "./routes";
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
  readonly error: string | null;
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
  return { error: load.error, accounts, balances };
};

/** Hesap durumu: what stands on each of the person's accounts, and until when. */
const BalanceCard = ({
  accounts,
}: {
  readonly accounts: readonly Account[];
}): ReactElement => (
  <ContentCard title="Hesap durumu">
    <div className="retail-chosen__actions">
      {accounts
        .filter(({ balance, currency }) => balance !== 0 || currency === "TRY")
        .map(({ balance, currency, dueDate }) => (
          <AccountState
            key={currency}
            balance={{ balance, currency, dueDate, today: today() }}
          />
        ))}
    </div>
  </ContentCard>
);

/** Ödeme tarihi: when an open debt is to be paid; blank leaves it without a day. */
const DueDialog = ({
  debt,
  onClose,
  onDone,
}: {
  readonly debt: Debt;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [dueOn, setDueOn] = useState(debt.dueOn ?? "");
  return (
    <ActionDialog
      testId="due-dialog"
      title={`Ödeme tarihi · ${debt.label}`}
      submitLabel="Kaydet"
      isDirty={dueOn !== (debt.dueOn ?? "")}
      fields={["dueOn"]}
      onClose={onClose}
      onSubmit={async () => {
        await call("party.account.due", {
          movement: debt.movement,
          dueOn: dueOn === "" ? null : dueOn,
        });
        toast.success("Ödeme tarihi kaydedildi.");
        onDone();
      }}
    >
      {(problem) => (
        <FormGridItem span={12}>
          <Field label="Ödeme tarihi" error={problem("dueOn")}>
            {(props) => (
              <DateField
                {...props}
                min={today()}
                value={dueOn}
                onChange={(event) => setDueOn(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

/** A supplier's account in their own words: what they billed us is theirs, never "Ödenen". */
const SUPPLIER_LABELS = {
  templates: {
    account: { debit: "Ödenen", credit: "Alacak", balance: "Kalan" },
  },
};

const startOfYear = (): StatementRange => ({
  from: `${today().slice(0, 4)}-01-01`,
  to: today(),
});

/** Hesap dökümü: the open debts, and every movement with its document, a currency at a time. */
const AccountTab = ({
  accounts,
  contact,
  isSupplier = false,
  onChanged,
}: {
  readonly contact: string;
  readonly accounts: readonly Account[];
  readonly isSupplier?: boolean;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call, excel, print } = useEngine();
  const { locale, reloadAll } = useAppKit();
  const navigation = useNavigation<Route>();
  const [chosen, setChosen] = useState<string | null>(null);
  const [range, setRange] = useState(startOfYear);
  const [due, setDue] = useState<Debt | null>(null);
  const [undone, setUndone] = useState<StatementLine | null>(null);
  // The account that has something on it is shown first.
  const currency =
    chosen ?? accounts.find(({ balance }) => balance !== 0)?.currency ?? "TRY";
  const account = accounts.find((each) => each.currency === currency);
  const statement = useLoad(
    () =>
      call<{ rows: readonly StatementLine[] } | null>(
        "party.account.statement",
        { contact, currency, ...range }
      ),
    // A payment or a movement changes the balances: the statement is read again with them.
    [contact, currency, range, JSON.stringify(accounts)]
  );
  const paper = {
    output: "account-statement",
    record: contact,
    params: { currency, ...range },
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
        return () => void print({ output: "receipt", record: documentId });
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
            columns={[
              {
                key: "date",
                label: "Tarih",
                render: ({ date }) => formatDate(date),
              },
              {
                key: "label",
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
                    ? "–"
                    : `${formatDate(dueOn)}${isOverdue ? " (geçti)" : ""}`,
              },
              {
                key: "open",
                label: "Kalan",
                isMoney: true,
                isAlwaysVisible: true,
                render: ({ open }) => moneyOf(open, currency),
              },
              {
                key: "change",
                srLabel: "Ödeme tarihini değiştir",
                align: "end",
                render: (row) => (
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    aria-label={`Ödeme tarihini değiştir: ${row.label}`}
                    onClick={() => setDue(row)}
                  >
                    Tarih
                  </WriteButton>
                ),
              },
            ]}
          />
        </TableCard>
      )}
      <AppKitProvider
        locale={locale}
        {...(isSupplier ? { labels: SUPPLIER_LABELS } : {})}
        {...(reloadAll === undefined ? {} : { reloadAll })}
      >
        <StatementTable
          currency={currency}
          rows={(statement.data?.rows ?? []).map((line) => {
            const onOpen = openerOf(line);
            return {
              id: line.id,
              date: line.date,
              debit: line.debit,
              credit: line.credit,
              balance: line.balance,
              document: {
                label: line.label,
                ...(onOpen === undefined ? {} : { onOpen }),
              },
            };
          })}
          range={range}
          onRangeChange={setRange}
          onPrint={() => void print(paper)}
          onExport={() => void excel(paper)}
          isLoading={statement.isLoading && statement.data === null}
          error={statement.error}
          onRetry={statement.reload}
          emptyText="Bu tarihler arasında hareket yok."
          footer={
            <Button
              type="button"
              size={UISize.SMALL}
              variant={UIVariant.GHOST}
              disabled={account === undefined}
              onClick={() =>
                void print({
                  output: "reconciliation",
                  record: contact,
                  params: { currency, ...range },
                })
              }
            >
              Mutabakat mektubu
            </Button>
          }
        />
      </AppKitProvider>
      {due === null ? null : (
        <DueDialog
          debt={due}
          onClose={() => setDue(null)}
          onDone={() => {
            setDue(null);
            onChanged();
          }}
        />
      )}
      {undone === null ? null : (
        <ReasonDialog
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
