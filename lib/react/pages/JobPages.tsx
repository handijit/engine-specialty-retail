import {
  MessageDialog,
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  NewRecordPage,
  RecordPage,
  TableCard,
  useNavigation,
  useOnScreen,
  useOpen,
  useTabState,
  useTabTitle,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  JOB_KINDS,
  JOB_STATUSES,
  MESSAGE_TEXTS,
} from "@handijitcom/engine-specialty-retail";
import {
  Alert,
  ChipGroup,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  formatDateTime,
  formatMoney,
  Input,
  MoneyInput,
  toast,
  UISize,
  UIVariant,
  formatPhone,
} from "@handijitcom/ui";
import { today } from "@handijitcom/date";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { readColumns, useRecordColumns } from "../cells";
import { Link } from "../links";
import { ActionDialog, CancelDialog } from "../action-dialog";
import {
  Badge,
  Fact,
  labelOf,
  listFooter,
  quantity,
  QuantityField,
  RecordBox,
  statusOf,
  useRun,
} from "../kit";
import type { Frame, Page } from "../kit";
import { PapersCard } from "../papers";
import { PayDialog } from "../pay";
import { PersonField, StaffField, useKinds } from "../people";
import type { Route } from "../routes";
import { JobRules } from "../rules";
import { WeighButton } from "../scale";
import { useRows } from "../use-rows";

type Job = {
  readonly id: string;
  readonly version: number;
  readonly number: string;
  readonly contact: string;
  readonly contact_name: string;
  readonly phone: string | null;
  readonly kind: "repair" | "safekeeping";
  readonly piece: string;
  readonly condition: string | null;
  readonly wanted: string | null;
  readonly quantity: number;
  readonly workshop: string | null;
  readonly workshop_name: string | null;
  readonly received_on: string;
  readonly due_on: string | null;
  readonly fee: number | null;
  readonly status: string;
  readonly is_late: boolean;
};
type Weighed = {
  readonly quantity: number | null;
  readonly source: "scale" | "manual";
};
type Detail = {
  readonly job: Job;
  readonly measures: readonly {
    readonly id: string;
    readonly phase: "intake" | "return" | "delivery";
    readonly quantity: number;
    readonly source: string;
    readonly measuredAt: string;
  }[];
  readonly difference: number;
  readonly isOver: boolean;
  /** The difference in weight the scale may make by itself. */
  readonly tolerance: number;
  readonly history: readonly {
    readonly status: string;
    readonly at: string;
    readonly reason: string | null;
  }[];
  readonly sale: {
    readonly id: string;
    readonly number: string;
    readonly total: number;
  } | null;
};

const TABS = [
  { id: "open", label: "Atölyede", status: ["open", "in_progress"] },
  { id: "ready", label: "Hazır", status: ["completed"] },
  { id: "delivered", label: "Teslim edildi", status: ["delivered"] },
  { id: "all", label: "Tümü", status: undefined },
] as const;
const PHASES = {
  intake: "Kabul",
  return: "Atölyeden dönüş",
  delivery: "Teslim",
} as const;
const UNWEIGHED: Weighed = { quantity: null, source: "manual" };

/** The grams of a piece, typed or taken from the scale. */
const WeightField = ({
  error,
  onChange,
  weighed,
}: {
  readonly weighed: Weighed;
  readonly onChange: (weighed: Weighed) => void;
  readonly error?: string | undefined;
}): ReactElement => (
  <>
    <QuantityField
      label="Tartı"
      unit="g"
      isRequired
      error={error}
      value={weighed.quantity}
      onChange={(grams) => onChange({ quantity: grams, source: "manual" })}
    />
    <div className="retail-weigh">
      <WeighButton
        onWeight={(grams) => onChange({ quantity: grams, source: "scale" })}
      />
    </div>
  </>
);

