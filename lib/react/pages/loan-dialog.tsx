import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { ITEM_DEBT_KINDS } from "@handijitcom/engine-specialty-retail";
import { Field, FormGridItem, Input, Select } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ActionDialog } from "../action-dialog";
import { ONE, ProductPicker, QuantityField } from "../kit";
import { PersonField, useKinds } from "../people";

/** Yeni emanet ya da borç: a box followed by its data matrix is read, the rest is counted. */
const LoanDialog = ({
  onClose,
  onDone,
}: {
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const { customers } = useKinds();
  const [contact, setContact] = useState<string | null>(null);
  const [kind, setKind] = useState<string>("held_for_customer");
  const [product, setProduct] = useState<string | null>(null);
  const [count, setCount] = useState<number | null>(ONE);
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const card = useLoad(
    () =>
      product === null
        ? Promise.resolve(null)
        : call<{ unit: string; tracking: string }>(
            "catalog.product:get",
            product
          ),
    [product]
  );
  const isBox =
    kind === "short_given" &&
    product !== null &&
    ["box", "serial"].includes(card.data?.tracking ?? "");
  return (
    <ActionDialog
      testId="loan-dialog"
      title="Yeni emanet ya da borç"
      submitLabel="Kaydet"
      isDirty={contact !== null || product !== null || note !== ""}
      reads={[card]}
      fields={["contact", "product", "quantity", "code"]}
      asked={[contact, kind, product, count, code]}
      check={() => ({
        ...(contact === null ? { contact: `${term("customer")} seçin.` } : {}),
        ...(product === null ? { product: "Ürünü seçin." } : {}),
        ...(!isBox && (count ?? 0) <= 0 ? { quantity: "Miktarı yazın." } : {}),
        ...(isBox && code.trim() === ""
          ? { code: "Kutunun karekodunu okutun." }
          : {}),
      })}
      onClose={onClose}
      onSubmit={async (accept) => {
        await call("stock.item-debt.open", {
          contact,
          product,
          quantity: isBox ? ONE : count,
          kind,
          note,
          code: isBox ? code : "",
          accept,
        });
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={6}>
            <PersonField
              label={term("customer")}
              kinds={customers}
              isRequired
              value={contact}
              onChange={setContact}
              error={problem("contact")}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <Field
              label="Tür"
              hint={
                kind === "short_given"
                  ? "Ürün şimdi verildi, sonra geri gelecek ya da satılacak."
                  : "Ürün satıldı, sonra teslim edilecek."
              }
            >
              {({ id }) => (
                <Select<string>
                  id={id}
                  label="Tür"
                  value={kind}
                  onChange={setKind}
                  options={ITEM_DEBT_KINDS.map(({ label, value }) => ({
                    label,
                    value,
                  }))}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <ProductPicker
              isRequired
              value={product}
              onChange={(next) => {
                setProduct(next);
                setCode("");
              }}
              error={problem("product")}
            />
          </FormGridItem>
          {isBox ? (
            <FormGridItem span={6}>
              <Field
                label="Kutunun karekodu"
                hint="Okutun ya da seri numarasını yazın"
                isRequired
                error={problem("code")}
              >
                {(props) => (
                  <Input
                    {...props}
                    maxLength={500}
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
          ) : (
            <FormGridItem span={6}>
              <QuantityField
                isRequired
                unit={card.data?.unit}
                value={count}
                onChange={setCount}
                error={problem("quantity")}
              />
            </FormGridItem>
          )}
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

export { LoanDialog };
