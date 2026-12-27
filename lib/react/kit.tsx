import {
  formatScaled,
  ProgramRefusalError,
  totalText,
} from "@handijitcom/app-kit";
import {
  useEngine,
  useLoad,
  useTakenBack,
  sayError,
} from "@handijitcom/app-kit/program-react";
import {
  ReadOnlyValue as Value,
  StatusBadge,
  toast,
  Button,
  Combobox,
  UISize,
  UIVariant,
  Field,
  formatMoney,
  formatNumber,
  FormGridItem,
  ScaledInput,
} from "@handijitcom/ui";
import type { FieldChildProps } from "@handijitcom/ui";
import { currencyLabelOf } from "@handijitcom/tr-codes";
import {
  SUPPLIER_KINDS,
  unpricedText,
} from "@handijitcom/engine-specialty-retail";
import type { ListPage, TableCard } from "@handijitcom/app-kit/react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useRef, useState } from "react";

import { useProgram } from "./program-context";
import type { Rows } from "./use-rows";

/** 1 in `Qty4` and one lira in `Price4`. */
const ONE = 10_000;

/** A record list's page as `<record>:list` answers it. */
type Page<Row> = { readonly rows: readonly Row[]; readonly total: number };

type Status = {
  readonly value: string;
  readonly label: string;
  readonly tone: ComponentProps<typeof StatusBadge>["tone"];
};

/** A `Price4` as an amount; "–" for none. */
const price = (value: number | null | undefined): string =>
  value === null || value === undefined
    ? "–"
    : formatMoney(Math.round(value / 100));

/** A total of the known prices, "–" when none is, and beside it how many goods have none. */
const knownTotal = (amount: number | null, unpriced: number): string =>
  [
    amount === null ? "–" : formatMoney(amount),
    ...(unpriced === 0 ? [] : [unpricedText(unpriced)]),
  ].join(" · ");
/** The same of a list's own lines. */
const totalOf = (
  lines: readonly { readonly amount: number | null }[]
): { readonly amount: number | null; readonly unpriced: number } => {
  const known = lines.flatMap(({ amount }) => (amount === null ? [] : amount));
  return {
    amount:
      known.length === 0 && lines.length > 0
        ? null
        : known.reduce((sum, amount) => sum + amount, 0),
    unpriced: lines.length - known.length,
  };
};

/** An amount in its account's currency; gold is kept in milligrams of fine gold. */
const moneyOf = (amount: number, currency: string): string =>
  currency === "HAS-G"
    ? `${formatScaled(amount, 3, { minDecimals: 3 })} ${currencyLabelOf(currency)}`
    : formatMoney(amount, currency === "TRY" ? undefined : currency);

/** A `Qty4` with its unit: "12,5 kg". */
const quantity = (value: number, unit?: string | null): string =>
  `${formatNumber(value / ONE, 4)}${unit ? ` ${unit}` : ""}`;

const statusOf = (statuses: readonly Status[], value: string): Status =>
  statuses.find((status) => status.value === value) as Status;

const labelOf = (
  options: readonly { readonly value: string; readonly label: string }[],
  value: string | null
): string => options.find((option) => option.value === value)?.label ?? "–";

/** A record's status in the colour its definition gives it. */
const Badge = ({
  of,
  value,
}: {
  readonly of: readonly Status[];
  readonly value: string;
}): ReactElement => {
  const { label, tone } = statusOf(of, value);
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
};

/** The facts a refusal carries beside its sentence; none for any other error. */
const refusalDetails = (
  error: unknown
): Readonly<Partial<Record<string, string>>> =>
  error instanceof ProgramRefusalError
    ? (error.details as Readonly<Partial<Record<string, string>>>)
    : {};

type RunOptions = {
  /** What is said when it is done ("Fiyatlar değişti."). */
  readonly done?: string;
  /** Offers "Geri al" in the message; what is read again after it. */
  readonly onUndone?: () => void;
};

/** The step "Geri al" would take back now; null when there is none. */
const lastStep = async (
  call: ReturnType<typeof useEngine>["call"]
): Promise<number | null> =>
  (await call<{ step: number } | null>("core.undo.peek"))?.step ?? null;

/**
 * Runs a write from a button: one at a time, its refusal said in a message, its result returned
 * (undefined when it was refused). "Geri al" beside the done message takes back that write and no
 * other; a write that changed nothing offers none.
 */
