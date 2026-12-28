import {
  Reference,
  TableCard,
  useNavigation,
  useOpen,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { invoiceColumns } from "@handijitcom/domain-commercial-document/react";
import type { SalesInvoiceRow } from "@handijitcom/domain-commercial-document/react";
import { ITEM_DEBT_KINDS } from "@handijitcom/engine-specialty-retail";
import { DataTable, formatDate, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { readColumns } from "../cells";
import { labelOf, quantity, tableFooter, useRun } from "../kit";
import type { Route } from "../routes";
import { useRows } from "../use-rows";

/** The invoices made out to a person. */
const InvoicesTab = ({ person }: { readonly person: string }): ReactElement => {
  const navigation = useNavigation<Route>();
  const list = useRows<SalesInvoiceRow>("billing.invoice", {
    filters: { contact: [person] },
  });
  return (
    <TableCard title="Faturalar" {...tableFooter(list)}>
      <DataTable<SalesInvoiceRow>
        label="Faturalar"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        isLoading={list.isLoading}
        emptyMessage={list.error ?? "Henüz fatura yok."}
        onRowActivate={({ id }) => navigation.navigate({ view: "invoice", id })}
        columns={invoiceColumns<SalesInvoiceRow>()
          .filter(({ key }) => key !== "party_name")
          .map((column) => ({ ...column, isSortable: false }))}
      />
    </TableCard>
  );
};

type HeldItem = {
  readonly id: string;
  readonly version: number;
  readonly product: string;
  readonly product_name: string;
  readonly quantity: number;
  readonly kind: string;
  readonly opened_on: string;
  readonly closed_on: string | null;
  readonly note: string | null;
};

/** Emanet: what is kept for a patient or was given short, the closed ones too. */
const HeldTab = ({ person }: { readonly person: string }): ReactElement => {
  const open = useOpen<Route>();
  const { run } = useRun();
  const list = useRows<HeldItem>("stock.item-debt", {
    filters: { contact: [person] },
  });
  return (
    <TableCard title="Emanet ve borç" {...tableFooter(list)}>
      <DataTable<HeldItem>
        label="Emanet ve borç"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        isLoading={list.isLoading}
        emptyMessage={list.error ?? "Henüz emanet ya da borç yok."}
        columns={readColumns<HeldItem>("final", [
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
          {
            key: "kind",
            label: "Tür",
            render: ({ kind }) => labelOf(ITEM_DEBT_KINDS, kind),
          },
          {
            key: "quantity",
            label: "Miktar",
            isNumeric: true,
            render: (row) => quantity(row.quantity),
          },
          {
            key: "opened",
            label: "Tarih",
            render: ({ opened_on }) => formatDate(opened_on),
          },
          {
            key: "closed",
            label: "Durum",
            isAlwaysVisible: true,
            render: ({ closed_on }) =>
              closed_on === null ? "Açık" : `Kapandı, ${formatDate(closed_on)}`,
          },
          { key: "note", label: "Not", render: ({ note }) => note ?? "–" },
          {
            key: "reopen",
            srLabel: "Yeniden aç",
            align: "end",
            render: ({ closed_on, id, product_name, version }) =>
              closed_on === null ? null : (
                <WriteButton
                  type="button"
                  size={UISize.SMALL}
                  variant={UIVariant.GHOST}
                  aria-label={`Yeniden aç: ${product_name}`}
                  onClick={() =>
                    run(
                      "stock.item-debt.reopen",
                      { id, version },
                      { done: "Kayıt yeniden açıldı." }
                    ).then(list.reload)
                  }
                >
                  Yeniden aç
                </WriteButton>
              ),
          },
        ])}
      />
    </TableCard>
  );
};

export { HeldTab, InvoicesTab };
