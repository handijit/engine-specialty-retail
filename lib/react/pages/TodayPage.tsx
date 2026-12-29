import {
  MessageButton,
  MessageDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  HomePage,
  TableCard,
  useNavigation,
  useOpen,
} from "@handijitcom/app-kit/react";
import {
  CLAIM_STATUSES,
  COUNT_STATUSES,
  MESSAGE_TEXTS,
  RECEIVING_STATUSES,
  RETURN_LIST_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import {
  DataTable,
  formatDate,
  formatDateTime,
  formatMoney,
} from "@handijitcom/ui";
import type { ComponentProps, FC, ReactElement } from "react";
import { useState } from "react";
import { CashCoin, FileMedical, UpcScan } from "react-bootstrap-icons";

import { readColumns } from "../cells";
import { cutFooter, moneyOf, statusOf } from "../kit";
import { useProgram, useSector } from "../program-context";
import type { Route } from "../routes";

type Today = {
  readonly products: number;
  readonly critical: number;
  readonly labels: number;
  readonly expiring: number;
  readonly expired: number;
  readonly expiryDays: number;
  readonly sold: number;
  readonly pieces: number;
  /** Milligrams of fine gold sold today. */
  readonly fine: number;
  /** The day of a till nobody counted. */
  readonly openDay: string | null;
  readonly overdue: number;
  /** In lira, in kuruş. */
  readonly overdueAmount: number;
  readonly goldPrice: {
    readonly price: number | null;
    readonly at: string;
  } | null;
  readonly goldOwed: number;
  readonly readyJobs: number;
  readonly lateJobs: readonly {
    readonly id: string;
    readonly number: string;
    readonly piece: string;
    readonly name: string;
    readonly day: string;
  }[];
  readonly notices: number;
  readonly reports: number;
  readonly drafts: readonly {
    readonly id: string;
    readonly number: string;
    readonly name: string;
    readonly day: string;
    readonly status: string;
  }[];
  readonly periods: readonly {
    readonly id: string;
    readonly period: string;
    readonly grp: string;
    readonly name: string;
  }[];
  readonly receivings: readonly {
    readonly id: string;
    readonly status: string;
    readonly date: string;
    readonly supplier: string;
    readonly number: string | null;
  }[];
  readonly counts: readonly {
    readonly id: string;
    readonly no: string;
    readonly status: string;
    readonly openedAt: string;
  }[];
  readonly returnLists: readonly {
    readonly id: string;
    readonly no: string;
    readonly status: string;
    readonly supplier: string;
  }[];
};
type Reminder = {
  readonly id: string;
  readonly version: number;
  readonly kind: "refill" | "document-expiry";
  readonly day: string;
  readonly contact: string;
  readonly name: string;
  readonly phone: string | null;
};
type HomeProps = ComponentProps<typeof HomePage>;
type Tile = HomeProps["tiles"][number];
type Waiting = HomeProps["nextUp"][number];

const WAITING = { label: "Bekliyor", tone: "warning" } as const;
const LATE = { label: "Geçti", tone: "danger" } as const;

/** Hatırlatılacaklar: whose medicine or report runs out, each with its ready message. */
const Reminders = (): ReactElement | null => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [written, setWritten] = useState<Reminder | null>(null);
  const list = useLoad(
    () => call<readonly Reminder[]>("messaging.reminders.list", {}),
    []
  );
  const rows = list.data ?? [];
  if (rows.length === 0) return null;
  const kind = written?.kind === "refill" ? "refill" : "documentExpiry";
  return (
    <TableCard
      title="Hatırlatılacaklar"
      {...cutFooter(
        Math.min(rows.length, 10),
        rows.length,
        "Mesajı yazılınca sıradaki gelir"
      )}
    >
      <DataTable<Reminder>
        label="Hatırlatılacaklar"
        rows={rows.slice(0, 10)}
        getRowKey={({ id }) => id}
        onRowActivate={({ contact }) =>
          navigation.navigate({ view: "person", id: contact })
        }
        columns={readColumns<Reminder>("computed", [
          {
            key: "name",
            label: "Hasta",
            isAlwaysVisible: true,
            render: ({ day, kind: about, name }) =>
              `${name}: ${about === "refill" ? "ilacı" : "raporu"} ${formatDate(day)}`,
          },
          {
            key: "write",
            srLabel: "Mesaj yaz",
            align: "end",
            render: (row) => <MessageButton onClick={() => setWritten(row)} />,
          },
        ])}
      />
      {written === null ? null : (
        <MessageDialog
          recipient={written}
          texts={MESSAGE_TEXTS}
          asks={[{ kind, values: { tarih: formatDate(written.day) } }]}
          onClose={() => setWritten(null)}
          onOpened={async () => {
            await call("messaging.reminders.result", {
              reminder: written.id,
              version: written.version,
              outcome: "reached",
            });
            setWritten(null);
            list.reload();
          }}
        />
      )}
    </TableCard>
  );
};

