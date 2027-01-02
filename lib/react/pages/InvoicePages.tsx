import {
  ProgramRecordDialog,
  sayError,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  Reference,
  useNavigation,
  useOpen,
  useTabState,
} from "@handijitcom/app-kit/react";
import type {
  EArchivePortalSheet,
  SalesInvoiceCheck,
} from "@handijitcom/domain-commercial-document";
import {
  invoiceColumns,
  SalesInvoicePage,
} from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import {
  ConfirmDialog,
  DataTable,
  toast,
  formatMoney,
  formatPhone,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { CollectFor } from "../collect";
import { listFooter } from "../kit";
import type { Frame } from "../kit";
import type { Route } from "../routes";
import { useRows } from "../use-rows";
import type { DataTableColumn } from "@handijitcom/ui";
import { anyOf, readColumns } from "../cells";

type InvoiceRow = SalesInvoiceRow & {
  readonly contact: string;
  readonly contents: string;
  readonly phone: string | null;
};
type Invoice = InvoiceRow & {
  readonly version: number;
  readonly saleOf: { readonly id: string; readonly number: string } | null;
};

/** Whose, what of, how much and what is left of it; then its number and its day. */
const invoiceTable = (
  rows: readonly InvoiceRow[],
  open: ReturnType<typeof useOpen<Route>>
): DataTableColumn<InvoiceRow>[] => {
  const own = new Map(
    invoiceColumns<InvoiceRow>().map((column) => [column.key, column])
  );
  const of = (key: string): DataTableColumn<InvoiceRow> =>
    own.get(key) as DataTableColumn<InvoiceRow>;
  return readColumns<InvoiceRow>("final", [
    {
      ...of("party_name"),
      render: ({ contact, party_name }) => (
        <Reference text={party_name} onOpen={open("person", contact)} />
      ),
    },
    {
      key: "contents",
      isWrapped: true,
      label: "Ürünler",
      render: ({ contents }) => contents,
    },
    of("payable"),
    {
      ...of("open_amount"),
      render: ({ open_amount }) =>
        open_amount ? <strong>{formatMoney(open_amount)}</strong> : "",
    },
    of("status"),
    of("number"),
    of("date"),
    {
      key: "phone",
      label: "Telefon",
      render: ({ phone }) => (phone === null ? "" : formatPhone(phone)),
    },
    ...(anyOf(rows, ({ e_document_number }) => e_document_number)
      ? [of("e_document_number")]
      : []),
  ]).map((column) => ({ ...column, isSortable: false }));
};

/** Faturalar: what was invoiced, with the e-document of each. */
const InvoiceList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const list = useRows<InvoiceRow>("billing.invoice", { search });
  return (
    <ListPage
      {...frame}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Fatura no ya da ad",
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{
        title: "Henüz fatura yok.",
        description: "Fatura, tamamlanan satışın sayfasından kesilir.",
      }}
      {...listFooter(list)}
    >
      <DataTable<InvoiceRow>
        label="Faturalar"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) => navigation.navigate({ view: "invoice", id })}
        // The list comes in its own order; no heading sorts it.
        columns={invoiceTable(list.rows, open)}
      />
    </ListPage>
  );
};

