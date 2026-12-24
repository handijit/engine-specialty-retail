import { SETTING } from "@handijitcom/engine-specialty-retail";
import { addDays } from "@handijitcom/date";
import type { FollowupCandidate } from "@handijitcom/domain-reminder";
import { createFollowupService } from "@handijitcom/domain-reminder/sqlite";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { allPages, IN } from "../kit";
import { CONTACT } from "../sources";
import type { RetailWorld } from "../world";

/** Whom to write to: a medicine that runs out, a report that ends. */
const REMINDERS = [
  { code: "refill", name: "İlacı bitecek" },
  { code: "document-expiry", name: "Raporu bitecek" },
] as const;
/** What ran out longer ago than this is not called about any more. */
const REACH_DAYS = 60;

type Found = {
  readonly contact: string;
  readonly id: string;
  readonly day: string;
};

/** `messaging`: the patients whose medicine or report is about to end (ORTAK section 13). */
const messagingModule = (world: RetailWorld): OperationTable => {
  const { clock, data, operations, read, settings } = world;
  const candidates =
    (sql: string, type: string) =>
    ({ today }: { readonly today: string }): FollowupCandidate[] =>
      read
        .all<Found>(
          sql,
          addDays(today, -REACH_DAYS),
          addDays(today, settings.read(SETTING.reminderDays) as number)
        )
        .map(({ contact, day, id }) => ({
          subject: { type: CONTACT, id: contact },
          anchor: { type, id },
          dueOn: day,
          detail: "",
        }));
  const followups = createFollowupService({
    context: { ...data, now: clock.now },
    triggers: [
      {
        id: "refill",
        // The last time of each medicine: whoever took it again is not called for the first.
        find: candidates(
          `SELECT contact, id, day FROM (
            SELECT u.contact_id AS contact, u.id AS id, l.item_id AS item,
              date(t.business_day, '+' || u.days_supply || ' days') AS day,
              ROW_NUMBER() OVER (PARTITION BY u.contact_id, l.item_id ORDER BY t.completed_at DESC) AS nth
            FROM retail_line_usage u JOIN (
              SELECT 'pos.cart_line' AS type, x.id AS line, x.cart_id AS cart, x.item_id FROM pos_cart_line x
                WHERE x.deleted_at IS NULL
              UNION ALL SELECT 'retail.claim_line', y.id, c.cart_id, y.variant_id
                FROM retail_claim_line y JOIN retail_claim c ON c.id = y.claim_id WHERE y.deleted_at IS NULL
            ) l ON l.type = u.line_type AND l.line = u.line_id
            JOIN pos_cart t ON t.id = l.cart AND t.status = 'completed'
            WHERE u.contact_id IS NOT NULL AND u.days_supply IS NOT NULL AND u.deleted_at IS NULL)
          WHERE nth = 1 AND day >= ? AND day <= ?`,
          "retail.line_usage"
        ),
      },
      {
        id: "document-expiry",
        find: candidates(
          `SELECT patient_contact_id AS contact, id, ends_on AS day FROM (
            SELECT *, ROW_NUMBER() OVER (PARTITION BY patient_contact_id, substances ORDER BY ends_on DESC) AS nth
            FROM retail_patient_report WHERE deleted_at IS NULL)
          WHERE nth = 1 AND ends_on >= ? AND ends_on <= ?`,
          "retail.patient_report"
        ),
      },
    ],
    today: clock.today,
  } as never);

  world.registry.scans.push(followups.scan);

  return operationTable(operations, "messaging", {
    // Run when the program opens and once a day: what no longer waits closes by itself.
    "messaging.reminders.scan": operation({
      input: IN.noInput,
      write: true,
      run: () =>
        // Nobody wrote these: they do not stop a merge from being taken back.
        world.party.contacts.derived(() => {
          followups.rules.seed(
            REMINDERS.map(({ code, name }) => ({ code, name, trigger: code }))
          );
          return followups.scan();
        }),
    }),
    "messaging.reminders.list": operation({
      input: z.object({
        kind: z.enum(["refill", "document-expiry"]).optional(),
      }),
      run: ({ kind }) => {
        const codes = new Map(
          followups.rules.list().map(({ code, id }) => [id, code])
        );
        return allPages((offset) => {
          const { items, total } = followups.list({
            statuses: ["open", "retry"],
            limit: 500,
            offset,
          });
          return { rows: items, total };
        })
          .filter(
            ({ ruleId }) =>
              kind === undefined || codes.get(ruleId as never) === kind
          )
          .map(({ dueOn, id, ruleId, subject, version }) => {
            const person = world.contacts.get(subject.id);
            return {
              id,
              version,
              kind: codes.get(ruleId as never),
              day: dueOn,
              contact: subject.id,
              name: person?.name,
              phone: person?.phone ?? null,
            };
          });
      },
    }),
    "messaging.reminders.result": operation({
      input: z.object({
        reminder: IN.id,
        version: IN.version,
        outcome: z.enum(["reached", "declined"]),
      }),
      undo: "Hatırlatma kapatıldı",
      run: ({ outcome, reminder, version }) => {
        followups.result(reminder, version, { outcome });
        return {};
      },
    }),
  });
};

export { messagingModule };
