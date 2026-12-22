import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  DuplicateNotice,
  ListPage,
  RecordPage,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  CONTACT_KINDS,
  SALE_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import type { ContactKindId } from "@handijitcom/engine-specialty-retail";
import {
  ConfirmDialog,
  DataTable,
  FormGrid,
  FormGridItem,
  formatDate,
  formatMoney,
  formatPhone,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ComponentProps, FC, ReactElement } from "react";
import { useState } from "react";

import { AccountTab, BalanceCard, useAccounts } from "../account-tab";
import { ActionDialog } from "../action-dialog";
import { CollectFor } from "../collect";
import {
  Badge,
  Fact,
  labelOf,
  listFooter,
  moneyOf,
  RecordPicker,
  useRun,
} from "../kit";
import type { Frame } from "../kit";
import { useKinds } from "../people";
import { useSector } from "../program-context";
import type { Route } from "../routes";
import { GoldMovementDialog, SettleAccountDialog } from "../settle";
import { useRows } from "../use-rows";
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
  readonly city: string | null;
  readonly address: string | null;
  readonly tax_number: string | null;
  readonly tax_office: string | null;
  readonly credit_limit: number | null;
  readonly due_days: number | null;
  readonly note: string | null;
  readonly balance: number;
  readonly balance_has_g?: number;
  readonly balance_usd?: number;
  readonly balance_eur?: number;
  readonly overdue: number;
};

const NEW_FIELDS = [
  "name",
  "kind",
  "phone",
  "tax_number",
  "tax_office",
  "credit_limit",
] as const;
const MONEY_FIELDS = [
  "opening_balance",
  "opening_payable",
  "opening_balance_has_g",
  "opening_payable_has_g",
] as const;
const EDIT_FIELDS = [
  "name",
  "phone",
  "email",
  "tax_number",
  "tax_office",
  "city",
  "address",
  "credit_limit",
  "due_days",
  ...MONEY_FIELDS,
  "note",
] as const;