/** Fatura: made from a sale or a month of prescriptions, with its e-document. */
const InvoicePage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print, saveFile, term } = useEngine();
  const navigation = useNavigation<Route>();
  // An act of the program's own (issued) draws the page anew.
  const [round, setRound] = useState(0);
  const [edited, setEdited] = useState<Invoice | null>(null);
  const [cancelled, setCancelled] = useState<Invoice | null>(null);
  const act = async (work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  const toList = (): void =>
    navigation.navigate({ view: "till", tab: "invoices" });
  return (
    <>
      <SalesInvoicePage<Invoice>
        key={round}
        id={id}
        onBack={toList}
        port={{
          get: async (invoice) => {
            const [row, more] = await Promise.all([
              call<Invoice>("billing.invoice:get", invoice),
              call<{
                related: NonNullable<Invoice["related"]>;
                sale: Invoice["saleOf"];
              }>("billing.invoice.detail", { invoice }),
            ]);
            return { ...row, related: more.related, saleOf: more.sale };
          },
          print: (record) => print({ output: "invoice", record }),
          check: (invoice) =>
            call<SalesInvoiceCheck>("billing.invoice.eInvoice.check", {
              invoice,
            }),
          portal: (invoice) =>
            call<EArchivePortalSheet>("billing.invoice.eArchive.portal", {
              invoice,
            }),
          // Main asks where, writes GİB's file and says its name itself.
          saveFile: async (invoice) => {
            await saveFile({
              channel: "billing.invoice.eInvoice",
              input: { invoice },
            });
            return { fileName: null };
          },
          recordEDocument: (invoice, { number, uuid }) =>
            call("billing.invoice.eDocument", {
              invoice,
              number: number ?? "",
              uuid: uuid ?? "",
            }),
        }}
        origin={({ saleOf }) =>
          saleOf === null
            ? null
            : {
                label: term("sale"),
                value: saleOf.number,
                onOpen: () =>
                  navigation.navigate({ view: "sale", id: saleOf.id }),
              }
        }
        onOpenInvoice={(invoice) =>
          navigation.navigate({ view: "invoice", id: invoice })
        }
        renderCollect={({ invoice, onClose, onDone }) => (
          <CollectFor
            contact={{ id: invoice.contact, name: invoice.party_name ?? "" }}
            suggested={invoice.open_amount ?? 0}
            onClose={onClose}
            onCollected={onDone}
          />
        )}
        nextStep={(invoice) =>
          invoice.status === "draft"
            ? {
                label: "Faturayı kes",
                isWrite: true,
                onClick: () =>
                  act(async () => {
                    await call("billing.invoice.issue", {
                      invoice: id,
                      version: invoice.version,
                    });
                    toast.success("Fatura kesildi.");
                    setRound((value) => value + 1);
                  }),
              }
            : null
        }
        actions={(invoice) =>
          invoice.status === "draft"
            ? [
                {
                  id: "edit",
                  label: "Bilgileri düzenle",
                  isWrite: true,
                  onSelect: () => setEdited(invoice),
                },
                {
                  id: "remove",
                  label: "Taslağı sil",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () =>
                    act(async () => {
                      await call("billing.invoice:remove", {
                        id,
                        version: invoice.version,
                      });
                      toast.success(
                        "Taslak silindi; fatura satıştan yeniden kesilebilir."
                      );
                      navigation.replace({ view: "till", tab: "invoices" });
                    }),
                },
              ]
            : invoice.status === "cancelled"
              ? []
              : [
                  {
                    id: "cancel",
                    label: "Faturayı iptal et",
                    isWrite: true,
                    isDanger: true,
                    onSelect: () => setCancelled(invoice),
                  },
                ]
        }
      />
      {cancelled === null ? null : (
        <ConfirmDialog
          isOpen
          title="Fatura iptal edilsin mi?"
          description={`${cancelled.number ?? ""} listede "İptal" yazısıyla kalır. Satış, ödeme ve stok değişmez; fatura yeniden kesilebilir.${
            cancelled.e_document_number === null
              ? ""
              : ` ${cancelled.e_document_number} numaralı e-belge burada iptal edilmez, kesildiği yerde ayrıca iptal edin.`
          }`}
          confirmLabel="Faturayı iptal et"
          variant="destructive"
          onClose={() => setCancelled(null)}
          onConfirm={() =>
            act(async () => {
              setCancelled(null);
              await call("billing.invoice.cancel", { invoice: id });
              toast.success("Fatura iptal edildi.");
              setRound((value) => value + 1);
            })
          }
        />
      )}
      {edited === null ? null : (
        <ProgramRecordDialog
          record="invoice"
          title="Bilgileri düzenle"
          fields={["date", "note"]}
          row={edited}
          onClose={() => setEdited(null)}
          onSaved={() => {
            setEdited(null);
            setRound((value) => value + 1);
          }}
        />
      )}
    </>
  );
};

export type { InvoiceRow };
export { InvoiceList, InvoicePage, invoiceTable };
