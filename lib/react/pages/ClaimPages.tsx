import { today } from "@handijitcom/date";
import {
  ReasonDialog,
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
  useOpen,
  useReadOnly,
  useTabState,
  useTabTitle,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  CLAIM_KINDS,
  CLAIM_STAGES,
  claimStageOf,
  NOTICE_KINDS,
  NOTICE_STATUSES,
} from "@handijitcom/engine-specialty-retail";
import {
  Alert,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  formatDateTime,
  formatMoney,
  Input,
  MoneyInput,
  Select,
  toast,
  TotalsList,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { textCell } from "@handijitcom/ui/table-cells";
import type { ComponentProps, FC, ReactElement } from "react";
import { useEffect, useMemo, useState } from "react";

import { readColumns, quantityCell, useCellSave } from "../cells";
import { Link } from "../links";
import { ActionDialog, CancelDialog } from "../action-dialog";
import { useDrawer } from "../devices";
import {
  Badge,
  Fact,
  labelOf,
  listFooter,
  ONE,
  ProductPicker,
  quantity,
  QuantityField,
  statusOf,
  useRun,
} from "../kit";
import type { Frame, Page } from "../kit";
import { PayDialog } from "../pay";
import { PersonBox, StaffField, useKinds } from "../people";
import type { Route } from "../routes";
import { ClaimRules } from "../rules";
import { ScanBox, useAsked } from "../scan";
import { ChosenBar, useSelection } from "../selection";
import { useRows } from "../use-rows";
import { UsageDialog } from "../register/usage-dialog";

type Claim = {
  readonly id: string;
  readonly version: number;
  readonly number: string;
  readonly claim_on: string;
  readonly patient: string;
  readonly patient_name: string;
  readonly institution: string;
  readonly institution_name: string;
  readonly kind: string;
  readonly external_ref: string | null;
  readonly prescriber: string | null;
  readonly facility: string | null;
  readonly diagnosis: string | null;
  readonly auth_no: string | null;
  readonly group: string | null;
  readonly seq_no: number | null;
  readonly period: string | null;
  readonly patient_share: number;
  readonly price_difference: number;
  readonly exam_fee: number;
  readonly institution_share: number;
  readonly status: string;
  readonly is_completed: boolean;
  readonly note: string | null;
};
type Line = {
  readonly id: string;
  readonly version: number;
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: number;
  readonly boxes: number;
  readonly dosage: string;
  readonly reportNo: string;
  readonly isEquivalent: boolean;
  readonly retail: number;
  readonly institution: number;
  readonly patient: number;
  readonly warnings: readonly string[];
};
type Detail = {
  readonly claim: Claim;
  /** A controlled medicine is on it: the doctor and the e-prescription number are asked. */
  readonly needsPrescriber: boolean;
  /** The patient's money a cancellation gives back by hand, and the ways it can. */
  readonly refund: {
    readonly amount: number;
    readonly ways: readonly { readonly id: string; readonly label: string }[];
  } | null;
  readonly cancelProblem: string | null;
  readonly sale: { readonly id: string; readonly number: string } | null;
  readonly reports: readonly {
    readonly id: string;
    readonly report_no: string;
    readonly ends_on: string;
  }[];
  readonly lines: readonly Line[];
};
type Notice = {
  readonly id: string;
  readonly noticed_at: string;
  readonly kind: string;
  readonly source: string;
  readonly source_view: string | null;
  readonly source_id: string | null;
  readonly medicines: string;
  readonly person: string | null;
  readonly box_count: number;
  readonly status: string;
  readonly done_at: string | null;
  readonly note: string | null;
};

const TABS = [
  { id: "draft", label: "Taslak", filters: { status: ["draft"] } },
  { id: "approved", label: "Onaylı", filters: { status: ["approved"] } },
  { id: "rejected", label: "Reddedilen", filters: { status: ["rejected"] } },
  { id: "all", label: "Tümü", filters: {} },
] as const;
const FIELDS = [
  "patient",
  "institution",
  "claim_on",
  "kind",
  "external_ref",
  "prescriber",
  "facility",
  "diagnosis",
] as const;

const ClaimList = ({
  frame,
  isNew,
  patient,
  tab,
}: {
  readonly frame: Frame;
  readonly isNew: boolean;
  readonly patient: string | undefined;
  readonly tab: (typeof TABS)[number];
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState(
    `search:${frame.tabs?.activeId ?? ""}`,
    ""
  );
  const readOnly = useReadOnly();
  const [isAdding, setAdding] = useState(isNew && !readOnly);
  // Whom it was asked for stays with the dialog; the route forgets, so the same button opens it again.
  const [asked] = useState(patient);
  useEffect(() => {
    if (isNew) navigation.replace({ view: "claims", tab: tab.id });
  }, [isNew, navigation, tab.id]);
  const patientField = usePatientField();
  const list = useRows<Claim>("claims.claim", { search, filters: tab.filters });
  // The shop with one institution does not pick it every time.
  const institutions = useLoad(
    () =>
      call<Page<{ id: string }>>("party.contact:list", {
        filters: { kind: ["institution"] },
        limit: 2,
      }),
    []
  );
  const only =
    institutions.data?.total === 1 ? institutions.data.rows[0]?.id : undefined;
  const add = {
    label: "Yeni reçete",
    isWrite: true,
    onClick: () => setAdding(true),
  };
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={add}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Hasta, e-reçete no ya da takip no",
        }}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={
          tab.id === "rejected"
            ? { title: "Reddedilen reçete yok." }
            : tab.id === "approved"
              ? { title: "Onaylı reçete yok." }
              : {
                  title: "Burada reçete yok.",
                  description:
                    "Takip no ve payları MEDULA'dan okuyup buraya yazarsınız.",
                  action: add,
                }
        }
        {...listFooter(list)}
      >
        <DataTable<Claim>
          label="Reçeteler"
          rows={[...list.rows]}
          getRowKey={({ id }) => id}
          onRowActivate={({ id }) => navigation.navigate({ view: "claim", id })}
          columns={readColumns<Claim>(
            "page",
            [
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
                key: "patient",
                isWrapped: true,
                label: "Hasta",
                isAlwaysVisible: true,
                render: ({ patient, patient_name }) => (
                  <Link view="person" id={patient} text={patient_name} />
                ),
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
              {
                key: "auth",
                label: "Takip no",
                render: ({ auth_no }) => auth_no ?? "",
              },
              {
                key: "share",
                label: "Kurum payı",
                isMoney: true,
                render: ({ institution_share }) =>
                  institution_share === 0
                    ? "–"
                    : formatMoney(institution_share),
              },
              {
                key: "status",
                label: "Durum",
                render: (row) => (
                  <Badge of={CLAIM_STAGES} value={claimStageOf(row)} />
                ),
              },
            ],
            { number: "computed", share: "computed", status: "computed" }
          )}
        />
      </ListPage>
      {/* Opened once the institution is known: one filled in later would count as typed. */}
      {isAdding && !institutions.isLoading ? (
        <ProgramRecordDialog
          record="claim"
          title="Yeni reçete"
          size="standard"
          fields={FIELDS}
          renderField={patientField}
          refFilters={INSTITUTIONS}
          initial={{
            claim_on: today(),
            ...(asked === undefined ? {} : { patient: asked }),
            ...(only === undefined ? {} : { institution: only }),
          }}
          onClose={() => setAdding(false)}
          onSaved={({ id }) => {
            setAdding(false);
            navigation.navigate({ view: "claim", id });
          }}
        />
      ) : null}
    </>
  );
};

