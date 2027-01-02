import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  RecordPage,
  TableCard,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  ConfirmDialog,
  DataTable,
  FormGrid,
  formatMoney,
  formatPhone,
} from "@handijitcom/ui";
import type { FC } from "react";
import { useState } from "react";

import { useRecordColumns } from "../cells";
import { AccountTab, BalanceCard, useAccounts } from "../account-tab";
import { Fact, listFooter, tableFooter, useRun } from "../kit";
import type { Route } from "../routes";
import { useRows } from "../use-rows";
import type { Period } from "./PeriodPages";
import { PeriodTable } from "./PeriodPages";

type Institution = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly district: string | null;
  readonly city: string | null;
  readonly e_invoice: boolean;
  readonly address: string | null;
  readonly tax_number: string | null;
  readonly tax_office: string | null;
  readonly balance: number;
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
  "opening_balance",
] as const;
const ONLY = { kind: ["institution"] } as const;
const NEW = { kind: "institution" } as const;

/** Kurumlar: who pays a share of the prescriptions. */
const InstitutionsPage: FC = () => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const [isAdding, setAdding] = useState(false);
  const list = useRows<Institution>("party.contact", { search, filters: ONLY });
  const inCells = useRecordColumns<Institution>("contact", {
    onChanged: list.reload,
  });
  const add = {
    label: "Yeni kurum",
    isWrite: true,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        title={term("institutionsMenu")}
        testId="institutions"
        primaryAction={add}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad ya da vergi no",
        }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Henüz kurum yok.",
          description:
            "SGK'yı ve anlaşmalı kurumları ekleyin; reçetede listeden seçersiniz.",
          action: add,
        }}
        {...listFooter(list)}
      >
        <DataTable<Institution>
          label="Kurumlar"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "institution", id })
          }
          columns={inCells([
            {
              key: "name",
              isWrapped: true,
              label: "Kurum",
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            {
              key: "phone",
              label: "Telefon",
              render: ({ phone }) => (phone === null ? "" : formatPhone(phone)),
            },
            {
              key: "tax_number",
              label: "Vergi no",
              render: ({ tax_number }) => tax_number ?? "",
            },
            {
              key: "balance",
              label: "Alacağımız",
              isMoney: true,
              isAlwaysVisible: true,
              render: ({ balance }) =>
                balance === 0 ? "" : formatMoney(balance),
            },
          ])}
        />
      </ListPage>
      {isAdding ? (
        <ProgramRecordDialog
          record="contact"
          title="Yeni kurum"
          size="standard"
          fields={FIELDS}
          initial={NEW}
          onClose={() => setAdding(false)}
          onSaved={({ id }) => {
            setAdding(false);
            navigation.navigate({ view: "institution", id });
          }}
        />
      ) : null}
    </>
  );
};

/** Bir kurum: its months, and its account. */
const InstitutionPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const { run } = useRun();
  const [round, setRound] = useState(0);
  const [dialog, setDialog] = useState<"edit" | "remove" | null>(null);
  const load = useLoad(
    () => call<Institution>("party.contact:get", id),
    [id, round]
  );
  const { accounts } = useAccounts(id, round);
  const periods = useRows<Period>("claims.period", {
    filters: { institution: [id] },
  });
  const back = {
    label: term("institutionsMenu"),
    onClick: () => navigation.navigate({ view: "institutions" }),
  };
  const institution = load.data;
  if (institution === null)
    return (
      <RecordPage
        testId="institution"
        title="Kurum"
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  return (
    <>
      <RecordPage
        testId="institution"
        title={institution.name}
        meta={
          institution.phone === null ? "Kurum" : formatPhone(institution.phone)
        }
        back={back}
        secondaryActions={[
          {
            id: "edit",
            label: "Düzenle",
            isWrite: true,
            onSelect: () => setDialog("edit"),
          },
        ]}
        actions={[
          {
            id: "remove",
            label: "Sil",
            isWrite: true,
            isDanger: true,
            onSelect: () => setDialog("remove"),
          },
        ]}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <BalanceCard accounts={accounts} />
                <TableCard title="Dönemler" {...tableFooter(periods)}>
                  <PeriodTable rows={periods.rows} institution={id} />
                </TableCard>
                <ContentCard title="Bilgiler">
                  <FormGrid>
                    <Fact label="E-posta" value={institution.email} />
                    <Fact label="Vergi no" value={institution.tax_number} />
                    <Fact
                      label="Vergi dairesi"
                      value={institution.tax_office}
                    />
                    <Fact
                      label="e-Fatura mükellefi"
                      value={institution.e_invoice ? "Evet" : "Hayır"}
                    />
                    <Fact label="İlçe" value={institution.district} />
                    <Fact label="İl" value={institution.city} />
                    <Fact label="Adres" value={institution.address} />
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
                contact={id}
                name={institution.name}
                accounts={accounts}
                onChanged={changed}
              />
            ),
          },
        ]}
      />
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="contact"
          title="Kurum bilgileri"
          size="standard"
          fields={FIELDS}
          row={institution}
          onClose={close}
          onSaved={changed}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${institution.name} silinsin mi?`}
        description="Reçetesi, borcu ya da ödemesi olan kurum silinmez."
        confirmLabel="Kurumu sil"
        onClose={close}
        onConfirm={async () => {
          const gone = await run(
            "party.contact:remove",
            { id, version: institution.version },
            { done: "Kurum silindi." }
          );
          close();
          if (gone !== undefined) navigation.replace({ view: "institutions" });
        }}
      />
    </>
  );
};

export { InstitutionPage, InstitutionsPage };
