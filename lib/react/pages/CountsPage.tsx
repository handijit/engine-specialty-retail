import {
  ContentCard,
  ListPage,
  RecordPage,
  useNavigation,
  useOnScreen,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  COUNT_MODES,
  COUNT_SCOPES,
  COUNT_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import {
  Alert,
  Chip,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatDateTime,
  SegmentedControl,
  Select,
  toast,
} from "@handijitcom/ui";
import type { FC } from "react";
import { useState } from "react";
import { X } from "react-bootstrap-icons";

import { readColumns } from "../cells";
import { GroupField } from "../groups-field";
import { Badge, listFooter, ProductPicker } from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";
import { useRows } from "../use-rows";

type Session = {
  readonly id: string;
  readonly no: string;
  readonly scope_name: string;
  readonly warehouse_name: string;
  readonly status: string;
  readonly counted: number;
  readonly opened_at: string;
};
type Named = { readonly id: string; readonly name: string };

/** Sayımlar: the counts, the open ones to go on with. */
const CountsPage: FC = () => {
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const list = useRows<Session>("count.session", { search });
  const start = {
    label: "Sayım başlat",
    isNew: true,
    isWrite: true,
    onClick: () => navigation.navigate({ view: "new-count" }),
  };
  return (
    <ListPage
      title="Sayımlar"
      testId="counts"
      primaryAction={start}
      search={{ value: search, onChange: setSearch, placeholder: "Sayım no" }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={{
        title: "Henüz sayım yok.",
        description:
          "Bir rafı, bir grubu ya da bütün dükkânı sayın; fark stoğa onaylayınca yazılır.",
        action: start,
      }}
      {...listFooter(list)}
    >
      <DataTable<Session>
        label="Sayımlar"
        rows={list.rows}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) => navigation.navigate({ view: "count", id })}
        columns={readColumns<Session>("final", [
          {
            key: "no",
            label: "No",
            isAlwaysVisible: true,
            render: ({ no }) => no,
          },
          {
            key: "scope",
            label: "Ne sayılıyor",
            isAlwaysVisible: true,
            render: ({ scope_name }) => scope_name,
          },
          {
            key: "warehouse",
            label: "Depo",
            render: ({ warehouse_name }) => warehouse_name,
          },
          {
            key: "counted",
            label: "Sayılan ürün",
            isNumeric: true,
            render: ({ counted }) => String(counted),
          },
          {
            key: "opened",
            label: "Başlangıç",
            render: ({ opened_at }) => formatDateTime(opened_at),
          },
          {
            key: "status",
            label: "Durum",
            isAlwaysVisible: true,
            render: ({ status }) => (
              <Badge of={COUNT_STATUSES} value={status} />
            ),
          },
        ])}
      />
    </ListPage>
  );
};

type Scope = (typeof COUNT_SCOPES)[number]["value"];