/** İTS bildirimleri: what the pharmacist still has to report by hand, and what was. */
const NoticeList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const { run } = useRun();
  const open = useOpen<Route>();
  const [isPending, setPending] = useState(true);
  const list = useRows<Notice>("claims.notice", {
    filters: isPending ? { status: ["pending"] } : {},
  });
  const { chosen, clear, column } = useSelection(
    list.rows,
    ({ id }) => id,
    ({ kind, source }) => `${labelOf(NOTICE_KINDS, kind)}, ${source}`
  );
  const done = () =>
    run<{ done: number }>(
      "claims.notice.markDone",
      { notices: chosen.map(({ id }) => id), note: "" },
      { done: "Bildirimler yapıldı yazıldı.", onUndone: list.reload }
    ).then(() => {
      clear();
      list.reload();
    });
  const waiting = () =>
    run<{ done: number }>(
      "claims.notice.markPending",
      { notices: chosen.map(({ id }) => id) },
      { done: "Bildirimler bekliyor yazıldı.", onUndone: list.reload }
    ).then(() => {
      clear();
      list.reload();
    });
  const openSource = ({
    source_id,
    source_view,
  }: Notice): (() => void) | undefined =>
    source_view === null || source_id === null
      ? undefined
      : open(source_view as Route["view"], source_id);
  return (
    <ListPage
      {...frame}
      panel={
        <TableCard
          title="İTS bildirimleri"
          toolbar={
            <Checkbox
              label="Yapılanları da göster"
              checked={!isPending}
              onChange={(event) => setPending(!event.target.checked)}
            />
          }
        >
          <DataTable<Notice>
            label="İTS bildirimleri"
            rows={[...list.rows]}
            getRowKey={({ id }) => id}
            isLoading={list.isLoading}
            emptyMessage={
              list.error ??
              "Bekleyen bildirim yok. Kutu alınca, verince ya da iade edince burada görünür; bildirimi İTS'de siz yaparsınız."
            }
            bulkBar={
              chosen.length === 0 ? undefined : (
                <ChosenBar count={chosen.length}>
                  {chosen.some(({ status }) => status === "pending") ? (
                    <WriteButton
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.SECONDARY}
                      onClick={done}
                    >
                      Yapıldı yaz
                    </WriteButton>
                  ) : null}
                  {chosen.some(({ status }) => status === "done_manual") ? (
                    <WriteButton
                      type="button"
                      size={UISize.SMALL}
                      variant={UIVariant.SECONDARY}
                      onClick={waiting}
                    >
                      Yapılmadı yaz
                    </WriteButton>
                  ) : null}
                </ChosenBar>
              )
            }
            onRowActivate={(row) => openSource(row)?.()}
            columns={readColumns<Notice>("log", [
              column,
              {
                key: "at",
                label: "Tarih",
                render: ({ noticed_at }) => formatDateTime(noticed_at),
              },
              {
                key: "kind",
                label: "Bildirim",
                isAlwaysVisible: true,
                render: ({ kind }) => labelOf(NOTICE_KINDS, kind),
              },
              {
                key: "source",
                label: "Belge",
                isAlwaysVisible: true,
                render: ({ source }) => source,
              },
              {
                key: "medicines",
                label: "İlaç",
                isAlwaysVisible: true,
                render: ({ medicines }) => medicines,
              },
              {
                key: "person",
                label: "Kişi",
                render: ({ person }) => person ?? "",
              },
              {
                key: "boxes",
                label: "Kutu",
                isNumeric: true,
                render: ({ box_count }) => String(box_count),
              },
              {
                key: "status",
                label: "Durum",
                render: ({ status }) => (
                  <Badge of={NOTICE_STATUSES} value={status} />
                ),
              },
            ])}
          />
          {list.more === undefined ? null : (
            <Button
              type="button"
              variant={UIVariant.GHOST}
              size={UISize.SMALL}
              onClick={list.more}
            >
              Daha fazla göster
            </Button>
          )}
        </TableCard>
      }
    />
  );
};