const useRun = (): {
  readonly isBusy: boolean;
  readonly run: <T>(
    channel: string,
    input?: unknown,
    options?: RunOptions
  ) => Promise<T | undefined>;
} => {
  const { call } = useEngine();
  const [isBusy, setBusy] = useState(false);
  const running = useRef(false);
  // The message stays while the user goes on: whatever screen is open then shows what is there.
  const takenBack = useTakenBack();
  const undo = async (step: number, onUndone: () => void): Promise<void> => {
    try {
      const { label } = await call<{ label: string }>("core.undo", { step });
      toast.success(`Geri alındı: ${label}.`);
      onUndone();
      takenBack();
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  return {
    isBusy,
    run: async <T,>(
      channel: string,
      input?: unknown,
      { done, onUndone }: RunOptions = {}
    ) => {
      if (running.current) return undefined;
      running.current = true;
      setBusy(true);
      try {
        const before = onUndone === undefined ? null : await lastStep(call);
        const answer = await call<T>(channel, input);
        const step = onUndone === undefined ? null : await lastStep(call);
        if (done !== undefined)
          toast.success(
            done,
            onUndone === undefined || step === null || step === before
              ? {}
              : {
                  action: {
                    label: "Geri al",
                    onClick: () => void undo(step, onUndone),
                  },
                }
          );
        return answer;
      } catch (error) {
        toast.error(sayError(error));
        return undefined;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
  };
};

/** "1.240 kayıttan ilk 100 tanesi": a list that is cut says so. */
const countText = (
  shown: number,
  total: number,
  isTotalCapped = false
): string =>
  shown === total && !isTotalCapped
    ? `${formatNumber(total)} kayıt`
    : `${totalText({ total, isTotalCapped })} kayıttan ilk ${formatNumber(shown)} tanesi`;

const MoreButton = ({
  onClick,
}: {
  readonly onClick: () => void;
}): ReactElement => (
  <Button
    type="button"
    variant={UIVariant.GHOST}
    size={UISize.SMALL}
    onClick={onClick}
  >
    Daha fazla göster
  </Button>
);

/** The line under a list that shows only its first rows, with the way to the next ones. */
const listFooter = ({
  isTotalCapped,
  more,
  rows,
  staying,
  total,
}: Rows<unknown>): Pick<ComponentProps<typeof ListPage>, "footer"> => ({
  footer: {
    count: countText(rows.length - staying, total, isTotalCapped),
    ...(more === undefined ? {} : { hint: <MoreButton onClick={more} /> }),
  },
});

/** The same under a table on a record's page; nothing while every row is there. */
const tableFooter = ({
  isTotalCapped,
  more,
  rows,
  staying,
  total,
}: Rows<unknown>): Pick<ComponentProps<typeof TableCard>, "footer"> =>
  rows.length - staying === total && !isTotalCapped
    ? {}
    : {
        footer: (
          <>
            {countText(rows.length - staying, total, isTotalCapped)}
            {more === undefined ? null : <MoreButton onClick={more} />}
          </>
        ),
      };

/** What stands under a table that shows the most important rows of a longer answer. */
const cutFooter = (
  shown: number,
  total: number,
  hint = ""
): Pick<ComponentProps<typeof TableCard>, "footer"> =>
  shown === total
    ? {}
    : { footer: [countText(shown, total), hint].filter(Boolean).join(". ") };

/** What a tab's own list takes of the page it stands on: the title, the tabs and the ⋯ menu. */
type Frame = Pick<
  ComponentProps<typeof ListPage>,
  "title" | "tabs" | "moreActions" | "testId"
>;

type Option = { readonly id: string; readonly name: string };

type RecordPickerProps = {
  readonly label: string;
  /** The record's channels ("catalog.product"). */
  readonly channel: string;
  readonly filters?: Readonly<Record<string, unknown>>;
  readonly value: string | null;
  /** The chosen row whole: a screen reads its unit or its price too. */
  readonly onChange: (
    id: string | null,
    row: (Option & Readonly<Record<string, unknown>>) | null
  ) => void;
  readonly searchPlaceholder: string;
  readonly emptyMessage: string;
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly placeholder?: string;
};

/** The box of `RecordPicker` alone, for a form that draws the field around it. */
const RecordBox = ({
  channel,
  control,
  emptyMessage,
  filters,
  label,
  onChange,
  placeholder = "Seçin",
  searchPlaceholder,
  value,
}: Omit<RecordPickerProps, "error" | "hint" | "isRequired"> & {
  readonly control: FieldChildProps;
}): ReactElement => {
  const { call } = useEngine();
  // The box waits for the typing to pause by itself, and Enter waits for this very text's answer.
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<Option | null>(null);
  const list = useLoad(
    () =>
      call<Page<Option>>(`${channel}:list`, {
        ...(search === "" ? {} : { search }),
        ...(filters === undefined ? {} : { filters }),
        limit: 20,
      }),
    [channel, search, JSON.stringify(filters)]
  );
  const known = useLoad(
    () =>
      value === null || chosen?.id === value
        ? Promise.resolve(null)
        : call<Option>(`${channel}:get`, value),
    [channel, value]
  );
  const rows = list.data?.rows ?? [];
  const shown = chosen?.id === value ? chosen : known.data;
  const options = [
    ...(value !== null && shown !== null && !rows.some(({ id }) => id === value)
      ? [shown]
      : []),
    ...rows,
  ];
  return (
    <Combobox
      {...control}
      label={label}
      labels={{ placeholder, searchPlaceholder, emptyMessage }}
      options={options.map(({ id, name }) => ({ value: id, label: name }))}
      value={value}
      onSearch={(text) => setSearch(text.trim())}
      isLoading={list.isLoading}
      onChange={(id) => {
        const row = options.find((each) => each.id === id) ?? null;
        setChosen(row);
        onChange(id, row as never);
      }}
    />
  );
};

/** Picks a record by typing: the engine searches, twenty rows at a time. */
const RecordPicker = ({
  error,
  hint,
  isRequired = false,
  ...box
}: RecordPickerProps): ReactElement => (
  <Field
    label={box.label}
    isRequired={isRequired}
    {...(error === undefined ? {} : { error })}
    {...(hint === undefined ? {} : { hint })}
  >
    {(control) => <RecordBox {...box} control={control} />}
  </Field>
);

type OwnedPicker = Omit<
  RecordPickerProps,
  "channel" | "label" | "searchPlaceholder" | "emptyMessage"
> & { readonly label?: string };

const ProductPicker = ({
  label = "Ürün",
  ...props
}: OwnedPicker): ReactElement => (
  <RecordPicker
    {...props}
    label={label}
    channel="catalog.product"
    searchPlaceholder="Ürün adı, kodu ya da barkodu"
    emptyMessage="Bu adla ürün yok."
  />
);

const SupplierPicker = (props: OwnedPicker): ReactElement => {
  const { contactKinds } = useProgram();
  const { term } = useEngine();
  return (
    <RecordPicker
      {...props}
      label={term("supplier")}
      channel="party.contact"
      filters={{
        kind: contactKinds.filter((kind) =>
          (SUPPLIER_KINDS as readonly string[]).includes(kind)
        ),
      }}
      searchPlaceholder="Ad ya da telefon"
      emptyMessage="Bu adla kayıt yok."
    />
  );
};

/** A `Qty4` typed with up to four decimals, with its unit after it. */
const QuantityField = ({
  error,
  hint,
  isRequired = false,
  label = "Miktar",
  onChange,
  unit,
  value,
}: {
  readonly value: number | null;
  readonly onChange: (value: number | null) => void;
  readonly label?: string;
  readonly unit?: string | null | undefined;
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
  readonly hint?: string;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    {...(error === undefined ? {} : { error })}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <ScaledInput
        {...props}
        scaleDigits={4}
        minFractionDigits={0}
        min={0}
        value={value}
        onChange={onChange}
        {...(unit ? { suffix: unit } : {})}
      />
    )}
  </Field>
);

/** A `Price4` typed as an amount. */
const PriceField = ({
  error,
  hint,
  isRequired = false,
  label,
  onChange,
  value,
}: {
  readonly label: string;
  readonly value: number | null;
  readonly onChange: (value: number | null) => void;
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
  readonly hint?: string;
}): ReactElement => (
  <Field
    label={label}
    isRequired={isRequired}
    {...(error === undefined ? {} : { error })}
    {...(hint === undefined ? {} : { hint })}
  >
    {(props) => (
      <ScaledInput
        {...props}
        scaleDigits={4}
        minFractionDigits={2}
        min={0}
        value={value}
        onChange={onChange}
        suffix="TL"
      />
    )}
  </Field>
);

/** A read-only value in the page's grid. */
const Fact = ({
  label,
  onOpen,
  span = 4,
  value,
}: {
  readonly label: string;
  readonly value: ReactNode;
  readonly onOpen?: (() => void) | undefined;
  readonly span?: 3 | 4 | 6 | 12;
}): ReactElement => (
  <FormGridItem span={span}>
    <Value
      label={label}
      value={value === null || value === "" ? "–" : value}
      {...(onOpen === undefined ? {} : { onOpen })}
    />
  </FormGridItem>
);

export type { Frame, Page, Status };
export {
  Badge,
  Fact,
  labelOf,
  lastStep,
  listFooter,
  tableFooter,
  countText,
  cutFooter,
  moneyOf,
  ONE,
  knownTotal,
  price,
  totalOf,
  PriceField,
  ProductPicker,
  quantity,
  QuantityField,
  RecordBox,
  RecordPicker,
  refusalDetails,
  statusOf,
  SupplierPicker,
  useRun,
};