/** Where a person's page is: who the shop buys from has a page of their own. */
const pageOf = (
  id: string,
  kind: string,
  suppliers: readonly string[]
): Route =>
  suppliers.includes(kind) ? { view: "supplier", id } : { view: "person", id };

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
  const [search, setSearch] = useState("");
  const [isAdding, setAdding] = useState(false);
  const list = useRows<Person>("party.contact", {
    search,
    filters: tab.filters,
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
    {
      key: "phone",
      label: "Telefon",
      render: ({ phone }) => (phone === null ? "–" : formatPhone(phone)),
    },
    ...(hasGold
      ? []
      : [
          {
            key: "overdue",
            label: "Vadesi geçen",
            isMoney: true,
            render: ({ overdue }: Person) =>
              overdue > 0 ? formatMoney(overdue) : "–",
          },
        ]),
    {
      key: "balance",
      label: hasGold ? "Lira" : "Borç",
      isMoney: true,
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
            isMoney: true,
            render: (row: Person) =>
              owedText(
                // The card keeps gold in ten-thousandths of a gram, an account in milligrams.
                Math.round((row[field] ?? 0) / (currency === "HAS-G" ? 10 : 1)),
                currency
              ),
          }))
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
            navigation.navigate(pageOf(id, kind, suppliers))
          }
          columns={columns}
        />
      </ListPage>
      {isAdding ? (
        <ProgramRecordDialog
          record="contact"
          title={add.label}
          size="standard"
          fields={[
            ...NEW_FIELDS,
            ...(hasGold ? MONEY_FIELDS : ["opening_balance"]),
          ]}
          initial={{ kind: (isSuppliers ? suppliers : customers)[0] }}
          onClose={() => setAdding(false)}
          onSaved={({ id, kind }) =>
            navigation.navigate(pageOf(id, String(kind), suppliers))
          }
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
  const [search, setSearch] = useState("");
  const list = useRows<Report>("claims.report", { search });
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
        columns={[
          {
            key: "patient",
            label: "Hasta",
            isAlwaysVisible: true,
            render: ({ patient_name }) => patient_name,
          },
          {
            key: "no",
            label: "Rapor no",
            render: ({ report_no }) => report_no,
          },
          {
            key: "ends",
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
        ]}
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

/** Birleştir: the same person written twice becomes one, their accounts and papers together. */
const MergeDialog = ({
  onClose,
  onMerged,
  person,
}: {
  readonly person: Person;
  readonly onClose: () => void;
  readonly onMerged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const { customers, suppliers } = useKinds();
  const [other, setOther] = useState<string | null>(null);
  const found = useLoad(
    () =>
      call<readonly Person[]>("party.duplicates.find", {
        name: person.name,
        ...(person.phone === null ? {} : { phone: person.phone }),
        ...(person.tax_number === null ? {} : { taxNumber: person.tax_number }),
        exclude: person.id,
      }),
    [person.id]
  );
  return (
    <ActionDialog
      testId="merge-dialog"
      title={`Birleştir · ${person.name}`}
      description="Seçilen kaydın hesabı ve belgeleri bu kayda geçer; o kayıt kapanır."
      submitLabel="Birleştir"
      isDirty={other !== null}
      fields={["merge"]}
      onClose={onClose}
      check={(): Readonly<Record<string, string>> =>
        other === null ? { merge: "Birleştirilecek kaydı seçin." } : {}
      }
      onSubmit={async () => {
        const { version } = await call<Person>(
          "party.contact:get",
          other as string
        );
        await call("party.duplicates.merge", {
          keep: person.id,
          merge: other,
          version,
        });
        toast.success("İki kayıt birleştirildi.");
        onMerged();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <DuplicateNotice
              title="Aynı kişi olabilecek kayıtlar"
              candidates={(found.data ?? []).map(({ id, name, phone }) => ({
                id,
                label: name,
                detail: phone === null ? "Telefonu yok" : formatPhone(phone),
              }))}
              onOpen={(id) => navigation.navigate({ view: "person", id })}
              onUse={setOther}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <RecordPicker
              label="Birleştirilecek kayıt"
              channel="party.contact"
              filters={{ kind: [...customers, ...suppliers] }}
              value={other}
              onChange={setOther}
              isRequired
              error={problem("merge")}
              searchPlaceholder="Ad ya da telefon"
              emptyMessage="Bu adla kayıt yok."
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

type PersonSale = {
  readonly id: string;
  readonly kind: "sale" | "return" | "purchase";
  readonly number: string;
  readonly date: string;
  readonly total: number;
  readonly status: "completed" | "voided";
};
const SALE_KINDS = { sale: "Satış", return: "İade", purchase: "Alım" } as const;

const SalesTab = ({ person }: { readonly person: string }): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const list = useLoad(
    () => call<readonly PersonSale[]>("party.sales", { contact: person }),
    [person]
  );
  return (
    <TableCard title="Satışlar">
      <DataTable<PersonSale>
        label="Satışlar"
        rows={[...(list.data ?? [])]}
        getRowKey={({ id }) => id}
        isLoading={list.isLoading && list.data === null}
        emptyMessage={list.error ?? "Henüz satış yok."}
        onRowActivate={({ id }) => navigation.navigate({ view: "sale", id })}
        columns={[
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
            key: "status",
            label: "Durum",
            render: ({ status }) =>
              status === "voided" ? (
                <Badge of={SALE_STATUSES} value="voided" />
              ) : (
                "Tamamlandı"
              ),
          },
          {
            key: "total",
            label: "Tutar",
            isMoney: true,
            isAlwaysVisible: true,
            render: ({ total }) => formatMoney(total),
          },
        ]}
      />
    </TableCard>
  );
};

type PatientClaim = {
  readonly id: string;
  readonly number: string;
  readonly claim_on: string;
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
    <TableCard title="Reçeteler">
      <DataTable<PatientClaim>
        label="Reçeteler"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        isLoading={list.isLoading}
        emptyMessage={list.error ?? "Henüz reçete yok."}
        onRowActivate={({ id }) => navigation.navigate({ view: "claim", id })}
        columns={[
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
            label: "Kurum",
            render: ({ institution_name }) => institution_name ?? "–",
          },
        ]}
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
  return (
    <TableCard
      title="Raporlar"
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
        columns={[
          {
            key: "no",
            label: "Rapor no",
            isAlwaysVisible: true,
            render: ({ report_no }) => report_no,
          },
          {
            key: "ends",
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
        ]}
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

type PersonDialog = "collect" | "edit" | "merge" | "gold" | "remove";

/** Bir müşteri ya da hasta: who they are, what they owe, what they bought. */
const PersonPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab = "summary",
}) => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const { run } = useRun();
  const { hasClaims, hasGold } = useSector();
  const [current, setCurrent] = useState(tab);
  const [dialog, setDialog] = useState<PersonDialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(
    () => call<Person>("party.contact:get", id),
    [id, round]
  );
  const { accounts, balances } = useAccounts(id, round);
  const back = {
    label: term("peopleMenu"),
    onClick: () => navigation.navigate({ view: "people" }),
  };
  const person = load.data;
  if (person === null)
    return (
      <RecordPage
        testId="person"
        title={term("contact")}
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
    setRound(round + 1);
  };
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
            id: "merge",
            label: "Birleştir",
            isWrite: true,
            onSelect: () => setDialog("merge"),
          },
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
                    <Fact label="İl" value={person.city} />
                    <Fact label="Vergi no" value={person.tax_number} />
                    <Fact label="Vergi dairesi" value={person.tax_office} />
                    <Fact
                      label="Veresiye limiti"
                      value={
                        person.credit_limit === null
                          ? "Sınırsız"
                          : formatMoney(person.credit_limit)
                      }
                    />
                    <Fact label="Adres" value={person.address} span={12} />
                    <Fact label="Not" value={person.note} span={12} />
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
      {dialog === "collect" ? Collect : null}
      {dialog === "gold" ? (
        <GoldMovementDialog person={person} onClose={close} onDone={changed} />
      ) : null}
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="contact"
          title="Bilgileri düzenle"
          size="standard"
          fields={
            hasGold
              ? EDIT_FIELDS
              : EDIT_FIELDS.filter(
                  (field) =>
                    field !== "opening_payable" && !field.endsWith("_has_g")
                )
          }
          row={person}
          onClose={close}
          onSaved={changed}
        />
      ) : null}
      {dialog === "merge" ? (
        <MergeDialog person={person} onClose={close} onMerged={changed} />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${person.name} silinsin mi?`}
        description="Hesabında hareket ya da adına satış olan kayıt silinmez."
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
