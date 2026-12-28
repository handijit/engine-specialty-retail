import {
  discountText,
  parseDiscount,
  saleDiscount,
} from "@handijitcom/engine-specialty-retail";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import type { CartSummary } from "@handijitcom/domain-pos";
import {
  Alert,
  Button,
  ConfirmDialog,
  Field,
  FormGridItem,
  formatDateTime,
  formatMoney,
  Input,
  Modal,
  MoneyInput,
  ScaledInput,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { Fragment, useState } from "react";

import { ActionDialog } from "../action-dialog";
import { PriceField, QuantityField, useRun } from "../kit";
import { useLimit } from "../limit";
import type { Register, RegisterLine } from "./cart";

type LineDiscount = {
  readonly rate: number | null;
  readonly amount: number | null;
};

/** A line's own discount: a share of the price, an amount, or both. */
const DiscountFields = ({
  discount,
  onChange,
}: {
  readonly discount: LineDiscount;
  readonly onChange: (discount: LineDiscount) => void;
}): ReactElement => (
  <>
    <FormGridItem span={6}>
      <Field label="İskonto (%)">
        {(props) => (
          <ScaledInput
            {...props}
            scaleDigits={2}
            minFractionDigits={0}
            min={0}
            max={10_000}
            value={discount.rate}
            onChange={(rate) => onChange({ ...discount, rate })}
          />
        )}
      </Field>
    </FormGridItem>
    <FormGridItem span={6}>
      <Field label="İskonto tutarı">
        {(props) => (
          <MoneyInput
            {...props}
            minorDigits={2}
            currency="TL"
            value={discount.amount}
            onChange={(amount) => onChange({ ...discount, amount })}
          />
        )}
      </Field>
    </FormGridItem>
  </>
);

const discountOf = (
  { amount, rate }: LineDiscount,
  reason: string
): object | null =>
  (rate ?? 0) === 0 && (amount ?? 0) === 0
    ? null
    : {
        rate: rate ?? 0,
        amount: amount ?? 0,
        reason: reason === "" ? null : reason,
      };

const isFixed = (line: RegisterLine): boolean =>
  line.unitRef !== null || line.fixedAmount !== null;

/** Satır: its quantity, its price and what is taken off it. */
const LineDialog = ({
  line,
  onClose,
  register,
}: {
  readonly line: RegisterLine;
  readonly register: Register;
  readonly onClose: () => void;
}): ReactElement => {
  const [quantity, setQuantity] = useState<number | null>(line.quantity);
  const [unitPrice, setUnitPrice] = useState<number | null>(line.unitPrice);
  const [discount, setDiscount] = useState<LineDiscount>({
    rate: line.discountRate === 0 ? null : line.discountRate,
    amount: line.discountAmount === 0 ? null : line.discountAmount,
  });
  const limit = useLimit([quantity, unitPrice, discount]);
  return (
    <ActionDialog
      title={line.name}
      submitLabel="Kaydet"
      testId="line-dialog"
      fields={["quantity", "unitPrice", "reason"]}
      onClose={onClose}
      check={() => ({
        ...((quantity ?? 0) > 0 ? {} : { quantity: "Miktarı yazın." }),
        ...(unitPrice === null ? { unitPrice: "Fiyatı yazın." } : {}),
        ...limit.check(),
      })}
      onSubmit={async () => {
        const isDone = await limit.guard(() =>
          register.change("pos.cart.updateLine", () => ({
            line: line.id,
            version: line.version,
            ...(quantity === line.quantity ? {} : { quantity }),
            ...(unitPrice === line.unitPrice ? {} : { unitPrice }),
            discount: discountOf(discount, limit.reason),
            reason: limit.reason === "" ? null : limit.reason,
          }))
        );
        if (isDone) onClose();
      }}
    >
      {(problem) => (
        <>
          {isFixed(line) ? null : (
            <FormGridItem span={6}>
              <QuantityField
                isRequired
                unit={line.unit}
                value={quantity}
                onChange={setQuantity}
                error={problem("quantity")}
              />
            </FormGridItem>
          )}
          <FormGridItem span={6}>
            <PriceField
              label="Birim fiyat"
              isRequired
              value={unitPrice}
              onChange={setUnitPrice}
              error={problem("unitPrice")}
            />
          </FormGridItem>
          <DiscountFields discount={discount} onChange={setDiscount} />
          {limit.fields(problem("reason"))}
        </>
      )}
    </ActionDialog>
  );
};

/** What the seller writes of the VAT, a line of gold sold under its bullion's worth each. */
const VatBaseFields = ({
  bases,
  lines,
  onChange,
  problem,
}: {
  readonly lines: readonly RegisterLine[];
  readonly bases: Readonly<Record<string, number | null>>;
  readonly onChange: (line: string, base: number | null) => void;
  readonly problem: (field: string) => string | undefined;
}): ReactElement => (
  <>
    {lines.map((line) => (
      <Fragment key={line.id}>
        <FormGridItem span={12}>
          <Alert tone="warning" variant="inline">
            {`${line.name} ${formatMoney(line.total)} karşılığında satılıyor, içindeki altın ise ${formatMoney(line.gold?.bullionTotal ?? 0)}. Fiyat yanlışsa Vazgeç deyip Fiyatlar'daki has altın fiyatına bakın. Fiyat doğruysa KDV'nin hangi tutardan hesaplanacağını yazın; mali müşavirinize danışın.`}
          </Alert>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label={
              lines.length === 1 ? "KDV matrahı" : `KDV matrahı: ${line.name}`
            }
            isRequired
            hint="KDV hariç tutar"
            error={problem(`vatBase.${line.id}`)}
          >
            {(props) => (
              <MoneyInput
                {...props}
                minorDigits={2}
                currency="TL"
                value={bases[line.id] ?? null}
                onChange={(base) => onChange(line.id, base)}
              />
            )}
          </Field>
        </FormGridItem>
      </Fragment>
    ))}
  </>
);

/** İskonto: off the whole sale, an amount or a share; blank takes it back. */
const DiscountDialog = ({
  onClose,
  register,
}: {
  readonly register: Register;
  readonly onClose: () => void;
}): ReactElement => {
  const { cart } = register;
  const [text, setText] = useState(() => {
    if (cart === null) return "";
    const given = saleDiscount(cart);
    // Gold keeps it on its lines, each one's VAT base being its own.
    const { lineDiscount } = cart.totals;
    const isOnLines =
      given === null && lineDiscount > 0 && cart.lines.some(({ gold }) => gold);
    return discountText(isOnLines ? { amount: lineDiscount } : given);
  });
  const limit = useLimit(text);
  const read = parseDiscount(text);
  return (
    <ActionDialog
      title="İskonto"
      submitLabel="İskontoyu uygula"
      testId="discount-dialog"
      fields={["discount", "reason"]}
      onClose={onClose}
      check={() => ({
        ...("error" in read ? { discount: read.error } : {}),
        ...limit.check(),
      })}
      onSubmit={async () => {
        const isDone = await limit.guard(() =>
          register.change("pos.cart.discount", ({ id, version }) => ({
            cart: id,
            version,
            discount: discountOf(
              {
                rate: null,
                amount: null,
                ...("value" in read ? read.value : null),
              },
              limit.reason
            ),
          }))
        );
        if (isDone) onClose();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field
              label="İskonto"
              hint="Tutar (250) ya da yüzde (%10) yazın. Satışın tamamından düşülür; boş bırakılırsa kalkar."
              error={problem("discount")}
            >
              {(props) => (
                <Input
                  {...props}
                  autoComplete="off"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
          {limit.fields(problem("reason"))}
        </>
      )}
    </ActionDialog>
  );
};

/** Bekleyen satışlar: gone back to, or deleted once it is asked. */
const HeldDialog = ({
  onClose,
  onChanged,
  register,
}: {
  readonly register: Register;
  readonly onChanged: () => void;
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const { run } = useRun();
  const held = useLoad(() => call<readonly CartSummary[]>("pos.cart.held"), []);
  const [dropped, setDropped] = useState<CartSummary | null>(null);
  const rows = held.data ?? [];
  if (dropped !== null)
    return (
      <ConfirmDialog
        isOpen
        variant="destructive"
        title="Bekleyen satış silinsin mi?"
        description={`${dropped.customerName === "" ? "Müşterisiz satış" : dropped.customerName}, ${String(dropped.lineCount)} satır, ${formatMoney(dropped.total)}. Silinen satış geri gelmez.`}
        confirmLabel="Satışı sil"
        onClose={() => setDropped(null)}
        onConfirm={async () => {
          await run(
            "pos.cart.cancel",
            { cart: dropped.id, version: dropped.version },
            { done: "Bekleyen satış silindi." }
          );
          setDropped(null);
          held.reload();
          onChanged();
        }}
      />
    );
  return (
    <Modal
      size="standard"
      isOpen
      title="Bekleyen satışlar"
      onClose={onClose}
      footer={
        <Button type="button" variant={UIVariant.SECONDARY} onClick={onClose}>
          Kapat
        </Button>
      }
    >
      {held.error !== null ? (
        <Alert tone="danger">{held.error}</Alert>
      ) : rows.length === 0 && held.data !== null ? (
        <p>Bekleyen satış yok.</p>
      ) : (
        <ul className="retail-held">
          {rows.map((cart) => (
            <li key={cart.id} className="retail-held__row">
              <div>
                <strong>
                  {cart.customerName === "" ? "Müşterisiz" : cart.customerName}
                </strong>
                <span className="retail-note">
                  {`${formatDateTime(cart.heldAt ?? cart.updatedAt)} · ${String(cart.lineCount)} satır · ${formatMoney(cart.total)}`}
                </span>
              </div>
              <div className="retail-chosen__actions">
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  onClick={() => {
                    return register
                      .act("pos.cart.resume", () => ({
                        cart: cart.id,
                        version: cart.version,
                      }))
                      .then(onChanged)
                      .then(onClose);
                  }}
                >
                  Devam et
                </WriteButton>
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  onClick={() => setDropped(cart)}
                >
                  Sil
                </WriteButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
};

export { DiscountDialog, HeldDialog, isFixed, LineDialog, VatBaseFields };
