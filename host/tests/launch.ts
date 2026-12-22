// Starts the built host as every end-to-end test does: Turkish and Istanbul's time on every
// computer (qa 3.9), a data folder of its own, the system's keychain left alone.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { QA_LAUNCH_ARGS, qaLaunchEnv } from "@handijitcom/qa";
import { _electron } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

const HOST = join(import.meta.dirname, "..");

export const launchHost = async (): Promise<{
  app: ElectronApplication;
  page: Page;
}> => {
  const app = await _electron.launch({
    args: [
      ...QA_LAUNCH_ARGS,
      HOST,
      "--use-mock-keychain",
      `--handijit-app-data=${mkdtempSync(join(tmpdir(), "qa-"))}`,
    ],
    env: qaLaunchEnv(),
    // A host that throws at load never opens a window: say so soon.
    timeout: 30_000,
  });
  return { app, page: await app.firstWindow() };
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
    .click();
  await page.getByRole("button", { name: /Bitir|Başla/ }).click();
  await page.getByRole("heading", { name: "Bugün" }).first().waitFor();
};
