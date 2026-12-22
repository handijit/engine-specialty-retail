import { ID_RULE, ID_RULE_PRESET } from "@handijitcom/engine-specialty-retail";
import { foldTurkish } from "@handijitcom/tr";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  operation,
  operationTable,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { IdCheck, IdRuleRow } from "../idcheck";
import type { RetailWorld } from "../world";

/** The parts of an identity a rule may ask for beside the name. */
const OPTIONAL = ["national_id", "address", "phone"] as const;

/** `idcheck`: from which amount the identity is kept, and whether a sale needs one. */
const idcheckModule = (
  world: RetailWorld,
  { idCheck }: { readonly idCheck: IdCheck }
): OperationTable => {
  const rules = world.store<IdRuleRow>("id_rule");
  const view = (row: IdRuleRow) => {
    const fields = JSON.parse(row.required_fields_json) as string[];
    return {
      id: row.id,
      version: row.version,
      created_at: row.created_at,
      updated_at: row.updated_at,
      deleted_at: row.deleted_at,
      valid_from: row.valid_from,
      operation: row.operation,
      threshold: row.threshold,
      ...Object.fromEntries(
        OPTIONAL.map((name) => [name, fields.includes(name)])
      ),
      image: row.require_image === 1,
      source_note: row.source_note,
    };
  };
  const service: RecordService = {
    list: ({ limit, offset, search, sort }) => {
      const rows = rules
        .list({
          orderBy: `valid_from ${sort.direction === "asc" ? "ASC" : "DESC"}, id`,
        })
        .map(view)
        .filter(({ source_note: note }) =>
          foldTurkish(note).includes(foldTurkish(search))
        );
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const row = rules.get(id);
      return row === undefined ? null : view(row);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const row = {
        operation: value("operation"),
        threshold: value("threshold"),
        required_fields_json: [
          "full_name",
          ...OPTIONAL.filter((name) => value(name) === true),
        ],
        require_image: value("image") === true ? 1 : 0,
        valid_from: value("valid_from"),
        source_note: value("source_note"),
      };
      return id === null
        ? rules.insert(row).id
        : rules.update(id, version as number, row).id;
    },
    remove: ({ id, version }) => {
      rules.remove(id, version);
    },
  };
  return {
    ...world.record(ID_RULE as never, service),
    ...operationTable(world.operations, "idcheck", {
      "idcheck.required": operation({
        input: z.object({
          operation: z.enum(["sale", "purchase", "exchange"]),
          amount: z.number().int().min(0).max(1e13),
        }),
        run: ({ amount, operation: kind }) => idCheck.required(kind, amount),
      }),
    }),
  };
};

/** The rule a new file starts with; a file that ever had one is the user's own. */
const installIdRule = ({
  context,
  read,
  store,
}: Pick<RetailWorld, "context" | "read" | "store">): void => {
  if (read.one("SELECT 1 FROM retail_id_rule LIMIT 1") !== undefined) return;
  context.transaction(() => {
    store("id_rule").insert({
      operation: "any",
      threshold: ID_RULE_PRESET.threshold,
      required_fields_json: ["full_name", "national_id"],
      valid_from: ID_RULE_PRESET.validFrom,
      source_note: ID_RULE_PRESET.source,
    });
  });
};

export { idcheckModule, installIdRule };
