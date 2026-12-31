import { launchHost } from "./tests/launch";

/** Before the first test: a program that does not open stops the run, not every test one by one. */
const firstStart = async (): Promise<void> => {
  const { app, page } = await launchHost();
  await page.getByRole("textbox", { name: /Firma adı/ }).waitFor();
  await app.close();
};

export default firstStart;
