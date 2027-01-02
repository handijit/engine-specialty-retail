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
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  CONTACT_KINDS,
  OUTPUT,
  SALE_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import type { ContactKindId } from "@handijitcom/engine-specialty-retail";
import {
  ConfirmDialog,
  DataTable,
  FormGrid,
  formatDate,
  formatMoney,
  formatPhone,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ComponentProps, FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns, useRecordColumns, anyOf } from "../cells";
import { Link } from "../links";
import { HandDebtDialog } from "../hand-debt";
import { AccountTab, BalanceCard, useAccounts } from "../account-tab";
import { CollectFor } from "../collect";
import {
  Badge,
  Fact,
  labelOf,
  listFooter,
  moneyOf,
  tableFooter,
  useRun,
} from "../kit";
import type { Frame } from "../kit";
import { MergeDialog, useMergeBack } from "../merge-dialog";
import { personPage, useKinds, useOpeningFields } from "../people";
import { useProgram, useSector } from "../program-context";
import type { Route } from "../routes";
import { GoldMovementDialog, SettleAccountDialog } from "../settle";
import { usePages, useRows } from "../use-rows";
import { HeldTab, InvoicesTab } from "./person-tabs";
import { DebtList } from "./ProductsPage";

/** A person as `party.contact` answers them. */
type Person = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: ContactKindId;
  readonly phone: string | null;
  readonly email: string | null;
  readonly district: string | null;
  readonly city: string | null;
  readonly address: string | null;
  readonly tax_number: string | null;
  readonly tax_office: string | null;
  readonly e_invoice: boolean;
  readonly credit_limit: number | null;
  readonly due_days: number | null;
  readonly notes: string | null;
  readonly balance: number;
  readonly balance_has_g?: number;
  readonly balance_usd?: number;
  readonly balance_eur?: number;
  readonly overdue: number;
  /** What was bought last, what it came to and its day. */
  readonly last_work: string;
  readonly last_total: number | null;
  readonly last_on: string | null;
};

const NEW_FIELDS = [
  "name",
  "kind",
  "phone",
  "tax_number",
  "tax_office",
  "e_invoice",
  "credit_limit",
] as const;
const EDIT_FIELDS = [
  "name",
  "phone",
  "email",
  "tax_number",
  "tax_office",
  "e_invoice",
  "address",
  "district",
  "city",
  "credit_limit",
  "due_days",
] as const;

type PeopleTab = {
  readonly id: string;
  readonly label: string;
  readonly filters: Readonly<Record<string, unknown>>;
};

/** The tabs of the people's list: by what the program's trade asks of them. */
const usePeopleTabs = (): readonly PeopleTab[] => {
  const { term } = useEngine();
  const { customers, suppliers } = useKinds();
  const { hasClaims, hasGold } = useSector();
  const known = hasGold ? [...suppliers, ...customers] : customers;
  return [
    ...(hasGold
      ? [
          {
            id: "suppliers",
            label: "Toptancı ve atölye",
            filters: { kind: suppliers },
          },
          {
            id: "customers",
            label: term("customer.plural"),
            filters: { kind: customers },
          },
        ]
      : []),
    {
      id: "debtors",
      label: "Borçlular",
      filters: { kind: customers, debtor: true },
    },
    ...(hasClaims
      ? [
          { id: "item-debts", label: "Emanet ve borç ilacı olan", filters: {} },
          { id: "reports", label: "Raporu bitecek", filters: {} },
        ]
      : [
          {
            id: "overdue",
            label: "Vadesi geçen",
            filters: { kind: customers, overdue: true },
          },
        ]),
    { id: "all", label: "Tümü", filters: { kind: known } },
  ];
};

type ListProps = { readonly frame: Frame; readonly tab: PeopleTab };

