import type { ProgramBridge } from "@handijitcom/app-kit";
import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import { toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { createContext, useContext } from "react";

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

/** Calls a device channel of the main process; a device that did not answer throws its sentence. */
const useDevices = (): (<T>(
  channel: string,
  input?: unknown
) => Promise<T>) => {
  const bridge = useContext(BridgeContext) as ProgramBridge;
  return async <T,>(channel: string, input?: unknown) =>
    (await bridge.invoke(channel, input)) as T;
};

/**
 * Prints labels of the queue: at once on the label printer of Ayarlar › Cihazlar, in the preview
 * when none is chosen. Printed ones leave the queue; a printer that fails puts them back.
 */
const usePrintLabels = (): ((
  ids: readonly string[],
  onChanged: () => void
) => Promise<void>) => {
  const { call, show } = useEngine();
  const ask = useDevices();
  return async (ids, onChanged) => {
    try {
      const { printed, sheets } = await call<{
        printed: number;
        sheets: readonly Sheet[];
      }>("labels.print", { ids });
      const takeBack = async (): Promise<void> => {
        await call("core.undo");
        onChanged();
      };
      const given = await call<Setting>("core.settings.get", {
        keys: [SETTING.labelPrinter],
      });
      const printer = given[SETTING.labelPrinter]?.value as string;
      if (printer === "") for (const sheet of sheets) show(sheet);
      else
        for (const { heightMm, html, widthMm } of sheets) {
          const { error } = await ask<{ error: string | null }>(
            "hardware:print",
            { html, widthMm, heightMm, printer }
          );
          if (error === null) continue;
          await takeBack();
          toast.error(error);
          return;
        }
      onChanged();
      toast.success(
        printer === ""
          ? `${String(printed)} etiket hazır.`
          : `${String(printed)} etiket basıldı.`,
        {
          action: {
            label: "Yeniden sıraya al",
            onClick: () => void takeBack(),
          },
        }
      );
    } catch (error) {
      toast.error(sayError(error));
    }
  };
};

export { DevicesProvider, useDevices, usePrintLabels };
