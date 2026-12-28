import { uniqueKey } from "@handijitcom/data";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  SalesRegister,
  useNavigation,
  useReadOnly,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  Alert,
  Button,
  Field,
  FormGridItem,
  formatMoney,
  Input,
  Text,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";
import { useRef, useState } from "react";

import { ActionDialog } from "../action-dialog";
import { useDrawer } from "../devices";
import { ONE, quantity, QuantityField } from "../kit";
import type { Frame } from "../kit";
import { PayDialog } from "../pay";
import { PersonField, StaffField, useKinds } from "../people";
import { useProgram } from "../program-context";
import type { Exchange, Route } from "../routes";
import { useRegisterScan } from "../scan";
import { everyRow } from "../use-rows";
import { useRegister } from "./cart";
import { useCustomerScreen } from "./customer-screen";
import { FoundDialog, offered } from "./found-dialog";
import type { Found } from "./found-dialog";
import type { Register, RegisterCart, RegisterLine } from "./cart";
import {
  DiscountDialog,
  HeldDialog,
  isFixed,
  LineDialog,
  VatBaseFields,
} from "./sale-dialogs";
import { UsageDialog } from "./usage-dialog";

type SaleTotal = ComponentProps<typeof SalesRegister>["totals"][number];
type Kurus = SaleTotal["amount"];
type Done = {
  readonly id: string;
  readonly number: string;
  readonly change: number;
  /** What was paid with, in all, and what was left on whose account. */
  readonly paid: number;
  readonly debt: { readonly amount: number; readonly name: string } | null;
  /** The sale's medicines, whose usage may be printed. */
  readonly medicines: readonly { readonly id: string; readonly name: string }[];
};
type QuickKey = {
  readonly id: string;
  readonly page: number;
  readonly label: string | null;
  readonly product: string;
  readonly product_name: string;
  readonly unit: string;
  /** 0 for goods sold by the piece; the others are weighed or measured. */
  readonly decimals: number;
};

const detailOf = (line: RegisterLine): string | undefined => {
  const off = line.lineDiscount + line.offerDiscount + line.cartDiscount;
  const parts = [
    line.detail,
    off === 0 ? null : `İndirim ${formatMoney(off)}`,
  ].filter((part) => part !== null);
  return parts.length === 0 ? undefined : parts.join(" · ");
};

/** The sale just finished, in the place of the totals until the next one begins. */
const doneTotals = ({ change, debt, paid }: Done): SaleTotal[] => [
  { label: "Alınan", amount: paid as Kurus },
  ...(debt === null
    ? []
    : [{ label: `Borç yazıldı: ${debt.name}`, amount: debt.amount as Kurus }]),
  { label: "Para üstü", amount: change as Kurus, isGrand: true },
];

const totalsOf = ({ offers, totals }: RegisterCart): SaleTotal[] => {
  const offered = offers.reduce((sum, { amount }) => sum + amount, 0);
  const byHand = totals.discount - offered;
  return [
    ...(totals.discount === 0
      ? []
      : [{ label: "Ara toplam", amount: totals.gross }]),
    ...offers.map(({ amount, label }) => ({
      label,
      amount: -amount as Kurus,
    })),
    ...(byHand === 0 ? [] : [{ label: "İndirim", amount: -byHand as Kurus }]),
    { label: "KDV", amount: totals.vat },
    { label: "Toplam", amount: totals.total, isGrand: true },
  ];
};

/** What the sale that was just finished still offers: its slip, its labels, its page. */
const DoneAlert = ({
  done,
  onUsage,
}: {
  readonly done: Done;
  readonly onUsage: () => void;
}): ReactElement => {
  const { print } = useEngine();
  const navigation = useNavigation<Route>();
  return (
    <Alert
      tone="success"
      title={`Satış ${done.number} tamamlandı`}
      testId="sale-done"
      action={
        <div className="retail-chosen__actions">
          <WriteButton
            isWrite={false}
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.SECONDARY}
            onClick={() => print({ output: "sale-slip", record: done.id })}
          >
            Fişi yazdır
          </WriteButton>
          {done.medicines.length === 0 ? null : (
            <WriteButton
              type="button"
              size={UISize.SMALL}
              variant={UIVariant.SECONDARY}
              onClick={onUsage}
            >
              Kullanım etiketi
            </WriteButton>
          )}
          <Button
            type="button"
            size={UISize.SMALL}
            variant={UIVariant.GHOST}
            onClick={() => navigation.navigate({ view: "sale", id: done.id })}
          >
            Satışı aç
          </Button>
        </div>
      }
    >
      {[
        done.debt === null
          ? null
          : `${formatMoney(done.debt.amount)} borç yazıldı: ${done.debt.name}.`,
        done.change > 0
          ? `Para üstü ${formatMoney(done.change)}`
          : done.debt === null
            ? "Para üstü yok."
            : null,
      ]
        .filter((part) => part !== null)
        .join(" ")}
    </Alert>
  );
};