const PersonList = ({ frame, tab }: ListProps): ReactElement => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const { customers, suppliers } = useKinds();
  const { hasGold } = useSector();
  const opening = useOpeningFields("opening_balance");
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const [isAdding, setAdding] = useState(false);
  const list = useRows<Person>("party.contact", {
    search,
    filters: tab.filters,
  });
  const inCells = useRecordColumns<Person>("contact", {
    onChanged: list.reload,
  });
  const isSuppliers = tab.id === "suppliers";
  const word = isSuppliers ? "Toptancı ya da atölye" : term("customer");
  const add = {
    label: `Yeni ${word.toLocaleLowerCase("tr-TR")}`,
    isWrite: true,
    onClick: () => setAdding(true),
  };
  const columns: ComponentProps<typeof DataTable<Person>>["columns"] = [
    {
      key: "name",
      isWrapped: true,
      label: "Ad",
      isAlwaysVisible: true,
      render: ({ name }) => name,
    },
    ...(hasGold
      ? [
          {
            key: "kind",
            label: "Tür",
            render: ({ kind }: Person) => labelOf(CONTACT_KINDS, kind),
          },
        ]
      : []),
    ...(hasGold
      ? []
      : [
          {
            key: "overdue",
            label: "Vadesi geçen",
            isMoney: true,
            render: ({ overdue }: Person) =>
              overdue > 0 ? <strong>{formatMoney(overdue)}</strong> : "",
          },
        ]),
    {
      key: "balance",
      label: hasGold ? "Lira" : "Borç",
      // Said in words where the shop owes ("… alacaklı"): a figure, not a bare amount.
      isNumeric: true,
      isAlwaysVisible: true,
      render: ({ balance }) => owedText(balance, "TRY"),
    },
    ...(hasGold
      ? (
          [
            ["balance_has_g", "Has", "HAS-G"],
            ["balance_usd", "Dolar", "USD"],
            ["balance_eur", "Euro", "EUR"],
          ] as const
        )
          .filter(([field]) => list.rows.some((row) => row[field]))
          .map(([field, label, currency]) => ({
            key: field,
            label,
            isNumeric: true,
            render: (row: Person) =>
              owedText(
                // The card keeps gold in ten-thousandths of a gram, an account in milligrams.
                Math.round((row[field] ?? 0) / (currency === "HAS-G" ? 10 : 1)),
                currency
              ),
          }))
      : []),
    {
      key: "last_total",
      label: "Son tutar",
      isMoney: true,
      readOnly: "computed",
      render: ({ last_total }) => (last_total ? formatMoney(last_total) : ""),
    },
    {
      key: "last_on",
      label: "Son geliş",
      readOnly: "computed",
      render: ({ last_on }) => (last_on === null ? "" : formatDate(last_on)),
    },
    // What it was is as long as its products: after the figures, which are read at a glance.
    {
      key: "last_work",
      isWrapped: true,
      label: "Son alışveriş",
      readOnly: "computed",
      render: ({ last_work }) => last_work,
    },
    {
      key: "phone",
      label: "Telefon",
      render: ({ phone }) => (phone === null ? "" : formatPhone(phone)),
    },
    ...(anyOf(list.rows, ({ tax_number }) => tax_number)
      ? [
          {
            key: "tax_number",
            label: "Vergi no",
            render: ({ tax_number }: Person) => tax_number ?? "",
          },
        ]
      : []),
    ...(anyOf(list.rows, ({ city }) => city)
      ? [
          {
            key: "city",
            label: "İl",
            render: ({ city }: Person) => city ?? "",
          },
        ]
      : []),
  ];
  return (
    <>
      <ListPage
        {...frame}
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
        empty={
          tab.id === "debtors" || tab.id === "overdue"
            ? {
                title:
                  tab.id === "debtors"
                    ? "Borcu olan kimse yok."
                    : "Vadesi geçen borç yok.",
              }
            : { title: "Henüz kayıt yok.", action: add }
        }
        {...listFooter(list)}
      >
        <DataTable<Person>
          label={tab.label}
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={({ id, kind }) =>
            navigation.navigate(personPage(id, kind, suppliers))
          }
          columns={inCells(columns, { name: "page", kind: "page" })}
        />
      </ListPage>
      {isAdding ? (
        <ProgramRecordDialog
          record="contact"
          title={add.label}
          size="standard"
          fields={[...NEW_FIELDS, ...opening]}
          initial={{ kind: (isSuppliers ? suppliers : customers)[0] }}
          onClose={() => setAdding(false)}
          onSaved={({ id, kind }) => {
            setAdding(false);
            navigation.navigate(personPage(id, String(kind), suppliers));
          }}
        />
      ) : null}
    </>
  );
};

