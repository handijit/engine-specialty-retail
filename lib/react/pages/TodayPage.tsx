import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { HomePage, useNavigation, useOpen } from "@handijitcom/app-kit/react";
import {
  COUNT_STATUSES,
  RECEIVING_STATUSES,
  RETURN_LIST_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import { formatDate, formatDateTime } from "@handijitcom/ui";
import type { FC } from "react";
import { UpcScan } from "react-bootstrap-icons";

import { statusOf } from "../kit";
import type { Route } from "../routes";

type Today = {
  readonly products: number;
  readonly critical: number;
  readonly labels: number;
  readonly expiring: number;
  readonly expired: number;
  readonly expiryDays: number;
  readonly shortages: number;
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

/** Bugün: what runs out, what expires, which labels wait, and the work left open. */
const TodayPage: FC = () => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call } = useEngine();
  const load = useLoad(() => call<Today>("dashboard.today"), []);
  const { data } = load;
  const products = (tab: string) => () =>
    navigation.navigate({ view: "products", tab });
  const isNew = data?.products === 0;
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
              isWrite: true,
              onClick: () => navigation.navigate({ view: "new-product" }),
            }
          : {
              label: "Mal kabul başlat",
              icon: <UpcScan />,
              isWrite: true,
              onClick: () => navigation.navigate({ view: "new-receiving" }),
            }
      }
      tiles={
        data === null
          ? []
          : [
              {
                id: "critical",
                label: "Kritik stok",
                count: data.critical,
                tone: data.critical > 0 ? "warning" : "neutral",
                hint: "Kritik seviyenin altında",
                onOpen: products("critical"),
              },
              {
                id: "expiring",
                label: "Miadı yaklaşan",
                count: data.expiring,
                tone:
                  data.expired > 0
                    ? "danger"
                    : data.expiring > 0
                      ? "warning"
                      : "neutral",
                hint:
                  data.expired > 0
                    ? `${String(data.expired)} lotun tarihi geçti`
                    : `${String(data.expiryDays)} gün içinde`,
                onOpen: products("expiring"),
              },
              {
                id: "labels",
                label: "Basılmamış etiket",
                count: data.labels,
                tone: data.labels > 0 ? "info" : "neutral",
                hint: "Fiyatı değişen ve yeni ürünler",
                onOpen: products("labels"),
              },
              {
                id: "shortages",
                label: "Eksik notu",
                count: data.shortages,
                tone: data.shortages > 0 ? "info" : "neutral",
                hint: "Sipariş edilmeyi bekliyor",
                onOpen: () =>
                  navigation.navigate({ view: "replenish", tab: "shortages" }),
              },
            ]
      }
      nextUpTitle="Bekleyenler"
      nextUp={
        data === null
          ? []
          : [
              ...data.counts.map(({ id, no, openedAt, status }) => ({
                id: `count-${id}`,
                title: `Sayım ${no}`,
                meta: formatDateTime(openedAt),
                status: statusOf(COUNT_STATUSES, status),
                onOpen: open("count", id) as () => void,
              })),
              ...data.receivings.map(
                ({ date, id, number, status, supplier }) => ({
                  id: `receiving-${id}`,
                  title: `Mal kabul · ${supplier}`,
                  meta: [number, formatDate(date)].filter(Boolean).join(" · "),
                  status: statusOf(RECEIVING_STATUSES, status),
                  onOpen: open("receiving", id) as () => void,
                })
              ),
              ...data.returnLists.map(({ id, no, status, supplier }) => ({
                id: `return-${id}`,
                title: `İade listesi ${no}`,
                meta: supplier,
                status: statusOf(RETURN_LIST_STATUSES, status),
                onOpen: open("return-list", id) as () => void,
              })),
            ]
      }
      emptyNextUp={
        isNew
          ? {
              text: "Ürünlerinizi ekleyin.",
              tip: "Elinizde liste varsa Ayarlar › İçe aktarma ile Excel'den alın.",
            }
          : {
              text: "Bekleyen iş yok.",
              tip: "Açık sayımlar, mal kabuller ve iade listeleri burada görünür.",
            }
      }
    />
  );
};

export { TodayPage };