/** Hızlı tuşlar: the goods with no barcode, one press each. */
const QuickKeys = ({
  onPick,
}: {
  readonly onPick: (key: QuickKey) => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const [page, setPage] = useState<number | null>(null);
  const load = useLoad(
    () => everyRow<QuickKey>(call, "catalog.quick-key", {}),
    []
  );
  const keys = load.data ?? [];
  const pages = [...new Set(keys.map((key) => key.page))];
  const current = page ?? pages[0];
  if (keys.length === 0) return null;
  return (
    <ContentCard
      title="Hızlı tuşlar"
      testId="quick-keys"
      actions={
        pages.length < 2
          ? undefined
          : pages.map((each) => (
              <Button
                key={each}
                type="button"
                size={UISize.SMALL}
                variant={
                  each === current ? UIVariant.SECONDARY : UIVariant.GHOST
                }
                aria-pressed={each === current}
                onClick={() => setPage(each)}
              >
                {`${String(each)}. sayfa`}
              </Button>
            ))
      }
    >
      <div className="retail-keys">
        {keys
          .filter((key) => key.page === current)
          .map((key) => (
            <WriteButton
              key={key.id}
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() => onPick(key)}
            >
              {key.label ?? key.product_name}
            </WriteButton>
          ))}
      </div>
    </ContentCard>
  );
};

