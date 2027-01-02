import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  PatternState,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  useOpen,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatNumber,
  formatPercent,
  Input,
  Progress,
  ScaledInput,
  SegmentedControl,
  Select,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns } from "../cells";
import { useBulkPriceRun } from "../bulk-price-run";
import { GroupField, Outcome } from "../groups-field";
import { cutFooter, price, PriceField, useRun } from "../kit";
import type { Route } from "../routes";
import { ChosenBar, useSelection } from "../selection";
import { useSettled } from "../use-settled";

type Change = {
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly before: number | null;
  readonly after: number;
};
type Suggested = Change & { readonly cost: number; readonly target: number };
type Preview = {
  readonly total: number;
  readonly unpriced: number;
  readonly rows: readonly Change[];
};

const STEPS = [
  { value: "1", label: "Kuruşuna" },
  { value: "5", label: "5 kuruşa" },
  { value: "25", label: "25 kuruşa" },
  { value: "50", label: "50 kuruşa" },
  { value: "100", label: "1 liraya" },
] as const;

const ChangeTable = ({
  extra = [],
  label,
  rows,
  bulkBar,
  first = [],
}: {
  readonly label: string;
  readonly rows: readonly Change[];
  readonly first?: Parameters<typeof DataTable<Change>>[0]["columns"];
  readonly extra?: Parameters<typeof DataTable<Change>>[0]["columns"];
  readonly bulkBar?: ReactElement | undefined;
}): ReactElement => {
  const open = useOpen<Route>();
  return (
    <DataTable<Change>
      label={label}
      rows={[...rows]}
      getRowKey={({ product }) => product}
      bulkBar={bulkBar}
      columns={readColumns<Change>("computed", [
        ...first,
        {
          key: "name",
          isWrapped: true,
          label: "Ürün",
          isAlwaysVisible: true,
          render: ({ name, product }) => (
            <Reference text={name} onOpen={open("product", product)} />
          ),
        },
        { key: "code", label: "Kod", render: ({ code }) => code },
        ...extra,
        {
          key: "before",
          label: "Şimdiki fiyat",
          isMoney: true,
          isAlwaysVisible: true,
          render: ({ before }) => price(before),
        },
        {
          key: "after",
          label: "Yeni fiyat",
          isMoney: true,
          isAlwaysVisible: true,
          render: ({ after }) => price(after),
        },
      ])}
    />
  );
};

/** How far the change under way is; the page may be left meanwhile. */
const RunCard: FC = () => {
  const { isStopped, resume, run } = useBulkPriceRun();
  const { done, isUndo, total } = run as NonNullable<typeof run>;
  const count = `${formatNumber(done)} / ${formatNumber(total)} ürün`;
  return (
    <ContentCard
      title={isUndo ? "Fiyatlar geri alınıyor" : "Fiyatlar değişiyor"}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Progress
            label="Değişen ürünler"
            value={done}
            max={total}
            valueText={count}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Outcome>
            {isStopped
              ? `${count} bitti, sonra durdu. Kalanı için Devam et'e basın.`
              : `${count} bitti. Bu sırada başka ekranda çalışabilirsiniz.`}
          </Outcome>
        </FormGridItem>
        {isStopped ? (
          <FormGridItem span={12}>
            <WriteButton
              type="button"
              variant={UIVariant.PRIMARY}
              onClick={resume}
            >
              Devam et
            </WriteButton>
          </FormGridItem>
        ) : null}
      </FormGrid>
    </ContentCard>
  );
};

