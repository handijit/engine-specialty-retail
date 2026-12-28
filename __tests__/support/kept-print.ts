// What an earlier version left in a file: a paper kept with the whole debt of its customer on it.
import { randomUUID } from "node:crypto";

import type { SqlConnection } from "@handijitcom/data/sqlite";

const OLD_LINE = `{{#if account}}<table class="hd-totals">
<tr><td>Önceki borcunuz</td><td class="num">{{account.previous}}</td></tr>
<tr><td>Toplam borcunuz</td><td class="num">{{account.total}}</td></tr>
</table>{{/if}}
`;

/** Turns the kept print of a record into one kept then: its template's revision and its data. */
const asKeptBefore = (
  db: SqlConnection,
  output: string,
  record: string
): void => {
  const kept = db
    .prepare(
      "SELECT id, data, revisions FROM doctemplate_print WHERE output = ? AND record_id = ?"
    )
    .get(output, record) as { id: string; data: string; revisions: string };
  const revisions = Object.fromEntries(
    Object.entries(JSON.parse(kept.revisions) as Record<string, string>).map(
      ([layout, id]) => {
        const row = db
          .prepare("SELECT * FROM doctemplate_revision WHERE id = ?")
          .get(id) as Record<string, string | number | null>;
        const old = {
          ...row,
          id: randomUUID(),
          revision_key: `${String(row["revision_key"])}-then`,
          source: String(row["source"]).replace(
            "{{> footer}}",
            `${OLD_LINE}{{> footer}}`
          ),
        };
        db.prepare(
          `INSERT INTO doctemplate_revision (${Object.keys(old).join(", ")})
             VALUES (${Object.keys(old)
               .map(() => "?")
               .join(", ")})`
        ).run(...Object.values(old));
        return [layout, old.id];
      }
    )
  );
  db.prepare(
    "UPDATE doctemplate_print SET data = ?, revisions = ? WHERE id = ?"
  ).run(
    JSON.stringify({
      ...(JSON.parse(kept.data) as object),
      account: { previous: "1.250,00 TL", total: "1.550,00 TL" },
    }),
    JSON.stringify(revisions),
    kept.id
  );
};

export { asKeptBefore };
