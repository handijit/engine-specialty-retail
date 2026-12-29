import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  RecordPage,
  useNavigation,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  CAMPAIGN_KINDS,
  CAMPAIGN_STATUSES,
  RULE_DAYS,
} from "@handijitcom/engine-specialty-retail";
import {
  ConfirmDialog,
  DataTable,
  FormGrid,
  formatDate,
  formatMoney,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ComponentProps, FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns } from "../cells";
import { Fact, labelOf, listFooter, quantity, useRun } from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";
import { useRows } from "../use-rows";

type Campaign = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly summary: string;
  readonly valid_from: string | null;
  readonly valid_to: string | null;
  readonly days: string;
  readonly time_from: string | null;
  readonly time_to: string | null;
  readonly products: readonly string[];
  readonly groups: readonly string[];
  readonly status: "active" | "upcoming" | "ended" | "off";
};
type Result = {
  readonly sales: number;
  readonly quantity: number;
  readonly turnover: number;
  readonly discount: number;
};

const TONES: Readonly<
  Record<Campaign["status"], ComponentProps<typeof StatusBadge>["tone"]>
> = {
  active: "success",
  upcoming: "info",
  ended: "neutral",
  off: "neutral",
};
const TABS = [
  { id: "active", label: "Etkin" },
  { id: "upcoming", label: "Gelecek" },
  { id: "ended", label: "Biten" },
  { id: "all", label: "Tümü" },
] as const;
const FILTERS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  active: { status: ["active"] },
  upcoming: { status: ["upcoming"] },
  ended: { status: ["ended", "off"] },
  all: {},
};

const whenOf = ({ valid_from, valid_to }: Campaign): string =>
  valid_from === null && valid_to === null
    ? "Süresiz"
    : [
        valid_from === null ? "" : formatDate(valid_from),
        valid_to === null ? "sonrası" : `– ${formatDate(valid_to)}`,
      ]
        .join(" ")
        .trim();

const State = ({
  status,
}: {
  readonly status: Campaign["status"];
}): ReactElement => (
  <StatusBadge tone={TONES[status]}>
    {labelOf(CAMPAIGN_STATUSES, status)}
  </StatusBadge>
);

/** Kampanyalar: what is on now, what is to come and what is over. */
const CampaignsPage: FC<{ readonly tab?: string }> = ({ tab = "active" }) => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const [isAdding, setAdding] = useState(false);
  const list = useRows<Campaign>("promotions.campaign", {
    search,
    filters: FILTERS[tab] ?? {},
  });
  const counts = useLoad(
    () =>
      Promise.all(
        TABS.map(async ({ id }) => {
          const { total } = await call<Page<Campaign>>(
            "promotions.campaign:list",
            { filters: FILTERS[id], limit: 1 }
          );
          return [id, total] as const;
        })
      ).then((pairs) => new Map<string, number>(pairs)),
    []
  );
  const add = {
    label: "Yeni kampanya",
    isWrite: true,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        title={term("campaignsMenu")}
        testId="campaigns"
        primaryAction={add}
        tabs={{
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            navigation.replace({ view: "campaigns", tab: id });
          },
          items: TABS.map(({ id, label }) => ({
            id,
            label,
            count: counts.data?.get(id) ?? null,
          })),
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Kampanya adı",
        }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Burada kampanya yok.",
          description:
            "Kampanyanın indirimi satışta kendiliğinden uygulanır. Alkol, tütün ve ilaç kampanyaya girmez.",
          action: add,
        }}
        {...listFooter(list)}
      >
        <DataTable<Campaign>
          label="Kampanyalar"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "campaign", id })
          }
          columns={readColumns<Campaign>(
            "page",
            [
              {
                key: "name",
                label: "Kampanya",
                isAlwaysVisible: true,
                render: ({ name }) => name,
              },
              {
                key: "summary",
                label: "İndirim",
                isAlwaysVisible: true,
                render: ({ summary }) => summary,
              },
              { key: "when", label: "Süre", render: whenOf },
              {
                key: "status",
                label: "Durum",
                render: ({ status }) => <State status={status} />,
              },
            ],
            { status: "computed" }
          )}
        />
      </ListPage>
      {isAdding ? (
        <ProgramRecordDialog
          record="campaign"
          title="Yeni kampanya"
          size="standard"
          onClose={() => setAdding(false)}
          onSaved={({ id }) => {
            setAdding(false);
            navigation.navigate({ view: "campaign", id });
          }}
        />
      ) : null}
    </>
  );
};

