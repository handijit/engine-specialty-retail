import { ProgramRefusalError } from "@handijitcom/app-kit";
import type { ProgramBridge } from "@handijitcom/app-kit";
import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import type { DeviceSettings } from "@handijitcom/engine-specialty-retail";
import { toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { createContext, useContext } from "react";

import { lastStep } from "./kit";

type Sheet = {
  readonly title: string;
  readonly html: string;
  readonly widthMm: number;
  readonly heightMm: number;
};
type Setting = Readonly<Record<string, { readonly value: unknown }>>;

const BridgeContext = createContext<ProgramBridge | null>(null);

/** Gives the screens the bridge to the main process, for the engine's own device channels. */
const DevicesProvider = ({
  bridge,
  children,
}: {
  readonly bridge: ProgramBridge;
  readonly children: ReactNode;
}): ReactElement => (
  <BridgeContext.Provider value={bridge}>{children}</BridgeContext.Provider>
);

const useBridge = (): ProgramBridge =>
  useContext(BridgeContext) as ProgramBridge;

/** Calls a device channel of the main process; a device that did not answer throws its sentence. */
const useDevices = (): (<T>(
  channel: string,
  input?: unknown
) => Promise<T>) => {
  const bridge = useBridge();
  return async <T,>(channel: string, input?: unknown) =>
    (await bridge.invoke(channel, input)) as T;
};

/**
 * Prints label sheets: at once on the label printer of Ayarlar › Cihazlar, in the preview when none
 * is chosen. Answers whether they went to a printer; one that fails throws its sentence.
 */
const usePrintSheets = (): ((sheets: readonly Sheet[]) => Promise<boolean>) => {
  const { call, show } = useEngine();
  const ask = useDevices();
  return async (sheets) => {
    const given = await call<Setting>("core.settings.get", {
      keys: [SETTING.labelPrinter],
    });
    const printer = given[SETTING.labelPrinter]?.value as string;
    if (printer === "") {
      for (const sheet of sheets) show(sheet);
      return false;
    }
    for (const { heightMm, html, widthMm } of sheets) {
      const { error } = await ask<{ error: string | null }>("hardware:print", {
        html,
        widthMm,
        heightMm,
        printer,
      });
      // Only a refusal's sentence is shown; any other error is a fault without words.
      if (error !== null)
        throw new ProgramRefusalError({
          ok: false,
          code: "DEVICE",
          message: error,
        });
    }
    return true;
  };
};

/** Prints labels of the queue. Printed ones leave it; a printer that fails puts them back. */
const usePrintLabels = (): ((
  ids: readonly string[],
  onChanged: () => void
) => Promise<void>) => {
  const { call } = useEngine();
  const print = usePrintSheets();
  return async (ids, onChanged) => {
    try {
      const { printed, sheets } = await call<{
        printed: number;
        sheets: readonly Sheet[];
      }>("labels.print", { ids });
      const step = await lastStep(call);
      const takeBack = async (): Promise<void> => {
        if (step !== null) await call("core.undo", { step });
        onChanged();
      };
      let isPrinted: boolean;
      try {
        isPrinted = await print(sheets);
      } catch (error) {
        await takeBack();
        throw error;
      }
      onChanged();
      toast.success(
        isPrinted
          ? `${String(printed)} etiket basıldı.`
          : `${String(printed)} etiket hazır.`,
        {
          action: {
            label: "Yeniden sıraya al",
            onClick: () =>
              void takeBack().catch((error: unknown) =>
                toast.error(sayError(error))
              ),
          },
        }
      );
    } catch (error) {
      toast.error(sayError(error));
    }
  };
};

/** Opens the cash drawer when the receipt printer's address is written; its failure is only said. */
const useDrawer = (): (() => Promise<void>) => {
  const { call } = useEngine();
  const ask = useDevices();
  return async () => {
    try {
      const given = await call<Setting>("core.settings.get", {
        keys: [SETTING.drawer],
      });
      const drawer = given[SETTING.drawer]?.value as DeviceSettings["drawer"];
      if (drawer.host === "") return;
      const { error } = await ask<{ error: string | null }>(
        "hardware:drawer",
        drawer
      );
      if (error !== null) toast.warning(error);
    } catch (error) {
      toast.warning(sayError(error));
    }
  };
};

export type { Sheet };
export {
  DevicesProvider,
  useBridge,
  useDevices,
  useDrawer,
  usePrintLabels,
  usePrintSheets,
};
