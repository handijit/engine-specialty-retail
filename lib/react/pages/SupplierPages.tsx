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

import { Fact, listFooter, price, SUPPLIERS, useRun } from "../kit";
import type { Page } from "../kit";
import { ReasonDialog } from "../reason-dialog";
import type { Route } from "../routes";
import { useRows } from "../use-rows";

type Supplier = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly city: string | null;
  readonly district: string | null;
  readonly address: string | null;
  readonly tax_number: string | null;
  readonly tax_office: string | null;
  readonly note: string | null;
};
const FIELDS = [
  "name",
  "phone",
  "email",
  "tax_number",
  "tax_office",
  "city",
  "address",
] as const;
const KIND = { kind: "supplier" } as const;

/** Tedarikçiler: who the shop buys from. */
const SuppliersPage: FC = () => {
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const [isAdding, setAdding] = useState(false);
  const list = useRows<Supplier>("party.contact", {
    search,
    filters: SUPPLIERS,
  });
  const add = {
    label: "Yeni tedarikçi",
    isWrite: true,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        title="Tedarikçiler"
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
          label="Tedarikçiler"
          rows={list.rows}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "supplier", id })
          }
          columns={[
            {
              key: "name",
              label: "Tedarikçi",
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            {
              key: "phone",
              label: "Telefon",
              isAlwaysVisible: true,
              render: ({ phone }) =>
                phone === null ? "–" : formatPhone(phone),
            },
            {
              key: "tax",
              label: "Vergi no",
              render: ({ tax_number }) => tax_number ?? "–",
            },
            {
              key: "city",
              label: "İl",
              render: ({ city }) => city ?? "–",
            },
          ]}
        />
      </ListPage>
      {isAdding ? (
        <ProgramRecordDialog
          record="contact"
          title="Yeni tedarikçi"
          fields={FIELDS}
          initial={KIND}
          onClose={() => setAdding(false)}
          onSaved={({ id }) => navigation.navigate({ view: "supplier", id })}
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
  "bonus_base",
  "bonus",
  "due_days",
  "valid_from",
  "valid_to",
] as const;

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
  const open = useOpen<Route>();
  const { run } = useRun();
  const [edited, setEdited] = useState<Term | null>(null);
  return (
    <>
      <DataTable<Term>
        label="Alış koşulları"
        rows={[...rows]}
        getRowKey={({ id }) => id}
        onRowActivate={setEdited}
        emptyMessage="Henüz alış koşulu yok. Sipariş önerisi en ucuz koşulu seçer."
        columns={[
          {
            key: "product",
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
                  label: "Tedarikçi",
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
            key: "list",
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
            key: "net",
            label: "Net maliyet",
            isMoney: true,
            isAlwaysVisible: true,
            render: ({ net_cost }) => price(net_cost),
          },
          {
            key: "due",
            label: "Vade",
            isNumeric: true,
            render: ({ due_days }) =>
              due_days === 0 ? "Peşin" : `${String(due_days)} gün`,
          },
          {
            key: "valid",
            label: "Geçerlilik",
            render: ({ valid_from, valid_to }) =>
              valid_to === null
                ? `${formatDate(valid_from)} sonrası`
                : `${formatDate(valid_from)} – ${formatDate(valid_to)}`,
          },
          {
            key: "remove",
            srLabel: "Sil",
            align: "end",
            render: ({ id, product_name, version }) => (
              <WriteButton
                size={UISize.SMALL}
                variant={UIVariant.GHOST}
                aria-label={`Alış koşulunu sil: ${product_name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  void run(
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
        ]}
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
    row={row}
    {...(supplier === undefined ? {} : { initial: { supplier } })}
    onClose={onClose}
    onSaved={onSaved}
  />
);

type Paper = {
  readonly document: string;
  readonly type: "purchase_order" | "purchase_invoice" | "purchase_return";
  readonly number: string | null;
  readonly date: string;
  readonly payable: number;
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
  const { call } = useEngine();
  const { run } = useRun();
  const [current, setCurrent] = useState(tab);
  const [dialog, setDialog] = useState<"edit" | "term" | "remove" | null>(null);
  const [cancelled, setCancelled] = useState<Paper | null>(null);
  const load = useLoad(
    () =>
      Promise.all([
        call<Supplier>("party.contact:get", id),
        call<Page<Term>>("replenish.supplier-term:list", {
          filters: { supplier: [id] },
          limit: 1_000,
        }),
        call<readonly Paper[]>("purchase.documents", { supplier: id }),
      ]).then(([supplier, terms, papers]) => ({ supplier, terms, papers })),
    [id]
  );
  const back = {
    label: "Tedarikçiler",
    onClick: () => navigation.navigate({ view: "suppliers" }),
  };
  const close = (): void => setDialog(null);
  if (load.data === null)
    return (
      <RecordPage
        title="Tedarikçi"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[{ id: "summary", label: "Özet", content: null }]}
      />
    );
  const { papers, supplier, terms } = load.data;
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
            .join(" · ") || "Tedarikçi"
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
            id: "remove",
            label: "Sil",
            isWrite: true,
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        activeTabId={current}
        onTabChange={setCurrent}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <ContentCard
                title="Tedarikçi bilgileri"
                actions={
                  <WriteButton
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
                  <Fact label="İl" value={supplier.city} />
                  <Fact label="Vergi no" value={supplier.tax_number} />
                  <Fact label="Vergi dairesi" value={supplier.tax_office} />
                  <Fact label="Adres" value={supplier.address} />
                </FormGrid>
              </ContentCard>
            ),
          },
          {
            id: "terms",
            label: "Alış koşulları",
            count: terms.total,
            frame: "cards",
            content: (
              <TableCard
                title="Alış koşulları"
                toolbar={
                  <WriteButton
                    variant={UIVariant.SECONDARY}
                    onClick={() => setDialog("term")}
                  >
                    Alış koşulu ekle
                  </WriteButton>
                }
              >
                <TermsTable
                  rows={terms.rows}
                  supplier={id}
                  onChanged={load.reload}
                />
              </TableCard>
            ),
          },
          {
            id: "documents",
            label: "Belgeler",
            count: papers.length,
            frame: "cards",
            content: (
              <TableCard title="Belgeler">
                <DataTable<Paper>
                  label="Belgeler"
                  rows={[...papers]}
                  getRowKey={({ document }) => document}
                  emptyMessage="Bu tedarikçiyle henüz sipariş, mal kabul ya da iade yok."
                  columns={[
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
                      render: ({ payable }) => formatMoney(payable),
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
                            size={UISize.SMALL}
                            variant={UIVariant.GHOST}
                            aria-label={`İadeyi iptal et: ${paper.number ?? ""}`}
                            onClick={() => setCancelled(paper)}
                          >
                            İptal et
                          </WriteButton>
                        ) : null,
                    },
                  ]}
                />
              </TableCard>
            ),
          },
        ]}
      />
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="contact"
          title="Tedarikçi bilgileri"
          fields={FIELDS}
          row={supplier}
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      ) : null}
      {dialog === "term" ? (
        <TermDialog
          supplier={id}
          onClose={close}
          onSaved={() => {
            close();
            load.reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${supplier.name} silinsin mi?`}
        description="Belgesi olan tedarikçi silinmez."
        confirmLabel="Tedarikçiyi sil"
        onClose={close}
        onConfirm={async () => {
          const gone = await run(
            "party.contact:remove",
            { id, version: supplier.version },
            { done: "Tedarikçi silindi." }
          );
          close();
          if (gone !== undefined) navigation.replace({ view: "suppliers" });
        }}
      />
      {cancelled === null ? null : (
        <ReasonDialog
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
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { SupplierPage, SuppliersPage, TermDialog, TermsTable };
export type { Term };
