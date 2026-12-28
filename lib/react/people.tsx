import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import { contactMoneyField } from "@handijitcom/domain-party";
import {
  CONTACT_KINDS,
  SUPPLIER_KINDS,
} from "@handijitcom/engine-specialty-retail";
import type { ContactKindId } from "@handijitcom/engine-specialty-retail";
import { Field, Select, UISize, UIVariant } from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";
import { useMemo, useState } from "react";

import { RecordBox } from "./kit";
import type { Page } from "./kit";
import { useProgram, useSector } from "./program-context";
import type { Route } from "./routes";

/** What a new person of each side starts as, and which the lists and the pickers show. */
const useKinds = (): {
  readonly customers: readonly ContactKindId[];
  readonly suppliers: readonly ContactKindId[];
} => {
  const { contactKinds } = useProgram();
  return useMemo(() => {
    const isSupplier = (kind: ContactKindId): boolean =>
      (SUPPLIER_KINDS as readonly string[]).includes(kind);
    return {
      customers: contactKinds.filter(
        (kind) => !isSupplier(kind) && kind !== "institution"
      ),
      suppliers: contactKinds.filter(isSupplier),
    };
  }, [contactKinds]);
};

/**
 * What stood on an account before the program, in every currency it keeps: what a customer owed,
 * what the shop owed a supplier; where gold goes both ways, each the other's side too.
 */
const useOpeningFields = (
  side: "opening_balance" | "opening_payable"
): readonly string[] => {
  const { currencies } = useProgram();
  const { hasGold } = useSector();
  const sides = [
    side,
    ...(hasGold
      ? ([
          side === "opening_balance" ? "opening_payable" : "opening_balance",
        ] as const)
      : []),
  ];
  return sides.flatMap((each) =>
    currencies.map((currency) => contactMoneyField(each, currency, "TRY"))
  );
};

/** Where a person's page is: who the shop buys from has a page of their own. */
const personPage = (
  id: string,
  kind: string,
  suppliers: readonly string[]
): Route =>
  suppliers.includes(kind) ? { view: "supplier", id } : { view: "person", id };

type PersonFieldProps = {
  readonly label: string;
  /** Whom it offers; the first is a new one's kind. */
  readonly kinds: readonly ContactKindId[];
  readonly value: string | null;
  readonly onChange: (
    id: string | null,
    person: { readonly id: string; readonly name: string } | null
  ) => void;
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly placeholder?: string;
};

type PersonBoxProps = Pick<
  PersonFieldProps,
  "kinds" | "label" | "onChange" | "placeholder" | "value"
> & { readonly control: ComponentProps<typeof RecordBox>["control"] };

/** The box and the button of `PersonField`, for a form that draws the field around them. */
const PersonBox = ({
  control,
  kinds,
  label,
  onChange,
  placeholder,
  value,
}: PersonBoxProps): ReactElement => {
  const [isAdding, setAdding] = useState(false);
  const kind = kinds[0] as ContactKindId;
  const name = CONTACT_KINDS.find((each) => each.value === kind)?.label ?? "";
  return (
    <div className="retail-person">
      <RecordBox
        control={control}
        label={label}
        channel="party.contact"
        filters={{ kind: kinds }}
        value={value}
        onChange={onChange}
        searchPlaceholder="Ad ya da telefon"
        emptyMessage="Bu adla kayıt yok."
        {...(placeholder === undefined ? {} : { placeholder })}
      />
      {value === null ? (
        <WriteButton
          type="button"
          size={UISize.SMALL}
          variant={UIVariant.GHOST}
          onClick={() => setAdding(true)}
        >
          {`Yeni ${name.toLocaleLowerCase("tr")}`}
        </WriteButton>
      ) : null}
      {isAdding && (
        // Saving the person is not saving the form they are picked in.
        <div onSubmit={(event) => event.stopPropagation()}>
          <ProgramRecordDialog
            record="contact"
            title={`Yeni ${name.toLocaleLowerCase("tr")}`}
            fields={["name", "phone"]}
            initial={{ kind }}
            onClose={() => setAdding(false)}
            onSaved={(row) => {
              setAdding(false);
              onChange(row.id, { id: row.id, name: String(row["name"]) });
            }}
          />
        </div>
      )}
    </div>
  );
};

/** A person picked by typing, or added on the spot. */
const PersonField = ({
  error,
  hint,
  isRequired = false,
  ...box
}: PersonFieldProps): ReactElement => (
  <Field
    label={box.label}
    isRequired={isRequired}
    {...(error === undefined ? {} : { error })}
    {...(hint === undefined ? {} : { hint })}
  >
    {(control) => <PersonBox {...box} control={control} />}
  </Field>
);

/** Whom the goods come from, picked by typing or added on the spot. */
const SupplierPicker = (
  props: Omit<PersonFieldProps, "kinds" | "label">
): ReactElement => {
  const { term } = useEngine();
  const { suppliers } = useKinds();
  return <PersonField {...props} label={term("supplier")} kinds={suppliers} />;
};

/** Who works at the counter, by the trade's word unless `label` says another; nothing is drawn while the shop has nobody written. */
const StaffField = ({
  label,
  onChange,
  value,
}: {
  readonly label?: string;
  readonly value: string | null;
  readonly onChange: (id: string | null) => void;
}): ReactElement | null => {
  const { call, term } = useEngine();
  const staff = useLoad(
    () =>
      call<Page<{ id: string; name: string }>>("staff.employee:list", {
        filters: { active: true },
        limit: 200,
      }),
    []
  );
  const rows = staff.data?.rows ?? [];
  if (rows.length === 0) return null;
  const name = label ?? term("cashier");
  return (
    <Field label={name}>
      {({ id }) => (
        <Select<string>
          id={id}
          label={name}
          placeholder="Seçin"
          options={rows.map((row) => ({ value: row.id, label: row.name }))}
          value={value}
          onChange={onChange}
        />
      )}
    </Field>
  );
};

export {
  personPage,
  PersonBox,
  PersonField,
  StaffField,
  SupplierPicker,
  useKinds,
  useOpeningFields,
};
