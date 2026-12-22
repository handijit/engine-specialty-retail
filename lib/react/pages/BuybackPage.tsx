import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  useNavigation,
  Wizard,
  WriteButton,
} from "@handijitcom/app-kit/react";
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
import { GoodsFields, NO_GOODS, PayDialog } from "../pay";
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
  offer: null,
});
const paidFor = ({ offer, value }: Item): number => offer ?? value ?? 0;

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
          onChange={(goods) => onChange({ goods, offer: null })}
          onValue={(value) => onChange({ value })}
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

/** Hurda alım: who brings it, what it weighs and is worth, then how the shop pays. */
const BuybackPage: FC = () => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const { customers } = useKinds();
  const openDrawer = useDrawer();
  const [contact, setContact] = useState<string | null>(null);
  const [staff, setStaff] = useState<string | null>(null);
  const [items, setItems] = useState<readonly Item[]>([first(1)]);
  const [isPaying, setPaying] = useState(false);
  // The purchase just made: its page opens once the wizard has nothing left to lose.
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (done !== null) navigation.replace({ view: "sale", id: done });
  }, [done, navigation]);
  const keys = useRef(1);
  const total = items.reduce((sum, item) => sum + paidFor(item), 0);
  return (
    <>
      <Wizard
        title={term("buybackMenu")}
        testId="buyback-wizard"
        finishLabel="Ödemeye geç"
        isDirty={
          done === null &&
          (contact !== null ||
            staff !== null ||
            items.length > 1 ||
            items.some(({ goods }) => goods !== NO_GOODS))
        }
        onCancel={() => navigation.navigate({ view: "today" })}
        onFinish={() => setPaying(true)}
        steps={[
          {
            id: "person",
            label: "Getiren",
            description:
              "Eşiğin üstündeki alımda kimliği ödeme sırasında sorulur.",
            isOptional: true,
            render: () => (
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
                  <StaffField
                    label={term("cashier")}
                    value={staff}
                    onChange={setStaff}
                  />
                </FormGridItem>
              </FormGrid>
            ),
          },
          {
            id: "gold",
            label: "Tartı ve değer",
            validate: () =>
              items.some((item) => item.value === null || paidFor(item) <= 0)
                ? "Alınan altını seçip tartın."
                : null,
            render: () => (
              <>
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
                            setItems((all) =>
                              all.filter(({ key }) => key !== item.key)
                            )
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
                <TotalsList
                  items={[
                    {
                      term: "Ödenecek toplam",
                      description: formatMoney(total),
                      isTotal: true,
                    },
                  ]}
                />
              </>
            ),
          },
        ]}
      />
      {isPaying ? (
        <PayDialog
          title={`${formatMoney(total)} ödeme`}
          submitLabel="Ödemeyi yap"
          operation="purchase"
          total={total}
          contact={contact}
          person={term("customer").toLocaleLowerCase("tr-TR")}
          onClose={() => setPaying(false)}
          onPay={async ({ identity, payments, requestId }) => {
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
            });
            if (payments.some(({ method }) => method === "cash"))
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
