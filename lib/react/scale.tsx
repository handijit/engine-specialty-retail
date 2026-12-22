import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import { parseScaleReading } from "@handijitcom/devices";
import { listSerialPorts } from "@handijitcom/devices/browser";
import type { SerialPortLike } from "@handijitcom/devices/browser";
import { useSerialLines } from "@handijitcom/devices/react";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import type {
  DeviceChoice,
  ScaleSettings,
} from "@handijitcom/engine-specialty-retail";
import { UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";

import { useDevices } from "./devices";
import { ONE } from "./kit";

/** What the scale says now: a weight in grams (`Qty4`), or why there is none. */
type Weight =
  | { readonly state: "stable"; readonly grams: number }
  | { readonly state: "moving" | "overload" | "silent" };

const SILENT: Weight = { state: "silent" };
/** A scale that has not spoken for this long is not read from memory. */
const FRESH_MS = 2_000;

/** Reads the counter's scale line by line while it is asked for. */
const useScaleWeight = (
  settings: ScaleSettings | null
): { readonly weight: Weight; readonly isOpen: boolean } => {
  const [port, setPort] = useState<SerialPortLike | null>(null);
  const [weight, setWeight] = useState<Weight>(SILENT);
  const quiet = useRef(0);
  const isAsked = settings !== null;
  useEffect(() => {
    if (!isAsked) return undefined;
    let isGone = false;
    void listSerialPorts().then(([first]) => {
      if (!isGone) setPort(first ?? null);
    });
    return () => {
      isGone = true;
      window.clearTimeout(quiet.current);
    };
  }, [isAsked]);
  const { status } = useSerialLines({
    port,
    baudRate: settings?.baudRate ?? 9_600,
    isEnabled: isAsked,
    onLine: (line) => {
      const read = parseScaleReading(line, {
        defaultUnit: settings?.unit ?? "g",
      });
      if (read === null) return;
      window.clearTimeout(quiet.current);
      quiet.current = window.setTimeout(() => setWeight(SILENT), FRESH_MS);
      setWeight(
        read.kind === "overload"
          ? { state: "overload" }
          : read.stability === "unstable"
            ? { state: "moving" }
            : { state: "stable", grams: Math.round(read.grams * ONE) }
      );
    },
  });
  return { weight, isOpen: status === "open" };
};

const WHY = {
  moving: "Tartı durmadı; kefenin oynamasını bekleyin.",
  overload: "Tartının sınırı aşıldı.",
  silent: "Teraziden değer gelmiyor. Açık ve bağlı olduğunu kontrol edin.",
} as const;

/**
 * "Teraziden al": the settled weight as the scale shows it; nothing is drawn on a computer with
 * no scale, where the grams are typed.
 */
const WeighButton = ({
  onWeight,
}: {
  /** Grams, as `Qty4`. */
  readonly onWeight: (grams: number) => void;
}): ReactElement | null => {
  const { call } = useEngine();
  const ask = useDevices();
  const load = useLoad(async () => {
    const chosen = await ask<DeviceChoice | null>("hardware:scale");
    if (chosen === null) return null;
    const given = await call<Record<string, { value: unknown }>>(
      "core.settings.get",
      { keys: [SETTING.scale] }
    );
    return given[SETTING.scale]?.value as ScaleSettings;
  }, []);
  const { weight } = useScaleWeight(load.data);
  if (load.data === null) return null;
  return (
    <WriteButton
      type="button"
      size={UISize.SMALL}
      variant={UIVariant.SECONDARY}
      disabled={weight.state !== "stable"}
      disabledReason={weight.state === "stable" ? undefined : WHY[weight.state]}
      onClick={() => {
        if (weight.state === "stable") onWeight(weight.grams);
      }}
    >
      {weight.state === "stable"
        ? `Teraziden al: ${(weight.grams / ONE).toLocaleString("tr-TR", { maximumFractionDigits: 3 })} g`
        : "Teraziden al"}
    </WriteButton>
  );
};

export type { Weight };
export { useScaleWeight, WeighButton, WHY };
