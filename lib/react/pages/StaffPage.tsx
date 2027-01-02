import {
  ProgramRecordDialog,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useNavigation,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  DataTable,
  formatPercent,
  formatPhone,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { useRecordColumns } from "../cells";
import { listFooter, useRun } from "../kit";
import type { Frame } from "../kit";
import type { Route } from "../routes";
import { StaffRules } from "../rules";
import { useRows } from "../use-rows";

type Employee = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly title: string | null;
  readonly phone: string | null;
  readonly discount_limit: number | null;
  readonly active: boolean;
};

const TABS = [
  { id: "active", label: "Çalışan" },
  { id: "left", label: "Ayrılan" },
  { id: "all", label: "Tümü" },
  { id: "rules", label: "Kurallar" },
] as const;
const FILTERS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  active: { active: true },
  left: { active: false },
  all: {},
};

const EmployeeList = ({
  frame,
  tab,
}: {
  readonly frame: Frame;
  readonly tab: string;
}): ReactElement => {
  const { run } = useRun();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const [edited, setEdited] = useState<Employee | "new" | null>(null);
  const list = useRows<Employee>("staff.employee", {
    search,
    filters: FILTERS[tab] ?? {},
  });
  const inCells = useRecordColumns<Employee>("employee", {
    onChanged: list.reload,
  });
  const add = {
    label: "Yeni personel",
    isWrite: true,
    onClick: () => setEdited("new"),
  };
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={add}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad ya da telefon",
        }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={
          tab === "left"
            ? { title: "Ayrılan yok." }
            : {
                title: "Henüz personel yok.",
                description:
                  "Eklediğiniz kişi satışta ve sıcaklık kaydında listeden seçilir.",
                action: add,
              }
        }
        {...listFooter(list)}
      >
        <DataTable<Employee>
          label="Personel"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={setEdited}
          columns={inCells(
            [
              {
                key: "name",
                isWrapped: true,
                label: "Ad",
                isAlwaysVisible: true,
                render: ({ name }) => name,
              },
              {
                key: "title",
                label: "Görev",
                render: ({ title }) => title ?? "",
              },
              {
                key: "phone",
                label: "Telefon",
                render: ({ phone }) =>
                  phone === null ? "–" : formatPhone(phone),
              },
              {
                key: "discount_limit",
                label: "İndirim sınırı",
                isNumeric: true,
                render: ({ discount_limit }) =>
                  discount_limit === null
                    ? "Genel sınır"
                    : formatPercent(discount_limit / 100),
              },
              {
                key: "active",
                label: "Çalışıyor",
                render: ({ active }) => (
                  <StatusBadge tone={active ? "success" : "neutral"}>
                    {active ? "Çalışıyor" : "Ayrıldı"}
                  </StatusBadge>
                ),
              },
              {
                key: "remove",
                srLabel: "Sil",
                align: "end",
                render: ({ id, name, version }) => (
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    aria-label={`Personeli sil: ${name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      return run(
                        "staff.employee:remove",
                        { id, version },
                        { done: "Personel silindi.", onUndone: list.reload }
                      ).then(list.reload);
                    }}
                  >
                    Sil
                  </WriteButton>
                ),
              },
            ],
            { name: "page" }
          )}
        />
      </ListPage>
      {edited === null ? null : (
        <ProgramRecordDialog
          record="employee"
          title={edited === "new" ? "Yeni personel" : "Personeli düzenle"}
          row={edited === "new" ? null : edited}
          onClose={() => setEdited(null)}
          onSaved={() => {
            setEdited(null);
            list.reload();
          }}
        />
      )}
    </>
  );
};

/** Personel: who works in the shop, and how much they may take off without a reason. */
const StaffPage: FC<{ readonly tab?: string }> = ({ tab = "active" }) => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const frame: Frame = {
    title: term("staffMenu"),
    testId: "staff",
    tabs: {
      activeId: tab,
      onChange: (id) => navigation.replace({ view: "staff", tab: id }),
      items: TABS.map(({ id, label }) => ({ id, label })),
    },
  };
  return tab === "rules" ? (
    <ListPage {...frame} panel={<StaffRules />} />
  ) : (
    <EmployeeList key={tab} frame={frame} tab={tab} />
  );
};

export { StaffPage };