/** What is owed as a list says it: a debt of the shop's own says so. */
const owedText = (balance: number, currency: string): string =>
  balance === 0
    ? "–"
    : balance > 0
      ? moneyOf(balance, currency)
      : `${moneyOf(-balance, currency)} alacaklı`;

type Report = {
  readonly id: string;
  readonly patient: string;
  readonly patient_name: string;
  readonly report_no: string;
  readonly ends_on: string;
  readonly days_left: number;
};

/** Raporu bitecek: the patients whose medical report runs out soon. */
const ReportList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const list = useRows<Report>("claims.report", { search });
  const inCells = useRecordColumns<Report>("patient_report", {
    onChanged: list.reload,
  });
  return (
    <ListPage
      {...frame}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Rapor no ya da etken madde",
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{
        title: "Kayıtlı rapor yok.",
        description: "Raporu hastanın sayfasından ekleyin.",
      }}
      {...listFooter(list)}
    >
      <DataTable<Report>
        label="Raporlar"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        onRowActivate={({ patient }) =>
          navigation.navigate({ view: "person", id: patient, tab: "reports" })
        }
        columns={inCells(
          [
            {
              key: "patient",
              isWrapped: true,
              label: "Hasta",
              isAlwaysVisible: true,
              render: ({ patient, patient_name }) => (
                <Link view="person" id={patient} text={patient_name} />
              ),
            },
            {
              key: "report_no",
              label: "Rapor no",
              render: ({ report_no }) => report_no,
            },
            {
              key: "ends_on",
              label: "Bitiş",
              isAlwaysVisible: true,
              render: ({ ends_on }) => formatDate(ends_on),
            },
            {
              key: "left",
              label: "Kalan",
              isNumeric: true,
              render: ({ days_left }) =>
                days_left < 0 ? "Bitti" : `${String(days_left)} gün`,
            },
          ],
          { patient: "page" }
        )}
      />
    </ListPage>
  );
};

/** Kişiler: who owes the shop, and everybody it knows. */
const PeoplePage: FC<{ readonly tab?: string }> = ({ tab }) => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const tabs = usePeopleTabs();
  const current = tabs.find(({ id }) => id === tab) ?? (tabs[0] as PeopleTab);
  const frame: Frame = {
    title: term("peopleMenu"),
    testId: "people",
    tabs: {
      activeId: current.id,
      onChange: (id) => navigation.replace({ view: "people", tab: id }),
      items: tabs.map(({ id, label }) => ({ id, label })),
    },
  };
  return current.id === "item-debts" ? (
    <DebtList frame={frame} />
  ) : current.id === "reports" ? (
    <ReportList frame={frame} />
  ) : (
    <PersonList key={current.id} frame={frame} tab={current} />
  );
};

type PersonSale = {
  readonly id: string;
  readonly kind: "sale" | "return" | "purchase";
  readonly number: string;
  readonly date: string;
  readonly total: number;
  readonly status: "completed" | "voided";
  readonly paid: number | null;
  readonly open_debt: number;
  readonly contents: string;
  readonly methods: string;
};
const SALE_KINDS = { sale: "Satış", return: "İade", purchase: "Alım" } as const;

