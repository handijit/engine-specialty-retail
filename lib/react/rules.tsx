import { useEngine, useSettingsForm } from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import { RulesPanel } from "@handijitcom/app-kit/react";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import { Field, FormGrid, FormGridItem, ScaledInput } from "@handijitcom/ui";
import type { ComponentProps, ReactElement } from "react";

import {
  IdRuleList,
  MarginList,
  PriceRuleList,
  RestrictionList,
} from "./lists";
import { useSector } from "./program-context";

// The "Kurallar" tabs (TASARIM section 2): each page's rules stand on that page.

/** A rule that is one number: its words, its unit and between what it stands. */
type NumberRule = {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
  /** What is written after it ("gün", "%"). */
  readonly unit: string;
  /** The digits kept after the comma. */
  readonly digits: number;
  readonly min: number;
  readonly max: number;
  readonly refusal: string;
};

const EXPIRY_DAYS: NumberRule = {
  key: SETTING.expiryDays,
  label: "Son tarih uyarısı",
  hint: "Son tarihine bu kadar gün kalan ürünler listelenir.",
  unit: "gün",
  digits: 0,
  min: 1,
  max: 3_650,
  refusal: "1 ile 3650 arasında bir gün sayısı yazın.",
};
const COUNT_LIMIT: NumberRule = {
  key: SETTING.countLimit,
  label: "Gerekçesiz sayım farkı",
  hint: "Sayımın farkı bu tutarı geçince nedeni sorulur.",
  unit: "TL",
  digits: 2,
  min: 0,
  max: 1e11,
  refusal: "Tutarı yazın.",
};
const DISCOUNT_LIMIT: NumberRule = {
  key: SETTING.discountLimit,
  label: "Nedensiz indirim sınırı",
  hint: "Satışta bundan fazla indirimde neden sorulur. Kişiye özel sınır çalışanın kaydındadır.",
  unit: "%",
  digits: 2,
  min: 0,
  max: 10_000,
  refusal: "0 ile 100 arasında bir oran yazın.",
};
const TOLERANCE: NumberRule = {
  key: SETTING.repairTolerance,
  label: "Gram toleransı",
  hint: "Takı atölyeden bundan farklı gramla dönünce uyarı çıkar.",
  unit: "g",
  digits: 4,
  min: 0,
  max: 100_000,
  refusal: "0 ile 10 gram arasında yazın.",
};
const REMINDER_DAYS: NumberRule = {
  key: SETTING.reminderDays,
  label: "Kaç gün önce hatırlatılsın",
  hint: "İlacı ya da raporu bu kadar gün içinde bitecek hasta hatırlatılır.",
  unit: "gün",
  digits: 0,
  min: 1,
  max: 365,
  refusal: "1 ile 365 arasında bir gün sayısı yazın.",
};

/** A card of numbers with its own "Kaydet". */
const useNumberRules = (rules: readonly NumberRule[]): SettingsSectionState => {
  const settings = useSettingsForm<Readonly<Record<string, number | null>>>({
    keys: rules.map(({ key }) => key),
    read: (values) =>
      Object.fromEntries(
        rules.map(({ key }) => [key, values[key] as number | null])
      ),
    write: (form) => form,
    check: (form) =>
      Object.fromEntries(
        rules.flatMap(({ key, max, min, refusal }) => {
          const value = form[key] ?? null;
          return value === null || value < min || value > max
            ? [[key, refusal]]
            : [];
        })
      ),
    savedText: "Kurallar kaydedildi.",
  });
  const { errors, form, setForm } = settings;
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        {rules.map(({ digits, hint, key, label, unit }) => (
          <FormGridItem key={key} span={6}>
            <Field label={label} hint={hint} error={errors[key]}>
              {(props) => (
                <ScaledInput
                  {...props}
                  scaleDigits={digits}
                  minFractionDigits={0}
                  suffix={unit}
                  value={form?.[key] ?? null}
                  onChange={(value) => {
                    if (form !== null) setForm({ ...form, [key]: value });
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        ))}
      </FormGrid>
    ),
  };
};

type Sections = ComponentProps<typeof RulesPanel>["sections"];
const PRICE_RULES: Sections[number] = {
  id: "price-rules",
  label: "Fiyat kuralları",
  description: "Resmî fiyatla satılan ya da elle fiyatı sınırlanan ürünler.",
  content: <PriceRuleList />,
};
const RESTRICTIONS: Sections[number] = {
  id: "restrictions",
  label: "Satış kısıtları",
  description: "Hangi ürün ne zaman ve hangi bilgiyle satılır.",
  content: <RestrictionList />,
};

/** The products' rules: their prices, what may not be sold, and from when they are watched. */
const ProductRules = (): ReactElement => {
  const { has } = useEngine();
  const { hasClaims, hasGold, isLoose } = useSector();
  const limits = useNumberRules([
    ...(has("expiry") ? [EXPIRY_DAYS] : []),
    COUNT_LIMIT,
  ]);
  return (
    <RulesPanel
      sections={[
        // A goldsmith's prices and their rules are on Fiyatlar.
        ...(hasGold ? [] : [PRICE_RULES]),
        ...(isLoose
          ? [
              {
                id: "margins",
                label: "Hedef kâr",
                description:
                  "Satış fiyatı, alış fiyatının üstüne bu oran eklenerek önerilir.",
                content: <MarginList />,
              },
            ]
          : []),
        ...(has("promotions") && !hasClaims ? [RESTRICTIONS] : []),
        { id: "limits", label: "Uyarı eşikleri", ...limits },
      ]}
    />
  );
};

const PriceRules = (): ReactElement => <RulesPanel sections={[PRICE_RULES]} />;

const IdentityRules = (): ReactElement => (
  <RulesPanel
    sections={[
      {
        id: "identity",
        label: "Kimlik kuralı",
        description:
          "Eşik değişince yeni bir kural ekleyin; eski işlemler eski kuralla kalır.",
        content: <IdRuleList />,
      },
    ]}
  />
);

const StaffRules = (): ReactElement => {
  const discount = useNumberRules([DISCOUNT_LIMIT]);
  return (
    <RulesPanel
      sections={[{ id: "discount", label: "İndirim", ...discount }]}
    />
  );
};

const JobRules = (): ReactElement => {
  const tolerance = useNumberRules([TOLERANCE]);
  return (
    <RulesPanel
      sections={[{ id: "tolerance", label: "Tartı farkı", ...tolerance }]}
    />
  );
};

const ClaimRules = (): ReactElement => {
  const reminders = useNumberRules([REMINDER_DAYS]);
  return (
    <RulesPanel
      sections={[
        RESTRICTIONS,
        { id: "reminders", label: "Hatırlatmalar", ...reminders },
      ]}
    />
  );
};

export {
  ClaimRules,
  IdentityRules,
  JobRules,
  PriceRules,
  ProductRules,
  StaffRules,
};
