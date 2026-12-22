import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import type { CartSummary } from "@handijitcom/domain-pos";
import {
  Alert,
  Button,
  Field,
  FormGridItem,
  formatDateTime,
  formatMoney,
  Modal,
  MoneyInput,
  ScaledInput,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { PriceField, QuantityField, useRun } from "../kit";
import { useLimit } from "../limit";
import type { Register, RegisterLine } from "./cart";

type Discount = {
  readonly rate: number | null;
  readonly amount: number | null;
};

/** İndirim: a share of the price, an amount, or both. */
const DiscountFields = ({
  discount,
  onChange,
}: {
  readonly discount: Discount;
  readonly onChange: (discount: Discount) => void;
}): ReactElement => (
  <>
    <FormGridItem span={6}>
      <Field label="İndirim (%)">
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
      <Field label="İndirim tutarı">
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
  { amount, rate }: Discount,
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

/** Satır: its quantity, its price and what is taken off it; for gold sold low, the VAT's base. */
const LineDialog = ({
  asksVatBase,
  line,
  onClose,
  register,
}: {
  readonly line: RegisterLine;
  /** Sold under the bullion's worth: the seller writes what the VAT is taken on. */
  readonly asksVatBase: boolean;
  readonly register: Register;
  readonly onClose: () => void;
}): ReactElement => {
  const limit = useLimit();
  const [quantity, setQuantity] = useState<number | null>(line.quantity);
  const [unitPrice, setUnitPrice] = useState<number | null>(line.unitPrice);
  const [discount, setDiscount] = useState<Discount>({
    rate: line.discountRate === 0 ? null : line.discountRate,
    amount: line.discountAmount === 0 ? null : line.discountAmount,
  });
  const [vatBase, setVatBase] = useState<number | null>(
    line.gold?.vatBase ?? null
  );
  const hasVatBase = asksVatBase || line.gold?.vatBase !== undefined;
  return (
    <ActionDialog
      title={line.name}
      submitLabel="Kaydet"
      testId="line-dialog"
      fields={["quantity", "unitPrice", "vatBase", "reason"]}
      onClose={onClose}
      check={() => ({
        ...((quantity ?? 0) > 0 ? {} : { quantity: "Miktarı yazın." }),
        ...(unitPrice === null ? { unitPrice: "Fiyatı yazın." } : {}),
        ...(hasVatBase && vatBase === null
          ? { vatBase: "KDV matrahını yazın." }
          : {}),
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
            ...(vatBase === null || !hasVatBase ? {} : { vatBase }),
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
          {hasVatBase && line.gold !== null ? (
            <>
              <FormGridItem span={12}>
                <Alert tone="warning" variant="inline">
                  {`Satış bedeli ${formatMoney(line.total)}, içindeki altının değeri ${formatMoney(line.gold.bullionTotal)}. KDV matrahını siz yazın; mali müşavirinize danışın.`}
                </Alert>
              </FormGridItem>
              <FormGridItem span={6}>
                <Field
                  label="KDV matrahı"
                  isRequired
                  hint="KDV hariç tutar"
                  error={problem("vatBase")}
                >
                  {(props) => (
                    <MoneyInput
                      {...props}
                      minorDigits={2}
                      currency="TL"
                      value={vatBase}
                      onChange={setVatBase}
                    />
                  )}
                </Field>
              </FormGridItem>
            </>
          ) : null}
          {limit.fields(problem("reason"))}
        </>
      )}
    </ActionDialog>
  );
};

/** Satışa indirim: off the whole sale. */
const DiscountDialog = ({
  onClose,
  register,
}: {
  readonly register: Register;
  readonly onClose: () => void;
}): ReactElement => {
  const limit = useLimit();
  const { discountAmount = 0, discountRate = 0 } = register.cart ?? {};
  const [discount, setDiscount] = useState<Discount>({
    rate: discountRate === 0 ? null : discountRate,
    amount: discountAmount === 0 ? null : discountAmount,
  });
  return (
    <ActionDialog
      title="Satışa indirim"
      submitLabel="Uygula"
      testId="discount-dialog"
      fields={["reason"]}
      onClose={onClose}
      check={limit.check}
      onSubmit={async () => {
        const isDone = await limit.guard(() =>
          register.change("pos.cart.discount", ({ id, version }) => ({
            cart: id,
            version,
            discount: discountOf(discount, limit.reason),
          }))
        );
        if (isDone) onClose();
      }}
    >
      {(problem) => (
        <>
          <DiscountFields discount={discount} onChange={setDiscount} />
          {limit.fields(problem("reason"))}
        </>
      )}
    </ActionDialog>
  );
};

/** Bekleyen satışlar: gone back to, or given up. */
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
  const { isBusy, run } = useRun();
  const held = useLoad(() => call<readonly CartSummary[]>("pos.cart.held"), []);
  const rows = held.data ?? [];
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
                    void register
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
                  isLoading={isBusy}
                  onClick={() =>
                    void run(
                      "pos.cart.cancel",
                      { cart: cart.id, version: cart.version },
                      { done: "Bekleyen satıştan vazgeçildi." }
                    ).then(() => {
                      held.reload();
                      onChanged();
                    })
                  }
                >
                  Vazgeç
                </WriteButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
};

export { DiscountDialog, HeldDialog, isFixed, LineDialog };
