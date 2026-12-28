import {
  JOB,
  JOB_KINDS,
  OUTPUT,
  SETTING,
} from "@handijitcom/engine-specialty-retail";
import type { Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import {
  compileWorkOrderWorkflows,
  WORK_ORDER_PERMISSIONS,
  WORK_ORDER_TYPE,
} from "@handijitcom/domain-work-order";
import type { WorkOrder } from "@handijitcom/domain-work-order";
import { createWorkOrderService } from "@handijitcom/domain-work-order/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  flagClause,
  inClause,
  operation,
  operationTable,
  readPage,
  searchClause,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { mergePermissions } from "@handijitcom/access";
import { WORKFLOW_PERMISSIONS } from "@handijitcom/workflow";
import type { WorkflowEngine } from "@handijitcom/workflow";
import { createWorkflowService } from "@handijitcom/workflow/sqlite";
import { z } from "zod";

import { paymentInput } from "../checkout";
import type { Checkout } from "../checkout";
import { IN, refuse } from "../kit";
import type { Sales } from "../sales";
import { hit } from "../world";
import type { RetailWorld, StoredRow } from "../world";

const ONE = 10_000;
/** The flow's ledger wants a name; a program has no users. */
const PROGRAM_ACTOR = "program";
/** The card the work is sold with: no goods, the company's VAT rate until its card says another. */
const FEE_CARD = { code: "TAMIR", name: "Tamir ücreti" };

type MeasureRow = StoredRow & {
  readonly work_order_id: string;
  readonly phase: "intake" | "return" | "delivery";
  readonly qty: number;
};
type JobRow = StoredRow & {
  readonly work_order_id: string;
  readonly cart_id: string | null;
  readonly fee: number | null;
};

const text = (max: number) => z.string().trim().max(max).default("");
const weight = {
  quantity: IN.quantity,
  source: z.enum(["scale", "manual"]).default("manual"),
};
const jobInput = { job: IN.id, version: IN.version };

const dueAt = (day: unknown): string | null =>
  typeof day === "string" ? `${day}T18:00` : null;

const SELECT = `j.id, j.version, j.created_at, j.updated_at, j.deleted_at, o.code AS number,
  c.id AS contact, c.name AS contact_name, c.phone_e164 AS phone, t.code AS type_code, j.piece, o.note AS condition,
  o.complaint AS wanted, j.fee, j.workshop_contact_id AS workshop, w.name AS workshop_name,
  o.opened_on AS received_on, substr(o.planned_end, 1, 10) AS due_on, o.status,
  (SELECT m.qty FROM retail_job_measure m WHERE m.work_order_id = o.id AND m.phase = 'intake'
    ORDER BY m.id LIMIT 1) AS quantity`;
const FROM = `retail_job j JOIN workorder_work_order o ON o.id = j.work_order_id
  JOIN workorder_type t ON t.id = o.type_id JOIN party_account a ON a.id = o.customer_account_id
  JOIN party_contact c ON c.id = a.contact_id LEFT JOIN party_contact w ON w.id = j.workshop_contact_id`;
const LIVE = { sql: "j.deleted_at IS NULL", params: [] };

/** `repairs`: pieces left for repair or keeping, from the scale to the hand that takes them. */
const repairsModule = (
  world: RetailWorld,
  { checkout, sales }: { readonly checkout: Checkout; readonly sales: Sales }
): OperationTable => {
  const { clock, data, operations, outputs, read, registry } = world;
  const jobs = world.store<JobRow>("job");
  const measures = world.store<MeasureRow>("job_measure");
  const facts = { ...data, now: clock.now };

  const orders = createWorkOrderService(facts, {
    workflow: (): WorkflowEngine => flow,
    party: world.party,
    today: clock.today,
    numbering: { prefix: "TE", width: 6 },
  });
  const flow: WorkflowEngine = createWorkflowService(facts, {
    workflows: compileWorkOrderWorkflows(),
    permissions: { has: () => true },
    permissionRegistry: mergePermissions(
      WORKFLOW_PERMISSIONS,
      WORK_ORDER_PERMISSIONS
    ),
    ...orders.workflowParts,
  });
  const move = (order: string, transition: string, why = ""): void => {
    flow.transition(PROGRAM_ACTOR, {
      subjectType: WORK_ORDER_TYPE,
      subjectId: order,
      transition,
      reason: why,
    });
  };

  const isLate = (): string =>
    `(o.status IN ('open', 'in_progress') AND substr(o.planned_end, 1, 10) < '${clock.today()}')`;
  const select = (): string => `${SELECT}, ${isLate()} AS is_late`;
  const rowOf = ({ type_code: code, ...row }: StoredRow): StoredRow => ({
    ...row,
    kind: JOB_KINDS.find((kind) => kind.code === code)?.value,
    condition: row.condition || null,
    wanted: row.wanted || null,
    is_late: row.is_late === 1,
  });
  const get = (id: string): StoredRow | null => {
    const row = read.one<StoredRow>(
      `SELECT ${select()} FROM ${FROM} WHERE j.id = ? AND ${LIVE.sql}`,
      id
    );
    return row === undefined ? null : rowOf(row);
  };
  const orderOf = (id: string): WorkOrder =>
    orders.getWorkOrder({ id: jobs.require(id).work_order_id }) as WorkOrder;
  const needStatus = (
    id: string,
    allowed: readonly string[],
    message: string
  ): WorkOrder => {
    const order = orderOf(id);
    if (!allowed.includes(order.status)) refuse("WRONG_STATUS", message);
    return order;
  };

  const typeOf = (kind: unknown): string => {
    const { code, label } = JOB_KINDS.find(
      ({ value }) => value === kind
    ) as (typeof JOB_KINDS)[number];
    return (
      orders.listTypes().find((type) => type.code === code) ??
      orders.saveType({ code, name: label, workshop: true })
    ).id;
  };
  const needPerson = (id: unknown, field: string): string => {
    if (world.contacts.get(id as string) === null)
      refuse("NOT_FOUND", "Kişi bulunamadı.", { field });
    return id as string;
  };

  const slip = (id: string): void => {
    outputs.render({ output: OUTPUT.repairSlip, record: id });
  };
  const service: RecordService = {
    list: ({ filters, limit, offset, search, sort }) => {
      const page = readPage<StoredRow>(data.db, {
        select: select(),
        from: FROM,
        where: allOf([
          LIVE,
          searchClause(
            "(lower(o.code) || ' ' || c.search || ' ' || j.search)",
            search
          ),
          inClause("o.status", filters.status),
          inClause("c.id", filters.contact),
          inClause(
            "t.code",
            filters.kind === undefined
              ? undefined
              : JOB_KINDS.filter(({ value }) =>
                  [filters.kind].flat().includes(value)
                ).map(({ code }) => code)
          ),
          flagClause(isLate(), filters.late),
        ]),
        orderBy: `${sort.field === "due_on" ? "o.planned_end IS NULL, o.planned_end" : "o.code"} ${
          sort.direction === "asc" ? "ASC" : "DESC"
        }, j.id`,
        offset,
        limit,
      });
      return { rows: page.rows.map(rowOf), total: page.total };
    },
    get,
    save: ({ id, values, version }, previous) => {
      if (previous === null || id === null)
        return refuse("WRONG_STATUS", "Yeni kayıt tartıyla açılır.");
      const value = fieldOf(values, previous);
      const order = needStatus(
        id,
        ["open", "in_progress", "completed"],
        "Teslim edilen ya da iptal edilen kayıt değişmez."
      );
      const contact = needPerson(value("contact"), "contact");
      jobs.update(id, version as number, {
        piece: value("piece"),
        workshop_contact_id: value("workshop") ?? null,
        fee: value("fee") ?? null,
      });
      orders.updateWorkOrder({
        id: order.id,
        version: order.version,
        customerAccountId: world.accountOf(contact),
        complaint: (value("wanted") ?? "") as string,
        note: (value("condition") ?? "") as string,
        plannedEnd: dueAt(value("due_on")),
      });
      slip(id);
      return id;
    },
    remove: () =>
      refuse("WRONG_STATUS", "Bu kayıt silinmez; vazgeçilirse iptal edilir."),
  };
  registry.sources.push({
    module: "repairs",
    find: (search, limit) =>
      service
        .list({
          search,
          filters: {},
          sort: { field: "number", direction: "desc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit(
            "job",
            row.id,
            `${row.number as string} · ${row.piece as string}`,
            row.contact_name as string
          )
        ),
  });
  const FROM_JOB =
    "Bu satış bir tamirin teslimiyle yapıldı; teslimi tamirin sayfasından geri alın.";
  registry.saleRules.push((cart) =>
    read.one("SELECT 1 FROM retail_job WHERE cart_id = ? LIMIT 1", cart) ===
    undefined
      ? null
      : { void: FROM_JOB, return: FROM_JOB }
  );

  // --- Weights ----------------------------------------------------------------------------
  const measuresOf = (order: string): readonly MeasureRow[] =>
    read.all<MeasureRow>(
      "SELECT * FROM retail_job_measure WHERE work_order_id = ? ORDER BY measured_at, id",
      order
    );
  const measure = (
    order: string,
    phase: MeasureRow["phase"],
    { quantity, source }: { quantity: number; source: string }
  ): void => {
    measures.insert({
      work_order_id: order,
      phase,
      qty: quantity,
      source,
      measured_at: clock.now(),
    });
  };
  const tolerance = (): number =>
    world.settings.read(SETTING.repairTolerance) as number;
  /** What came back against what was handed in, and whether it is more than the scale's play. */
  const differenceOf = (order: string) => {
    const rows = measuresOf(order);
    const last = rows.at(-1) as MeasureRow;
    const difference = last.qty - (rows[0] as MeasureRow).qty;
    return { difference, isOver: Math.abs(difference) > tolerance() };
  };

  const changeOf = (cart: string): number =>
    sales.pos.payments
      .list({ cartId: cart })
      .reduce((sum, { change }) => sum + change, 0);

  return {
    ...world.record(JOB as never, service),
    ...operationTable(operations, "repairs", {
      "repairs.intake": operation({
        input: z.object({
          contact: IN.id,
          kind: z.enum(["repair", "safekeeping"]).default("repair"),
          piece: z.string().trim().min(1, "Bırakılan ürünü yazın.").max(200),
          condition: text(300),
          wanted: text(300),
          ...weight,
          workshop: IN.id.nullable().default(null),
          dueOn: IN.day.nullable().default(null),
          fee: z.number().int().min(0).max(1e13).nullable().default(null),
        }),
        write: true,
        run: (input) => {
          if (input.dueOn !== null && input.dueOn < clock.today())
            refuse("INVALID", "Teslim günü bugünden önce olamaz.", {
              field: "dueOn",
            });
          const order = orders.createWorkOrder({
            typeId: typeOf(input.kind),
            customerAccountId: world.accountOf(input.contact),
            complaint: input.wanted,
            note: input.condition,
            plannedEnd: dueAt(input.dueOn),
          });
          const { id } = jobs.insert({
            work_order_id: order.id,
            piece: input.piece,
            workshop_contact_id:
              input.workshop === null
                ? null
                : needPerson(input.workshop, "workshop"),
            fee: input.fee,
          });
          measure(order.id, "intake", input);
          slip(id);
          return { id, number: order.code };
        },
      }),
      "repairs.detail": operation({
        input: z.object({ job: IN.id }),
        run: ({ job }) => {
          const row = get(job) ?? refuse("NOT_FOUND", "Kayıt bulunamadı.");
          const { cart_id: cart, work_order_id: order } = jobs.require(job);
          return {
            job: row,
            measures: measuresOf(order).map(
              ({ id, measured_at, phase, qty, source }) => ({
                id,
                phase,
                quantity: qty,
                source,
                measuredAt: measured_at,
              })
            ),
            ...differenceOf(order),
            tolerance: tolerance(),
            history: read.all(
              `SELECT to_state AS status, occurred_at AS at, reason FROM workflow_transition
                WHERE subject_type = ? AND subject_id = ? ORDER BY seq`,
              WORK_ORDER_TYPE,
              order
            ),
            sale:
              cart === null
                ? null
                : read.one(
                    "SELECT id, receipt_no AS number, total FROM pos_cart WHERE id = ?",
                    cart
                  ),
          };
        },
      }),
      "repairs.advance": operation({
        input: z.object({
          ...jobInput,
          to: z.enum(["workshop", "ready"]),
          workshop: IN.id.nullable().optional(),
        }),
        write: true,
        run: ({ job, to, version, workshop }) => {
          const order = needStatus(
            job,
            to === "workshop" ? ["open"] : ["open", "in_progress"],
            to === "workshop"
              ? "Yalnız kabul edilen kayıt atölyeye gönderilir."
              : "Bu kayıt zaten hazır ya da kapanmış."
          );
          jobs.update(
            job,
            version,
            workshop === undefined
              ? {}
              : {
                  workshop_contact_id:
                    workshop === null ? null : needPerson(workshop, "workshop"),
                }
          );
          if (order.status === "open") move(order.id, "start");
          if (to === "ready") move(order.id, "complete");
          return get(job);
        },
      }),
      "repairs.returnMeasure": operation({
        input: z.object({ job: IN.id, ...weight }),
        write: true,
        run: ({ job, ...weighed }) => {
          const order = needStatus(
            job,
            ["open", "in_progress", "completed"],
            "Teslim edilen ya da iptal edilen kayıt tartılmaz."
          );
          measure(order.id, "return", weighed);
          return differenceOf(order.id);
        },
      }),
      "repairs.deliver": operation({
        input: z.object({
          ...jobInput,
          ...weight,
          requestId: IN.id,
          fee: z.number().int().min(0).max(1e13).default(0),
          staff: IN.id.nullable().default(null),
          payments: z.array(paymentInput).max(20).default([]),
          accept: IN.accept,
        }),
        write: true,
        run: ({
          accept,
          fee,
          job,
          payments,
          requestId,
          staff,
          version,
          ...weighed
        }) => {
          const order = needStatus(
            job,
            ["open", "in_progress", "completed"],
            "Bu kayıt zaten teslim edilmiş ya da iptal edilmiş."
          );
          const row = get(job) as StoredRow;
          const cart =
            fee === 0
              ? null
              : checkout.sell({
                  accept,
                  requestId,
                  contact: row.contact as string,
                  staff,
                  note: `${row.number as string} ${row.piece as string}`,
                  fill: (id) => {
                    const head = world.serviceCard(FEE_CARD);
                    sales.pos.carts.addLine(id, {
                      item: { type: "product.variant", id: head.variantId },
                      name: `${head.name}: ${row.piece as string}`,
                      quantity: ONE as Qty4,
                      unit: head.unit,
                      unitDecimals: head.decimals,
                      unitPrice: (fee * 100) as Price4,
                      vatRate: head.vatRate as Pct2,
                    });
                  },
                  payments: checkout.payments(payments),
                });
          jobs.update(job, version, {
            fee,
            cart_id: cart?.id ?? null,
          });
          measure(order.id, "delivery", weighed);
          // Handed over without "Hazır": it was ready at this moment.
          if (order.status === "open") move(order.id, "start");
          if (order.status !== "completed") move(order.id, "complete");
          move(order.id, "deliver");
          slip(job);
          return {
            sale: cart?.id ?? null,
            change: cart === null ? 0 : changeOf(cart.id),
            ...differenceOf(order.id),
          };
        },
      }),
      // A delivery written by mistake: the sale goes back, the piece is ready again.
      "repairs.takeBack": operation({
        input: z.object({ ...jobInput, reason: IN.why }),
        write: true,
        run: ({ job, reason: why, version }) => {
          const order = needStatus(
            job,
            ["delivered"],
            "Bu kayıt teslim edilmemiş."
          );
          const { cart_id: cart } = jobs.require(job);
          jobs.update(job, version, { cart_id: null });
          if (cart !== null) {
            const { version: seen } = sales.pos.carts.get(cart) as {
              version: number;
            };
            // Nothing was delivered, so no money was handed back: there is nothing to ask.
            world.answering(["insufficient_balance"], () =>
              sales.pos.carts.void(cart, seen, why)
            );
          }
          move(order.id, "reopen", why);
          move(order.id, "complete");
          return get(job);
        },
      }),
      "repairs.cancel": operation({
        input: z.object({ ...jobInput, reason: IN.why }),
        write: true,
        run: ({ job, reason: why, version }) => {
          const order = needStatus(
            job,
            ["open", "in_progress"],
            "Yalnız süren kayıt iptal edilir."
          );
          jobs.update(job, version, {});
          move(order.id, "cancel", why);
          return get(job);
        },
      }),
    }),
  };
};

export { repairsModule };