const SalesTab = ({ person }: { readonly person: string }): ReactElement => {
  const navigation = useNavigation<Route>();
  const list = usePages<PersonSale>("party.sales", { contact: person });
  return (
    <TableCard title="Satışlar" {...tableFooter(list)}>
      <DataTable<PersonSale>
        label="Satışlar"
        rows={list.rows}
        getRowKey={({ id }) => id}
        isLoading={list.isLoading}
        emptyMessage={list.error ?? "Henüz satış yok."}
        onRowActivate={({ id }) => navigation.navigate({ view: "sale", id })}
        columns={readColumns<PersonSale>("final", [
          {
            key: "date",
            label: "Tarih",
            isAlwaysVisible: true,
            render: ({ date }) => formatDate(date),
          },
          {
            key: "number",
            label: "No",
            isAlwaysVisible: true,
            render: ({ kind, number }) => `${SALE_KINDS[kind]} ${number}`,
          },
          {
            key: "contents",
            isWrapped: true,
            label: "Ürünler",
            render: ({ contents }) => contents,
          },
          {
            key: "total",
            label: "Tutar",
            isMoney: true,
            isAlwaysVisible: true,
            render: ({ total }) => formatMoney(total),
          },
          {
            key: "paid",
            label: "Ödenen",
            isMoney: true,
            render: ({ paid }) => (paid ? formatMoney(paid) : ""),
          },
          {
            key: "debt",
            label: "Kalan borç",
            isMoney: true,
            render: ({ open_debt }) =>
              open_debt ? <strong>{formatMoney(open_debt)}</strong> : "",
          },
          {
            key: "status",
            label: "Durum",
            render: ({ status }) =>
              status === "voided" ? (
                <Badge of={SALE_STATUSES} value="voided" />
              ) : (
                "Tamamlandı"
              ),
          },
          { key: "methods", label: "Ödeme", render: ({ methods }) => methods },
        ])}
      />
    </TableCard>
  );
};

type PatientClaim = {
  readonly id: string;
  readonly number: string;
  readonly claim_on: string;
  readonly institution: string | null;
  readonly institution_name: string | null;
  readonly status: string;
};

/** A patient's prescriptions and medical reports. */
const ClaimsTab = ({ person }: { readonly person: string }): ReactElement => {
  const navigation = useNavigation<Route>();
  const list = useRows<PatientClaim>("claims.claim", {
    filters: { patient: [person] },
  });
  return (
    <TableCard title="Reçeteler" {...tableFooter(list)}>
      <DataTable<PatientClaim>
        label="Reçeteler"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        isLoading={list.isLoading}
        emptyMessage={list.error ?? "Henüz reçete yok."}
        onRowActivate={({ id }) => navigation.navigate({ view: "claim", id })}
        columns={readColumns<PatientClaim>("page", [
          {
            key: "number",
            label: "No",
            isAlwaysVisible: true,
            render: ({ number }) => number,
          },
          {
            key: "date",
            label: "Tarih",
            render: ({ claim_on }) => formatDate(claim_on),
          },
          {
            key: "institution",
            isWrapped: true,
            label: "Kurum",
            render: ({ institution, institution_name }) => (
              <Link
                view="institution"
                id={institution}
                text={institution_name}
              />
            ),
          },
        ])}
      />
    </TableCard>
  );
};

