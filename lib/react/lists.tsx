import {
  RecordListSettings,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  MARGIN_ROUNDINGS,
  CARATS,
  ID_OPERATIONS,
  PRICE_RULE_KINDS,
  RESTRICTION_KINDS,
  NUMBERED_DOCUMENTS,
  WAREHOUSE_KINDS,
} from "@handijitcom/engine-specialty-retail";
import { vatText } from "@handijitcom/domain-product";
import type { ProductVat } from "@handijitcom/domain-product";
import {
  Chip,
  FormGrid,
  FormGridItem,
  formatDate,
  formatMoney,
  formatNumber,
  formatPercent,
} from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";
import { X } from "react-bootstrap-icons";

import { GroupField } from "./groups-field";
import { labelOf, ProductPicker } from "./kit";
import type { Page } from "./kit";

// The small lists of the pages' tabs (TASARIM section 2): each row changed in a dialog.

const GroupList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly name: string;
    readonly vat: ProductVat;
    readonly product_count: number;
  }>
    record="product_group"
    label="Ürün grupları"
    addLabel="Yeni ürün grubu"
    emptyMessage="Henüz ürün grubu yok."
    fields={["name", "parent", "vat_rate", "exemption"]}
    columns={[
      {
        key: "name",
        label: "Grup",
        isAlwaysVisible: true,
        render: ({ name }) => name,
      },
      {
        key: "vat_rate",
        label: "KDV",
        isNumeric: true,
        render: ({ vat }) => vatText(vat),
      },
      {
        key: "count",
        readOnly: "computed",
        label: "Ürün",
        isNumeric: true,
        render: ({ product_count }) => formatNumber(product_count),
      },
    ]}
  />
);

const ScaleLabelList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly name: string;
    readonly prefix: string;
    readonly measure: string;
  }>
    record="barcode_rule"
    label="Tartı etiketleri"
    addLabel="Yeni tartı etiketi"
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

const PriceRuleList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly scopes: readonly Scope[];
    readonly active: boolean;
  }>
    record="price_rule"
    label="Fiyat kuralları"
    addLabel="Yeni fiyat kuralı"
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
        readOnly: "page",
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

const MarginList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly group_name: string;
    readonly target: number;
    readonly rounding: string;
  }>
    record="margin_target"
    label="Hedef kârlar"
    addLabel="Yeni hedef kâr"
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

const QuickKeyList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly page: number;
    readonly position: number;
    readonly label: string | null;
    readonly product_name: string;
  }>
    record="quick_key"
    label="Hızlı tuşlar"
    addLabel="Yeni hızlı tuş"
    emptyMessage="Henüz hızlı tuş yok. Barkodsuz ürünleri satış ekranında tuşa koyun."
    columns={[
      {
        key: "place",
        readOnly: "page",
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

/** Ayarlar › Belge serileri: the letters a document's number starts with. */
const SeriesList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly prefix: string;
    readonly name: string;
    readonly document_type: string;
    readonly is_default: boolean;
    readonly is_e_invoice: boolean;
    readonly is_active: boolean;
  }>
    record="series"
    label="Belge serileri"
    addLabel="Yeni belge serisi"
    emptyMessage="Henüz belge serisi yok."
    columns={[
      {
        key: "prefix",
        label: "Seri",
        isAlwaysVisible: true,
        render: ({ prefix }) => prefix,
      },
      { key: "name", label: "Ad", render: ({ name }) => name },
      {
        key: "document_type",
        label: "Belge türü",
        render: ({ document_type }) =>
          labelOf(NUMBERED_DOCUMENTS, document_type),
      },
      {
        key: "use",
        readOnly: "page",
        label: "Kullanımı",
        render: ({ is_active, is_default, is_e_invoice }) =>
          !is_active
            ? "Kullanımda değil"
            : is_e_invoice
              ? "e-Fatura mükelleflerine"
              : is_default
                ? "Kendiliğinden seçilir"
                : "–",
      },
    ]}
  />
);

const WarehouseList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly value: number;
  }>
    record="warehouse"
    label="Depolar"
    addLabel="Yeni depo"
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

const RestrictionList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly message: string;
    readonly active: boolean;
  }>
    record="restriction"
    label="Satış kısıtları"
    addLabel="Yeni satış kısıtı"
    emptyMessage="Kısıt yoksa her ürün her saatte satılır."
    fields={[
      "code",
      "name",
      "kind",
      "scope",
      "flag",
      "group",
      "product",
      "time_from",
      "time_to",
      "required_fields",
      "message",
    ]}
    more={["days", "valid_from", "valid_to", "active"]}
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
        render: ({ kind }) => labelOf(RESTRICTION_KINDS, kind),
      },
      {
        key: "message",
        label: "Kasada görünen uyarı",
        render: ({ message }) => message,
      },
      {
        key: "active",
        label: "Kullanımda",
        render: ({ active }) => (active ? "Evet" : "Hayır"),
      },
    ]}
  />
);

/** İşçilik tablosu: the milyem over the carat's own, by group and carat. */
const LabourList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly group_name: string | null;
    readonly carat: string;
    readonly sell: number;
    readonly least: number;
  }>
    record="labour"
    label="İşçilik tablosu"
    addLabel="Yeni işçilik"
    emptyMessage="Henüz işçilik yok. Takının fiyatı has fiyatı ve bu tablodan hesaplanır."
    fields={["group", "carat", "sell", "least"]}
    columns={[
      {
        key: "group",
        label: "Grup",
        isAlwaysVisible: true,
        render: ({ group_name }) => group_name ?? "Bütün gruplar",
      },
      {
        key: "carat",
        label: "Ayar",
        isAlwaysVisible: true,
        render: ({ carat }) => labelOf(CARATS, carat),
      },
      {
        key: "sell",
        label: "Satış milyemi",
        isNumeric: true,
        isAlwaysVisible: true,
        render: ({ sell }) => formatNumber(sell),
      },
      {
        key: "least",
        label: "En düşük milyem",
        isNumeric: true,
        render: ({ least }) => (least === 0 ? "–" : formatNumber(least)),
      },
    ]}
  />
);

const IdRuleList = (): ReactElement => (
  <RecordListSettings<{
    readonly id: string;
    readonly valid_from: string;
    readonly operation: string;
    readonly threshold: number;
    readonly source_note: string;
  }>
    record="id_rule"
    label="Kimlik kuralları"
    addLabel="Yeni kimlik kuralı"
    emptyMessage="Kural yoksa hiçbir işlemde kimlik sorulmaz."
    fields={[
      "valid_from",
      "operation",
      "threshold",
      "national_id",
      "image",
      "source_note",
    ]}
    more={["address", "phone"]}
    columns={[
      {
        key: "valid_from",
        label: "Başlangıç",
        isAlwaysVisible: true,
        render: ({ valid_from }) => formatDate(valid_from),
      },
      {
        key: "operation",
        label: "İşlem",
        render: ({ operation }) => labelOf(ID_OPERATIONS, operation),
      },
      {
        key: "threshold",
        label: "Eşik tutar",
        isMoney: true,
        isAlwaysVisible: true,
        render: ({ threshold }) => formatMoney(threshold),
      },
      {
        key: "source_note",
        label: "Dayanak",
        render: ({ source_note }) => source_note,
      },
    ]}
  />
);

export {
  GroupList,
  IdRuleList,
  LabourList,
  MarginList,
  PriceRuleList,
  QuickKeyList,
  RestrictionList,
  ScaleLabelList,
  SeriesList,
  WarehouseList,
};