/** Reçeteler: the prescriptions by where they stand, the İTS notices and the sales' rules. */
const ClaimsPage: FC<{
  readonly tab?: string;
  readonly isNew?: boolean;
  readonly patient?: string;
}> = ({ isNew = false, patient, tab = "draft" }) => {
  const { call, term } = useEngine();
  const navigation = useNavigation<Route>();
  const counts = useLoad(
    () =>
      Promise.all(
        [
          ...TABS.map(({ filters, id }) => ({
            id: id as string,
            channel: "claims.claim:list",
            filters: filters as object,
          })),
          {
            id: "notices",
            channel: "claims.notice:list",
            filters: { status: ["pending"] },
          },
        ].map(async ({ channel, filters, id }) => {
          const { total } = await call<Page<unknown>>(channel, {
            filters,
            limit: 1,
          });
          return [id, total] as const;
        })
      ).then((pairs) => new Map(pairs)),
    []
  );
  const frame: Frame = {
    title: term("claimsMenu"),
    testId: "claims",
    tabs: {
      activeId: tab,
      onChange: (id) => navigation.replace({ view: "claims", tab: id }),
      items: [
        ...[
          ...TABS.map(({ id, label }) => ({ id: id as string, label })),
          { id: "notices", label: "İTS bildirimleri" },
        ].map((item) => ({
          ...item,
          count: counts.data?.get(item.id) ?? null,
        })),
        { id: "rules", label: "Kurallar" },
      ],
    },
  };
  const current = TABS.find(({ id }) => id === tab);
  return tab === "rules" ? (
    <ListPage {...frame} panel={<ClaimRules />} />
  ) : current === undefined ? (
    <NoticeList frame={frame} />
  ) : (
    <ClaimList
      key={tab}
      frame={frame}
      isNew={isNew}
      patient={patient}
      tab={current}
    />
  );
};

type Shares = {
  readonly authNo: string;
  readonly group: string;
  readonly institutionShare: number | null;
  readonly patientShare: number | null;
  readonly priceDifference: number | null;
  readonly examFee: number | null;
  readonly prescriber: string;
  readonly externalRef: string;
};
const SHARE_FIELDS = [
  "prescriber",
  "externalRef",
  "authNo",
  "group",
  "institutionShare",
  "patientShare",
  "priceDifference",
  "examFee",
] as const;
const MONEY = [
  { key: "institutionShare", label: "Kurum payı", hint: "" },
  { key: "patientShare", label: "Hasta payı", hint: "Fiyat farkı dahil" },
  { key: "priceDifference", label: "Fiyat farkı", hint: "" },
  { key: "examFee", label: "Muayene payı", hint: "Hastadan ayrıca alınır" },
] as const;
const sharesOf = (claim: Claim): Shares => {
  const isAnswered = claim.auth_no !== null;
  const amount = (value: number): number | null => (isAnswered ? value : null);
  return {
    authNo: claim.auth_no ?? "",
    group: claim.group ?? "",
    institutionShare: amount(claim.institution_share),
    patientShare: amount(claim.patient_share),
    priceDifference: amount(claim.price_difference),
    examFee: amount(claim.exam_fee),
    prescriber: claim.prescriber ?? "",
    externalRef: claim.external_ref ?? "",
  };
};
const unsaidShares = (
  shares: Shares,
  needsPrescriber: boolean
): Readonly<Record<string, string>> => ({
  ...(needsPrescriber && shares.prescriber.trim() === ""
    ? { prescriber: "Hekimi yazın." }
    : {}),
  ...(needsPrescriber && shares.externalRef.trim() === ""
    ? { externalRef: "E-reçete numarasını yazın." }
    : {}),
  ...(shares.authNo.trim() === "" ? { authNo: "Takip numarasını yazın." } : {}),
  ...((shares.institutionShare ?? 0) + (shares.patientShare ?? 0) > 0
    ? {}
    : { institutionShare: "Hasta payını ve kurum payını yazın." }),
});
const approvalOf = (shares: Shares) => ({
  authNo: shares.authNo.trim(),
  group: shares.group.trim(),
  institutionShare: shares.institutionShare ?? 0,
  patientShare: shares.patientShare ?? 0,
  priceDifference: shares.priceDifference ?? 0,
  examFee: shares.examFee ?? 0,
  prescriber: shares.prescriber.trim(),
  externalRef: shares.externalRef.trim(),
});

