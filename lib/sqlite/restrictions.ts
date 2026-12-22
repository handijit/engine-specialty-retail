import { getIsoWeekday } from "@handijitcom/date";

import type { RetailWorld, StoredRow, VariantHead } from "./world";

type RestrictionRow = StoredRow & {
  readonly code: string;
  readonly name: string;
  readonly kind:
    | "time_window"
    | "required_fields"
    | "no_promotion"
    | "age_notice"
    | "blocked";
  readonly scope_type: "variant" | "group" | "flag";
  readonly scope_ref: string;
  readonly weekdays: string;
  readonly time_from: string | null;
  readonly time_to: string | null;
  readonly required_fields_json: string;
  readonly message: string;
  readonly valid_from: string | null;
  readonly valid_to: string | null;
  readonly active: number;
};

/** What the restrictions say of selling a product now. */
type RestrictionAnswer = {
  readonly allowed: boolean;
  /** Why it may not be sold; null when it may. */
  readonly reason: string | null;
  /** What the sale must have before it is paid: `customer`, `note`. */
  readonly requiredFields: readonly string[];
  /** What the cashier is told (the buyer's age). */
  readonly notices: readonly string[];
  readonly noPromotion: boolean;
};

type Restrictions = {
  /** `at` is the company's wall time, `YYYY-MM-DDTHH:MM`. */
  readonly check: (head: VariantHead, at: string) => RestrictionAnswer;
};

const DAY = 86_400_000;

const weekdayOf = (day: string): string => String(getIsoWeekday(day));
const dayBefore = (day: string): string =>
  new Date(Date.parse(day) - DAY).toISOString().slice(0, 10);

/**
 * Whether a rule's days and hours hold at a moment. Hours past midnight belong to the day they
 * start on: Friday 22.00 to 06.00 holds on Saturday at 01.00.
 */
const isWithin = (
  {
    time_from: from,
    time_to: to,
    weekdays,
  }: Pick<RestrictionRow, "time_from" | "time_to" | "weekdays">,
  at: string
): boolean => {
  const [day, time] = at.split("T") as [string, string];
  if (from === null || to === null) return weekdays.includes(weekdayOf(day));
  if (from < to)
    return time >= from && time < to && weekdays.includes(weekdayOf(day));
  return time >= from
    ? weekdays.includes(weekdayOf(day))
    : time < to && weekdays.includes(weekdayOf(dayBefore(day)));
};

/** The rules of what may be sold, when and with which facts (engine document, `promotions`). */
const createRestrictions = ({
  program,
  read,
}: Pick<RetailWorld, "program" | "read">): Restrictions => {
  const isOn = program.isModuleOn("promotions");
  return {
    check: ({ groupId, productId, variantId }, at) => {
      const day = at.slice(0, 10);
      const rows = isOn
        ? read
            .all<RestrictionRow>(
              `WITH RECURSIVE up(id) AS (
               SELECT ?1 WHERE ?1 IS NOT NULL
               UNION SELECT g.parent_id FROM product_group g JOIN up ON up.id = g.id
                 WHERE g.parent_id IS NOT NULL)
             SELECT r.* FROM retail_restriction r
             WHERE r.deleted_at IS NULL AND r.active = 1
               AND (r.valid_from IS NULL OR r.valid_from <= ?4)
               AND (r.valid_to IS NULL OR r.valid_to >= ?4)
               AND ((r.scope_type = 'variant' AND r.scope_ref = ?2)
                 OR (r.scope_type = 'group' AND r.scope_ref IN (SELECT id FROM up))
                 OR (r.scope_type = 'flag' AND r.scope_ref IN (SELECT f.flag FROM product_flag f
                   WHERE f.product_id = ?3 AND f.deleted_at IS NULL)))
             ORDER BY r.code_key`,
              groupId,
              variantId,
              productId,
              day
            )
            .filter((row) => isWithin(row, at))
        : [];
      const of = (...kinds: RestrictionRow["kind"][]) =>
        rows.filter(({ kind }) => kinds.includes(kind));
      const [refusal] = of("blocked", "time_window");
      return {
        allowed: refusal === undefined,
        reason: refusal?.message ?? null,
        requiredFields: [
          ...new Set(
            of("required_fields").flatMap(
              (row) => JSON.parse(row.required_fields_json) as string[]
            )
          ),
        ],
        notices: of("age_notice", "required_fields").map(
          ({ message }) => message
        ),
        noPromotion: of("no_promotion").length > 0,
      };
    },
  };
};

export type { RestrictionAnswer, RestrictionRow, Restrictions };
export { createRestrictions };
