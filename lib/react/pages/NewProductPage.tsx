import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  useNavigation,
} from "@handijitcom/app-kit/react";
import {
  createRecordClient,
  RecordForm,
  recordTerms,
} from "@handijitcom/app-kit/records";
import type { AnyRecordDefinition } from "@handijitcom/app-kit/records";
import { PRODUCT } from "@handijitcom/engine-specialty-retail";
import type { FC } from "react";
import { useMemo, useState } from "react";

import type { Page } from "../kit";
import { useProgram, useSector } from "../program-context";
import type { Route } from "../routes";
import { useLanding } from "../use-landing";

/** What a new card asks; the rest is written on its page when it is needed. */
const NEW_FIELDS = [
  "name",
  "barcode",
  "gold",
  "carat",
  "fineness",
  "price_key",
  "group",
  "sale_price",
  "purchase_price",
  "vat_rate",
  "unit",
  "tracking",
  "opening_stock",
  "critical",
  "shelf",
] as const satisfies readonly (keyof typeof PRODUCT.fields)[];

const GOLD_FIELDS = ["gold", "carat", "fineness", "price_key"] as const;

/** Yeni ürün: a card whose barcode may have come from the scanner. */
const NewProductPage: FC<{ readonly barcode?: string }> = ({ barcode }) => {
  const navigation = useNavigation<Route>();
  const { land } = useLanding();
  const { call, client, term, terms } = useEngine();
  const { hasGold } = useSector();
  const { flags, menu } = useProgram();
  const [round, setRound] = useState(0);
  const parts = useMemo(() => {
    const definition = {
      ...PRODUCT,
      fields: Object.fromEntries(
        [
          ...NEW_FIELDS.filter(
            (key) =>
              hasGold || !(GOLD_FIELDS as readonly string[]).includes(key)
          ),
          ...flags,
        ].map((key) => [
          key,
          key === "barcode" && round === 0 && barcode !== undefined
            ? { ...PRODUCT.fields.barcode, default: barcode }
            : PRODUCT.fields[key],
        ])
      ),
    } as unknown as AnyRecordDefinition;
    return {
      definition,
      terms: recordTerms(definition, terms),
      client: createRecordClient(definition, client.answer),
      options: async (_: string, search: string) =>
        (
          await call<Page<{ id: string; name: string }>>("catalog.group:list", {
            search,
            limit: 50,
          })
        ).rows.map(({ id, name }) => ({ value: id, label: name })),
    };
  }, [barcode, call, client, flags, hasGold, round, terms]);
  const hasPage = menu.includes("products");
  return (
    <RecordPage
      testId="new-product"
      title="Yeni ürün"
      back={{
        label: term(hasPage ? "productsMenu" : "unitsMenu"),
        onClick: () =>
          navigation.navigate(
            hasPage ? { view: "products" } : { view: "units", tab: "products" }
          ),
      }}
      tabs={[
        {
          id: "card",
          label: "Ürün bilgileri",
          frame: "cards",
          content: (
            <ContentCard title="Ürün bilgileri">
              <RecordForm
                key={round}
                {...parts}
                row={null}
                onSaved={({ andNew, row }) =>
                  andNew
                    ? setRound((value) => value + 1)
                    : land(() =>
                        navigation.replace({ view: "product", id: row.id })
                      )
                }
              />
            </ContentCard>
          ),
        },
      ]}
    />
  );
};

export { NewProductPage };
