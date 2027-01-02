import { today } from "@handijitcom/date";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  RecordPage,
  Reference,
  TableCard,
  useNavigation,
  useOpen,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  ConfirmDialog,
  DataTable,
  FormGrid,
  formatDate,
  formatMoney,
  formatPercent,
  formatPhone,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { CancelDialog } from "../action-dialog";
import { readColumns, useRecordColumns } from "../cells";
import { AccountTab, BalanceCard, useAccounts } from "../account-tab";
import {
  Fact,
  listFooter,
  price,
  tableFooter,
  useRun,
  knownTotal,
} from "../kit";
import { MergeDialog, useMergeBack } from "../merge-dialog";
import { useKinds, useOpeningFields } from "../people";
import { useProgram, useSector } from "../program-context";
import type { Route } from "../routes";
import { GoldMovementDialog, SettleAccountDialog } from "../settle";
import { usePages, useRows } from "../use-rows";

type Supplier = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly city: string | null;
  readonly district: string | null;
  readonly address: string | null;
  readonly tax_number: string | null;
  readonly tax_office: string | null;
  readonly e_invoice: boolean;
  readonly notes: string | null;
  /** Below zero the shop owes them. */
  readonly balance: number;
  readonly last_work: string;
  readonly last_total: number | null;
  readonly last_on: string | null;
};
const FIELDS = [
  "name",
  "phone",
  "email",
  "tax_number",
  "tax_office",
  "e_invoice",
  "address",
  "district",
  "city",
] as const;

/** Tedarikçiler: who the shop buys from. */
const SuppliersPage: FC = () => {
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const [isAdding, setAdding] = useState(false);
  const { suppliers } = useKinds();
  const opening = useOpeningFields("opening_payable");
  const { term } = useEngine();
  const list = useRows<Supplier>("party.contact", {
    search,
    filters: { kind: suppliers },
  });
  const inCells = useRecordColumns<Supplier>("contact", {
    onChanged: list.reload,
  });
  const add = {
    label: `Yeni ${term("supplier").toLocaleLowerCase("tr-TR")}`,
    isWrite: true,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        title={term("supplier.plural")}
        testId="suppliers"
        primaryAction={add}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad, telefon ya da vergi no",
        }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Henüz tedarikçi yok.",
          description:
            "Faturayla mal kabul yaparken tedarikçi kendiliğinden de eklenir.",
          action: add,
        }}
        {...listFooter(list)}
      >
        <DataTable<Supplier>
          label={term("supplier.plural")}
          rows={list.rows}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "supplier", id })
          }
          columns={inCells([
            {
              key: "name",
              isWrapped: true,
              label: term("supplier"),
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            {
              key: "balance",
              label: "Borcumuz",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ balance }) =>
                balance < 0 ? (
                  <strong>{formatMoney(-balance)}</strong>
                ) : balance > 0 ? (
                  `${formatMoney(balance)} alacağımız`
                ) : (
                  ""
                ),
            },
            {
              key: "last_work",
              isWrapped: true,
              label: "Son gelen mal",
              readOnly: "computed",
              render: ({ last_work }) => last_work,
            },
            {
              key: "last_total",
              label: "Son tutar",
              isMoney: true,
              readOnly: "computed",
              render: ({ last_total }) =>
                last_total ? formatMoney(last_total) : "",
            },
            {
              key: "last_on",
              label: "Son mal kabul",
              readOnly: "computed",
              render: ({ last_on }) =>
                last_on === null ? "" : formatDate(last_on),
            },
            {
              key: "phone",
              label: "Telefon",
              isAlwaysVisible: true,
              render: ({ phone }) => (phone === null ? "" : formatPhone(phone)),
            },
            {
              key: "tax_number",
              label: "Vergi no",
              render: ({ tax_number }) => tax_number ?? "",
            },
            {
              key: "city",
              label: "İl",
              render: ({ city }) => city ?? "",
            },
          ])}
        />
      </ListPage>
      {isAdding ? (
        <ProgramRecordDialog
          record="contact"
          title={add.label}
          size="standard"
          fields={[...FIELDS, ...opening]}
          initial={{ kind: suppliers[0] }}
          onClose={() => setAdding(false)}
          onSaved={({ id }) => {
            setAdding(false);
            navigation.navigate({ view: "supplier", id });
          }}
        />
      ) : null}
    </>
  );
};

type Term = {
  readonly id: string;
  readonly version: number;
  readonly product: string;
  readonly product_name: string;
  readonly supplier: string;
  readonly supplier_name: string;
  readonly list_price: number;
  readonly discount: number;
  readonly net_cost: number;
  readonly due_days: number;
  readonly valid_from: string;
  readonly valid_to: string | null;
};
const TERM_FIELDS = [
  "product",
  "supplier",
  "list_price",
  "discount",
  "due_days",
  "valid_from",
] as const;
const TERM_MORE = ["bonus_base", "bonus", "valid_to"] as const;