const JobList = ({
  frame,
  tab,
}: {
  readonly frame: Frame;
  readonly tab: (typeof TABS)[number];
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const list = useRows<Job>("repairs.job", {
    search,
    filters: tab.status === undefined ? {} : { status: tab.status },
  });
  const inCells = useRecordColumns<Job>("job", {
    canEdit: ({ status }) => status !== "delivered" && status !== "cancelled",
    onChanged: list.reload,
  });
  const add = {
    label: "Yeni kayıt",
    isWrite: true,
    onClick: () => navigation.navigate({ view: "new-job" }),
  };
  return (
    <ListPage
      {...frame}
      primaryAction={add}
      search={{
        value: search,
        onChange: setSearch,
        placeholder: "Fiş no, ürün ya da müşteri",
      }}
      isLoading={list.isLoading}
      error={list.error}
      onRetry={list.reload}
      isEmpty={list.rows.length === 0}
      isFiltered={search !== ""}
      onClearFilter={() => setSearch("")}
      empty={
        tab.id === "ready" || tab.id === "delivered"
          ? { title: "Burada kayıt yok." }
          : {
              title: "Henüz kayıt yok.",
              description:
                "Müşterinin bıraktığı takıyı tartıp kaydedin; fişi çıkar.",
              action: add,
            }
      }
      {...listFooter(list)}
    >
      <DataTable<Job>
        label="Tamir ve emanet"
        rows={[...list.rows]}
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) => navigation.navigate({ view: "job", id })}
        columns={inCells(
          [
            {
              key: "contact",
              isWrapped: true,
              label: "Müşteri",
              isAlwaysVisible: true,
              render: ({ contact, contact_name }) => (
                <Link view="person" id={contact} text={contact_name} />
              ),
            },
            { key: "piece", label: "Ürün", render: ({ piece }) => piece },
            {
              key: "wanted",
              isWrapped: true,
              label: "İstenen işlem",
              render: ({ wanted }) => wanted ?? "",
            },
            {
              key: "quantity",
              label: "Gram",
              isNumeric: true,
              readOnly: "computed" as const,
              render: ({ quantity: weight }) => quantity(weight, "g"),
            },
            {
              key: "fee",
              label: "Ücret",
              isMoney: true,
              render: ({ fee }) => (fee ? formatMoney(fee) : ""),
            },
            {
              key: "status",
              label: "Durum",
              isAlwaysVisible: true,
              render: ({ status }) => (
                <Badge of={JOB_STATUSES} value={status} />
              ),
            },
            {
              key: "due_on",
              label: "Teslim günü",
              render: ({ due_on, is_late }) =>
                due_on === null
                  ? ""
                  : `${formatDate(due_on)}${is_late ? " (geçti)" : ""}`,
            },
            {
              key: "workshop",
              isWrapped: true,
              label: "Atölye",
              render: ({ workshop, workshop_name }) => (
                <Link view="supplier" id={workshop} text={workshop_name} />
              ),
            },
            {
              key: "number",
              label: "Fiş no",
              isAlwaysVisible: true,
              render: ({ number }) => number,
            },
            {
              key: "received_on",
              label: "Geliş",
              render: ({ received_on }) => formatDate(received_on),
            },
            {
              key: "phone",
              label: "Telefon",
              readOnly: "page" as const,
              render: ({ phone }) => (phone === null ? "" : formatPhone(phone)),
            },
          ],
          { number: "page", contact: "page", workshop: "page" }
        )}
      />
    </ListPage>
  );
};

/** Tamir ve emanet: the pieces customers left, by where they stand. */
const JobsPage: FC<{ readonly tab?: string }> = ({ tab = "open" }) => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const counts = useLoad(
    () =>
      Promise.all(
        TABS.map(async ({ id, status }) => {
          const { total } = await call<Page<Job>>("repairs.job:list", {
            filters: status === undefined ? {} : { status },
            limit: 1,
          });
          return [id, total] as const;
        })
      ).then((pairs) => new Map<string, number>(pairs)),
    []
  );
  const frame: Frame = {
    title: term("repairsMenu"),
    testId: "jobs",
    tabs: {
      activeId: tab,
      onChange: (id) => navigation.replace({ view: "jobs", tab: id }),
      items: [
        ...TABS.map(({ id, label }) => ({
          id,
          label,
          count: counts.data?.get(id) ?? null,
        })),
        { id: "rules", label: "Kurallar" },
      ],
    },
  };
  const current = TABS.find(({ id }) => id === tab);
  return current === undefined ? (
    <ListPage {...frame} panel={<JobRules />} />
  ) : (
    <JobList key={tab} frame={frame} tab={current} />
  );
};