/** Sayım başlat: what is counted, where and how. */
const NewCountPage: FC = () => {
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  const { call } = useEngine();
  const [scope, setScope] = useState<Scope>("all");
  const [mode, setMode] =
    useState<(typeof COUNT_MODES)[number]["value"]>("quantity");
  const [warehouse, setWarehouse] = useState<string | null>(null);
  const [shelf, setShelf] = useState<string | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  const [products, setProducts] = useState<readonly Named[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setBusy] = useState(false);
  const places = useLoad(
    () =>
      Promise.all([
        call<Page<Named & { kind: string }>>("stock.warehouse:list", {
          limit: 50,
        }),
        call<readonly Named[]>("count.shelves"),
        call<Page<unknown>>("stock.unit:list", { limit: 1 }),
      ]).then(([warehouses, shelves, pieces]) => ({
        warehouses: warehouses.rows,
        shelves,
        hasPieces: pieces.total > 0,
      })),
    []
  );
  const own =
    warehouse ??
    places.data?.warehouses.find(({ kind }) => kind === "store")?.id ??
    null;
  const ids: Readonly<Record<Scope, readonly string[]>> = {
    all: [],
    location: shelf === null ? [] : [shelf],
    group: group === null ? [] : [group],
    list: products.map(({ id }) => id),
  };
  const start = async (): Promise<void> => {
    if (scope !== "all" && ids[scope].length === 0) {
      setError("Sayılacak rafı, grubu ya da ürünleri seçin.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { id } = await call<{ id: string }>("count.session.open", {
        scope,
        mode,
        ids: ids[scope],
        ...(own === null ? {} : { warehouse: own }),
      });
      if (isOnScreen()) navigation.replace({ view: "count", id });
    } catch (failure) {
      if (!isOnScreen()) toast.error(sayError(failure));
      setError(sayError(failure));
      setBusy(false);
    }
  };
  return (
    <RecordPage
      testId="new-count"
      title="Sayım başlat"
      back={{
        label: "Sayımlar",
        onClick: () => navigation.navigate({ view: "counts" }),
      }}
      nextStep={{
        label: "Saymaya başla",
        isWrite: true,
        onClick: () => (isBusy ? undefined : start()),
      }}
      tabs={[
        {
          id: "scope",
          label: "Ne sayılacak",
          frame: "cards",
          content: (
            <ContentCard title="Ne sayılacak">
              <FormGrid>
                {error === null ? null : (
                  <FormGridItem span={12}>
                    <Alert tone="danger">{error}</Alert>
                  </FormGridItem>
                )}
                <FormGridItem span={12}>
                  <SegmentedControl
                    label="Kapsam"
                    value={scope}
                    onChange={(value) => {
                      setScope(value);
                      setError(null);
                    }}
                    options={[...COUNT_SCOPES]}
                  />
                </FormGridItem>
                {scope === "location" ? (
                  <FormGridItem span={4}>
                    <Field
                      label="Raf"
                      isRequired
                      {...(places.data?.shelves.length === 0
                        ? {
                            hint: "Henüz raf yok. Ürünün raf yerini yazınca burada çıkar.",
                          }
                        : {})}
                    >
                      {(props) => (
                        <Select
                          {...props}
                          label="Raf"
                          placeholder="Raf seçin"
                          value={shelf}
                          onChange={setShelf}
                          options={(places.data?.shelves ?? []).map(
                            ({ id, name }) => ({ value: id, label: name })
                          )}
                        />
                      )}
                    </Field>
                  </FormGridItem>
                ) : null}
                {scope === "group" ? (
                  <FormGridItem span={4}>
                    <GroupField
                      isRequired
                      placeholder="Grup seçin"
                      value={group}
                      onChange={setGroup}
                    />
                  </FormGridItem>
                ) : null}
                {scope === "list" ? (
                  <FormGridItem span={6}>
                    <ProductPicker
                      label="Sayılacak ürünler"
                      placeholder={
                        products.length === 0
                          ? "Ürün seçin"
                          : `${String(products.length)} ürün seçildi, başkasını ekleyin`
                      }
                      value={null}
                      onChange={(_, row) => {
                        if (row !== null)
                          setProducts([
                            ...products.filter(({ id }) => id !== row.id),
                            row,
                          ]);
                      }}
                    />
                  </FormGridItem>
                ) : null}
                {scope === "list" && products.length > 0 ? (
                  <FormGridItem span={12}>
                    <div className="retail-chosen__actions">
                      {products.map(({ id, name }) => (
                        <Chip
                          key={id}
                          isSelected
                          label={`Listeden çıkar: ${name}`}
                          endIcon={<X />}
                          onClick={() =>
                            setProducts(products.filter((row) => row.id !== id))
                          }
                        >
                          {name}
                        </Chip>
                      ))}
                    </div>
                  </FormGridItem>
                ) : null}
                <FormGridItem span={4}>
                  <Field label="Depo">
                    {(props) => (
                      <Select
                        {...props}
                        label="Depo"
                        value={own}
                        onChange={setWarehouse}
                        options={(places.data?.warehouses ?? []).map(
                          ({ id, name }) => ({ value: id, label: name })
                        )}
                      />
                    )}
                  </Field>
                </FormGridItem>
                {places.data?.hasPieces === true ? (
                  <FormGridItem span={12}>
                    <SegmentedControl
                      label="Sayım biçimi"
                      value={mode}
                      onChange={setMode}
                      options={[...COUNT_MODES]}
                    />
                  </FormGridItem>
                ) : null}
              </FormGrid>
            </ContentCard>
          ),
        },
      ]}
    />
  );
};

export { CountsPage, NewCountPage };
