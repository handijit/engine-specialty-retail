// A page's tab is in its route, so Geri, another tab of the window and a link find it as it was.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../lib/react");

it("keeps no page's tab in the page itself", () => {
  const found = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .filter((file) =>
      /onTabChange=\{set|onChange: set(?:Tab|Current)\b/u.test(
        readFileSync(join(ROOT, file), "utf8")
      )
    );
  expect(found).toEqual([]);
});