/** Alış koşulları: what a product is bought for, of one supplier or of all. */
const TermsTable = ({
  onChanged,
  rows,
  supplier,
}: {
  readonly rows: readonly Term[];
  /** The page is this supplier's: their name is not said again. */
  readonly supplier?: string;
  readonly onChanged: () => void;
}): ReactElement => {
  const { term } = useEngine();
  const open = useOpen<Route>();
  const { run } = useRun();
  const [edited, setEdited] = useState<Term | null>(null);
  const inCells = useRecordColumns<Term>("supplier_term", { onChanged });
  return (
    <>
      <DataTable<Term>
        label="Alış koşulları"
        rows={[...rows]}
        getRowKey={({ id }) => id}
        onRowActivate={setEdited}
        emptyMessage="Henüz alış koşulu yok. Sipariş önerisi en ucuz koşulu seçer."
        columns={inCells(
          [
            {
              key: "product",
              isWrapped: true,
              label: "Ürün",
              isAlwaysVisible: true,
              render: ({ product, product_name }) => (
                <Reference
                  text={product_name}
                  onOpen={open("product", product)}
                />
              ),
            },
            ...(supplier === undefined
              ? [
                  {
                    key: "supplier",
                    isWrapped: true,
                    label: term("supplier"),
                    render: ({ supplier: id, supplier_name }: Term) => (
                      <Reference
                        text={supplier_name}
                        onOpen={open("supplier", id)}
                      />
                    ),
                  },
                ]
              : []),
            {
              key: "list_price",
              label: "Liste fiyatı",
              isMoney: true,
              render: ({ list_price }) => price(list_price),
            },
            {
              key: "discount",
              label: "İskonto",
              isNumeric: true,
              render: ({ discount }) => formatPercent(discount / 100),
            },
            {
              key: "net_cost",
              label: "Net maliyet",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ net_cost }) => price(net_cost),
            },
            {
              key: "due_days",
              label: "Vade",
              isNumeric: true,
              render: ({ due_days }) =>
                due_days === 0 ? "Peşin" : `${String(due_days)} gün`,
            },
            {
              key: "valid_from",
              label: "Başlangıç",
              render: ({ valid_from }) => formatDate(valid_from),
            },
            {
              key: "valid_to",
              label: "Bitiş",
              render: ({ valid_to }) =>
                valid_to === null ? "–" : formatDate(valid_to),
            },
            {
              key: "remove",
              srLabel: "Sil",
              align: "end",
              render: ({ id, product_name, version }) => (
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  aria-label={`Alış koşulunu sil: ${product_name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    return run(
                      "replenish.supplier-term:remove",
                      { id, version },
                      { done: "Alış koşulu silindi.", onUndone: onChanged }
                    ).then(onChanged);
                  }}
                >
                  Sil
                </WriteButton>
              ),
            },
          ],
          { product: "page", supplier: "page" }
        )}
      />
      {edited === null ? null : (
        <TermDialog
          row={edited}
          onClose={() => setEdited(null)}
          onSaved={() => {
            setEdited(null);
            onChanged();
          }}
        />
      )}
    </>
  );
};

const TermDialog = ({
  onClose,
  onSaved,
  row = null,
  supplier,
}: {
  readonly row?: Term | null;
  readonly supplier?: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => (
  <ProgramRecordDialog
    record="supplier_term"
    title={row === null ? "Yeni alış koşulu" : "Alış koşulu"}
    fields={TERM_FIELDS}
    more={TERM_MORE}
    row={row}
    initial={{
      valid_from: today(),
      ...(supplier === undefined ? {} : { supplier }),
    }}
    onClose={onClose}
    onSaved={onSaved}
  />
);

type Paper = {
  readonly contents: string;
  readonly document: string;
  readonly type: "purchase_order" | "purchase_invoice" | "purchase_return";
  readonly number: string | null;
  readonly date: string;
  readonly payable: number | null;
  readonly unpriced: number;
  readonly status: string;
  readonly receiving: string | null;
  readonly returnList: string | null;
};
const PAPERS = {
  purchase_order: "Sipariş",
  purchase_invoice: "Mal kabul",
  purchase_return: "Tedarikçiye iade",
} as const;
const PAPER_STATUSES: Readonly<
  Record<string, { label: string; tone: "neutral" | "success" | "danger" }>
> = {
  draft: { label: "Taslak", tone: "neutral" },
  cancelled: { label: "İptal", tone: "neutral" },
};
const FINISHED = { label: "Kesinleşti", tone: "success" } as const;
const ORDERED = { label: "Verildi", tone: "info" } as const;

/** A supplier: who they are, what they sell for, and the papers with them. */
const SupplierPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab = "summary",
}) => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, has, term } = useEngine();
  const hasTerms = has("replenish");
  const { run } = useRun();
  const { menu } = useProgram();
  const { hasGold } = useSector();
  const opening = useOpeningFields("opening_payable");
  const [round, setRound] = useState(0);
  const [dialog, setDialog] = useState<
    "edit" | "term" | "merge" | "remove" | "pay" | "collect" | "gold" | null
  >(null);
  const [cancelled, setCancelled] = useState<Paper | null>(null);
  const load = useLoad(
    () =>
      Promise.all([call<Supplier>("party.contact:get", id)]).then(
        ([supplier]) => ({ supplier })
      ),
    [id, round]
  );
  const terms = useRows<Term>("replenish.supplier-term", {
    filters: { supplier: [id] },
    isOn: hasTerms,
  });
  const papers = usePages<Paper>("purchase.documents", { supplier: id }, round);
  const { accounts, balances, isKnown, read } = useAccounts(id, round);
  const mergeBack = useMergeBack(id, round, () => setRound((now) => now + 1));
  // A goldsmith's wholesalers are on Cariler with everybody else.
  const isAmongPeople = hasGold && menu.includes("people");
  const list: Route = isAmongPeople
    ? { view: "people", tab: "suppliers" }
    : { view: "suppliers" };
  const back = {
    label: isAmongPeople ? term("peopleMenu") : term("supplier.plural"),
    onClick: () => navigation.navigate(list),
  };
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  if (load.data === null || !isKnown)
    return (
      <RecordPage
        title={term("supplier")}
        back={back}
        isLoading={load.isLoading || read.isLoading}
        error={load.error ?? read.error}
        onRetry={() => {
          load.reload();
          read.reload();
        }}
        tabs={[{ id: "summary", label: "Özet", content: null }]}
      />
    );
  const { supplier } = load.data;
  const pageOf = ({
    document,
    receiving,
    returnList,
    type,
  }: Paper): (() => void) | undefined =>
    type === "purchase_order"
      ? open("order", document)
      : receiving !== null
        ? open("receiving", receiving)
        : returnList !== null
          ? open("return-list", returnList)
          : undefined;
  return (
    <>
      <RecordPage
        testId="supplier"
        title={supplier.name}
        meta={
          [
            supplier.phone === null ? null : formatPhone(supplier.phone),
            supplier.city,
          ]
            .filter(Boolean)
            .join(" · ") || term("supplier")
        }
        back={back}
        nextStep={{
          label: "Mal kabul başlat",
          isWrite: true,
          onClick: () =>
            navigation.navigate({ view: "new-receiving", supplier: id }),
        }}
        secondaryActions={[
          {
            id: "pay",
            label: "Ödeme yap",
            isWrite: true,
            onSelect: () => setDialog("pay"),
          },
        ]}
        actions={[
          ...(hasGold
            ? [
                {
                  id: "gold",
                  label: "Has hareketi",
                  isWrite: true,
                  onSelect: () => setDialog("gold"),
                },
                {
                  id: "collect",
                  label: "Tahsil et",
                  isWrite: true,
                  onSelect: () => setDialog("collect"),
                },
              ]
            : []),
          {
            id: "merge",
            label: "Birleştir",
            isWrite: true,
            onSelect: () => setDialog("merge"),
          },
          ...mergeBack.actions,
          {
            id: "remove",
            label: "Sil",
            isWrite: true,
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "supplier", id, tab: next })
        }
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <BalanceCard accounts={accounts} />
                <ContentCard
                  title="Bilgiler"
                  actions={
                    <WriteButton
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.GHOST}
                      onClick={() => setDialog("edit")}
                    >
                      Düzenle
                    </WriteButton>
                  }
                >
                  <FormGrid>
                    <Fact
                      label="Telefon"
                      value={
                        supplier.phone === null
                          ? null
                          : formatPhone(supplier.phone)
                      }
                    />
                    <Fact label="E-posta" value={supplier.email} />
                    <Fact label="İlçe" value={supplier.district} />
                    <Fact label="İl" value={supplier.city} />
                    <Fact label="Vergi no" value={supplier.tax_number} />
                    <Fact label="Vergi dairesi" value={supplier.tax_office} />
                    <Fact
                      label="e-Fatura mükellefi"
                      value={supplier.e_invoice ? "Evet" : "Hayır"}
                    />
                    <Fact label="Adres" value={supplier.address} span={12} />
                    <Fact label="Not" value={supplier.notes} span={12} />
                  </FormGrid>
                </ContentCard>
              </>
            ),
          },
          {
            id: "account",
            label: "Hesap dökümü",
            frame: "cards",
            content: (
              <AccountTab
                isSupplier
                contact={id}
                name={supplier.name}
                accounts={accounts}
                onChanged={changed}
              />
            ),
          },
          ...(!hasTerms
            ? []
            : [
                {
                  id: "terms",
                  label: "Alış koşulları",
                  count: terms.total,
                  frame: "cards" as const,
                  content: (
                    <TableCard
                      title="Alış koşulları"
                      {...tableFooter(terms)}
                      toolbar={
                        <WriteButton
                          type="button"
                          variant={UIVariant.SECONDARY}
                          onClick={() => setDialog("term")}
                        >
                          Yeni alış koşulu
                        </WriteButton>
                      }
                    >
                      <TermsTable
                        rows={terms.rows}
                        supplier={id}
                        onChanged={terms.reload}
                      />
                    </TableCard>
                  ),
                },
              ]),
          {
            id: "documents",
            label: "Belgeler",
            count: papers.total,
            frame: "cards",
            content: (
              <TableCard title="Belgeler" {...tableFooter(papers)}>
                <DataTable<Paper>
                  label="Belgeler"
                  rows={papers.rows}
                  getRowKey={({ document }) => document}
                  emptyMessage="Bu tedarikçiyle henüz sipariş, mal kabul ya da iade yok."
                  columns={readColumns<Paper>("final", [
                    {
                      key: "date",
                      label: "Tarih",
                      render: ({ date }) => formatDate(date),
                    },
                    {
                      key: "type",
                      label: "Belge",
                      isAlwaysVisible: true,
                      render: (paper) => (
                        <Reference
                          text={`${PAPERS[paper.type]} ${paper.number ?? ""}`.trim()}
                          onOpen={pageOf(paper)}
                        />
                      ),
                    },
                    {
                      key: "contents",
                      isWrapped: true,
                      label: "Ürünler",
                      render: ({ contents }) => contents,
                    },
                    {
                      key: "status",
                      label: "Durum",
                      isAlwaysVisible: true,
                      render: ({ status, type }) => {
                        const { label, tone } =
                          PAPER_STATUSES[status] ??
                          (type === "purchase_order" ? ORDERED : FINISHED);
                        return <StatusBadge tone={tone}>{label}</StatusBadge>;
                      },
                    },
                    {
                      key: "payable",
                      label: "Tutar",
                      isMoney: true,
                      isAlwaysVisible: true,
                      render: ({ payable, unpriced }) =>
                        knownTotal(payable, unpriced),
                    },
                    {
                      key: "cancel",
                      srLabel: "İptal et",
                      align: "end",
                      render: (paper) =>
                        paper.type === "purchase_return" &&
                        paper.returnList === null &&
                        paper.status !== "cancelled" ? (
                          <WriteButton
                            type="button"
                            size={UISize.SMALL}
                            variant={UIVariant.GHOST}
                            aria-label={`İadeyi iptal et: ${paper.number ?? ""}`}
                            onClick={() => setCancelled(paper)}
                          >
                            İptal et
                          </WriteButton>
                        ) : null,
                    },
                  ])}
                />
              </TableCard>
            ),
          },
        ]}
      />
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="contact"
          title="Bilgileri düzenle"
          size="standard"
          fields={[...FIELDS, ...opening, "notes"]}
          row={supplier}
          onClose={close}
          onSaved={changed}
        />
      ) : null}
      {(dialog === "pay" || dialog === "collect") && !read.isLoading ? (
        <SettleAccountDialog
          person={supplier}
          balances={balances}
          direction={dialog === "pay" ? "out" : "in"}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog === "gold" ? (
        <GoldMovementDialog
          person={supplier}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog === "term" ? (
        <TermDialog
          supplier={id}
          onClose={close}
          onSaved={() => {
            close();
            terms.reload();
          }}
        />
      ) : null}
      {mergeBack.dialog}
      {dialog === "merge" ? (
        <MergeDialog person={supplier} onClose={close} onMerged={changed} />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${supplier.name} silinsin mi?`}
        description="Belgesi, borcu ya da ödemesi olan kayıt silinmez."
        confirmLabel="Kaydı sil"
        onClose={close}
        onConfirm={async () => {
          const gone = await run(
            "party.contact:remove",
            { id, version: supplier.version },
            { done: "Kayıt silindi." }
          );
          close();
          if (gone !== undefined) navigation.replace(list);
        }}
      />
      {cancelled === null ? null : (
        <CancelDialog
          title={`İadeyi iptal et · ${cancelled.number ?? ""}`}
          description="Geri giden ürünler stoğa döner."
          submitLabel="İadeyi iptal et"
          onClose={() => setCancelled(null)}
          onSubmit={async (reason) => {
            await call("purchase.return.cancel", {
              document: cancelled.document,
              reason,
            });
            setCancelled(null);
            changed();
          }}
        />
      )}
    </>
  );
};

export { SupplierPage, SuppliersPage, TermDialog, TermsTable };
export type { Term };