/** Bugün: the day's figures of the trade, and the work left open. */
const TodayPage: FC = () => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, has } = useEngine();
  const { menu } = useProgram();
  const { hasClaims, hasGold } = useSector();
  const load = useLoad(
    () =>
      Promise.all([
        call<Today>("dashboard.today"),
        has("cooler")
          ? call<readonly { name: string; isMissing: boolean }[]>(
              "cooler.state"
            )
          : [],
      ]).then(([today, coolers]) => ({ ...today, coolers })),
    []
  );
  const { data } = load;
  const go = (route: Route) => () => navigation.navigate(route);
  const products = (tab: string) => go({ view: "products", tab });
  const isNew = data?.products === 0;

  const tilesOf = (today: Today): readonly Tile[] => {
    const critical: Tile = {
      id: "critical",
      label: "Kritik stok",
      count: today.critical,
      tone: today.critical > 0 ? "warning" : "neutral",
      hint: "Kritik seviyenin altında",
      onOpen: products("critical"),
    };
    const expiring: Tile = {
      id: "expiring",
      label: "Miadı yaklaşan",
      count: today.expiring,
      tone:
        today.expired > 0
          ? "danger"
          : today.expiring > 0
            ? "warning"
            : "neutral",
      hint:
        today.expired > 0
          ? `${String(today.expired)} lotun tarihi geçti`
          : `${String(today.expiryDays)} gün içinde`,
      onOpen: products("expiring"),
    };
    const sold: Tile = {
      id: "sold",
      label: "Bugünkü satış",
      count: formatMoney(today.sold),
      tone: "neutral",
      hint: hasGold
        ? `${String(today.pieces)} satış, ${moneyOf(today.fine, "HAS-G")}`
        : `${String(today.pieces)} satış`,
      onOpen: go({ view: "till", tab: "sales" }),
    };
    if (hasGold)
      return [
        {
          id: "price",
          label: "Günün fiyatı",
          count:
            today.goldPrice === null || today.goldPrice.price === null
              ? "Girilmedi"
              : formatMoney(Math.round(today.goldPrice.price / 100)),
          tone: today.goldPrice === null ? "warning" : "success",
          hint:
            today.goldPrice === null
              ? "Bugünün fiyatını yazın"
              : `24 ayar, ${formatDateTime(today.goldPrice.at)}`,
          onOpen: go({ view: "prices" }),
        },
        sold,
        {
          id: "ready",
          label: "Hazır tamir",
          count: today.readyJobs,
          tone: today.readyJobs > 0 ? "success" : "neutral",
          hint: "Teslim edilecek",
          onOpen: go({ view: "jobs", tab: "ready" }),
        },
        {
          id: "owed",
          label: "Toptancıya has borç",
          count: moneyOf(today.goldOwed, "HAS-G"),
          tone: "neutral",
          hint: "Toptancı ve atölye",
          onOpen: go({ view: "people", tab: "suppliers" }),
        },
      ];
    if (hasClaims)
      return [
        {
          id: "notices",
          label: "Bekleyen İTS bildirimi",
          count: today.notices,
          tone: today.notices > 0 ? "warning" : "neutral",
          hint: "İTS'de elle yapılır",
          onOpen: go({ view: "claims", tab: "notices" }),
        },
        expiring,
        critical,
        {
          id: "reports",
          label: "Raporu bitecek hasta",
          count: today.reports,
          tone: today.reports > 0 ? "info" : "neutral",
          hint: "Yakında bitecekler",
          onOpen: go({ view: "people", tab: "reports" }),
        },
      ];
    return [
      sold,
      critical,
      expiring,
      {
        id: "labels",
        label: "Etiket bekleyen",
        count: today.labels,
        tone: today.labels > 0 ? "info" : "neutral",
        hint: "Henüz basılmadı",
        onOpen: products("labels"),
      },
    ];
  };

  const waitingOf = ({
    coolers,
    counts,
    drafts,
    goldPrice,
    lateJobs,
    openDay,
    overdue,
    overdueAmount,
    periods,
    receivings,
    returnLists,
  }: NonNullable<typeof data>): readonly Waiting[] => [
    ...(hasGold && goldPrice === null
      ? [
          {
            id: "price",
            title: "Bugünün fiyatı girilmedi",
            meta: "Satış fiyatları dünkü değerle hesaplanır",
            status: WAITING,
            onOpen: go({ view: "prices" }),
          },
        ]
      : []),
    ...coolers
      .filter(({ isMissing }) => isMissing)
      .map(({ name }) => ({
        id: `cooler-${name}`,
        title: `${name}: bugünkü sıcaklık girilmedi`,
        status: WAITING,
        onOpen: go({ view: "coolers" }),
      })),
    ...(openDay === null
      ? []
      : [
          {
            id: "open-day",
            title: `${formatDate(openDay)} gününün kasası sayılmadı`,
            status: LATE,
            onOpen: go({ view: "day-end" }),
          },
        ]),
    ...lateJobs.map(({ day, id, name, number, piece }) => ({
      id: `job-${id}`,
      title: `${number} · ${piece}`,
      meta: `${name}, teslim günü ${formatDate(day)}`,
      status: LATE,
      onOpen: open("job", id) as () => void,
    })),
    ...periods.map(({ grp, id, name, period }) => ({
      id: `period-${id}`,
      title: `Dönem sonu · ${name}`,
      meta: [period.split("-").toReversed().join("."), grp]
        .filter(Boolean)
        .join(" "),
      status: WAITING,
      onOpen: open("period", id) as () => void,
    })),
    ...drafts.map(({ day, id, name, number, status }) => ({
      id: `claim-${id}`,
      title: `Reçete ${number}`,
      meta: `${name}, ${formatDate(day)}`,
      status: statusOf(CLAIM_STATUSES, status),
      onOpen: open("claim", id) as () => void,
    })),
    ...(overdue === 0
      ? []
      : [
          {
            id: "overdue",
            title: `${String(overdue)} kişinin borcunun vadesi geçti`,
            // Gold owed is told in the list alone.
            ...(overdueAmount === 0
              ? {}
              : { amount: formatMoney(overdueAmount) }),
            status: LATE,
            onOpen: go({
              view: "people",
              tab:
                menu.includes("people") && !hasGold && !hasClaims
                  ? "overdue"
                  : "debtors",
            }),
          },
        ]),
    ...counts.map(({ id, no, openedAt, status }) => ({
      id: `count-${id}`,
      title: `Sayım ${no}`,
      meta: formatDateTime(openedAt),
      status: statusOf(COUNT_STATUSES, status),
      onOpen: open("count", id) as () => void,
    })),
    ...receivings.map(({ date, id, number, status, supplier }) => ({
      id: `receiving-${id}`,
      title: `Mal kabul · ${supplier}`,
      meta: [number, formatDate(date)].filter(Boolean).join(" · "),
      status: statusOf(RECEIVING_STATUSES, status),
      onOpen: open("receiving", id) as () => void,
    })),
    ...returnLists.map(({ id, no, status, supplier }) => ({
      id: `return-${id}`,
      title: `İade listesi ${no}`,
      meta: supplier,
      status: statusOf(RETURN_LIST_STATUSES, status),
      onOpen: open("return-list", id) as () => void,
    })),
  ];

  return (
    <HomePage
      testId="today"
      isLoading={load.isLoading && data === null}
      error={load.error}
      onRetry={load.reload}
      primaryAction={
        isNew
          ? {
              label: "İlk ürünü ekle",
              isNew: true,
              icon: <UpcScan />,
              isWrite: true,
              onClick: go({ view: "new-product" }),
            }
          : hasClaims
            ? {
                label: "Reçete karşıla",
                icon: <FileMedical />,
                isWrite: true,
                onClick: go({ view: "claims", isNew: true }),
              }
            : {
                label: hasGold ? "Satış yap" : "Kasayı aç",
                icon: <CashCoin />,
                isWrite: true,
                onClick: go({ view: "till" }),
              }
      }
      tiles={data === null ? [] : tilesOf(data)}
      nextUpTitle="Bekleyenler"
      nextUp={data === null ? [] : waitingOf(data)}
      emptyNextUp={
        isNew
          ? {
              text: "Ürünlerinizi ekleyin.",
              tip: "Elinizde liste varsa Ayarlar › İçe ve dışa aktarma ile Excel'den alın.",
            }
          : {
              text: "Bekleyen iş yok.",
              tip: "Yarım kalan işler ve günü geçenler burada görünür.",
            }
      }
      {...(has("messaging") && hasClaims ? { aside: <Reminders /> } : {})}
    />
  );
};

export { TodayPage };
