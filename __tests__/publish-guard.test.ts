// The engine is written for weeks under 0.x with every push on master: the release workflow must
// verify those pushes and never publish them (the decision step runs here as GitHub runs it).
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

const workflow = readFileSync(
  resolve(import.meta.dirname, "../.github/workflows/publish.yml"),
  "utf8"
);

/** The steps by name: each one's condition and script. */
const steps = new Map(
  workflow
    .split(/^ {6}- name: /m)
    .slice(1)
    .map((text) => {
      const script =
        /^ {8}run: \|\n((?: {10}.*\n|\n)+)/m.exec(text)?.[1] ??
        /^ {8}run: (.+)$/m.exec(text)?.[1] ??
        "";
      return [
        text.slice(0, text.indexOf("\n")),
        {
          condition: /^ {8}if: (.+)$/m.exec(text)?.[1],
          script: script.replaceAll(/^ {10}/gm, ""),
        },
      ];
    })
);

const folder = mkdtempSync(join(tmpdir(), "publish-guard-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** The mode the decision step chooses; `npm view` answers as the registry would. */
const modeOf = (version: string, registry: "none" | "other" | "same") => {
  writeFileSync(
    join(folder, "package.json"),
    JSON.stringify({ name: "@handijitcom/engine-specialty-retail", version })
  );
  writeFileSync(
    join(folder, "npm"),
    `#!/bin/sh
case "$2" in
  *@*@*) [ "${registry}" = "same" ] ;;
  *) [ "${registry}" = "other" ] || { echo "npm error code E404" >&2; exit 1; } ;;
esac
`
  );
  chmodSync(join(folder, "npm"), 0o755);
  writeFileSync(join(folder, "output"), "");
  execFileSync(
    "bash",
    [
      "-e",
      "-c",
      steps.get("Decide whether this version needs publishing")
        ?.script as string,
    ],
    {
      cwd: folder,
      env: {
        ...process.env,
        PATH: `${folder}${delimiter}${process.env.PATH}`,
        GITHUB_OUTPUT: join(folder, "output"),
        RUNNER_TEMP: folder,
      },
    }
  );
  return /^mode=(.+)$/m.exec(readFileSync(join(folder, "output"), "utf8"))?.[1];
};

describe("the release workflow", () => {
  it("only verifies 0.x, whatever npm has", () => {
    expect(modeOf("0.1.0", "none")).toBe("verify");
    expect(modeOf("0.9.3", "other")).toBe("verify");
  });

  it("publishes 1.0.0 and every later version once", () => {
    expect(modeOf("1.0.0", "none")).toBe("publish");
    expect(modeOf("1.1.0", "other")).toBe("publish");
    expect(modeOf("1.1.0", "same")).toBe("skip");
  });

  it("uploads, tags and releases in the publish mode only", () => {
    for (const name of [
      "Check the npm token",
      "Publish",
      "Tag the release",
      "Create the GitHub Release",
    ])
      expect({ name, condition: steps.get(name)?.condition }).toEqual({
        name,
        condition: "steps.check.outputs.mode == 'publish'",
      });
    expect(steps.get("Verify")).toMatchObject({
      condition: "steps.check.outputs.mode != 'skip'",
      script: "npm run verify",
    });
  });
});
