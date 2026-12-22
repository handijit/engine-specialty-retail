import { useEngine } from "@handijitcom/app-kit/program-react";
import { today } from "@handijitcom/date";
import { paymentType } from "@handijitcom/engine-specialty-retail";
import {
  DateField,
  Field,
  FormGridItem,
  Input,
  MoneyInput,
  Select,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "./action-dialog";
import { moneyOf, quantity } from "./kit";
import { GoodsFields, NO_GOODS } from "./pay";
import { useProgram, useSector } from "./program-context";

type Person = { readonly id: string; readonly name: string };
/** What stands on an account, by its currency: above zero they owe, below zero the shop does. */
type Balances = Readonly<Partial<Record<string, number>>>;

const SCRAP = "scrap";
const digitsOf = (currency: string): number => (currency === "HAS-G" ? 3 : 2);
const suffixOf = (currency: string): string =>
  currency === "TRY" ? "TL" : currency === "HAS-G" ? "g has" : currency;
const currencyOf = (method: string): string =>
  method === SCRAP ? "HAS-G" : (paymentType(method)?.currency ?? "TRY");

/**
 * Tahsil et and Ödeme yap where accounts are kept in more than the lira: each way to pay closes
 * the account of its own currency, and scrap closes gold by its fine weight.
 */
const SettleAccountDialog = ({
  balances,
  direction,
  onClose,
  onDone,
  person,
}: {
  readonly person: Person;
  readonly balances: Balances;
  /** `in`: they pay the shop; `out`: the shop pays them. */
  readonly direction: "in" | "out";
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const { currencies } = useProgram();
  const { hasGold } = useSector();
  const isIn = direction === "in";
  const ways = [
    "cash",
    ...(isIn ? ["card"] : []),
    "transfer",
    ...["usd", "eur", "gold"].filter((id) =>
      (currencies as readonly string[]).includes(currencyOf(id))
    ),
    ...(hasGold && !isIn ? [SCRAP] : []),
  ];
  /** What is still open on the way's own account, offered as the amount. */
  const openOf = (method: string): number | null => {
    const balance = balances[currencyOf(method)] ?? 0;
    const open = isIn ? balance : -balance;
    return open > 0 ? open : null;
  };
  const first =
    ways.find((way) => way !== SCRAP && openOf(way) !== null) ?? "cash";
  const [method, setMethod] = useState(first);
  const [amount, setAmount] = useState(openOf(first));
  const [goods, setGoods] = useState(NO_GOODS);
  const [note, setNote] = useState("");
  const currency = currencyOf(method);
  const open = openOf(method);
  const isScrap = method === SCRAP;
  return (
    <ActionDialog
      testId="settle-account"
      title={`${isIn ? "Tahsil et" : "Ödeme yap"} · ${person.name}`}
      submitLabel={isIn ? "Tahsil et" : "Ödemeyi kaydet"}
      isDirty={amount !== openOf(first) || method !== first || note !== ""}
      fields={["amount"]}
      onClose={onClose}
      check={(): Readonly<Record<string, string>> =>
        isScrap
          ? goods.product === null || !goods.gross
            ? { goods: "Verilen hurdayı seçip tartın." }
            : {}
          : amount === null || amount <= 0
            ? { amount: "Tutarı yazın." }
            : {}
      }
      onSubmit={async () => {
        if (isScrap) {
          const { fine } = await call<{ fine: number }>("billing.pay.scrap", {
            contact: person.id,
            product: goods.product,
            gross: goods.gross,
            loss: goods.loss ?? 0,
          });
          toast.success(`${quantity(fine, "g")} has borçtan düşüldü.`);
        } else {
          const { id } = await call<{ id: string }>(
            isIn ? "billing.collect" : "billing.pay",
            {
              contact: person.id,
              amount,
              method,
              ...(isIn ? {} : { note }),
            }
          );
          toast.success(
            `${moneyOf(amount as number, currency)} ${isIn ? "tahsil edildi" : "ödendi"}.`,
            {
              action: {
                label: "Makbuzu yazdır",
                onClick: () => void print({ output: "receipt", record: id }),
              },
            }
          );
        }
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={6}>
            <Field label={isIn ? "Nasıl alındı" : "Nasıl ödendi"}>
              {({ id }) => (
                <Select<string>
                  id={id}
                  label={isIn ? "Nasıl alındı" : "Nasıl ödendi"}
                  value={method}
                  onChange={(next) => {
                    setMethod(next);
                    setAmount(openOf(next));
                  }}
                  options={ways.map((way) => ({
                    value: way,
                    label: paymentType(way)?.label ?? way,
                  }))}
                />
              )}
            </Field>
          </FormGridItem>
          {isScrap ? (
            <FormGridItem span={12}>
              <GoodsFields
                kind="scrap"
                goods={goods}
                onChange={setGoods}
                onValue={() => undefined}
              />
              {problem("goods") === undefined ? null : (
                <p className="retail-note" role="alert">
                  {problem("goods")}
                </p>
              )}
            </FormGridItem>
          ) : (
            <>
              <FormGridItem span={6}>
                <Field
                  label="Tutar"
                  isRequired
                  error={problem("amount")}
                  {...(open === null
                    ? {}
                    : { hint: `Borç ${moneyOf(open, currency)}` })}
                >
                  {(props) => (
                    <MoneyInput
                      {...props}
                      key={currency}
                      minorDigits={digitsOf(currency)}
                      currency={suffixOf(currency)}
                      value={amount}
                      onChange={setAmount}
                    />
                  )}
                </Field>
              </FormGridItem>
              {isIn ? null : (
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
              )}
            </>
          )}
        </>
      )}
    </ActionDialog>
  );
};

const KINDS = [
  { value: "gold_debt", label: "Has borç (veresiye alınan altın)" },
  { value: "labour", label: "İşçilik borcu" },
  { value: "wastage", label: "Fire" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

/** Has hareketi: gold or labour taken on account, or the workshop's agreed loss. */
const GoldMovementDialog = ({
  onClose,
  onDone,
  person,
}: {
  readonly person: Person;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [kind, setKind] = useState<Kind>("gold_debt");
  const [currency, setCurrency] = useState("HAS-G");
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState<string>(today());
  const [note, setNote] = useState("");
  return (
    <ActionDialog
      testId="gold-movement"
      title={`Has hareketi · ${person.name}`}
      submitLabel="Kaydet"
      isDirty={amount !== null || note !== ""}
      fields={["amount", "date"]}
      onClose={onClose}
      check={(): Readonly<Record<string, string>> =>
        amount === null || amount <= 0
          ? { amount: "Miktarı yazın." }
          : date === ""
            ? { date: "Tarihi seçin." }
            : {}
      }
      onSubmit={async () => {
        await call("party.movement.post", {
          contact: person.id,
          kind,
          currency,
          amount,
          date,
          note,
        });
        toast.success("Hareket hesaba işlendi.");
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field label="Hareket">
              {({ id }) => (
                <Select<Kind>
                  id={id}
                  label="Hareket"
                  value={kind}
                  onChange={(next) => {
                    setKind(next);
                    if (next !== "labour") setCurrency("HAS-G");
                  }}
                  options={[...KINDS]}
                />
              )}
            </Field>
          </FormGridItem>
          {kind === "labour" ? (
            <FormGridItem span={6}>
              <Field label="Birim">
                {({ id }) => (
                  <Select<string>
                    id={id}
                    label="Birim"
                    value={currency}
                    onChange={(next) => {
                      setCurrency(next);
                      setAmount(null);
                    }}
                    options={[
                      { value: "HAS-G", label: "Has altın" },
                      { value: "TRY", label: "Lira" },
                    ]}
                  />
                )}
              </Field>
            </FormGridItem>
          ) : null}
          <FormGridItem span={6}>
            <Field label="Miktar" isRequired error={problem("amount")}>
              {(props) => (
                <MoneyInput
                  {...props}
                  key={currency}
                  minorDigits={digitsOf(currency)}
                  currency={suffixOf(currency)}
                  value={amount}
                  onChange={setAmount}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Tarih" isRequired error={problem("date")}>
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

export type { Balances, Person };
export { GoldMovementDialog, SettleAccountDialog };