/** Yeni kayıt: whose piece it is, what is wanted, its weight and its day, on one screen. */
const NewJobPage: FC<{ readonly contact?: string }> = ({
  contact: opened = null,
}) => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  const { customers } = useKinds();
  const [contact, setContact] = useState<string | null>(opened);
  const [kind, setKind] = useState<Job["kind"]>("repair");
  const [texts, setTexts] = useState({ piece: "", condition: "", wanted: "" });
  const [weighed, setWeighed] = useState(UNWEIGHED);
  const [dueOn, setDueOn] = useState("");
  const [fee, setFee] = useState<number | null>(null);
  const [workshop, setWorkshop] = useState<string | null>(null);
  const [isAsked, setAsked] = useState(false);
  const missing = isAsked ? "Yazın." : undefined;
  const textField = (
    key: keyof typeof texts,
    label: string,
    options: { readonly hint?: string; readonly isRequired?: boolean } = {}
  ): ReactElement => (
    <FormGridItem span={12}>
      <Field
        label={label}
        {...options}
        error={
          options.isRequired === true && texts[key].trim() === ""
            ? missing
            : undefined
        }
      >
        {(props) => (
          <Input
            {...props}
            maxLength={key === "piece" ? 200 : 300}
            value={texts[key]}
            onChange={(event) =>
              setTexts({ ...texts, [key]: event.target.value })
            }
          />
        )}
      </Field>
    </FormGridItem>
  );
  return (
    <NewRecordPage
      title="Yeni kayıt"
      testId="job-page"
      saveLabel="Kaydet"
      moreLabel="Atölye"
      isDirty={
        contact !== opened ||
        kind !== "repair" ||
        Object.values(texts).some((text) => text !== "") ||
        weighed !== UNWEIGHED ||
        dueOn !== "" ||
        fee !== null ||
        workshop !== null
      }
      onCancel={() => navigation.back()}
      validate={() => {
        setAsked(true);
        return contact === null
          ? `${term("customer")} seçin.`
          : texts.piece.trim() === ""
            ? "Bırakılan ürünü yazın."
            : (weighed.quantity ?? 0) > 0
              ? null
              : "Ürünü tartıp gramını yazın.";
      }}
      onSave={async () => {
        const { id } = await call<{ id: string }>("repairs.intake", {
          contact,
          kind,
          ...texts,
          ...weighed,
          dueOn: dueOn === "" ? null : dueOn,
          // What was written before the kind was changed is no longer on the screen.
          ...(kind === "repair" ? { workshop, fee } : { wanted: "" }),
        });
        toast.success("Kaydedildi. Fişi yazdırıp müşteriye verin.");
        if (isOnScreen()) navigation.replace({ view: "job", id });
      }}
      more={
        kind === "repair" ? (
          <FormGrid>
            <FormGridItem span={6}>
              <PersonField
                label="Atölye"
                kinds={["workshop"]}
                value={workshop}
                onChange={setWorkshop}
              />
            </FormGridItem>
          </FormGrid>
        ) : undefined
      }
    >
      <FormGrid>
        <FormGridItem span={12}>
          <PersonField
            label={term("customer")}
            kinds={customers}
            isRequired
            value={contact}
            onChange={setContact}
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Ne için bırakıldı">
            {({ id }) => (
              <ChipGroup<Job["kind"]>
                id={id}
                label="Ne için bırakıldı"
                value={kind}
                onChange={(next) => {
                  if (next !== null) setKind(next);
                }}
                options={JOB_KINDS.map(({ label, value }) => ({
                  label,
                  value,
                }))}
              />
            )}
          </Field>
        </FormGridItem>
        {textField("piece", "Ürün", {
          isRequired: true,
          hint: "22 ayar bilezik gibi",
        })}
        {kind === "repair" ? textField("wanted", "İstenen işlem") : null}
        {textField("condition", "Taş ve durumu")}
        <FormGridItem span={6}>
          <WeightField
            weighed={weighed}
            onChange={setWeighed}
            error={
              isAsked && !((weighed.quantity ?? 0) > 0) ? "Yazın." : undefined
            }
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Teslim günü">
            {(props) => (
              <DateField
                {...props}
                min={today()}
                value={dueOn}
                onChange={(event) => setDueOn(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        {kind === "repair" ? (
          <FormGridItem span={6}>
            <Field label="Tahmini ücret" hint="KDV dahil">
              {(props) => (
                <MoneyInput
                  {...props}
                  minorDigits={2}
                  currency="TL"
                  value={fee}
                  onChange={setFee}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
      </FormGrid>
    </NewRecordPage>
  );
};

const saidDifference = (what: string, difference: number): string =>
  `${what} kabuldekinden ${quantity(Math.abs(difference), "g")} ${difference < 0 ? "eksik" : "fazla"}.`;

/** Teslim et: the weight given back, the fee and how it is paid. */
const DeliverDialog = ({
  job,
  onClose,
  onDone,
  tolerance,
}: {
  readonly job: Job;
  /** The difference in weight the scale may make by itself. */
  readonly tolerance: number;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [weighed, setWeighed] = useState<Weighed>({
    quantity: job.quantity,
    source: "manual",
  });
  const [fee, setFee] = useState<number | null>(job.fee);
  const [staff, setStaff] = useState<string | null>(null);
  const difference =
    weighed.quantity === null ? 0 : weighed.quantity - job.quantity;
  return (
    <PayDialog
      title={`Teslim et · ${job.number}`}
      submitLabel="Teslim et"
      total={fee ?? 0}
      contact={job.contact}
      isDirty={fee !== job.fee}
      fields={["quantity", "fee"]}
      check={(): Readonly<Record<string, string>> =>
        (weighed.quantity ?? 0) > 0 ? {} : { quantity: "Gramını yazın." }
      }
      onClose={onClose}
      onPay={async ({ accept, payments, requestId }) => {
        const { change } = await call<{ change: number }>("repairs.deliver", {
          job: job.id,
          version: job.version,
          ...weighed,
          requestId,
          fee: fee ?? 0,
          staff,
          payments,
          accept,
        });
        toast.success(
          change > 0
            ? `Teslim edildi. Para üstü ${formatMoney(change)}.`
            : "Teslim edildi."
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={6}>
            <WeightField
              weighed={weighed}
              onChange={setWeighed}
              error={problem("quantity")}
            />
          </FormGridItem>
          {Math.abs(difference) > tolerance ? (
            <FormGridItem span={12}>
              <Alert tone="danger" title="Gram farkı">
                {saidDifference("Tartı", difference)}
              </Alert>
            </FormGridItem>
          ) : null}
          <FormGridItem span={6}>
            <Field label="Ücret" hint="KDV dahil" error={problem("fee")}>
              {(props) => (
                <MoneyInput
                  {...props}
                  minorDigits={2}
                  currency="TL"
                  value={fee}
                  onChange={setFee}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <StaffField value={staff} onChange={setStaff} />
          </FormGridItem>
        </>
      )}
    </PayDialog>
  );
};

/** Tartı ekle: the piece as it came back from the workshop. */
const MeasureDialog = ({
  job,
  onClose,
  onDone,
}: {
  readonly job: Job;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [weighed, setWeighed] = useState(UNWEIGHED);
  return (
    <ActionDialog
      testId="measure-dialog"
      title={`Dönüş tartısı · ${job.number}`}
      description={`Kabulde ${quantity(job.quantity, "g")} tartıldı.`}
      submitLabel="Kaydet"
      isDirty={weighed.quantity !== null}
      fields={["quantity"]}
      onClose={onClose}
      check={(): Readonly<Record<string, string>> =>
        (weighed.quantity ?? 0) > 0 ? {} : { quantity: "Gramını yazın." }
      }
      onSubmit={async () => {
        await call("repairs.returnMeasure", { job: job.id, ...weighed });
        toast.success("Tartı kaydedildi.");
        onDone();
      }}
    >
      {(problem) => (
        <FormGridItem span={12}>
          <WeightField
            weighed={weighed}
            onChange={setWeighed}
            error={problem("quantity")}
          />
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

/** What of an accepted piece may still be put right; a piece kept safe has no work to name. */
const EDIT_FIELDS = {
  repair: ["piece", "condition", "wanted", "due_on", "fee", "workshop"],
  safekeeping: ["piece", "condition", "due_on"],
} as const;
const WORKSHOPS = { kind: ["workshop"] } as const;
const EDIT_SPANS = { piece: 12, condition: 12, wanted: 12 } as const;
type JobDialog =
  "edit" | "deliver" | "measure" | "cancel" | "take-back" | "message";

/** Bir tamir ya da emanet: the piece, its weights, its stage and its photos. */
const JobPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { run } = useRun();
  const [dialog, setDialog] = useState<JobDialog | null>(null);
  const load = useLoad(
    () =>
      call<Detail>("repairs.detail", { job: id }).then(async (detail) => ({
        ...detail,
        person: await call<{ name: string; phone: string | null }>(
          "party.contact:get",
          detail.job.contact
        ),
      })),
    [id]
  );
  useTabTitle(
    load.data === null
      ? null
      : `${load.data.job.number} · ${load.data.job.contact_name}`
  );
  const back = {
    label: term("repairsMenu"),
    onClick: () => navigation.navigate({ view: "jobs" }),
  };
  if (load.data === null)
    return (
      <RecordPage
        testId="job"
        title={term("job")}
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const {
    difference,
    history,
    isOver,
    job,
    measures,
    person,
    sale,
    tolerance,
  } = load.data;
  const { status } = job;
  const isRepair = job.kind === "repair";
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    load.reload();
  };
  const advance = (to: "workshop" | "ready", done: string) => ({
    isWrite: true,
    onClick: () =>
      run(
        "repairs.advance",
        { job: id, version: job.version, to },
        { done }
      ).then(load.reload),
  });
  const isUnderway = status === "open" || status === "in_progress";
  return (
    <>
      <RecordPage
        testId="job"
        title={`${labelOf(JOB_KINDS, job.kind)} ${job.number}`}
        status={statusOf(JOB_STATUSES, status)}
        meta={`${job.piece} · ${job.contact_name}`}
        back={back}
        {...(isUnderway || status === "completed"
          ? {
              nextStep: {
                label: "Teslim et",
                isWrite: true,
                onClick: () => setDialog("deliver"),
              },
            }
          : {})}
        {...(isUnderway
          ? {
              secondaryActions: [
                {
                  id: "ready",
                  label: "Hazır",
                  isWrite: true,
                  onSelect: advance("ready", "Hazır yazıldı.").onClick,
                },
              ],
            }
          : {})}
        {...(status === "completed"
          ? {
              secondaryActions: [
                {
                  id: "message",
                  label: "Mesaj yaz",
                  onSelect: () => setDialog("message"),
                },
              ],
            }
          : {})}
        actions={[
          {
            id: "print",
            label: "Fişi yazdır",
            onSelect: () => print({ output: "repair-slip", record: id }),
          },
          ...(status === "open" && isRepair
            ? [
                {
                  id: "workshop",
                  label: "Atölyeye gönder",
                  isWrite: true,
                  onSelect: advance("workshop", "Atölyeye gönderildi.").onClick,
                },
              ]
            : []),
          ...(isUnderway || status === "completed"
            ? [
                {
                  id: "measure",
                  label: "Dönüş tartısı",
                  isWrite: true,
                  onSelect: () => setDialog("measure"),
                },
              ]
            : []),
          ...(status === "delivered"
            ? [
                {
                  id: "take-back",
                  label: "Teslimi geri al",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("take-back"),
                },
              ]
            : []),
          ...(isUnderway
            ? [
                {
                  id: "cancel",
                  label: "İptal et",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => setDialog("cancel"),
                },
              ]
            : []),
        ]}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                {isOver ? (
                  <Alert tone="danger" title="Gram farkı">
                    {saidDifference("Son tartı", difference)}
                  </Alert>
                ) : null}
                <ContentCard
                  title="Bilgiler"
                  actions={
                    isUnderway || status === "completed" ? (
                      <WriteButton
                        type="button"
                        size={UISize.SMALL}
                        variant={UIVariant.GHOST}
                        onClick={() => setDialog("edit")}
                      >
                        Düzenle
                      </WriteButton>
                    ) : undefined
                  }
                >
                  <FormGrid>
                    <Fact
                      label={term("customer")}
                      value={job.contact_name}
                      onOpen={open("person", job.contact)}
                    />
                    <Fact label="Tür" value={labelOf(JOB_KINDS, job.kind)} />
                    <Fact
                      label="Kabul gramı"
                      value={quantity(job.quantity, "g")}
                    />
                    <Fact
                      label="Geliş günü"
                      value={formatDate(job.received_on)}
                    />
                    <Fact
                      label="Teslim günü"
                      value={
                        job.due_on === null
                          ? null
                          : `${formatDate(job.due_on)}${job.is_late ? " (geçti)" : ""}`
                      }
                    />
                    <Fact
                      label="Atölye"
                      value={job.workshop_name}
                      onOpen={
                        job.workshop === null
                          ? undefined
                          : open("supplier", job.workshop)
                      }
                    />
                    <Fact
                      label="Tahmini ücret"
                      value={job.fee === null ? null : formatMoney(job.fee)}
                    />
                    <Fact
                      label="Satış"
                      value={
                        sale === null
                          ? null
                          : `${sale.number}, ${formatMoney(sale.total)}`
                      }
                      onOpen={sale === null ? undefined : open("sale", sale.id)}
                    />
                    <Fact
                      label="Taş ve durumu"
                      value={job.condition}
                      span={12}
                    />
                    <Fact label="İstenen işlem" value={job.wanted} span={12} />
                  </FormGrid>
                </ContentCard>
                <TableCard title="Tartılar">
                  <DataTable<Detail["measures"][number]>
                    label="Tartılar"
                    rows={[...measures]}
                    getRowKey={(row) => row.id}
                    columns={readColumns<Detail["measures"][number]>("log", [
                      {
                        key: "phase",
                        label: "Ne zaman",
                        isAlwaysVisible: true,
                        render: ({ phase }) => PHASES[phase],
                      },
                      {
                        key: "at",
                        label: "Tarih",
                        render: ({ measuredAt }) => formatDateTime(measuredAt),
                      },
                      {
                        key: "source",
                        label: "Nasıl tartıldı",
                        render: ({ source }) =>
                          source === "scale" ? "Terazi" : "Elle yazıldı",
                      },
                      {
                        key: "quantity",
                        label: "Gram",
                        isNumeric: true,
                        isAlwaysVisible: true,
                        render: (row) => quantity(row.quantity, "g"),
                      },
                    ])}
                  />
                </TableCard>
              </>
            ),
          },
          {
            id: "photos",
            label: "Fotoğraf",
            frame: "cards",
            content: (
              <PapersCard type="repairs.job" id={id} title="Fotoğraflar" />
            ),
          },
          {
            id: "history",
            label: "Geçmiş",
            frame: "cards",
            content: (
              <TableCard title="Geçmiş">
                <DataTable<Detail["history"][number]>
                  label="Geçmiş"
                  rows={[...history]}
                  getRowKey={({ at, status: state }) => `${at}-${state}`}
                  columns={readColumns<Detail["history"][number]>("log", [
                    {
                      key: "at",
                      label: "Tarih",
                      isAlwaysVisible: true,
                      render: ({ at }) => formatDateTime(at),
                    },
                    {
                      key: "status",
                      label: "Durum",
                      isAlwaysVisible: true,
                      render: (row) => (
                        <Badge of={JOB_STATUSES} value={row.status} />
                      ),
                    },
                    {
                      key: "reason",
                      label: "Neden",
                      isWrapped: true,
                      render: ({ reason }) => reason || "",
                    },
                  ])}
                />
              </TableCard>
            ),
          },
        ]}
      />
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="job"
          title="Bilgileri düzenle"
          size="standard"
          fields={EDIT_FIELDS[job.kind]}
          spans={EDIT_SPANS}
          row={job}
          renderField={{
            workshop: ({ control, onChange, value }) => (
              <RecordBox
                control={control}
                label="Atölye"
                channel="party.contact"
                filters={WORKSHOPS}
                value={(value ?? null) as string | null}
                onChange={onChange}
                searchPlaceholder="Ad ya da telefon"
                emptyMessage="Bu adla atölye yok."
              />
            ),
          }}
          onClose={close}
          onSaved={changed}
        />
      ) : null}
      {dialog === "deliver" ? (
        <DeliverDialog
          tolerance={tolerance}
          job={job}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog === "measure" ? (
        <MeasureDialog job={job} onClose={close} onDone={changed} />
      ) : null}
      {dialog === "message" ? (
        <MessageDialog
          recipient={person}
          texts={MESSAGE_TEXTS}
          asks={[
            {
              kind: "repairReady",
              values: { ürün: job.piece, fişNo: job.number },
            },
          ]}
          onClose={close}
        />
      ) : null}
      {dialog === "cancel" ? (
        <CancelDialog
          title={`${job.number} iptal edilsin mi?`}
          description="Takı müşteriye geri verilir; kayıt iptal olarak kalır."
          submitLabel="İptal et"
          onClose={close}
          onSubmit={async (reason) => {
            await call("repairs.cancel", {
              job: id,
              version: job.version,
              reason,
            });
            toast.success("İptal edildi.");
            changed();
          }}
        />
      ) : null}
      {dialog === "take-back" ? (
        <CancelDialog
          title={`${job.number} teslimi geri alınsın mı?`}
          description="Kayıt hazır durumuna döner, alınan ücretin satışı iptal edilir."
          submitLabel="Teslimi geri al"
          onClose={close}
          onSubmit={async (reason) => {
            await call("repairs.takeBack", {
              job: id,
              version: job.version,
              reason,
            });
            toast.success("Teslim geri alındı.");
            changed();
          }}
        />
      ) : null}
    </>
  );
};

export { JobPage, JobsPage, NewJobPage };
