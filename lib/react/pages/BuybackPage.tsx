import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  NewRecordPage,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import {
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  MoneyInput,
  toast,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useEffect, useRef, useState } from "react";

import { useDrawer } from "../devices";
import { GoodsFields, isWeighed, NO_GOODS, PayDialog } from "../pay";
import type { Goods } from "../pay";
import { PersonField, StaffField, useKinds } from "../people";
import type { Route } from "../routes";

type Kind = "scrap" | "coin";
type Item = {
  readonly key: number;
  readonly kind: Kind;
  readonly goods: Goods;
  /** What it is worth at the day's price; null until it is weighed. */
  readonly value: number | null;
  /** How far that worth is read. */
  readonly read: FormRead | null;
  /** What the shop pays instead of it. */
  readonly offer: number | null;
};
const KINDS = [
  { value: "scrap", label: "Hurda" },
  { value: "coin", label: "Sarrafiye" },
] as const;
const first = (key: number): Item => ({
  key,
  kind: "scrap",
  goods: NO_GOODS,
  value: null,
  read: null,
  offer: null,
});
/** What is paid for it; null until it is typed or the gold is valued. */
const paidFor = ({ offer, value }: Item): number | null => offer ?? value;

const ItemCard = ({
  item,
  onChange,
  onRemove,
  position,
}: {
  readonly item: Item;
  readonly position: number;
  readonly onChange: (patch: Partial<Item>) => void;
  /** Undefined for the only one. */
  readonly onRemove: (() => void) | undefined;
}): ReactElement => (
  <ContentCard
    title={`${String(position)}. altın`}
    {...(onRemove === undefined
      ? {}
      : {
          actions: (
            <WriteButton
              type="button"
              size={UISize.SMALL}
              variant={UIVariant.GHOST}
              aria-label={`${String(position)}. altını çıkar`}
              onClick={onRemove}
            >
              Çıkar
            </WriteButton>
          ),
        })}
  >
    <FormGrid>
      <FormGridItem span={12}>
        <Field label="Tür">
          {({ id }) => (
            <ChipGroup<Kind>
              id={id}
              label="Tür"
              value={item.kind}
              onChange={(kind) => {
                if (kind !== null && kind !== item.kind)
                  onChange({ kind, goods: NO_GOODS, value: null, offer: null });
              }}
              options={[...KINDS]}
            />
          )}
        </Field>
      </FormGridItem>
      <FormGridItem span={12}>
        <GoodsFields
          kind={item.kind}
          goods={item.goods}
          onChange={(goods) => onChange({ goods, value: null, offer: null })}
          onValue={(value) => onChange({ value })}
          onRead={(read) => onChange({ read })}
        />
      </FormGridItem>
      <FormGridItem span={6}>
        <Field
          label="Ödenecek"
          hint="Boş bırakırsanız günün fiyatına göre ödenir."
        >
          {(props) => (
            <MoneyInput
              {...props}
              minorDigits={2}
              currency="TL"
              value={item.offer}
              onChange={(offer) => onChange({ offer })}
              placeholder={
                item.value === null
                  ? ""
                  : formatMoney(item.value).replace(/[^\d.,]/g, "")
              }
            />
          )}
        </Field>
      </FormGridItem>
    </FormGrid>
  </ContentCard>
);

/** Hurda alım on one screen: what is brought, weighs and is worth, and from whom; then the payment. */
const BuybackPage: FC = () => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const { customers } = useKinds();
  const openDrawer = useDrawer();
  const [contact, setContact] = useState<string | null>(null);
  const [staff, setStaff] = useState<string | null>(null);
  const [items, setItems] = useState<readonly Item[]>([first(1)]);
  const [isPaying, setPaying] = useState(false);
  // The purchase just made: its page opens once the form has nothing left to lose.
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (done !== null) navigation.replace({ view: "sale", id: done });
  }, [done, navigation]);
  const keys = useRef(1);
  const total = items.reduce((sum, item) => sum + (paidFor(item) ?? 0), 0);
  const unknown = items.filter((item) => paidFor(item) === null);
  return (
    <>
      <NewRecordPage
        title={term("buybackMenu")}
        testId="buyback-page"
        saveLabel="Ödemeye geç"
        isDirty={
          done === null &&
          (contact !== null ||
            staff !== null ||
            // A gold added and left empty is nothing to lose.
            items.some(
              ({ goods, offer }) => goods !== NO_GOODS || offer !== null
            ))
        }
        onCancel={() => navigation.navigate({ view: "today" })}
        onSave={() => setPaying(true)}
        reads={items.flatMap(({ read }) => (read === null ? [] : [read]))}
        validate={() =>
          items.some(({ goods }) => !isWeighed(goods))
            ? "Alınan altını seçip tartın."
            : items.some((item) => (paidFor(item) ?? 0) <= 0)
              ? "Ödenecek tutarı yazın."
              : null
        }
        summary={
          <TotalsList
            items={[
              {
                term: "Ödenecek toplam",
                // A gold whose worth is not known is not one that costs nothing.
                description:
                  unknown.length === 0
                    ? formatMoney(total)
                    : unknown.some(({ read }) => read?.isLoading === true)
                      ? "Hesaplanıyor"
                      : "–",
                isTotal: true,
              },
            ]}
          />
        }
      >
        {items.map((item, at) => (
          <ItemCard
            key={item.key}
            item={item}
            position={at + 1}
            onChange={(patch) =>
              setItems((all) =>
                all.map((each) =>
                  each.key === item.key ? { ...each, ...patch } : each
                )
              )
            }
            onRemove={
              items.length === 1
                ? undefined
                : () =>
                    setItems((all) => all.filter(({ key }) => key !== item.key))
            }
          />
        ))}
        <div className="retail-chosen__actions">
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => {
              keys.current += 1;
              setItems([...items, first(keys.current)]);
            }}
          >
            Altın ekle
          </WriteButton>
        </div>
        <FormGrid>
          <FormGridItem span={6}>
            <PersonField
              label={term("customer")}
              kinds={customers}
              placeholder="Seçilmedi"
              value={contact}
              onChange={setContact}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <StaffField value={staff} onChange={setStaff} />
          </FormGridItem>
        </FormGrid>
      </NewRecordPage>
      {isPaying ? (
        <PayDialog
          title={`${formatMoney(total)} ödeme`}
          submitLabel="Ödemeyi yap"
          operation="purchase"
          total={total}
          contact={contact}
          values={items.map(({ goods, offer }) => [goods, offer])}
          person={term("customer").toLocaleLowerCase("tr-TR")}
          onClose={() => setPaying(false)}
          onPay={async ({ accept, identity, payments, requestId }) => {
            const { id } = await call<{ id: string }>("pos.buyback", {
              requestId,
              contact,
              staff,
              items: items.map(({ goods, offer }) => ({
                ...goods,
                loss: goods.loss ?? 0,
                amount: offer,
              })),
              payments,
              identity,
              accept,
            });
            if (payments.some(({ method }) => method === "cash"))
              // eslint-disable-next-line handijit/no-dropped-press -- the payment is written: the drawer opens beside it
              void openDrawer();
            toast.success("Alım kaydedildi.", {
              action: {
                label: "Fişi yazdır",
                onClick: () =>
                  void print({ output: "buyback-slip", record: id }),
              },
            });
            setDone(id);
          }}
        />
      ) : null}
    </>
  );
};

export { BuybackPage };
