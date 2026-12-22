import {
  RecordListSettings,
  useEngine,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import { WholeNumberInput } from "@handijitcom/app-kit/react";
import {
  LABEL_SIZES,
  MARGIN_ROUNDINGS,
  PRICE_RULE_KINDS,
  SETTING,
  WAREHOUSE_KINDS,
} from "@handijitcom/engine-specialty-retail";
import {
  Chip,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  formatNumber,
  formatPercent,
  MoneyInput,
  Select,
} from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";
import { X } from "react-bootstrap-icons";

import { GroupField } from "../groups-field";
import { labelOf, ProductPicker } from "../kit";
import type { Page } from "../kit";

type Saved = {
  readonly content: ReactElement;
  readonly onSave: () => Promise<void>;
  readonly isDirty: boolean;
  readonly isSaving: boolean;
};

const GroupSettings = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly name: string;
    readonly product_count: number;
  }>
    record="product_group"
    label="Ürün grupları"
    addLabel="Ürün grubu ekle"
    emptyMessage="Henüz ürün grubu yok."
    fields={["name", "parent"]}
    columns={[
      {
        key: "name",
        label: "Grup",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "count",
        label: "Ürün",
        isNumeric: true,
        render: ({ product_count }) => formatNumber(product_count),
      },
    ]}
  />
);

const ScaleLabelSettings = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly name: string;
    readonly prefix: string;
    readonly measure: string;
  }>
    record="barcode_rule"
    label="Tartı etiketleri"
    addLabel="Tartı etiketi ekle"
    emptyMessage="Henüz tartı etiketi yok. Terazi kendi etiketini basıyorsa ekleyin."
    columns={[
      {
        key: "name",
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "prefix",
        label: "Önek",
        isAlwaysVisible: true,
        render: ({ prefix }) => prefix,
      },
      {
        key: "measure",
        label: "Etikette yazan",
        render: ({ measure }) => (measure === "weight" ? "Gram" : "Tutar"),
      },
    ]}
  />
);

type Scope = { readonly type: "variant" | "group"; readonly record: string };

/** Kapsam: the products and groups a rule is for, chosen by name. */
const ScopesField = ({
  error,
  onChange,
  scopes,
}: {
  readonly scopes: readonly Scope[];
  readonly onChange: (scopes: readonly Scope[]) => void;
  readonly error: string | undefined;
}): ReactElement => {
  const { call } = useEngine();
  const products = scopes.filter(({ type }) => type === "variant");
  const names = useLoad(
    async () =>
      new Map([
        ...(
          await call<Page<{ id: string; name: string }>>("catalog.group:list", {
            limit: 1_000,
          })
        ).rows.map(({ id, name }) => [id, name] as const),
        ...(
          await Promise.all(
            products.map(({ record }) =>
              call<{ id: string; name: string }>("catalog.product:get", record)
            )
          )
        ).map(({ id, name }) => [id, name] as const),
      ]),
    [products.map(({ record }) => record).join()]
  );
  const add = (type: Scope["type"], record: string | null): void => {
    if (record !== null && !scopes.some((scope) => scope.record === record))
      onChange([...scopes, { type, record }]);
  };
  return (
    <FormGrid>
      <FormGridItem span={12}>
        <GroupField
          label="Hangi gruplarda"
          placeholder="Grup ekleyin"
          value={null}
          onChange={(group) => add("group", group)}
          error={error}
        />
      </FormGridItem>
      <FormGridItem span={12}>
        <ProductPicker
          label="Hangi ürünlerde"
          placeholder="Ürün ekleyin"
          value={null}
          onChange={(product) => add("variant", product)}
        />
      </FormGridItem>
      {scopes.length === 0 ? null : (
        <FormGridItem span={12}>
          <div className="retail-chosen__actions">
            {scopes.map((scope) => {
              const name = names.data?.get(scope.record) ?? "…";
              return (
                <Chip
                  key={scope.record}
                  isSelected
                  label={`Çıkar: ${name}`}
                  endIcon={<X />}
                  onClick={() =>
                    onChange(scopes.filter((each) => each !== scope))
                  }
                >
                  {name}
                </Chip>
              );
            })}
          </div>
        </FormGridItem>
      )}
    </FormGrid>
  );
};

type Renderers = NonNullable<
  ComponentProps<typeof RecordListSettings>["renderField"]
>;
const RULE_SPANS = { scopes: 12 } as const;
const RULE_FIELDS: Renderers = {
  scopes: ({ error, onChange, value }) => (
    <ScopesField
      scopes={(value ?? []) as readonly Scope[]}
      onChange={onChange}
      error={error}
    />
  ),
};

const PriceRuleSettings = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly scopes: readonly Scope[];
    readonly active: boolean;
  }>
    record="price_rule"
    label="Fiyat kuralları"
    addLabel="Fiyat kuralı ekle"
    emptyMessage="Kural yoksa her ürün kendi satış fiyatından satılır."
    fields={[
      "code",
      "name",
      "kind",
      "rounding",
      "manual_price",
      "scopes",
      "active",
    ]}
    spans={RULE_SPANS}
    renderField={RULE_FIELDS}
    columns={[
      {
        key: "name",
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "kind",
        label: "Fiyat",
        isAlwaysVisible: true,
        render: ({ kind }) => labelOf(PRICE_RULE_KINDS, kind),
      },
      {
        key: "scopes",
        label: "Ürün ve grup",
        isNumeric: true,
        render: ({ scopes }) => formatNumber(scopes.length),
      },
      {
        key: "active",
        label: "Kullanımda",
        render: ({ active }) => (active ? "Evet" : "Hayır"),
      },
    ]}
  />
);

