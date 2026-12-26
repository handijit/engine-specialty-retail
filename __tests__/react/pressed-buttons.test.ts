// The lint finds a press that drops its promise (`handijit/no-dropped-press`); this finds one given to a button that waits for none.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../lib/react");
const files = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => ({ file, text: readFileSync(join(ROOT, file), "utf8") }));

it("draws a button that answers a promise with one that says it is at work", () => {
  // ui's own Button takes no promise; WriteButton does, with `isWrite={false}` where nothing is written.
  const found = files.flatMap(({ file, text }) =>
    [
      ...text.matchAll(
        /<Button\n(?:(?!<\/Button>|\/>)[\s\S])*?onClick=\{\([^)]*\) =>\s*(?:print|excel|saveFile|run|attempt|call|choose)\(/g
      ),
    ]
      .filter(([tag]) => !tag.includes("isLoading="))
      .map(({ index }) => `${file}: ${text.slice(index, index + 60)}`)
  );
  expect(found).toEqual([]);
});
