// Screenshots of every screen for a person to look at: `LOOK=<folder>` turns it on.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { test } from "@playwright/test";
import type { QaPage } from "@handijitcom/qa";

import { menu } from "./drive";
import { launchHost, passFirstStart } from "./launch";
import { screens } from "./screens";

const OUT = process.env.LOOK;
const ONLY = new RegExp(process.env.LOOK_ONLY ?? "");
const VIEWS = [
  { name: "1280-acik", width: 1280, height: 800, scheme: "light" },
  { name: "1920-koyu", width: 1920, height: 1080, scheme: "dark" },
] as const;

for (const { height, name, scheme, width } of VIEWS)
  test(`screens at ${name}`, async () => {
    test.skip(OUT === undefined, "set LOOK to a folder");
    test.setTimeout(30 * 60_000);
    const folder = join(OUT as string, name);
    mkdirSync(folder, { recursive: true });
    const { app, page } = await launchHost();
    await app.evaluate(({ nativeTheme }, theme) => {
      nativeTheme.themeSource = theme;
    }, scheme);
    await app.evaluate(
      ({ BrowserWindow }, size) => {
        BrowserWindow.getAllWindows()[0]?.setContentSize(
          size.width,
          size.height
        );
      },
      { width, height }
    );
    page.setDefaultTimeout(6_000);
    await passFirstStart(page, { company: "Demir Market", isSample: true });
    const missed: string[] = [];
    let index = 0;
    const shoot = async (what: string): Promise<void> => {
      index += 1;
      await page.waitForTimeout(350);
      await page.screenshot({
        path: join(
          folder,
          `${String(index).padStart(3, "0")}-${what.replaceAll(/[^\p{L}\d]+/gu, "-")}.png`
        ),
      });
    };
    const attempt = async (
      what: string,
      step: () => Promise<unknown>
    ): Promise<boolean> => {
      try {
        await step();
        return true;
      } catch (error) {
        missed.push(`${what}: ${String(error).split("\n")[0] ?? ""}`);
        await shoot(`KACAN ${what}`);
        return false;
      }
    };
    const leave = async (): Promise<void> => {
      for (let turn = 0; turn < 4; turn += 1) {
        if ((await page.getByRole("dialog").count()) === 0) return;
        const discard = page.getByRole("button", { name: "Kaydetmeden kapat" });
        if ((await discard.count()) > 0) await discard.first().click();
        else await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
      }
    };
    for (const screen of screens({ hasDialogs: true })) {
      if (!ONLY.test(screen.name)) continue;
      const open = (): Promise<unknown> =>
        typeof screen.open === "function"
          ? screen.open(page as unknown as QaPage)
          : menu(page, screen.open.menu);
      if (!(await attempt(screen.name, open))) {
        await leave();
        continue;
      }
      await shoot(screen.name);
      for (const each of ("tabs" in screen ? screen.tabs : undefined) ?? [])
        if (
          await attempt(`${screen.name} > ${each}`, () =>
            page
              .getByRole("tab", { name: new RegExp(`^${each}`) })
              .first()
              .click()
          )
        )
          await shoot(`${screen.name} > ${each}`);
      for (const each of ("dialogs" in screen ? screen.dialogs : undefined) ??
        []) {
        if (!(await attempt(screen.name, open))) break;
        if (
          await attempt(`${screen.name} : ${each.name}`, () =>
            each.open(page as unknown as QaPage)
          )
        )
          await shoot(`${screen.name} : ${each.name}`);
        await leave();
      }
    }
    await app.close();
    console.log(missed.join("\n"));
  });