const MarginSettings = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly group_name: string;
    readonly target: number;
    readonly rounding: string;
  }>
    record="margin_target"
    label="Hedef kârlar"
    addLabel="Hedef kâr ekle"
    emptyMessage="Henüz hedef kâr yok. Hedefi olan grubun fiyatı alışına göre önerilir."
    columns={[
      {
        key: "group",
        label: "Grup",
        isAlwaysVisible: true,
        render: ({ group_name }) => group_name,
      },
      {
        key: "target",
        label: "Hedef kâr",
        isNumeric: true,
        isAlwaysVisible: true,
        render: ({ target }) => formatPercent(target / 100),
      },
      {
        key: "rounding",
        label: "Yuvarlama",
        render: ({ rounding }) => labelOf(MARGIN_ROUNDINGS, rounding),
      },
    ]}
  />
);

const QuickKeySettings = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly page: number;
    readonly position: number;
    readonly label: string | null;
    readonly product_name: string;
  }>
    record="quick_key"
    label="Hızlı tuşlar"
    addLabel="Hızlı tuş ekle"
    emptyMessage="Henüz hızlı tuş yok. Barkodsuz ürünleri satış ekranında tuşa koyun."
    columns={[
      {
        key: "place",
        label: "Yeri",
        render: ({ page, position }) =>
          `${String(page)}. sayfa, ${String(position)}. tuş`,
      },
      {
        key: "product",
        label: "Ürün",
        isAlwaysVisible: true,
        render: ({ product_name }) => product_name,
      },
      {
        key: "label",
        label: "Tuştaki yazı",
        render: ({ label, product_name }) => label ?? product_name,
      },
    ]}
  />
);

const WarehouseSettings = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly value: number;
  }>
    record="warehouse"
    label="Depolar"
    addLabel="Depo ekle"
    emptyMessage="Henüz depo yok."
    columns={[
      {
        key: "name",
        label: "Ad",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "kind",
        label: "Tür",
        render: ({ kind }) => labelOf(WAREHOUSE_KINDS, kind),
      },
      {
        key: "value",
        label: "Stok değeri",
        isMoney: true,
        render: ({ value }) => formatMoney(value),
      },
    ]}
  />
);

const SIZE_FIELDS = [
  { key: SETTING.shelfLabel, label: "Raf etiketi" },
  { key: SETTING.discountLabel, label: "İndirim etiketi" },
  { key: SETTING.unitLabel, label: "Takı etiketi" },
] as const;

/** Etiket ölçüleri: the size of the roll in the printer, by the label's kind. */
const useLabelSettings = (): Saved => {
  const settings = useSettingsForm<Readonly<Record<string, string>>>({
    keys: SIZE_FIELDS.map(({ key }) => key),
    read: (values) => values as Readonly<Record<string, string>>,
    write: (form) => form,
    savedText: "Etiket ölçüleri kaydedildi.",
  });
  const { form, setForm } = settings;
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        {SIZE_FIELDS.map(({ key, label }) => (
          <FormGridItem key={key} span={4}>
            <Field label={label}>
              {(props) => (
                <Select
                  {...props}
                  label={label}
                  value={form?.[key] ?? null}
                  onChange={(size) => setForm({ ...form, [key]: size })}
                  options={(LABEL_SIZES[key] as readonly string[]).map(
                    (size) => ({
                      value: size,
                      label: `${size.replace("x", " x ")} mm`,
                    })
                  )}
                />
              )}
            </Field>
          </FormGridItem>
        ))}
      </FormGrid>
    ),
  };
};

type Limits = { readonly days: string; readonly difference: number | null };

/** Sınırlar: how far ahead an expiry is watched, and when a count's difference needs a reason. */
const useLimitSettings = (): Saved => {
  const settings = useSettingsForm<Limits>({
    keys: [SETTING.expiryDays, SETTING.countLimit],
    read: (values) => ({
      days: String(values[SETTING.expiryDays]),
      difference: values[SETTING.countLimit] as number,
    }),
    write: ({ days, difference }) => ({
      [SETTING.expiryDays]: Number(days),
      [SETTING.countLimit]: difference,
    }),
    check: ({ days, difference }): Record<string, string> => ({
      ...(Number(days) >= 1 && Number(days) <= 3_650
        ? {}
        : { days: "1 ile 3650 arasında bir gün sayısı yazın." }),
      ...(difference === null ? { difference: "Tutarı yazın." } : {}),
    }),
    savedText: "Sınırlar kaydedildi.",
  });
  const { errors, form, setForm } = settings;
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        <FormGridItem span={6}>
          <Field
            label="Son tarih uyarısı"
            hint="Son tarihine bu kadar gün kalan ürünler listelenir."
            error={errors["days"]}
          >
            {(props) => (
              <WholeNumberInput
                {...props}
                unit="gün"
                value={form?.days ?? ""}
                onChange={(days) => {
                  if (form !== null) setForm({ ...form, days });
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field
            label="Gerekçesiz sayım farkı"
            hint="Sayımın farkı bu tutarı geçince nedeni sorulur."
            error={errors["difference"]}
          >
            {(props) => (
              <MoneyInput
                {...props}
                minorDigits={2}
                currency="TL"
                value={form?.difference ?? null}
                onChange={(difference) => {
                  if (form !== null) setForm({ ...form, difference });
                }}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

export {
  GroupSettings,
  MarginSettings,
  PriceRuleSettings,
  QuickKeySettings,
  ScaleLabelSettings,
  useLabelSettings,
  useLimitSettings,
  WarehouseSettings,
};