/** What MEDULA answered, written down as it stands there. */
const ShareFields = ({
  needsPrescriber,
  onChange,
  problem,
  shares,
}: {
  readonly needsPrescriber: boolean;
  readonly shares: Shares;
  readonly onChange: (shares: Shares) => void;
  readonly problem: (field: string) => string | undefined;
}): ReactElement => (
  <>
    {needsPrescriber
      ? (
          [
            ["prescriber", "Hekim", 120],
            ["externalRef", "E-reçete no", 40],
          ] as const
        ).map(([key, label, maxLength]) => (
          <FormGridItem key={key} span={6}>
            <Field
              label={label}
              hint="Kontrole tabi ilaç var"
              isRequired
              error={problem(key)}
            >
              {(props) => (
                <Input
                  {...props}
                  maxLength={maxLength}
                  value={shares[key]}
                  onChange={(event) =>
                    onChange({ ...shares, [key]: event.target.value })
                  }
                />
              )}
            </Field>
          </FormGridItem>
        ))
      : null}
    <FormGridItem span={6}>
      <Field label="Takip no" isRequired error={problem("authNo")}>
        {(props) => (
          <Input
            {...props}
            maxLength={40}
            value={shares.authNo}
            onChange={(event) =>
              onChange({ ...shares, authNo: event.target.value })
            }
          />
        )}
      </Field>
    </FormGridItem>
    <FormGridItem span={6}>
      <Field label="Grup" error={problem("group")}>
        {(props) => (
          <Input
            {...props}
            maxLength={10}
            value={shares.group}
            onChange={(event) =>
              onChange({ ...shares, group: event.target.value })
            }
          />
        )}
      </Field>
    </FormGridItem>
    {MONEY.map(({ hint, key, label }) => (
      <FormGridItem key={key} span={6}>
        <Field label={label} error={problem(key)} {...(hint ? { hint } : {})}>
          {(props) => (
            <MoneyInput
              {...props}
              minorDigits={2}
              currency="TL"
              value={shares[key]}
              onChange={(amount) => onChange({ ...shares, [key]: amount })}
            />
          )}
        </Field>
      </FormGridItem>
    ))}
  </>
);

const INSTITUTIONS = { institution: { kind: ["institution"] } } as const;
type RecordFields = NonNullable<
  ComponentProps<typeof ProgramRecordDialog>["renderField"]
>;
/** The patient is picked among the people who are sold to, or written on the spot. */
const usePatientField = (): RecordFields => {
  const { customers } = useKinds();
  return useMemo(() => {
    const kinds = [...customers].sort(
      (one, other) => Number(other === "patient") - Number(one === "patient")
    );
    return {
      patient: ({ control, onChange, value }) => (
        <PersonBox
          control={control}
          label="Hasta"
          kinds={kinds}
          value={(value ?? null) as string | null}
          onChange={onChange}
        />
      ),
    };
  }, [customers]);
};