/** Oranla ya da tutarla: a percent or an amount for a group, a brand; seen before it is done. */
const ByRate: FC = () => {
  const { call } = useEngine();
  const { round, run, start } = useBulkPriceRun();
  const [group, setGroup] = useState<string | null>(null);
  const [brand, setBrand] = useState("");
  const [direction, setDirection] = useState<"up" | "down">("up");
  const [kind, setKind] = useState<"percent" | "amount">("percent");
  const [percent, setPercent] = useState<number | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [step, setStep] = useState<(typeof STEPS)[number]["value"]>("5");
  const settledBrand = useSettled(brand.trim());
  const size = kind === "percent" ? percent : amount;
  const sign = direction === "up" ? 1 : -1;
  const input =
    size === null || size === 0 || (group === null && settledBrand === "")
      ? null
      : {
          groups: group === null ? [] : [group],
          brand: settledBrand,
          step: Number(step),
          change:
            kind === "percent"
              ? { kind, percent: sign * size }
              : { kind, amount: sign * size },
        };
  const preview = useLoad(
    () =>
      input === null
        ? Promise.resolve(null)
        : call<Preview>("pricing.bulkChange.preview", input),
    [JSON.stringify(input), round]
  );
  const { data } = preview;
  if (run !== null) return <RunCard />;
  return (
    <>
      <ContentCard title="Ne değişecek">
        <FormGrid>
          <FormGridItem span={6}>
            <GroupField
              value={group}
              onChange={setGroup}
              placeholder="Grup seçin"
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Marka" hint="Grup yerine ya da grupla birlikte">
              {(props) => (
                <Input
                  {...props}
                  maxLength={120}
                  value={brand}
                  onChange={(event) => setBrand(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={6}>
            <SegmentedControl
              label="Yön"
              value={direction}
              onChange={setDirection}
              options={[
                { value: "up", label: "Zam" },
                { value: "down", label: "İndirim" },
              ]}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <SegmentedControl
              label="Değişiklik biçimi"
              value={kind}
              onChange={setKind}
              options={[
                { value: "percent", label: "Yüzde" },
                { value: "amount", label: "Tutar" },
              ]}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            {kind === "percent" ? (
              <Field label="Oran" isRequired>
                {(props) => (
                  <ScaledInput
                    {...props}
                    scaleDigits={2}
                    minFractionDigits={0}
                    min={0}
                    prefix="%"
                    value={percent}
                    onChange={setPercent}
                  />
                )}
              </Field>
            ) : (
              <PriceField
                isRequired
                label="Tutar"
                value={amount}
                onChange={setAmount}
              />
            )}
          </FormGridItem>
          <FormGridItem span={6}>
            <Field label="Yuvarlama">
              {(props) => (
                <Select
                  {...props}
                  label="Yuvarlama"
                  value={step}
                  onChange={setStep}
                  options={[...STEPS]}
                />
              )}
            </Field>
          </FormGridItem>
        </FormGrid>
      </ContentCard>
      <TableCard
        title="Önizleme"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.PRIMARY}
            reads={[preview]}
            // A brand still being typed is not the one whose prices are on the screen.
            isLoading={settledBrand !== brand.trim()}
            disabled={data === null || data.total === 0}
            disabledReason="Önce grubu ya da markayı ve oranı yazın."
            onClick={() => start(input)}
          >
            Fiyatları değiştir
          </WriteButton>
        }
      >
        <PatternState
          isLoading={preview.isLoading && input !== null}
          error={preview.error}
          onRetry={preview.reload}
          isEmpty={data === null || data.total === 0}
          empty={
            data === null
              ? {
                  title: "Grup ya da marka seçip oranı yazın.",
                  description:
                    "Yeni fiyatları burada görüp sonra onaylarsınız.",
                }
              : { title: "Bu seçimde fiyatı değişecek ürün yok." }
          }
        >
          {data === null ? null : (
            <>
              <Outcome>
                {`${formatNumber(data.total)} ürünün fiyatı değişecek${
                  data.rows.length < data.total
                    ? `, ilk ${formatNumber(data.rows.length)} tanesi aşağıda`
                    : ""
                }.${data.unpriced > 0 ? ` Fiyatı olmayan ${formatNumber(data.unpriced)} ürün değişmez.` : ""}`}
              </Outcome>
              <ChangeTable label="Yeni fiyatlar" rows={data.rows} />
            </>
          )}
        </PatternState>
      </TableCard>
    </>
  );
};

/** Hedef kâra göre: what each product should cost by its group's margin; taken one by one or all. */
const ByMargin: FC = () => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const { isBusy, run } = useRun();
  const [group, setGroup] = useState<string | null>(null);
  const load = useLoad(
    () =>
      call<{ total: number; rows: readonly Suggested[] }>("pricing.suggest", {
        groups: group === null ? [] : [group],
      }),
    [group]
  );
  const rows = load.data?.rows ?? [];
  const selection = useSelection<Suggested>(
    rows,
    ({ product }) => product,
    ({ name }) => name
  );
  const apply = async (chosen: readonly Suggested[]): Promise<void> => {
    await run(
      "pricing.setPrices",
      { rows: chosen.map(({ after, product }) => ({ product, price: after })) },
      {
        done: `${formatNumber(chosen.length)} ürünün fiyatı değişti.`,
        onUndone: load.reload,
      }
    );
    selection.clear();
    load.reload();
  };
  return (
    <TableCard
      title="Önerilen fiyatlar"
      toolbar={
        <div className="retail-group-filter">
          <GroupField value={group} onChange={setGroup} />
        </div>
      }
      {...cutFooter(
        rows.length,
        load.data?.total ?? 0,
        "Fiyatını değiştirdikçe sıradakiler gelir; grup seçerek de daraltabilirsiniz."
      )}
    >
      <PatternState
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={rows.length === 0}
        empty={{
          title: "Önerilecek fiyat yok.",
          description:
            "Öneri için ürünün alış fiyatı ve grubunun hedef kârı yazılı olmalı.",
          action: (
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              onClick={() =>
                navigation.navigate({ view: "products", tab: "rules" })
              }
            >
              Hedef kârları aç
            </WriteButton>
          ),
        }}
      >
        <ChangeTable
          label="Önerilen fiyatlar"
          rows={rows}
          first={[selection.column as never]}
          extra={[
            {
              key: "cost",
              label: "Alış fiyatı",
              isMoney: true,
              render: (row) => price((row as Suggested).cost),
            },
            {
              key: "target",
              label: "Hedef kâr",
              isNumeric: true,
              render: (row) => formatPercent((row as Suggested).target / 100),
            },
          ]}
          bulkBar={
            selection.chosen.length === 0 ? undefined : (
              <ChosenBar count={selection.chosen.length}>
                <WriteButton
                  type="button"
                  variant={UIVariant.PRIMARY}
                  isLoading={isBusy}
                  onClick={() => void apply(selection.chosen)}
                >
                  Seçilenlerin fiyatını değiştir
                </WriteButton>
              </ChosenBar>
            )
          }
        />
      </PatternState>
    </TableCard>
  );
};

/** Toplu fiyat değiştir: by a rate or by the margin aimed at. */
const BulkPricesPage: FC<{ readonly tab?: string }> = ({ tab = "rate" }) => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  return (
    <RecordPage
      testId="bulk-prices"
      title="Toplu fiyat değiştir"
      back={{
        label: term("productsMenu"),
        onClick: () => navigation.navigate({ view: "products" }),
      }}
      activeTabId={tab}
      onTabChange={(id) => navigation.replace({ view: "bulk-prices", tab: id })}
      tabs={[
        {
          id: "rate",
          label: "Oranla ya da tutarla",
          frame: "cards",
          content: <ByRate />,
        },
        {
          id: "suggest",
          label: "Hedef kâra göre",
          frame: "cards",
          content: <ByMargin />,
        },
      ]}
    />
  );
};

export { BulkPricesPage };
