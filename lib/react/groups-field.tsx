import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { Combobox, Field, Text } from "@handijitcom/ui";
import type { ReactElement } from "react";

import type { Page } from "./kit";

/** Picks one product group, or all of them. */
const GroupField = ({
  error,
  isRequired = false,
  label = "Ürün grubu",
  onChange,
  placeholder = "Bütün gruplar",
  value,
}: {
  readonly value: string | null;
  readonly onChange: (group: string | null) => void;
  readonly label?: string;
  readonly placeholder?: string;
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
}): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(
    () =>
      call<Page<{ id: string; name: string }>>("catalog.group:list", {
        limit: 1_000,
      }),
    []
  );
  return (
    <Field
      label={label}
      isRequired={isRequired}
      {...(error === undefined ? {} : { error })}
    >
      {(props) => (
        <Combobox
          {...props}
          label={label}
          isClearable
          labels={{
            placeholder,
            searchPlaceholder: "Grup adı",
            emptyMessage: "Bu adla grup yok.",
          }}
          options={(load.data?.rows ?? []).map(({ id, name }) => ({
            value: id,
            label: name,
          }))}
          value={value}
          onChange={onChange}
          isLoading={load.isLoading}
        />
      )}
    </Field>
  );
};

/** The rows of a change before it is made: how many, what is left out. */
const Outcome = ({ children }: { readonly children: string }): ReactElement => (
  <div role="status">
    <Text>{children}</Text>
  </div>
);

export { GroupField, Outcome };