/** Reçeteyi tamamla: the answer, then what the patient pays, in one dialog. */
const CompleteDialog = ({
  claim,
  needsPrescriber,
  onClose,
  onDone,
}: {
  readonly claim: Claim;
  readonly needsPrescriber: boolean;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const openDrawer = useDrawer();
  const [shares, setShares] = useState(() => sharesOf(claim));
  const [staff, setStaff] = useState<string | null>(null);
  return (
    <PayDialog
      title={`Reçeteyi tamamla · ${claim.number}`}
      submitLabel="Tamamla"
      total={(shares.patientShare ?? 0) + (shares.examFee ?? 0)}
      contact={claim.patient}
      person="hasta"
      isDirty={shares.authNo !== (claim.auth_no ?? "")}
      fields={SHARE_FIELDS}
      without={["meal_card"]}
      check={() => unsaidShares(shares, needsPrescriber)}
      onClose={onClose}
      onPay={async ({ accept, payments, requestId }) => {
        const { change } = await call<{ change: number }>(
          "claims.claim.complete",
          {
            claim: claim.id,
            version: claim.version,
            requestId,
            approval: approvalOf(shares),
            staff,
            payments,
            accept,
          }
        );
        // eslint-disable-next-line handijit/no-dropped-press -- the payment is written: the drawer opens beside it
        if (payments.some(({ method }) => method === "cash")) void openDrawer();
        toast.success(
          change > 0
            ? `Reçete tamamlandı. Para üstü ${formatMoney(change)}.`
            : "Reçete tamamlandı.",
          {
            action: {
              label: "Dökümü yazdır",
              onClick: () =>
                void print({ output: "claim-back", record: claim.id }),
            },
          }
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <ShareFields
            needsPrescriber={needsPrescriber}
            shares={shares}
            onChange={setShares}
            problem={problem}
          />
          <FormGridItem span={12}>
            <StaffField value={staff} onChange={setStaff} />
          </FormGridItem>
        </>
      )}
    </PayDialog>
  );
};

/** Onayı yaz: the answer alone, for medicines given later. */
const ApproveDialog = ({
  claim,
  needsPrescriber,
  onClose,
  onDone,
}: {
  readonly claim: Claim;
  readonly needsPrescriber: boolean;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [shares, setShares] = useState(() => sharesOf(claim));
  return (
    <ActionDialog
      testId="approve-dialog"
      title={`Onayı yaz · ${claim.number}`}
      description="MEDULA'nın verdiği takip numarasını ve payları yazın."
      submitLabel="Kaydet"
      fields={SHARE_FIELDS}
      check={() => unsaidShares(shares, needsPrescriber)}
      onClose={onClose}
      onSubmit={async (accept) => {
        await call("claims.claim.recordManual", {
          claim: claim.id,
          version: claim.version,
          ...approvalOf(shares),
          accept,
        });
        toast.success("Onay kaydedildi.");
        onDone();
      }}
    >
      {(problem) => (
        <ShareFields
          needsPrescriber={needsPrescriber}
          shares={shares}
          onChange={setShares}
          problem={problem}
        />
      )}
    </ActionDialog>
  );
};

/** What is added by its quantity: a box with a data matrix is read. */
const COUNTED = { tracking: ["none", "lot"] } as const;
/** İlaç ekle: one with no data matrix, picked with its quantity. */
const AddDialog = ({
  claim,
  onClose,
  onDone,
}: {
  readonly claim: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [product, setProduct] = useState<string | null>(null);
  const [count, setCount] = useState<number | null>(ONE);
  return (
    <ActionDialog
      testId="claim-add"
      title="İlaç ekle"
      description="Karekodlu kutuyu okutun; buradan yalnız karekodu olmayanı ekleyin."
      submitLabel="Ekle"
      isDirty={product !== null}
      fields={["product", "quantity", "code"]}
      check={(): Readonly<Record<string, string>> => ({
        ...(product === null ? { product: "Ürünü seçin." } : {}),
        ...((count ?? 0) > 0 ? {} : { quantity: "Miktarı yazın." }),
      })}
      onClose={onClose}
      onSubmit={async () => {
        await call("claims.claim.addLine", { claim, product, quantity: count });
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={6}>
            <ProductPicker
              label="İlaç"
              filters={COUNTED}
              isRequired
              value={product}
              onChange={setProduct}
              error={problem("product") ?? problem("code")}
            />
          </FormGridItem>
          <FormGridItem span={6}>
            <QuantityField
              isRequired
              value={count}
              onChange={setCount}
              error={problem("quantity")}
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** A medicine of the prescription: how many, how it is taken, under which report. */
const LineDialog = ({
  line,
  onClose,
  onDone,
  reports,
}: {
  readonly line: Line;
  readonly reports: Detail["reports"];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [count, setCount] = useState<number | null>(line.quantity);
  const [dosage, setDosage] = useState(line.dosage);
  const [reportNo, setReportNo] = useState(line.reportNo);
  const [isEquivalent, setEquivalent] = useState(line.isEquivalent);
  const isCounted = line.boxes === 0;
  return (
    <ActionDialog
      testId="claim-line"
      title={line.name}
      submitLabel="Kaydet"
      isDirty={
        count !== line.quantity ||
        dosage !== line.dosage ||
        reportNo !== line.reportNo ||
        isEquivalent !== line.isEquivalent
      }
      fields={["quantity"]}
      check={(): Readonly<Record<string, string>> =>
        (count ?? 0) > 0 ? {} : { quantity: "Miktarı yazın." }
      }
      onClose={onClose}
      onSubmit={async () => {
        await call("claims.claim.updateLine", {
          line: line.id,
          version: line.version,
          dosage,
          reportNo,
          isEquivalent,
          ...(isCounted && count !== line.quantity ? { quantity: count } : {}),
        });
        onDone();
      }}
    >
      {(problem) => (
        <>
          {isCounted ? (
            <FormGridItem span={12}>
              <QuantityField
                unit={line.unit}
                isRequired
                value={count}
                onChange={setCount}
                error={problem("quantity")}
              />
            </FormGridItem>
          ) : null}
          <FormGridItem span={12}>
            <Field label="Reçetedeki doz" hint="Günde 2 x 1 gibi">
              {(props) => (
                <Input
                  {...props}
                  maxLength={120}
                  value={dosage}
                  onChange={(event) => setDosage(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <Field
              label="Rapor no"
              {...(reports.length === 0
                ? {}
                : {
                    hint: `Kayıtlı: ${reports
                      .map(
                        ({ ends_on, report_no }) =>
                          `${report_no} (${formatDate(ends_on)})`
                      )
                      .join(", ")}`,
                  })}
            >
              {(props) => (
                <Input
                  {...props}
                  maxLength={60}
                  value={reportNo}
                  onChange={(event) => setReportNo(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
          <FormGridItem span={12}>
            <Checkbox
              label="Eşdeğeri verildi"
              checked={isEquivalent}
              onChange={(event) => setEquivalent(event.target.checked)}
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

type ClaimDialog =
  | "complete"
  | "approve"
  | "add"
  | "edit"
  | "usage"
  | "reject"
  | "cancel"
  | "billed"
  | "remove";

/** İptal et: the goods come back; how the patient's money went back is asked once the till closed. */
const CancelClaimDialog = ({
  claim,
  onClose,
  onDone,
  refund,
}: {
  readonly claim: Claim;
  readonly refund: Detail["refund"];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [way, setWay] = useState(refund?.ways[0]?.id ?? "");
  return (
    <CancelDialog
      title={`${claim.number} iptal edilsin mi?`}
      description="Verilen ilaçlar stoğa, alınan para kasaya geri işlenir."
      submitLabel="İptal et"
      onClose={onClose}
      onSubmit={async (reason, accept) => {
        await call("claims.claim.cancel", {
          claim: claim.id,
          version: claim.version,
          reason,
          ...(refund === null ? {} : { refund: way }),
          accept,
        });
        toast.success("Reçete iptal edildi.");
        onDone();
      }}
    >
      {refund === null ? null : (
        <FormGridItem span={12}>
          <Field label={`${formatMoney(refund.amount)} nasıl geri verildi?`}>
            {({ id }) => (
              <Select<string>
                id={id}
                label="Para nasıl geri verildi?"
                value={way}
                onChange={setWay}
                options={refund.ways.map(({ id: value, label }) => ({
                  value,
                  label,
                }))}
              />
            )}
          </Field>
        </FormGridItem>
      )}
    </CancelDialog>
  );
};

/** Bir reçete: its medicines read box by box, the institution's answer, and the patient's part. */
const ClaimPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { run } = useRun();
  const {
    ask,
    asked: dialog,
    close: closeDialog,
    closed,
  } = useAsked<ClaimDialog>();
  const [lineId, setLineId] = useState<string | null>(null);
  const load = useLoad(
    () => call<Detail>("claims.claim.detail", { claim: id }),
    [id]
  );
  useTabTitle(
    load.data === null
      ? null
      : `${load.data.claim.number} · ${load.data.claim.patient_name}`
  );
  const saveCell = useCellSave(load.reload);
  const patientField = usePatientField();
  const back = {
    label: term("claimsMenu"),
    onClick: () => navigation.navigate({ view: "claims" }),
  };
  if (load.data === null)
    return (
      <RecordPage
        testId="claim"
        title={term("claim")}
        back={back}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
        tabs={[]}
      />
    );
  const {
    cancelProblem,
    claim,
    lines,
    needsPrescriber,
    refund,
    reports,
    sale,
  } = load.data;
  const { status, version } = claim;
  const close = (): void => {
    closeDialog();
    setLineId(null);
  };
  const changed = (): void => {
    close();
    load.reload();
  };
  const isDraft = status === "draft";
  const isOpen = sale === null && (isDraft || status === "approved");
  const line = lines.find((each) => each.id === lineId);
  const isAnswered = !isDraft && claim.auth_no !== null;
  const reopen = (done: string): Promise<void> =>
    run(
      "claims.claim.reopen",
      { claim: id, version },
      { done, onUndone: load.reload }
    ).then(load.reload);
  const owed = claim.patient_share + claim.exam_fee;
  const saveLine = (
    { id: key, version: held }: Line,
    values: object
  ): Promise<string | null> =>
    saveCell("claims.claim.updateLine", {
      line: key,
      version: held,
      ...values,
    });
  return (
    <>
      <RecordPage
        testId="claim"
        title={`${term("claim")} ${claim.number}`}
        status={statusOf(CLAIM_STAGES, claimStageOf(claim))}
        meta={`${claim.patient_name} · ${claim.institution_name}`}
        back={back}
        {...(isOpen && lines.length > 0
          ? {
              nextStep: {
                label: "Tamamla",
                isWrite: true,
                onClick: () => ask("complete"),
              },
            }
          : {})}
        {...(isDraft && lines.length > 0
          ? {
              secondaryActions: [
                {
                  id: "approve",
                  label: "Onayı yaz",
                  isWrite: true,
                  onSelect: () => ask("approve"),
                },
              ],
            }
          : {})}
        actions={[
          ...(sale === null
            ? []
            : [
                {
                  id: "print",
                  label: "Dökümü yazdır",
                  onSelect: () => print({ output: "claim-back", record: id }),
                },
              ]),
          ...(lines.length === 0
            ? []
            : [
                {
                  id: "usage",
                  label: "Kullanım etiketi",
                  isWrite: true,
                  onSelect: () => ask("usage"),
                },
              ]),
          ...(isDraft
            ? [
                {
                  id: "reject",
                  label: "Reddedildi yaz",
                  isWrite: true,
                  onSelect: () => ask("reject"),
                },
                {
                  id: "remove",
                  label: "Sil",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () => ask("remove"),
                },
              ]
            : []),
          ...(status === "approved" && sale === null
            ? [
                {
                  id: "unapprove",
                  label: "Onayı geri al",
                  isWrite: true,
                  onSelect: () => reopen("Reçete taslağa döndü."),
                },
              ]
            : []),
          ...(status === "rejected"
            ? [
                {
                  id: "redraft",
                  label: "Taslağa döndür",
                  isWrite: true,
                  onSelect: () => reopen("Reçete taslağa döndü."),
                },
              ]
            : []),
          ...(status === "approved"
            ? [
                {
                  id: "cancel",
                  label: "İptal et",
                  isWrite: true,
                  isDanger: true,
                  onSelect: () =>
                    ask(cancelProblem === null ? "cancel" : "billed"),
                },
              ]
            : []),
        ]}
        tabs={[
          {
            id: "medicines",
            label: "İlaçlar",
            count: lines.length,
            frame: "cards",
            content: (
              <>
                {claim.note === null ? null : (
                  <Alert tone="warning">
                    {status === "cancelled"
                      ? `İptal nedeni: ${claim.note}`
                      : status === "rejected"
                        ? `Ret nedeni: ${claim.note}`
                        : claim.note}
                  </Alert>
                )}
                {lines
                  .filter(({ warnings }) => warnings.length > 0)
                  .map(({ id: key, name, warnings }) => (
                    <Alert key={key} tone="warning" title={name}>
                      {warnings.join(" ")}
                    </Alert>
                  ))}
                {isDraft ? (
                  <ContentCard>
                    <ScanBox
                      label="İlacın karekodu"
                      hint="Kutuları tek tek okutun."
                      placeholder="Karekodu okutun ya da yazıp Enter'a basın"
                      until={closed}
                      onCode={async (text) => {
                        const next = await call<Detail & { line: string }>(
                          "claims.claim.addLine",
                          { claim: id, text }
                        );
                        load.reload();
                        const added = next.lines.find(
                          (each) => each.id === next.line
                        ) as Line;
                        return `${added.name} eklendi, ${quantity(added.quantity, added.unit)}.`;
                      }}
                    />
                  </ContentCard>
                ) : null}
                <TableCard
                  title="İlaçlar"
                  {...(isDraft
                    ? {
                        toolbar: (
                          <WriteButton
                            type="button"
                            variant={UIVariant.SECONDARY}
                            onClick={() => ask("add")}
                          >
                            İlaç ekle
                          </WriteButton>
                        ),
                      }
                    : {})}
                >
                  <DataTable<Line>
                    label="İlaçlar"
                    rows={[...lines]}
                    getRowKey={(row) => row.id}
                    emptyMessage="Reçetedeki ilaçları okutun."
                    {...(isOpen
                      ? { onRowActivate: (row: Line) => setLineId(row.id) }
                      : {})}
                    columns={readColumns<Line>(
                      "computed",
                      [
                        {
                          key: "name",
                          isWrapped: true,
                          label: "İlaç",
                          isAlwaysVisible: true,
                          render: ({ isEquivalent, name }) =>
                            isEquivalent ? `${name} (eşdeğer)` : name,
                        },
                        {
                          key: "quantity",
                          label: "Miktar",
                          isNumeric: true,
                          isAlwaysVisible: true,
                          render: (row) => quantity(row.quantity, row.unit),
                          // A medicine read box by box has as many as were read.
                          edit: quantityCell<Line>({
                            canEdit: ({ boxes }) => isDraft && boxes === 0,
                            value: (row) => row.quantity,
                            onSave: (row, value) =>
                              saveLine(row, { quantity: value }),
                          }),
                        },
                        {
                          key: "dosage",
                          label: "Doz",
                          render: ({ dosage }) => dosage || "",
                          edit: textCell<Line>({
                            canEdit: () => isOpen,
                            maxLength: 120,
                            value: ({ dosage }) => dosage,
                            onSave: (row, value) =>
                              saveLine(row, { dosage: value }),
                          }),
                        },
                        {
                          key: "report",
                          label: "Rapor no",
                          render: ({ reportNo }) => reportNo || "",
                          edit: textCell<Line>({
                            canEdit: () => isOpen,
                            maxLength: 60,
                            value: ({ reportNo }) => reportNo,
                            onSave: (row, value) =>
                              saveLine(row, { reportNo: value }),
                          }),
                        },
                        ...(isAnswered
                          ? [
                              {
                                key: "institution",
                                isWrapped: true,
                                label: "Kurum",
                                isMoney: true,
                                render: ({ institution }: Line) =>
                                  formatMoney(institution),
                              },
                              {
                                key: "patient",
                                isWrapped: true,
                                label: "Hasta",
                                isMoney: true,
                                render: ({ patient }: Line) =>
                                  formatMoney(patient),
                              },
                            ]
                          : []),
                        ...(isDraft
                          ? [
                              {
                                key: "remove",
                                srLabel: "Çıkar",
                                align: "end" as const,
                                render: (row: Line) => (
                                  <WriteButton
                                    type="button"
                                    size={UISize.SMALL}
                                    variant={UIVariant.GHOST}
                                    aria-label={`Reçeteden çıkar: ${row.name}`}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      return run(
                                        "claims.claim.removeLine",
                                        { line: row.id, version: row.version },
                                        {
                                          done: "İlaç çıkarıldı.",
                                          onUndone: load.reload,
                                        }
                                      ).then(load.reload);
                                    }}
                                  >
                                    Çıkar
                                  </WriteButton>
                                ),
                              },
                            ]
                          : []),
                      ],
                      { name: isOpen ? "page" : "final" }
                    )}
                  />
                </TableCard>
                {isAnswered ? (
                  <ContentCard title="Paylar">
                    <TotalsList
                      items={[
                        {
                          term: "Kurum payı",
                          description: formatMoney(claim.institution_share),
                        },
                        {
                          term: "Hasta payı",
                          description: formatMoney(claim.patient_share),
                        },
                        ...(claim.price_difference === 0
                          ? []
                          : [
                              {
                                term: "Payın içindeki fiyat farkı",
                                description: formatMoney(
                                  claim.price_difference
                                ),
                              },
                            ]),
                        ...(claim.exam_fee === 0
                          ? []
                          : [
                              {
                                term: "Muayene payı",
                                description: formatMoney(claim.exam_fee),
                              },
                            ]),
                        {
                          term: "Hastadan alınacak",
                          description: formatMoney(owed),
                          isTotal: true,
                        },
                      ]}
                    />
                  </ContentCard>
                ) : null}
              </>
            ),
          },
          {
            id: "summary",
            label: "Bilgiler",
            frame: "cards",
            content: (
              <ContentCard
                title="Reçete bilgileri"
                {...(isDraft
                  ? {
                      actions: (
                        <WriteButton
                          type="button"
                          size={UISize.SMALL}
                          variant={UIVariant.GHOST}
                          onClick={() => ask("edit")}
                        >
                          Düzenle
                        </WriteButton>
                      ),
                    }
                  : {})}
              >
                <FormGrid>
                  <Fact
                    label="Hasta"
                    value={claim.patient_name}
                    onOpen={open("person", claim.patient)}
                  />
                  <Fact
                    label="Kurum"
                    value={claim.institution_name}
                    onOpen={open("institution", claim.institution)}
                  />
                  <Fact
                    label="Reçete tarihi"
                    value={formatDate(claim.claim_on)}
                  />
                  <Fact
                    label="Reçete türü"
                    value={labelOf(CLAIM_KINDS, claim.kind)}
                  />
                  <Fact label="E-reçete no" value={claim.external_ref} />
                  <Fact label="Takip no" value={claim.auth_no} />
                  <Fact label="Grup" value={claim.group} />
                  <Fact
                    label="Sıra no"
                    value={claim.seq_no === null ? null : String(claim.seq_no)}
                  />
                  <Fact label="Dönem" value={claim.period} />
                  <Fact label="Hekim" value={claim.prescriber} />
                  <Fact label="Sağlık tesisi" value={claim.facility} />
                  <Fact label="Tanı kodları" value={claim.diagnosis} />
                  <Fact
                    label="Satış"
                    value={sale === null ? null : sale.number}
                    onOpen={sale === null ? undefined : open("sale", sale.id)}
                  />
                </FormGrid>
              </ContentCard>
            ),
          },
        ]}
      />
      {dialog === "complete" ? (
        <CompleteDialog
          claim={claim}
          needsPrescriber={needsPrescriber}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog === "approve" ? (
        <ApproveDialog
          claim={claim}
          needsPrescriber={needsPrescriber}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      {dialog === "add" ? (
        <AddDialog claim={id} onClose={close} onDone={changed} />
      ) : null}
      {line === undefined ? null : (
        <LineDialog
          key={line.id}
          line={line}
          reports={reports}
          onClose={close}
          onDone={changed}
        />
      )}
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="claim"
          title="Reçete bilgileri"
          size="standard"
          fields={FIELDS}
          renderField={patientField}
          refFilters={INSTITUTIONS}
          row={claim}
          onClose={close}
          onSaved={changed}
        />
      ) : null}
      {dialog === "usage" ? (
        <UsageDialog
          lines={lines.map((each) => ({
            id: each.id,
            name: `${each.name}, ${quantity(each.quantity, each.unit)}`,
            type: "retail.claim_line",
          }))}
          onSave={({ id: saved }, usage) =>
            call("claims.claim.updateLine", {
              line: saved,
              version: lines.find((each) => each.id === saved)?.version,
              usage,
            })
          }
          onClose={changed}
        />
      ) : null}
      {dialog === "reject" ? (
        <ReasonDialog
          title={`${claim.number} reddedildi mi?`}
          description="Kurumun ret nedenini yazın; reçete Reddedilen sekmesinde durur."
          submitLabel="Reddedildi yaz"
          onClose={close}
          onSubmit={async (reason) => {
            await call("claims.claim.reject", { claim: id, version, reason });
            toast.success("Ret kaydedildi.");
            changed();
          }}
        />
      ) : null}
      {dialog === "cancel" ? (
        <CancelClaimDialog
          claim={claim}
          refund={refund}
          onClose={close}
          onDone={changed}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "billed"}
        title="Reçete iptal edilemez"
        description={cancelProblem ?? ""}
        confirmLabel="Dönem sonuna git"
        onClose={close}
        onConfirm={() => {
          close();
          navigation.navigate({ view: "periods", tab: "finalized" });
        }}
      />
      <ConfirmDialog
        isOpen={dialog === "remove"}
        variant="destructive"
        title={`${claim.number} silinsin mi?`}
        description="Taslak reçete ve içindeki ilaç satırları silinir."
        confirmLabel="Reçeteyi sil"
        onClose={close}
        onConfirm={async () => {
          const gone = await run(
            "claims.claim:remove",
            { id, version },
            { done: "Reçete silindi." }
          );
          close();
          if (gone !== undefined) navigation.replace({ view: "claims" });
        }}
      />
    </>
  );
};

export { ClaimPage, ClaimsPage };
