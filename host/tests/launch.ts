// Starts the built host as every end-to-end test does: Turkish and Istanbul's time on every
// computer (qa 3.9), a data folder of its own, the system's keychain left alone.
import { join } from "node:path";

import {
  keepQaFolders,
  QA_LAUNCH_ARGS,
  qaFolder,
  qaLaunchEnv,
} from "@handijitcom/qa";
import { _electron, test as base } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

const HOST = join(import.meta.dirname, "..");

/** The windows of the test that runs. */
const windows: Page[] = [];

/** Every test's: a picture of what was on view and the data of one that fell are kept with its results, the rest goes with the run. */
export const test = base.extend<{ kept: undefined }>({
  kept: [
    async ({}, use, info) => {
      windows.length = 0;
      await use(undefined);
      if (info.status === info.expectedStatus) return;
      for (const [index, page] of windows.entries())
        if (!page.isClosed())
          await page.screenshot({
            path: join(info.outputDir, `window-${String(index + 1)}.png`),
          });
      keepQaFolders(info.outputDir);
    },
    { auto: true },
  ],
});

/** Starts it on a new data folder, or again on `folder` with other switches. */
export const launchHost = async ({
  folder = qaFolder(),
  switches = [],
}: {
  readonly folder?: string;
  readonly switches?: readonly string[];
} = {}): Promise<{
  app: ElectronApplication;
  page: Page;
  folder: string;
}> => {
  const app = await _electron.launch({
    args: [
      ...QA_LAUNCH_ARGS,
      HOST,
      "--use-mock-keychain",
      `--handijit-app-data=${folder}`,
      ...switches,
    ],
    env: qaLaunchEnv(),
    // A host that throws at load never opens a window: say so soon.
    timeout: 30_000,
  });
  const page = await app.firstWindow();
  windows.push(page);
  return { app, page, folder };
};

/**
 * The program read-only (ORTAK section 11): the first start, then again on the same data with a
 * revoked license, which only a local build can be opened with.
 */
export const launchReadOnlyHost = async (
  company: string
): Promise<{ app: ElectronApplication; page: Page }> => {
  const first = await launchHost();
  await passFirstStart(first.page, { company, isSample: true });
  await first.app.close();
  const again = await launchHost({
    folder: first.folder,
    switches: ["--handijit-license=revoked"],
  });
  await again.page.getByRole("heading", { name: "Bugün" }).first().waitFor();
  return again;
};

/** The first start: the company's name, then the sample or an empty program. */
export const passFirstStart = async (
  page: Page,
  { company, isSample }: { company: string; isSample: boolean }
): Promise<void> => {
  await page.getByRole("textbox", { name: /Firma adı/ }).fill(company);
  await page.getByRole("button", { name: "İleri" }).click();
  await page
    .getByText(isSample ? "Örnek veriyle başla" : "Boş başla", { exact: true })
    .filter({ visible: true })
    .click();
  await page.getByRole("button", { name: /Bitir|Başla/ }).click();
  // The general tour is offered once.
  await page.getByRole("button", { name: "Sonra", exact: true }).click();
  // No code is read while a window is still closing.
  await page
    .locator("dialog[open]")
    .filter({ visible: true })
    .waitFor({ state: "detached" });
  await page.getByRole("heading", { name: "Bugün" }).first().waitFor();
};
