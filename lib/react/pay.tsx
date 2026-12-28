import { ProgramRefusalError } from "@handijitcom/app-kit";
import {
  PatternState,
  PaymentLines,
  WriteFormDialog,
  useAcceptQuestion,
} from "@handijitcom/app-kit/react";
import type { FormRead, PaymentRow } from "@handijitcom/app-kit/react";
import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { newId } from "@handijitcom/data";
import { today } from "@handijitcom/date";
import { settlePayments } from "@handijitcom/domain-pos";
import type { PaymentMethod } from "@handijitcom/domain-pos";
import { currencyLabelOf, minorUnitOf } from "@handijitcom/tr-codes";
import {
  Alert,
  Button,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  ScaledInput,
  Select,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { quantity, QuantityField, refusalDetails } from "./kit";
import type { Page } from "./kit";
import { ID_PAPERS, PapersPanel, useDiscardPapers } from "./papers";
import { WeighButton } from "./scale";
import { useQuestion } from "./question";
import { useSettled } from "./use-settled";

/** A way to pay as `pos.types` answers it. */
type PayType = PaymentMethod & {
  readonly kind: "cash" | "claim" | "bank" | "goods" | "debt";
  readonly currency: string;
  readonly rate: number | null;
};
type Goods = {
  readonly product: string | null;
  readonly gross: number | null;
  readonly loss: number | null;
  readonly source: "scale" | "manual";
};
/** What a line says beside its amount in lira. */
type More = {
  /** The currency's minor unit: a cent, a milligram. */
  readonly foreign?: number | null;
  readonly dueOn?: string;
  readonly goods?: Goods;
  /** What those goods are worth today; null until they are valued. */
  readonly worth?: number | null;
  /** How far that value is read. */
  readonly read?: FormRead;
};
/** A payment as the engine takes it. */
type Asked = {
  readonly method: string;
  readonly amount: number;
  readonly dueOn: string | null;
  readonly reason: string | null;
  readonly goods: {
    readonly product: string;
    readonly gross: number;
    readonly loss: number;
    readonly source: string;
  } | null;
};
type Identity = {
  readonly fullName: string;
  readonly nationalId: string;
  readonly docType: string;
  readonly address: string;
  readonly phone: string;
  /** The document's photo, a paper of domain-attachment. */
  readonly attachment: string | null;
};
type IdAsked = {
  readonly required: boolean;
  readonly threshold: number | null;
  readonly fields: readonly string[];
  readonly image: boolean;
};
type Paid = {
  readonly requestId: string;
  readonly payments: readonly Asked[];
  readonly identity: Identity | null;
  /** What the engine asked and the user said yes to. */
  readonly accept: readonly string[];
};

const NO_GOODS: Goods = {
  product: null,
  gross: null,
  loss: 0,
  source: "manual",
};
const isWeighed = ({ gross, product }: Goods): boolean =>
  product !== null && gross !== null && gross > 0;
const RATE = 1_000_000;
const inLira = (foreign: number, { currency, rate }: PayType): number =>
  Math.round(
    (foreign * (rate as number)) / RATE / 10 ** (minorUnitOf(currency) - 2)
  );
const inForeign = (lira: number, { currency, rate }: PayType): number =>
  Math.floor(
    (lira * RATE * 10 ** (minorUnitOf(currency) - 2)) / (rate as number)
  );

/** Scrap or coins given for a payment: which, how much, and what they are worth today. */
const GoodsFields = ({
  goods,
  kind,
  onChange,
  onRead,
  onValue,
}: {
  readonly kind: "scrap" | "coin";
  readonly goods: Goods;
  readonly onChange: (goods: Goods) => void;
  /** The value in lira; null while something is missing or these goods are not valued yet. */
  readonly onValue: (value: number | null) => void;
  /** The form that waits for the value says itself why it was not read; without it the fields do. */
  readonly onRead?: (read: FormRead) => void;
}): ReactElement => {
  const { call } = useEngine();
  const products = useLoad(
    () =>
      call<Page<{ id: string; name: string; unit: string }>>(
        "catalog.product:list",
        { filters: { gold: [kind] }, limit: 200 }
      ),
    [kind]
  );
  const rows = products.data?.rows ?? [];
  const weighed = JSON.stringify(goods);
  const asked = useSettled(weighed);
  const valued = useLoad(async () => {
    const given = JSON.parse(asked) as Goods;
    return isWeighed(given)
      ? call<{ value: number; fine: number }>("pos.goods.value", {
          ...given,
          loss: given.loss ?? 0,
        })
      : null;
  }, [asked]);
  // The last goods' value is no value of these.
  const isCurrent = asked === weighed && !valued.isLoading;
  const worth = isCurrent ? valued.data : null;
  const value = worth?.value ?? null;
  const isLoading = products.isLoading || (isWeighed(goods) && !isCurrent);
  const error = products.error ?? (isCurrent ? valued.error : null);
  const reload = (): void => {
    if (products.error !== null) products.reload();
    if (valued.error !== null) valued.reload();
  };
  const tell = useRef({ onRead, onValue, reload });
  useEffect(() => {
    tell.current = { onRead, onValue, reload };
  });
  useEffect(() => {
    tell.current.onValue(value);
  }, [value]);
  useEffect(() => {
    tell.current.onRead?.({
      isLoading,
      error,
      reload: () => tell.current.reload(),
    });
  }, [isLoading, error]);
  const unit = rows.find(({ id }) => id === goods.product)?.unit;
  return (
    <FormGrid>
      <FormGridItem span={12}>
        <Field label={kind === "scrap" ? "Hurda" : "Sarrafiye"} isRequired>
          {({ id }) => (
            <Select<string>
              id={id}
              label={kind === "scrap" ? "Hurda" : "Sarrafiye"}
              placeholder={
                products.data?.rows.length === 0
                  ? "Önce Ürünler'den ekleyin"
                  : "Seçin"
              }
              options={rows.map((row) => ({ value: row.id, label: row.name }))}
              value={goods.product}
              onChange={(product) => onChange({ ...goods, product })}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={6}>
        <QuantityField
          label={kind === "scrap" ? "Brüt gram" : "Adet"}
          unit={unit}
          isRequired
          value={goods.gross}
          onChange={(gross) => onChange({ ...goods, gross, source: "manual" })}
        />
        {kind === "scrap" && (
          <div className="retail-weigh">
            <WeighButton
              onWeight={(gross) =>
                onChange({ ...goods, gross, source: "scale" })
              }
            />
          </div>
        )}
      </FormGridItem>
      {kind === "scrap" && (
        <FormGridItem span={6}>
          <Field label="Fire (%)">
            {(props) => (
              <ScaledInput
                {...props}
                scaleDigits={2}
                minFractionDigits={0}
                min={0}
                max={10_000}
                value={goods.loss}
                onChange={(loss) => onChange({ ...goods, loss })}
              />
            )}
          </Field>
        </FormGridItem>
      )}
      <FormGridItem span={12}>
        {error === null ? (
          <p className="retail-note" role="status">
            {worth !== null
              ? `Değeri ${formatMoney(worth.value)}${worth.fine > 0 ? `, has ${quantity(worth.fine, "g")}` : ""}`
              : isWeighed(goods)
                ? "Değeri hesaplanıyor."
                : "Tartılınca değeri burada yazar."}
          </p>
        ) : onRead === undefined ? (
          <Alert
            tone="danger"
            variant="inline"
            action={
              <Button
                type="button"
                size={UISize.SMALL}
                variant={UIVariant.SECONDARY}
                onClick={reload}
              >
                Yeniden dene
              </Button>
            }
          >
            {error}
          </Alert>
        ) : null}
      </FormGridItem>
    </FormGrid>
  );
};

const ID_FIELDS = [
  { key: "fullName", asked: "full_name", label: "Adı soyadı" },
  { key: "nationalId", asked: "national_id", label: "T.C. kimlik no" },
  { key: "docType", asked: "doc_type", label: "Kimlik belgesi" },
  { key: "phone", asked: "phone", label: "Telefon" },
  { key: "address", asked: "address", label: "Adres" },
] as const;
const NO_IDENTITY: Identity = {
  fullName: "",
  nationalId: "",
  docType: "",
  address: "",
  phone: "",
  attachment: null,
};

/** Kimlik: what the rule asks for at this amount. */
const IdentityFields = ({
  asked,
  identity,
  onChange,
  onPhoto,
  photos,
  problems,
}: {
  readonly asked: IdAsked;
  readonly identity: Identity;
  readonly onChange: (identity: Identity) => void;
  /** The papers the photo is kept under until the payment is written. */
  readonly photos: string;
  readonly onPhoto: (attachment: string | null) => void;
  readonly problems: Readonly<Record<string, string>>;
}): ReactElement => (
  <>
    <FormGridItem span={12}>
      <Alert tone="warning" variant="inline">
        {`${formatMoney(asked.threshold)} ve üstündeki işlemde kimlik yazılır.`}
      </Alert>
    </FormGridItem>
    {ID_FIELDS.filter(({ asked: name }) => asked.fields.includes(name)).map(
      ({ key, label }) => (
        <FormGridItem key={key} span={key === "address" ? 12 : 6}>
          <Field label={label} isRequired error={problems[`identity.${key}`]}>
            {(props) => (
              <Input
                {...props}
                value={identity[key]}
                maxLength={key === "nationalId" ? 11 : 200}
                onChange={(event) =>
                  onChange({ ...identity, [key]: event.target.value })
                }
              />
            )}
          </Field>
        </FormGridItem>
      )
    )}
    {asked.image ? (
      <FormGridItem span={12}>
        <PapersPanel
          type={ID_PAPERS}
          id={photos}
          title="Kimliğin görüntüsü"
          onChange={(papers) => onPhoto(papers[0]?.id ?? null)}
        />
        {problems["identity.attachment"] === undefined ? null : (
          <Alert tone="danger" variant="inline">
            {problems["identity.attachment"]}
          </Alert>
        )}
      </FormGridItem>
    ) : null}
  </>
);

type PayDialogProps = {
  readonly title: string;
  /** What is to be paid, in kuruş. */
  readonly total: number;
  /** The way the first line starts with. */
  readonly method?: string;
  /** A debt is written to somebody: null when nobody was picked. */
  readonly contact: string | null;
  /** The person's word in the sentences ("müşteri"). */
  readonly person?: string;
  /** Picks that person in the dialog: drawn while a part of the payment is left as a debt. */
  readonly whose?: ReactNode;
  /** Money given to the person instead of taken. */
  readonly operation?: "sale" | "purchase";
  readonly submitLabel?: string;
  /** Ways the program has that do not pay for this (a meal card, for a prescription). */
  readonly without?: readonly string[];
  /** What the page asks besides (the weight at a delivery), each with the sentence under it. */
  readonly children?: (
    problem: (field: string) => string | undefined
  ) => ReactNode;
  /** The names of those fields: a refusal of one is said under it. */
  readonly fields?: readonly string[];
  /** What is missing among them. */
  readonly check?: () => Readonly<Record<string, string>>;
  readonly isDirty?: boolean;
  /** The page's own values: what the engine asked of others is asked anew. */
  readonly values?: unknown;
  /** Writes; its refusal is said in the dialog. */
  readonly onPay: (paid: Paid) => Promise<void>;
  readonly onClose: () => void;
};

/**
 * Ödemeyi al: the ways it is paid with, foreign money and gold at the day's price, what is left as
 * a debt with its day; over a limit the reason, over the threshold the identity.
 */
const PayDialog = ({
  check = () => ({}),
  children = () => null,
  fields = [],
  contact,
  isDirty = false,
  method = "cash",
  onClose,
  onPay,
  operation = "sale",
  person = "müşteri",
  submitLabel = "Ödemeyi al",
  title,
  total,
  values,
  whose = null,
  without = [],
}: PayDialogProps): ReactElement => {
  const { call, has } = useEngine();
  const hasIdCheck = has("idcheck");
  const discardPapers = useDiscardPapers();
  const [requestId] = useState<string>(() => newId());
  const load = useLoad(
    () =>
      Promise.all([
        call<readonly PayType[]>("pos.types"),
        hasIdCheck
          ? call<IdAsked>("idcheck.required", {
              operation: operation === "sale" ? "sale" : "purchase",
              amount: total,
            })
          : null,
      ]),
    [hasIdCheck, total, operation]
  );
  const types = (load.data?.[0] ?? []).filter(
    ({ id, kind }) =>
      id !== "institution" &&
      !without.includes(id) &&
      (operation === "sale" || (kind !== "goods" && kind !== "claim"))
  );
  const idAsked = load.data?.[1] ?? null;
  const [typed, setTyped] = useState<readonly PaymentRow<string>[] | null>(
    null
  );
  // Until a payment is changed the first way pays it all, also when the total itself is typed.
  const lines =
    typed ?? (total === 0 ? [] : [{ id: "first", method, amount: total }]);
  // A payment put back as it was is no change to ask about.
  const isChanged =
    typed !== null &&
    (typed.length !== 1 ||
      typed[0]?.method !== method ||
      typed[0].amount !== total);
  const [more, setMore] = useState<Readonly<Record<string, More>>>({});
  const [identity, setIdentity] = useState(NO_IDENTITY);
  const [passed, setPassed] = useState<{ of: string; text: string } | null>(
    null
  );
  // The limit was passed with these payments of this person: others are asked about anew.
  const asked = JSON.stringify([lines, contact]);
  const warning = passed?.of === asked ? passed.text : null;
  const write = useAcceptQuestion();
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<Readonly<Record<string, string>>>(
    {}
  );
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);

  // The ways to pay come after the dialog opened on "Vazgeç": Enter then pays, it does not close.
  const ways = useRef<HTMLDivElement>(null);
  const hasWays = total > 0 && types.length > 0;
  useEffect(() => {
    const active = document.activeElement;
    if (
      !hasWays ||
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement
    )
      return;
    const amount = ways.current?.querySelector<HTMLInputElement>("input");
    amount?.focus();
    amount?.select();
  }, [hasWays]);

  const typeOf = (id: string): PayType | undefined =>
    types.find((type) => type.id === id);
  const tell = (line: string, patch: More): void =>
    setMore((all) => ({ ...all, [line]: { ...all[line], ...patch } }));
  const isForeign = (type: PayType | undefined): type is PayType =>
    type !== undefined && type.currency !== "TRY";
  /** What a line gives in its own currency: as typed, else what its lira comes to. */
  const givenOf = (line: PaymentRow<string>): number => {
    const type = typeOf(line.method);
    const lira = line.amount ?? 0;
    if (!isForeign(type)) return lira;
    if (type.rate === null) return 0;
    const typed = more[line.id]?.foreign ?? null;
    return typed !== null && inLira(typed, type) === lira
      ? typed
      : inForeign(lira, type);
  };
  const missingRate = lines
    .map((line) => typeOf(line.method))
    .find((type) => isForeign(type) && type.rate === null);
  const settlement = settlePayments(
    total as never,
    missingRate === undefined
      ? lines.map((line) => {
          const type = typeOf(line.method);
          return {
            method: line.method,
            amount: givenOf(line) as never,
            ...(isForeign(type)
              ? { currency: type.currency, rate: type.rate as never }
              : {}),
          };
        })
      : [],
    types
  );
  const hasDebt = lines.some(
    (line) => typeOf(line.method)?.kind === "debt" && (line.amount ?? 0) > 0
  );
  const isBare = lines.some((line) => {
    const goods = more[line.id]?.goods;
    return (
      typeOf(line.method)?.kind === "goods" &&
      (goods === undefined || !isWeighed(goods))
    );
  });
  const goodsReads = lines.flatMap(({ id, method: way }) => {
    const read = more[id]?.read;
    return typeOf(way)?.kind === "goods" && read !== undefined ? [read] : [];
  });
  const isUnvalued = lines.some(
    ({ id, method: way }) =>
      typeOf(way)?.kind === "goods" && (more[id]?.worth ?? null) === null
  );
  const missing =
    missingRate !== undefined
      ? `${missingRate.label} için önce günün fiyatını Fiyatlar'a yazın.`
      : isBare
        ? "Verilen altını seçip tartın."
        : isUnvalued
          ? "Verilen altının değeri okunmadı."
          : hasDebt && contact === null
            ? `Borç bırakmak için ${person} seçin.`
            : settlement.remaining > 0
              ? `${formatMoney(settlement.remaining)} daha yazın.`
              : settlement.excess > 0 ||
                  (operation === "purchase" && settlement.change > 0)
                ? "Yazılan ödeme tutardan fazla."
                : null;

  const submit = async (): Promise<void> => {
    const unsaid = {
      ...check(),
      ...(warning !== null && reason.trim() === ""
        ? { reason: "Nedenini yazın." }
        : {}),
    };
    if (Object.keys(unsaid).length > 0) {
      setProblems(unsaid);
      return;
    }
    setSaving(true);
    setError(null);
    setProblems({});
    try {
      await onPay({
        requestId,
        identity: idAsked?.required === true ? identity : null,
        payments: lines
          .filter((line) => (line.amount ?? 0) > 0)
          .map((line): Asked => {
            const { dueOn, goods } = more[line.id] ?? {};
            const kind = typeOf(line.method)?.kind;
            return {
              method: line.method,
              amount: givenOf(line),
              dueOn: kind === "debt" && dueOn ? dueOn : null,
              reason: warning === null ? null : reason.trim(),
              goods:
                kind === "goods" && goods !== undefined
                  ? {
                      product: goods.product as string,
                      gross: goods.gross as number,
                      loss: goods.loss ?? 0,
                      source: goods.source,
                    }
                  : null,
            };
          }),
      };
      await write(({ accept = [] }) => onPay({ ...paying, accept }));
    } catch (failure) {
      if (question.take(failure)) return;
      const limit = refusalDetails(failure);
      if (limit.warning !== undefined && limit.subject === "payment")
        setPassed({ of: asked, text: limit.warning });
      else {
        const refused =
          failure instanceof ProgramRefusalError
            ? failure.fields
                .map(({ field, message }) => ({
                  field: field.replace(/^approval\./, ""),
                  message,
                }))
                .filter(
                  ({ field }) =>
                    field.startsWith("identity.") || fields.includes(field)
                )
            : [];
        setProblems(
          Object.fromEntries(
            refused.map(({ field, message }) => [field, message])
          )
        );
        if (refused.length === 0) setError(sayError(failure));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <WriteFormDialog
      isOpen
      size="standard"
      title={title}
      submitLabel={question.label(submitLabel)}
      isSubmitting={isSaving}
      isDirty={
        isDirty ||
        isChanged ||
        Object.keys(more).length > 0 ||
        Object.values(identity).some(Boolean)
      }
      error={error}
      reads={[load, ...goodsReads]}
      onClose={() => {
        // Nobody bought: the photo of their document is not kept.
        if (identity.attachment !== null)
          void discardPapers(ID_PAPERS, requestId);
        onClose();
      }}
      onSubmit={submit}
      {...(missing === null
        ? {}
        : { isSubmitDisabled: true, submitDisabledReason: missing })}
      testId="pay-dialog"
    >
      <FormGrid>
        {children((field) => problems[field])}
        {total > 0 && load.isLoading && load.data === null && (
          <FormGridItem span={12}>
            <PatternState isLoading skeletonRows={3}>
              {null}
            </PatternState>
          </FormGridItem>
        )}
        {hasWays && (
          <FormGridItem span={12}>
            <div ref={ways}>
              <PaymentLines<string>
                total={total}
                lines={lines}
                onChange={(next) =>
                  setTyped(
                    next.map((line) => {
                      const was = lines.find(({ id }) => id === line.id);
                      // Gold not valued yet left the line empty: another way pays what is left.
                      return line.amount === null &&
                        was !== undefined &&
                        was.method !== line.method &&
                        typeOf(was.method)?.kind === "goods"
                        ? { ...line, amount: settlement.remaining }
                        : line;
                    })
                  )
                }
                methods={types.map(({ givesChange, id, label }) => ({
                  value: id,
                  label,
                  givesChange: givesChange && operation === "sale",
                }))}
                detail={(line, change) => {
                  const type = typeOf(line.method);
                  if (type === undefined) return null;
                  if (type.kind === "goods")
                    return (
                      <GoodsFields
                        kind={type.id as "scrap" | "coin"}
                        goods={more[line.id]?.goods ?? NO_GOODS}
                        onChange={(goods) =>
                          tell(line.id, { goods, worth: null })
                        }
                        onValue={(value) => {
                          tell(line.id, { worth: value });
                          // The amount of other grams is no amount of these.
                          change({
                            amount:
                              value === null ? null : Math.min(value, total),
                          });
                        }}
                        onRead={(read) => tell(line.id, { read })}
                      />
                    );
                  if (type.kind === "debt")
                    return (
                      <Field label="Ödeme tarihi">
                        {(props) => (
                          <DateField
                            {...props}
                            min={today()}
                            value={more[line.id]?.dueOn ?? ""}
                            onChange={(event) =>
                              tell(line.id, { dueOn: event.target.value })
                            }
                          />
                        )}
                      </Field>
                    );
                  return isForeign(type) && type.rate !== null ? (
                    <Field
                      label={operation === "sale" ? "Alınan" : "Verilen"}
                      hint={`1 ${currencyLabelOf(type.currency)} = ${formatMoney(Math.round(type.rate / 10_000))}`}
                    >
                      {(props) => (
                        <ScaledInput
                          {...props}
                          scaleDigits={minorUnitOf(type.currency)}
                          min={0}
                          suffix={currencyLabelOf(type.currency)}
                          value={givenOf(line)}
                          onChange={(foreign) => {
                            tell(line.id, { foreign });
                            change({ amount: inLira(foreign ?? 0, type) });
                          }}
                        />
                      )}
                    </Field>
                  ) : null;
                }}
              />
            </div>
          </FormGridItem>
        )}
        {hasDebt && whose !== null && (
          <FormGridItem span={12}>{whose}</FormGridItem>
        )}
        {question.alert === null ? null : (
          <FormGridItem span={12}>{question.alert}</FormGridItem>
        )}
        {warning !== null && (
          <>
            <FormGridItem span={12}>
              <Alert tone="warning" variant="inline">
                {warning}
              </Alert>
            </FormGridItem>
            <FormGridItem span={12}>
              <Field label="Neden" isRequired error={problems.reason}>
                {(props) => (
                  <Input
                    {...props}
                    autoFocus
                    maxLength={300}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
          </>
        )}
        {idAsked?.required === true && (
          <IdentityFields
            asked={idAsked}
            identity={identity}
            onChange={setIdentity}
            photos={requestId}
            onPhoto={(attachment) =>
              setIdentity((typed) => ({ ...typed, attachment }))
            }
            problems={problems}
          />
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Asked, Goods, Paid, PayType };
export { GoodsFields, isWeighed, NO_GOODS, PayDialog };
