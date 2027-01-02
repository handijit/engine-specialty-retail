import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  PatternState,
  RecordPage,
  useNavigation,
  useOnScreen,
  useTabState,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import { RECEIVING_STATUSES } from "@handijitcom/engine-specialty-retail";
import {
  Alert,
  Button,
  DataTable,
  DateField,
  Field,
  FileUpload,
  FormGrid,
  FormGridItem,
  formatDate,
  Input,
  SegmentedControl,
  UIVariant,
  toast,
  formatPhone,
} from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns } from "../cells";
import { Link } from "../links";
import { Badge, Fact, listFooter, refusalDetails, knownTotal } from "../kit";
import type { Frame, Page } from "../kit";
import { SupplierPicker } from "../people";
import { useProgram } from "../program-context";
import type { Route } from "../routes";
import { useRows } from "../use-rows";
import { useSheet } from "../use-sheet";
import type { Sheet } from "../use-sheet";
import { Orders } from "./ReplenishPages";

type Receiving = {
  readonly id: string;
  /** The names of what it holds. */
  readonly contents: string;
  readonly phone: string | null;
  readonly number: string | null;
  readonly date: string;
  readonly supplier: string;
  readonly supplier_name: string;
  readonly payable: number | null;
  readonly unpriced: number;
  readonly status: string;
};

const OPEN = ["scanning", "checked"] as const;
const TABS = {
  draft: { label: "Taslak", status: OPEN },
  final: { label: "Kesinleşen", status: ["posted"] },
  all: { label: "Tümü", status: [] },
} as const;
type TabId = keyof typeof TABS;
const filterOf = (tab: TabId) =>
  tab === "all" ? {} : { status: TABS[tab].status };

const DRAFT_ORDERS = { status: ["draft"] } as const;

/**
 * Mal kabul: the deliveries; drafts first, for they wait to be finished. Where the program has no
 * Sipariş önerisi of its own the orders are written from here.
 */
const ReceivingsPage: FC<{ readonly tab?: string }> = ({ tab }) => {
  const navigation = useNavigation<Route>();
  const { call, has, term } = useEngine();
  const { menu } = useProgram();
  const hasOrders = has("replenish") && !menu.includes("replenish");
  const counts = useLoad(
    () =>
      Promise.all(
        (Object.keys(TABS) as TabId[]).map(async (id) => {
          const { total } = await call<Page<unknown>>(
            "purchase.receiving:list",
            { filters: filterOf(id), limit: 1 }
          );
          return [id, total] as const;
        })
      ).then((pairs) => Object.fromEntries(pairs) as Record<TabId, number>),
    []
  );
  const orders = useLoad(
    () =>
      hasOrders
        ? call<Page<unknown>>("replenish.order:list", {
            filters: DRAFT_ORDERS,
            limit: 1,
          }).then(({ total }) => total)
        : Promise.resolve(null),
    [hasOrders]
  );
  const isOrders = hasOrders && (tab === undefined || tab === "orders");
  const current: TabId =
    tab !== undefined && tab in TABS ? (tab as TabId) : "draft";
  const start = {
    label: "Mal kabul başlat",
    isNew: true,
    isWrite: true,
    onClick: () => navigation.navigate({ view: "new-receiving" }),
  };
  const frame: Frame & { readonly primaryAction: typeof start } = {
    title: term("receivingMenu"),
    testId: "receivings",
    primaryAction: start,
    moreActions: [
      ...(hasOrders
        ? [
            {
              id: "replenish",
              label: term("replenishMenu"),
              onSelect: () => navigation.navigate({ view: "replenish" }),
            },
          ]
        : []),
      {
        id: "return",
        label: "Tedarikçiye iade",
        isWrite: true,
        onSelect: () => navigation.navigate({ view: "supplier-return" }),
      },
      {
        id: "suppliers",
        label: term("supplier.plural"),
        onSelect: () => navigation.navigate({ view: "suppliers" }),
      },
    ],
    tabs: {
      activeId: isOrders ? "orders" : current,
      onChange: (id) => navigation.replace({ view: "receivings", tab: id }),
      items: [
        ...(hasOrders
          ? [
              {
                id: "orders",
                label: "Sipariş taslağı",
                count: orders.data,
              },
            ]
          : []),
        ...(Object.keys(TABS) as TabId[]).map((id) => ({
          id,
          label:
            hasOrders && id === "draft" ? "Kabul bekleyen" : TABS[id].label,
          count: counts.data?.[id] ?? null,
        })),
      ],
    },
  };
  return isOrders ? (
    <Orders frame={frame} filters={DRAFT_ORDERS} />
  ) : (
    <Deliveries key={current} frame={frame} tab={current} />
  );
};