/** Bir kampanya: its terms, and what it sold. */
const CampaignPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const { run } = useRun();
  const [dialog, setDialog] = useState<"edit" | "remove" | null>(null);
  const load = useLoad(
    () =>
      Promise.all([
        call<Campaign>("promotions.campaign:get", id),
        call<Result>("promotions.result", { campaign: id }),
      ]),
    [id]
  );
  const back = {
    label: term("campaignsMenu"),
    onClick: () => navigation.navigate({ view: "campaigns" }),
  };
  if (load.data === null)
    return (
      <RecordPage
        testId="campaign"
        title={term("campaign")}
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const [campaign, result] = load.data;
  const { products, groups } = campaign;
  const isTimed = campaign.time_from !== null || campaign.time_to !== null;
  return (
    <>
      <RecordPage
        testId="campaign"
        title={campaign.name}
        status={{
          label: labelOf(CAMPAIGN_STATUSES, campaign.status),
          tone: TONES[campaign.status] ?? "neutral",
        }}
        meta={campaign.summary}
        back={back}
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
                <ContentCard title="Sonuç">
                  <FormGrid>
                    <Fact label="Satış" value={String(result.sales)} span={3} />
                    <Fact
                      label="Satılan miktar"
                      value={quantity(result.quantity)}
                      span={3}
                    />
                    <Fact
                      label="Ciro"
                      value={formatMoney(result.turnover)}
                      span={3}
                    />
                    <Fact
                      label="Verilen indirim"
                      value={formatMoney(result.discount)}
                      span={3}
                    />
                  </FormGrid>
                </ContentCard>
                <ContentCard
                  title="Koşullar"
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
                      label="Tür"
                      value={labelOf(CAMPAIGN_KINDS, campaign.kind)}
                    />
                    <Fact label="Süre" value={whenOf(campaign)} />
                    <Fact
                      label="Günler"
                      value={labelOf(RULE_DAYS, campaign.days)}
                    />
                    {isTimed ? (
                      <Fact
                        label="Saatler"
                        value={`${campaign.time_from ?? "00:00"} – ${campaign.time_to ?? "24:00"}`}
                      />
                    ) : null}
                    <Fact
                      label="Kapsam"
                      value={
                        products.length + groups.length === 0
                          ? "Bütün ürünler"
                          : [
                              products.length === 0
                                ? null
                                : `${String(products.length)} ürün`,
                              groups.length === 0
                                ? null
                                : `${String(groups.length)} ürün grubu`,
                            ]
                              .filter(Boolean)
                              .join(", ")
                      }
                    />
                  </FormGrid>
                </ContentCard>
              </>
            ),
          },
        ]}
      />
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="campaign"
          title="Kampanyayı düzenle"
          size="standard"
          row={campaign}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            load.reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${campaign.name} silinsin mi?`}
        description="Yapılan satışlardaki indirimler değişmez."
        confirmLabel="Kampanyayı sil"
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          const gone = await run(
            "promotions.campaign:remove",
            { id, version: campaign.version },
            { done: "Kampanya silindi." }
          );
          setDialog(null);
          if (gone !== undefined) navigation.replace({ view: "campaigns" });
        }}
      />
    </>
  );
};

export { CampaignPage, CampaignsPage };