/** What a quick key of weighed goods asks: how much. */
const WeighedDialog = ({
  goods,
  onClose,
  register,
}: {
  readonly goods: QuickKey;
  readonly register: Register;
  readonly onClose: () => void;
}): ReactElement => {
  const [amount, setAmount] = useState<number | null>(null);
  return (
    <ActionDialog
      title={goods.label ?? goods.product_name}
      submitLabel="Satışa ekle"
      testId="weighed-dialog"
      isDirty={amount !== null}
      fields={["quantity"]}
      onClose={onClose}
      check={(): Readonly<Record<string, string>> =>
        (amount ?? 0) > 0 ? {} : { quantity: "Miktarı yazın." }
      }
      onSubmit={async () => {
        await register.change("pos.cart.add", ({ id }) => ({
          cart: id,
          product: goods.product,
          quantity: amount,
        }));
        onClose();
      }}
    >
      {(problem) => (
        <FormGridItem span={12}>
          <QuantityField
            isRequired
            unit={goods.unit}
            value={amount}
            onChange={setAmount}
            error={problem("quantity")}
          />
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

/** The note of the sale, kept when the box is left. */
const NoteField = ({
  isRequired,
  register,
}: {
  readonly register: Register;
  readonly isRequired: boolean;
}): ReactElement => {
  const kept = register.cart?.note ?? "";
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Field label="Not" isRequired={isRequired}>
      {(props) => (
        <Input
          {...props}
          autoFocus={!isRequired}
          maxLength={500}
          value={typed ?? kept}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={() => {
            if (typed === null || typed === kept) return;
            void register
              .act("pos.cart.head", ({ id, version }) => ({
                cart: id,
                version,
                note: typed,
              }))
              .then(() => setTyped(null));
          }}
        />
      )}
    </Field>
  );
};

/** The keys of the ways to pay the shop uses most; the others are chosen in the dialog. */
const PAY_KEYS = [
  { id: "cash", shortcut: "F8" },
  { id: "card", shortcut: "F9" },
  { id: "account", shortcut: "F10" },
] as const;

/** What a return is worth, and how much of it goes to the new sale. */
type Returned = {
  readonly total: number;
  readonly exchange: number;
  readonly due: number;
};

type DialogId = "discount" | "held" | "usage";

/** The register itself: scan, change, pay. The sale is kept as it is made, also over a power cut. */
const OpenRegister = ({
  exchange,
  frame,
}: {
  readonly exchange: Exchange | undefined;
  readonly frame: Frame;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const { call, term } = useEngine();
  const program = useProgram();
  const { customers } = useKinds();
  const register = useRegister();
  const openDrawer = useDrawer();
  const [dialog, setDialog] = useState<DialogId | null>(null);
  const [lineId, setLineId] = useState<string | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [weighed, setWeighed] = useState<QuickKey | null>(null);
  const [notedCart, setNotedCart] = useState<string | null>(null);
  const held = useLoad(
    () =>
      call<readonly unknown[]>("pos.cart.held").then(({ length }) => length),
    []
  );
  const { act, cart, change } = register;
  useCustomerScreen(cart, done?.change ?? null);
  // What is given back pays the new sale first: the worth is asked again as the sale grows.
  const towards = cart?.total ?? 0;
  const back = useLoad(
    () =>
      exchange === undefined
        ? Promise.resolve(null)
        : call<Returned>("pos.return.preview", { ...exchange, towards }),
    [exchange, towards]
  );
  const isUnread =
    exchange !== undefined && (back.isLoading || back.data === null);
  const toPay = towards - (back.data?.exchange ?? 0);
  const endExchange = (): void => navigation.replace({ view: "till" });
  const { forget, miss, onScan } = useRegisterScan(async (text, isTyped) => {
    setDone(null);
    const next = await change("pos.cart.scan", ({ id }) => ({
      cart: id,
      text,
    }));
    if (next !== null || !isTyped) return next !== null;
    const found = await call<Found>("pos.goods.find", { text });
    // The whole name of one product is that product, whatever else it finds.
    const named = found.rows.filter(
      ({ name, piece }) => piece === null && uniqueKey(name) === uniqueKey(text)
    );
    const [only] = named.length === 1 ? named : found.rows;
    if (only === undefined) return false;
    if (found.rows.length === 1 || named.length === 1)
      await change("pos.cart.add", ({ id }) => ({
        cart: id,
        ...offered(found, only),
      }));
    else setFound(found);
    return true;
  });
  const line = cart?.lines.find(({ id }) => id === lineId);
  // Quick presses are made on the line the press before left, not on the one still drawn.
  const changeLine = (
    channel: string,
    id: string,
    values: (line: RegisterLine) => object
  ): void =>
    void act(channel, ({ lines }) => {
      const now = lines.find((each) => each.id === id);
      return now === undefined
        ? null
        : { line: id, version: now.version, ...values(now) };
    });
  const head = (values: object): void =>
    void act("pos.cart.head", ({ id, version }) => ({
      cart: id,
      version,
      ...values,
    }));
  const types = PAY_KEYS.filter(({ id }) => program.payments.includes(id));
  const labels: Readonly<Record<string, string>> = {
    cash: "Nakit",
    card: "Kart",
    account: "Veresiye",
  };
  // Gold sold under its bullion's worth asks for its VAT base with the payment.
  const [vatBases, setVatBases] = useState<
    Readonly<Record<string, number | null>>
  >({});
  const lowGold = (cart?.lines ?? []).filter(({ id }) =>
    cart?.vatBaseLines.includes(id)
  );
  const whom = useRef<HTMLDivElement>(null);
  const [isWhomAsked, setWhomAsked] = useState(false);
  const isWhomMissing =
    cart !== null &&
    cart.requiredFields.includes("customer") &&
    cart.customer === null;
  const pay = (wanted: string): void => {
    // Who buys is asked where it is picked, not in the payment that would be refused.
    setWhomAsked(isWhomMissing);
    if (isWhomMissing) {
      whom.current?.querySelector<HTMLElement>("input, button")?.focus();
      return;
    }
    setVatBases({});
    forget();
    setMethod(wanted);
  };
  const account = cart?.account;
  // The note takes its place only when it is wanted: the last button stays on a small screen.
  const isNoteAsked = cart?.requiredFields.includes("note") ?? false;
  const hasNote =
    isNoteAsked ||
    (cart !== null && (notedCart === cart.id || Boolean(cart.note)));
  const panel = (
    <div className="retail-register">
      {done === null ? null : (
        <DoneAlert done={done} onUsage={() => setDialog("usage")} />
      )}
      {miss === null ? null : <Alert tone="danger">{miss}</Alert>}
      {back.data === null ? (
        back.error === null ? null : (
          <Alert
            tone="danger"
            action={
              <>
                <Button
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.SECONDARY}
                  onClick={back.reload}
                >
                  Yeniden dene
                </Button>
                <Button
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  onClick={endExchange}
                >
                  Vazgeç
                </Button>
              </>
            }
          >
            {back.error}
          </Alert>
        )
      ) : (
        <Alert
          tone="info"
          title={`Değişim: ${formatMoney(back.data.total)} iade`}
          testId="exchange"
          action={
            <Button
              type="button"
              size={UISize.SMALL}
              variant={UIVariant.GHOST}
              onClick={endExchange}
            >
              Vazgeç
            </Button>
          }
        >
          {isUnread
            ? "Tutar hesaplanıyor."
            : back.data.due > 0
              ? `Yeni ürünleri okutun. Şimdilik ${formatMoney(back.data.due)} geri verilir.`
              : toPay > 0
                ? `${formatMoney(toPay)} daha ödenir.`
                : "İade, yeni satışı tam karşılıyor."}
        </Alert>
      )}
      {(cart?.notices ?? []).map((notice) => (
        <Alert key={notice} tone="warning">
          {notice}
        </Alert>
      ))}
      <SalesRegister
        testId="register"
        isLoading={register.isLoading}
        error={register.error}
        onRetry={register.reload}
        lines={(cart?.lines ?? []).map((each) => {
          const detail = detailOf(each);
          return {
            id: each.id,
            name: each.name,
            ...(detail === undefined ? {} : { detail }),
            quantity: each.quantity,
            isQuantityFixed: isFixed(each),
            unitDecimals: each.unitDecimals,
            unit: each.unit,
            unitPrice: each.unitPrice,
            total: each.total,
          };
        })}
        totals={
          cart === null
            ? []
            : done !== null && cart.lines.length === 0
              ? doneTotals(done)
              : totalsOf(cart)
        }
        onScan={onScan}
        onQuantityChange={(id, next) => {
          const drawn = cart?.lines.find((each) => each.id === id);
          const step = next - (drawn as RegisterLine).quantity;
          changeLine("pos.cart.updateLine", id, ({ quantity: now }) => ({
            quantity: now + step > 0 ? now + step : now,
          }));
        }}
        onRemove={(id) => changeLine("pos.cart.cancelLine", id, () => ({}))}
        onLineOpen={setLineId}
        onClear={() => {
          const { id, version } = cart as RegisterCart;
          void call("pos.cart.cancel", { cart: id, version }).finally(
            register.next
          );
        }}
        payments={types.map(({ id, shortcut }) => ({
          id,
          shortcut,
          label: labels[id] as string,
          // What is to be paid is known once what is given back is.
          isDisabled: isUnread,
          onPay: () => pay(id),
        }))}
        customer={
          <>
            <div ref={whom}>
              <PersonField
                label={term("customer")}
                kinds={customers}
                placeholder="Seçilmedi"
                isRequired={cart?.requiredFields.includes("customer") ?? false}
                error={
                  isWhomAsked && isWhomMissing
                    ? "Bu ürün için kime satıldığını seçin."
                    : undefined
                }
                value={cart?.customer?.id ?? null}
                onChange={(customer) => head({ customer })}
              />
            </div>
            {account === null ||
            account === undefined ||
            account.balance <= 0 ? null : (
              <Text>
                {account.overdue > 0
                  ? `Borcu ${formatMoney(account.balance)}, ${formatMoney(account.overdue)} vadesi geçmiş`
                  : `Borcu ${formatMoney(account.balance)}`}
              </Text>
            )}
            <StaffField
              value={cart?.staffId ?? null}
              onChange={(staff) => head({ staff })}
            />
            {hasNote ? (
              <NoteField register={register} isRequired={isNoteAsked} />
            ) : null}
          </>
        }
        actions={
          <div className="retail-chosen__actions">
            <WriteButton
              type="button"
              size={UISize.SMALL}
              variant={UIVariant.SECONDARY}
              disabled={(cart?.lines.length ?? 0) === 0}
              onClick={() => setDialog("discount")}
            >
              Satışa indirim
            </WriteButton>
            <WriteButton
              type="button"
              size={UISize.SMALL}
              variant={UIVariant.SECONDARY}
              disabled={(cart?.lines.length ?? 0) === 0}
              onClick={() =>
                act("pos.cart.hold", ({ id, version }) => ({
                  cart: id,
                  version,
                })).then(held.reload)
              }
            >
              Beklet
            </WriteButton>
            {hasNote ? null : (
              <WriteButton
                type="button"
                size={UISize.SMALL}
                variant={UIVariant.SECONDARY}
                disabled={cart === null}
                onClick={() => setNotedCart(cart?.id ?? null)}
              >
                Not ekle
              </WriteButton>
            )}
          </div>
        }
      />
      {program.isLoose ? (
        <QuickKeys
          onPick={(key) => {
            setDone(null);
            forget();
            if (key.decimals > 0) setWeighed(key);
            else
              void act("pos.cart.add", ({ id }) => ({
                cart: id,
                product: key.product,
                quantity: ONE,
              }));
          }}
        />
      ) : null}
      {line === undefined ? null : (
        <LineDialog
          key={line.id}
          line={line}
          register={register}
          onClose={() => setLineId(null)}
        />
      )}
      {weighed === null ? null : (
        <WeighedDialog
          goods={weighed}
          register={register}
          onClose={() => setWeighed(null)}
        />
      )}
      {found === null ? null : (
        <FoundDialog
          found={found}
          register={register}
          onClose={() => setFound(null)}
        />
      )}
      {dialog === "discount" ? (
        <DiscountDialog register={register} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === "held" ? (
        <HeldDialog
          register={register}
          onChanged={held.reload}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "usage" && done !== null ? (
        <UsageDialog
          lines={done.medicines.map((each) => ({
            ...each,
            type: "pos.cart_line" as const,
          }))}
          onSave={({ id }, usage) =>
            call("pos.lineUsage.save", { line: id, usage })
          }
          onClose={() => setDialog(null)}
        />
      ) : null}
      {method === null || cart === null ? null : (
        <PayDialog
          title={`${formatMoney(toPay)} ödeme`}
          total={toPay}
          method={method}
          contact={cart.customer?.id ?? null}
          person={term("customer").toLocaleLowerCase("tr-TR")}
          whose={
            <PersonField
              label="Kime borç yazılsın?"
              kinds={customers}
              placeholder="Seçin"
              isRequired
              value={cart.customer?.id ?? null}
              onChange={(customer) => head({ customer })}
            />
          }
          isDirty={Object.values(vatBases).some((base) => base !== null)}
          check={() =>
            Object.fromEntries(
              lowGold
                .filter(({ id }) => (vatBases[id] ?? null) === null)
                .map(({ id }) => [`vatBase.${id}`, "KDV matrahını yazın."])
            )
          }
          onClose={() => setMethod(null)}
          onPay={async ({ identity, payments, requestId }) => {
            const { id, version } = cart;
            const sold = await call<Omit<Done, "debt" | "medicines" | "paid">>(
              "pos.cart.complete",
              {
                cart: id,
                version,
                requestId,
                payments,
                identity,
                exchange: exchange ?? null,
                vatBases: lowGold.map(({ id: line }) => ({
                  line,
                  base: vatBases[line],
                })),
              }
            );
            setMethod(null);
            const debt = payments
              .filter((paid) => paid.method === "account")
              .reduce((sum, { amount }) => sum + amount, 0);
            setDone({
              ...sold,
              paid: toPay - debt + sold.change,
              debt:
                debt === 0 ? null : { amount: debt, name: cart.customerName },
              medicines: cart.lines
                .filter(({ isMedicine }) => isMedicine)
                .map((each) => ({
                  id: each.id,
                  name: `${each.name}, ${quantity(each.quantity, each.unit)}`,
                })),
            });
            register.next();
            if (exchange !== undefined) endExchange();
            if (payments.some((paid) => paid.method === "cash"))
              // eslint-disable-next-line handijit/no-dropped-press -- the payment is written: the drawer opens beside it
              void openDrawer();
          }}
        >
          {(problem) => (
            <VatBaseFields
              lines={lowGold}
              bases={vatBases}
              problem={problem}
              onChange={(line, base) =>
                setVatBases((all) => ({ ...all, [line]: base }))
              }
            />
          )}
        </PayDialog>
      )}
    </div>
  );
  return (
    <ListPage
      {...frame}
      actions={
        <>
          {(held.data ?? 0) === 0 ? null : (
            <Button
              type="button"
              size={UISize.MEDIUM}
              variant={UIVariant.SECONDARY}
              onClick={() => setDialog("held")}
            >
              {`Bekleyenler (${String(held.data)})`}
            </Button>
          )}
          <DayEndButton />
        </>
      }
      panel={panel}
    />
  );
};

/** The way to the day's end; greyed with its reason while the program is read-only. */
const DayEndButton = (): ReactElement => {
  const navigation = useNavigation<Route>();
  return (
    <WriteButton
      type="button"
      size={UISize.MEDIUM}
      variant={UIVariant.SECONDARY}
      onClick={() => navigation.navigate({ view: "day-end" })}
    >
      Gün sonu
    </WriteButton>
  );
};

/** Satış. Reading the register opens a sale, so a read-only program shows only why it is shut. */
const RegisterPage = ({
  exchange,
  frame,
}: {
  readonly exchange: Exchange | undefined;
  readonly frame: Frame;
}): ReactElement =>
  useReadOnly() === null ? (
    <OpenRegister exchange={exchange} frame={frame} />
  ) : (
    <ListPage
      {...frame}
      actions={<DayEndButton />}
      panel={
        <Alert tone="warning">
          Program salt okunur; yeni satış yapılamaz. Yapılan satışlar Satışlar
          sekmesindedir.
        </Alert>
      }
    />
  );

export { RegisterPage };