const REPORT_FIELDS = [
  "report_no",
  "starts_on",
  "ends_on",
  "diagnosis",
  "substances",
  "note",
] as const;
const ReportsTab = ({ person }: { readonly person: string }): ReactElement => {
  const [edited, setEdited] = useState<Report | "new" | null>(null);
  const list = useRows<Report>("claims.report", {
    filters: { patient: [person] },
  });
  const inCells = useRecordColumns<Report>("patient_report", {
    onChanged: list.reload,
  });
  return (
    <TableCard
      title="Raporlar"
      {...tableFooter(list)}
      toolbar={
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          onClick={() => setEdited("new")}
        >
          Yeni rapor
        </WriteButton>
      }
    >
      <DataTable<Report>
        label="Raporlar"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        isLoading={list.isLoading}
        emptyMessage={list.error ?? "Henüz rapor yok."}
        onRowActivate={setEdited}
        columns={inCells([
          {
            key: "report_no",
            label: "Rapor no",
            isAlwaysVisible: true,
            render: ({ report_no }) => report_no,
          },
          {
            key: "ends_on",
            label: "Bitiş",
            isAlwaysVisible: true,
            render: ({ ends_on }) => formatDate(ends_on),
          },
          {
            key: "left",
            label: "Kalan",
            isNumeric: true,
            render: ({ days_left }) =>
              days_left < 0 ? "Bitti" : `${String(days_left)} gün`,
          },
        ])}
      />
      {edited === null ? null : (
        <ProgramRecordDialog
          record="patient_report"
          title={edited === "new" ? "Yeni rapor" : "Raporu düzenle"}
          fields={REPORT_FIELDS}
          row={edited === "new" ? null : edited}
          initial={{ patient: person }}
          onClose={() => setEdited(null)}
          onSaved={() => {
            setEdited(null);
            list.reload();
          }}
        />
      )}
    </TableCard>
  );
};

type PersonDialog = "charge" | "collect" | "edit" | "merge" | "gold" | "remove";

