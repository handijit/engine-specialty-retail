import {
  useCompanyVatRate,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { FieldRenderer } from "@handijitcom/app-kit/records";
import { vatText } from "@handijitcom/domain-product";
import type { ProductVat } from "@handijitcom/domain-product";
import { Combobox, Field, Text } from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";

import type { Page } from "./kit";

type Control = Parameters<ComponentProps<typeof Field>["children"]>[0];

/** Where a product without a group goes; the engine makes the group when it is first needed. */
const NO_GROUP = "Diğer";

/** The groups to pick from and, on a product, the VAT rate the chosen one gives it. */
const GroupChoice = ({
  control,
  hasVat = false,
  label,
  onChange,
  placeholder,
  value,
}: {
  readonly control: Control;
  readonly hasVat?: boolean;
  readonly label: string;
  readonly onChange: (group: string | null) => void;
  readonly placeholder: string;
  readonly value: string | null;
}): ReactElement => {
  const { call } = useEngine();
  const company = useCompanyVatRate();
  const load = useLoad(
    () =>
      call<Page<{ id: string; name: string; vat: ProductVat }>>(
        "catalog.group:list",
        { limit: 1_000 }
      ),
    []
  );
  const rows = load.data?.rows ?? [];
  const chosen = rows.find(({ id, name }) =>
    value === null ? name === NO_GROUP : id === value
  );
  const vat: ProductVat | null =
    chosen?.vat ??
    (company === null || load.data === null
      ? null
      : {
          rate: company as ProductVat["rate"],
          source: "company",
          groupName: null,
          exemptionCode: null,
        });
  return (
    <>
      <Combobox
        {...control}
        label={label}
        isClearable
        labels={{
          placeholder,
          searchPlaceholder: "Grup adı",
          emptyMessage: "Bu adla grup yok.",
        }}
        options={rows.map(({ id, name }) => ({ value: id, label: name }))}
        value={value}
        onChange={onChange}
        isLoading={load.isLoading}
      />
      {hasVat && vat !== null ? <Text>{`KDV ${vatText(vat)}`}</Text> : null}
    </>
  );
};

/** Picks one product group, or all of them. */
const GroupField = ({
  error,
  hasVat = false,
  isRequired = false,
  label = "Ürün grubu",
  onChange,
  placeholder = "Bütün gruplar",
  value,
}: {
  readonly value: string | null;
  readonly onChange: (group: string | null) => void;
  /** Says the VAT rate the group gives a product. */
  readonly hasVat?: boolean;
  readonly label?: string;
  readonly placeholder?: string;
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    {...(error === undefined ? {} : { error })}
  >
    {(control) => (
      <GroupChoice
        {...{ control, hasVat, label, onChange, placeholder, value }}
      />
    )}
  </Field>
);

/** The group on a product's own form: the rate it gives is read beside it, never typed. */
const renderGroup: FieldRenderer = ({ control, label, onChange, value }) => (
  <GroupChoice
    control={control}
    hasVat
    label={label}
    onChange={onChange}
    placeholder={NO_GROUP}
    value={typeof value === "string" && value !== "" ? value : null}
  />
);

/** The rows of a change before it is made: how many, what is left out. */
const Outcome = ({ children }: { readonly children: string }): ReactElement => (
  <div className="retail-outcome" role="status">
    <Text>{children}</Text>
  </div>
);

export { GroupField, Outcome, renderGroup };
