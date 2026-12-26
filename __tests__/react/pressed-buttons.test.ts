// A button that drops its work's promise (`onClick={() => void …}`) stands still until the answer
// and takes a second press. It returns the promise, or says itself that it is at work.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../lib/react");
/** A button's own handler, or the one given to a page's step, menu, statement, tile or row. */
const DROPPED =
  /\bon(?:Click|Select|Print|Export|RowActivate)(=\{|: )(?:\([^)]*\)|\w+) =>\s*(?:\{\s*(?:event\.stopPropagation\(\);\s*)?)?void (?=\w)/g;
/** A handler declared on its own, for a button further down. */
const DECLARED = /const (\w+) = \([^)]*\): void =>\s*(?:\{\s*)?void (?=\w)/g;
/** The till's quick presses, each made on what the one before left (register-page). */
const QUICK = new Set(["changeLine", "head"]);

const files = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => ({ file, text: readFileSync(join(ROOT, file), "utf8") }));

it("has no button that drops the promise of its work", () => {
  const found = files.flatMap(({ file, text }) =>
    [...text.matchAll(DROPPED)]
      .filter(({ 1: given, index }) => {
        const before = text.slice(0, index);
        // A message's own action goes with its press.
        if (/action: \{\s*label: [^{}]*$/.test(before)) return false;
        // Only the button's own `isLoading` counts, not one drawn above a page's step.
        return !(
          given === "={" &&
          before.slice(before.lastIndexOf("Button\n")).includes("isLoading=")
        );
      })
      .map(({ index }) => `${file}: ${text.slice(index, index + 60)}`)
  );
  expect(found).toEqual([]);
});

it("declares no handler that drops the promise of its work", () => {
  const found = files.flatMap(({ file, text }) =>
    [...text.matchAll(DECLARED)]
      .filter(([, name]) => !QUICK.has(name as string))
      .map(([, name]) => `${file}: ${name as string}`)
  );
  expect(found).toEqual([]);
});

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