/** The deliveries of one state. */
const Deliveries = ({
  frame,
  tab: current,
}: {
  readonly frame: Frame & {
    readonly primaryAction: {
      readonly label: string;
      readonly onClick: () => void;
    };
  };
  readonly tab: TabId;
}): ReactElement => {
  const { term } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const list = useRows<Receiving>("purchase.receiving", {
    search,
    filters: filterOf(current),
  });
  const start = frame.primaryAction;
  return (
    <ListPage
      {...frame}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: `${term("supplier")} ya da belge no`,
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={
        current === "draft"
          ? {
              title: "Bekleyen mal kabul yok.",
              description:
                "Gelen malı faturasıyla ya da elle okutarak stoğa alın.",
              action: start,
            }
          : { title: "Henüz mal kabul yok.", action: start }
      }
      {...listFooter(list)}
    >
      <DataTable<Receiving>
        label="Mal kabuller"
        rows={list.rows}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) =>
          navigation.navigate({ view: "receiving", id })
        }
        columns={readColumns<Receiving>("final", [
          {
            key: "supplier",
            isWrapped: true,
            label: term("supplier"),
            isAlwaysVisible: true,
            render: ({ supplier, supplier_name }) => (
              <Link view="supplier" id={supplier} text={supplier_name} />
            ),
          },
          {
            key: "contents",
            isWrapped: true,
            label: "Ürünler",
            render: ({ contents }) => contents,
          },
          {
            key: "payable",
            label: "Tutar",
            isMoney: true,
            render: ({ payable, unpriced }) => knownTotal(payable, unpriced),
          },
          {
            key: "status",
            label: "Durum",
            isAlwaysVisible: true,
            render: ({ status }) => (
              <Badge of={RECEIVING_STATUSES} value={status} />
            ),
          },
          {
            key: "number",
            label: "Belge no",
            render: ({ number }) => number ?? "",
          },
          {
            key: "date",
            label: "Tarih",
            isAlwaysVisible: true,
            render: ({ date }) => formatDate(date),
          },
          {
            key: "phone",
            label: "Telefon",
            render: ({ phone }) => (phone === null ? "" : formatPhone(phone)),
          },
        ])}
      />
    </ListPage>
  );
};

type Source = "xml" | "sheet" | "manual";
type Missing = { readonly name: string };

