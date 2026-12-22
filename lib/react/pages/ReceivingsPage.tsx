import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  RecordPage,
  useNavigation,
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
  formatMoney,
  Input,
  SegmentedControl,
  UIVariant,
} from "@handijitcom/ui";
import type { FC } from "react";
import { useState } from "react";

import { Badge, Fact, listFooter, SupplierPicker, useAsk } from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";
import { useRows } from "../use-rows";
import { useSheet } from "../use-sheet";
import type { Sheet } from "../use-sheet";

type Receiving = {
  readonly id: string;
  readonly number: string | null;
  readonly date: string;
  readonly supplier_name: string;
  readonly payable: number;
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

/** Mal kabul: the deliveries; drafts first, for they wait to be finished. */
const ReceivingsPage: FC<{ readonly tab?: string }> = ({ tab }) => {
  const navigation = useNavigation<Route>();
  const { call } = useEngine();
  const [search, setSearch] = useState("");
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
  const current: TabId =
    tab !== undefined && tab in TABS ? (tab as TabId) : "draft";
  const list = useRows<Receiving>("purchase.receiving", {
    search,
    filters: filterOf(current),
  });
  const start = {
    label: "Mal kabul başlat",
    isWrite: true,
    onClick: () => navigation.navigate({ view: "new-receiving" }),
  };
  return (
    <ListPage
      title="Mal kabul"
      testId="receivings"
      primaryAction={start}
      moreActions={[
        {
          id: "return",
          label: "Tedarikçiye iade",
          onSelect: () => navigation.navigate({ view: "supplier-return" }),
        },
        {
          id: "suppliers",
          label: "Tedarikçiler",
          onSelect: () => navigation.navigate({ view: "suppliers" }),
        },
      ]}
      tabs={{
        activeId: current,
        onChange: (id) => navigation.replace({ view: "receivings", tab: id }),
        items: (Object.keys(TABS) as TabId[]).map((id) => ({
          id,
          label: TABS[id].label,
          count: counts.data?.[id] ?? null,
        })),
      }}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Tedarikçi ya da belge no",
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
        columns={[
          {
            key: "supplier",
            label: "Tedarikçi",
            isAlwaysVisible: true,
            render: ({ supplier_name }) => supplier_name,
          },
          {
            key: "number",
            label: "Belge no",
            render: ({ number }) => number ?? "–",
          },
          {
            key: "date",
            label: "Tarih",
            isAlwaysVisible: true,
            render: ({ date }) => formatDate(date),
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
            key: "payable",
            label: "Tutar",
            isMoney: true,
            render: ({ payable }) => formatMoney(payable),
          },
        ]}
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
  const { call } = useEngine();
  const ask = useAsk();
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
      return xml === null
        ? "Tedarikçinin gönderdiği XML dosyasını seçin."
        : null;
    if (source === "sheet" && sheet === null) return "Excel dosyasını seçin.";
    return supplier === null && order === undefined
      ? "Tedarikçiyi seçin."
      : null;
  };
  const start = async (createSupplier = false): Promise<void> => {
    const said = problem();
    setError(said);
    if (said !== null || isBusy) return;
    setBusy(true);
    const own = order === undefined ? supplier : (from.data?.supplier ?? null);
    try {
      const { refusal, value } = await ask<{ id: string }>(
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
      if (refusal === null)
        navigation.replace({ view: "receiving", id: value.id });
      else if (refusal.details?.reason === "supplierMissing")
        setMissing({ name: refusal.details.name as string });
      else setError(refusal.message);
    } catch (failure) {
      setError(sayError(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <RecordPage
      testId="new-receiving"
      title="Mal kabul başlat"
      back={{
        label: "Mal kabul",
        onClick: () => navigation.navigate({ view: "receivings" }),
      }}
      nextStep={{
        label: "Ürünleri okutmaya geç",
        isWrite: true,
        onClick: () => void start(),
      }}
      tabs={[
        {
          id: "document",
          label: "Tedarikçi ve belge",
          frame: "cards",
          content: (
            <ContentCard title="Tedarikçi ve belge">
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
                      label="Tedarikçi"
                      span={6}
                      value={from.data?.party_name ?? null}
                    />
                  </>
                )}
                {source === "xml" ? (
                  <FormGridItem span={12}>
                    <FileUpload
                      label="Fatura dosyası"
                      hint="Tedarikçinin gönderdiği e-Fatura ya da e-Arşiv dosyası (.xml)"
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
                            onChange={(event) => setNumber(event.target.value)}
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
            </ContentCard>
          ),
        },
      ]}
    />
  );
};

export { NewReceivingPage, ReceivingsPage };