/** Bir müşteri ya da hasta: who they are, what they owe, what they bought. */
const PersonPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab = "summary",
}) => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const { run } = useRun();
  const { hasClaims, hasGold } = useSector();
  const { isModuleOn } = useProgram();
  const { customers } = useKinds();
  const opening = useOpeningFields("opening_balance");
  const [dialog, setDialog] = useState<PersonDialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(
    () => call<Person>("party.contact:get", id),
    [id, round]
  );
  const { accounts, balances, isKnown, read } = useAccounts(id, round);
  const mergeBack = useMergeBack(id, round, () => setRound((now) => now + 1));
  const back = {
    label: term("peopleMenu"),
    onClick: () => navigation.navigate({ view: "people" }),
  };
  const person = load.data;
  if (person === null || !isKnown)
    return (
      <RecordPage
        testId="person"
        title={term("contact")}
        back={back}
        isLoading={load.isLoading || read.isLoading}
        error={load.error ?? read.error}
        onRetry={() => {
          load.reload();
          read.reload();
        }}
        tabs={[]}
      />
    );
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const Charge = (
    <HandDebtDialog
      owner={{ contact: id }}
      name={person.name}
      onClose={close}
      onDone={changed}
    />
  );
  const Collect = hasGold ? (
    <SettleAccountDialog
      person={person}
      balances={balances}
      direction="in"
      onClose={close}
      onDone={changed}
    />
  ) : (
    <CollectFor
      contact={person}
      suggested={Math.max(0, balances["TRY"] ?? 0)}
      onClose={close}
      onCollected={changed}
    />
  );
  return (
    <>
      <RecordPage
        testId="person"
        title={person.name}
        meta={[
          labelOf(CONTACT_KINDS, person.kind),
          person.phone === null ? null : formatPhone(person.phone),
        ]
          .filter(Boolean)
          .join(" · ")}
        back={back}
        nextStep={{
          label: "Tahsil et",
          isWrite: true,
          onClick: () => setDialog("collect"),
        }}
        actions={[
          ...(customers.includes(person.kind as never)
            ? [
                {
                  id: "sell",
                  label: "Satış yap",
                  isWrite: true,
                  onSelect: async () => {
                    const cart = await run("pos.cart.open", { customer: id });
                    if (cart !== undefined)
                      navigation.navigate({ view: "till" });
                  },
                },
              ]
            : []),
          ...(hasClaims
            ? [
                {
                  id: "claim",
                  label: "Yeni reçete",
                  isWrite: true,
                  onSelect: () =>
                    navigation.navigate({
                      view: "claims",
                      isNew: true,
                      patient: id,
                    }),
                },
              ]
            : []),
          ...(isModuleOn("repairs")
            ? [
                {
                  id: "job",
                  label: "Tamir ya da emanet al",
                  isWrite: true,
                  onSelect: () =>
                    navigation.navigate({ view: "new-job", contact: id }),
                },
              ]
            : []),
          ...(hasGold
            ? [
                {
                  id: "gold",
                  label: "Has hareketi",
                  isWrite: true,
                  onSelect: () => setDialog("gold"),
                },
              ]
            : []),
          {
            id: "charge",
            label: "Borç yaz",
            isWrite: true,
            onSelect: () => setDialog("charge"),
          },
          ...(person.kind === "customer"
            ? [
                {
                  id: "privacy",
                  label: "Bilgilendirme metni",
                  onSelect: () =>
                    print({
                      output: OUTPUT.privacyNotice,
                      record: person.id,
                    }),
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
          navigation.replace({ view: "person", id, tab: next })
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
                        person.phone === null ? null : formatPhone(person.phone)
                      }
                    />
                    <Fact label="E-posta" value={person.email} />
                    <Fact label="İlçe" value={person.district} />
                    <Fact label="İl" value={person.city} />
                    <Fact label="Vergi no" value={person.tax_number} />
                    <Fact label="Vergi dairesi" value={person.tax_office} />
                    <Fact
                      label="e-Fatura mükellefi"
                      value={person.e_invoice ? "Evet" : "Hayır"}
                    />
                    <Fact
                      label="Veresiye limiti"
                      value={
                        person.credit_limit === null
                          ? "Sınırsız"
                          : formatMoney(person.credit_limit)
                      }
                    />
                    <Fact label="Adres" value={person.address} span={12} />
                    <Fact label="Not" value={person.notes} span={12} />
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
                name={person.name}
                accounts={accounts}
                onChanged={changed}
              />
            ),
          },
          {
            id: "sales",
            label: "Satışlar",
            frame: "cards",
            content: <SalesTab person={id} />,
          },
          {
            id: "invoices",
            label: "Faturalar",
            frame: "cards",
            content: <InvoicesTab person={id} />,
          },
          ...(hasClaims
            ? [
                {
                  id: "claims",
                  label: "Reçeteler",
                  frame: "cards" as const,
                  content: <ClaimsTab person={id} />,
                },
                {
                  id: "reports",
                  label: "Raporlar",
                  frame: "cards" as const,
                  content: <ReportsTab person={id} />,
                },
                {
                  id: "held",
                  label: "Emanet",
                  frame: "cards" as const,
                  content: <HeldTab person={id} />,
                },
              ]
            : []),
        ]}
      />
      {dialog === "collect" && !read.isLoading ? Collect : null}
      {dialog === "charge" ? Charge : null}
      {dialog === "gold" ? (
        <GoldMovementDialog person={person} onClose={close} onDone={changed} />
      ) : null}
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="contact"
          title="Bilgileri düzenle"
          size="standard"
          fields={[...EDIT_FIELDS, ...opening, "notes"]}
          row={person}
          onClose={close}
          onSaved={changed}
        />
      ) : null}
      {mergeBack.dialog}
      {dialog === "merge" ? (
        <MergeDialog person={person} onClose={close} onMerged={changed} />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${person.name} silinsin mi?`}
        description="Satışı, borcu ya da ödemesi olan kayıt silinmez."
        confirmLabel="Kaydı sil"
        onClose={close}
        onConfirm={async () => {
          const gone = await run(
            "party.contact:remove",
            { id, version: person.version },
            { done: "Kayıt silindi." }
          );
          close();
          if (gone !== undefined) navigation.replace({ view: "people" });
        }}
      />
    </>
  );
};

export { PeoplePage, PersonPage };