/** Mal kabul başlat: the supplier's e-invoice file, a list kept as a sheet, or by hand. */
const NewReceivingPage: FC<{
  readonly order?: string;
  readonly supplier?: string;
}> = ({ order, supplier: given }) => {
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  const { call, term } = useEngine();
  const { isReading, readSheet } = useSheet();
  const [source, setSource] = useState<Source>(
    order === undefined ? "xml" : "manual"
  );
  const [xml, setXml] = useState<{
    name: string;
    size: number;
    text: string;
  } | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [supplier, setSupplier] = useState(given ?? null);
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(today());
  /** The supplier an invoice names and the program does not know. */
  const [missing, setMissing] = useState<Missing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setBusy] = useState(false);
  const from = useLoad(
    () =>
      order === undefined
        ? Promise.resolve(null)
        : call<{ number: string | null; party_name: string; supplier: string }>(
            "replenish.order:get",
            order
          ),
    [order]
  );
  const problem = (): string | null => {
    if (source === "xml")
      return xml === null ? "Size gönderilen XML dosyasını seçin." : null;
    if (source === "sheet" && sheet === null) return "Excel dosyasını seçin.";
    return supplier === null && order === undefined
      ? "Malı kimden aldığınızı seçin."
      : null;
  };
  const start = async (createSupplier = false): Promise<void> => {
    const said = problem();
    setError(said);
    if (said !== null || isBusy) return;
    setBusy(true);
    const own = order === undefined ? supplier : (from.data?.supplier ?? null);
    try {
      const { id } = await call<{ id: string }>(
        "purchase.receiving.start",
        source === "xml"
          ? {
              source,
              xml: xml?.text,
              createSupplier,
              ...(own === null ? {} : { supplier: own }),
            }
          : {
              source,
              supplier: own,
              number,
              ...(date === "" ? {} : { date }),
              ...(source === "sheet" ? { sheet: sheet?.rows } : {}),
              ...(order === undefined ? {} : { order }),
            }
      );
      if (isOnScreen()) navigation.replace({ view: "receiving", id });
    } catch (failure) {
      if (!isOnScreen()) toast.error(sayError(failure));
      const { name, reason } = refusalDetails(failure);
      if (reason === "supplierMissing") setMissing({ name: name as string });
      else setError(sayError(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <RecordPage
      testId="new-receiving"
      title="Mal kabul başlat"
      back={{
        label: term("receivingMenu"),
        onClick: () => navigation.navigate({ view: "receivings" }),
      }}
      nextStep={{
        label: "Ürünleri okutmaya geç",
        isWrite: true,
        // Whom an order's goods come from is the order's own to say.
        isDisabled: order !== undefined && from.data === null,
        disabledReason: from.error ?? "Sipariş okunuyor.",
        onClick: () => start(),
      }}
      tabs={[
        {
          id: "document",
          label: "Gelen belge",
          frame: "cards",
          content: (
            <ContentCard title="Gelen belge">
              <PatternState
                isLoading={order !== undefined && from.data === null}
                error={from.error}
                onRetry={from.reload}
                skeletonRows={3}
              >
                <FormGrid>
                  {error === null ? null : (
                    <FormGridItem span={12}>
                      <Alert tone="danger">{error}</Alert>
                    </FormGridItem>
                  )}
                  {missing === null ? null : (
                    <FormGridItem span={12}>
                      <Alert
                        tone="warning"
                        title={`${missing.name} kayıtlı değil`}
                        action={
                          <Button
                            type="button"
                            variant={UIVariant.SECONDARY}
                            isLoading={isBusy}
                            onClick={() => void start(true)}
                          >
                            Yeni tedarikçi olarak ekle
                          </Button>
                        }
                      >
                        Kayıtlı bir tedarikçinizse aşağıdan seçip devam edin.
                      </Alert>
                    </FormGridItem>
                  )}
                  {order === undefined ? (
                    <FormGridItem span={12}>
                      <SegmentedControl
                        label="Belge"
                        value={source}
                        onChange={(value) => {
                          setSource(value);
                          setError(null);
                          setMissing(null);
                        }}
                        options={[
                          { value: "xml", label: "e-Fatura dosyası (XML)" },
                          { value: "sheet", label: "Excel listesi" },
                          { value: "manual", label: "Elle" },
                        ]}
                      />
                    </FormGridItem>
                  ) : (
                    <>
                      <Fact
                        label="Sipariş"
                        value={from.data?.number ?? null}
                        onOpen={() =>
                          navigation.navigate({ view: "order", id: order })
                        }
                      />
                      <Fact
                        label={term("supplier")}
                        span={6}
                        value={from.data?.party_name ?? null}
                      />
                    </>
                  )}
                  {source === "xml" ? (
                    <FormGridItem span={12}>
                      <FileUpload
                        label="Fatura dosyası"
                        hint="Size gönderilen e-Fatura ya da e-Arşiv dosyası (.xml)"
                        accept=".xml"
                        dropLabel="XML dosyasını buraya bırakın ya da seçin"
                        removeLabel="Kaldır"
                        files={
                          xml === null
                            ? []
                            : [{ id: "xml", name: xml.name, size: xml.size }]
                        }
                        onRemove={() => setXml(null)}
                        onSelect={([file]) => {
                          if (file === undefined) return;
                          setMissing(null);
                          setError(null);
                          // eslint-disable-next-line handijit/no-dropped-press -- a chosen file is read, no button is pressed
                          void file
                            .text()
                            .then((text) =>
                              setXml({ name: file.name, size: file.size, text })
                            );
                        }}
                      />
                    </FormGridItem>
                  ) : null}
                  {source === "sheet" ? (
                    <>
                      <FormGridItem span={4}>
                        <Button
                          type="button"
                          variant={UIVariant.SECONDARY}
                          isLoading={isReading}
                          onClick={() =>
                            void readSheet().then((read) => {
                              if (read !== null) setSheet(read);
                            })
                          }
                        >
                          {sheet === null ? "Dosya seç" : "Başka dosya seç"}
                        </Button>
                      </FormGridItem>
                      <Fact
                        label="Seçilen dosya"
                        value={sheet?.fileName ?? null}
                      />
                    </>
                  ) : null}
                  {order === undefined &&
                  (source !== "xml" || missing !== null) ? (
                    <FormGridItem span={6}>
                      <SupplierPicker
                        isRequired
                        value={supplier}
                        onChange={setSupplier}
                      />
                    </FormGridItem>
                  ) : null}
                  {source === "xml" ? null : (
                    <>
                      <FormGridItem span={3}>
                        <Field label="Belge no">
                          {(props) => (
                            <Input
                              {...props}
                              maxLength={40}
                              value={number}
                              onChange={(event) =>
                                setNumber(event.target.value)
                              }
                            />
                          )}
                        </Field>
                      </FormGridItem>
                      <FormGridItem span={3}>
                        <Field label="Belge tarihi">
                          {(props) => (
                            <DateField
                              {...props}
                              value={date}
                              onChange={(event) => setDate(event.target.value)}
                            />
                          )}
                        </Field>
                      </FormGridItem>
                    </>
                  )}
                </FormGrid>
              </PatternState>
            </ContentCard>
          ),
        },
      ]}
    />
  );
};

export { NewReceivingPage, ReceivingsPage };
