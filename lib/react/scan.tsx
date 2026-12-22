import {
  useEngine,
  useLoad,
  sayError,
} from "@handijitcom/app-kit/program-react";
import { hasOpenDialog, useNavigation } from "@handijitcom/app-kit/react";
import type { ScannerSettings } from "@handijitcom/devices";
import {
  useBarcodeScanner,
  useGlobalScan,
  useScanClaim,
} from "@handijitcom/devices/react";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import { Alert, Field, Input, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import type { Route } from "./routes";

type Setting = Readonly<Record<string, { readonly value: unknown }>>;

/** The scanner's settings as Ayarlar › Cihazlar keeps them. */
const useScannerSettings = (): Partial<ScannerSettings> => {
  const { call } = useEngine();
  const load = useLoad(
    () =>
      call<Setting>("core.settings.get", { keys: [SETTING.scanner] }).then(
        (given) => given[SETTING.scanner]?.value as Partial<ScannerSettings>
      ),
    []
  );
  return load.data ?? {};
};

type Found = {
  readonly kind: string;
  readonly unitId: string | null;
  readonly variant: { readonly productId: string };
};

/** A code read on any screen without a scan box opens its product; an unknown one offers a card. */
const GlobalScan = (): null => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const settings = useScannerSettings();
  useGlobalScan<Found>({
    settings,
    isBlocked: hasOpenDialog,
    lookup: (code) => call<Found | null>("catalog.scan.resolve", { code }),
    onFound: ({ unitId, variant }) =>
      navigation.navigate(
        unitId === null
          ? { view: "product", id: variant.productId }
          : { view: "unit", id: unitId }
      ),
    onNotFound: ({ code }) =>
      toast.warning(`${code} kayıtlı değil.`, {
        action: {
          label: "Yeni ürün",
          onClick: () =>
            navigation.navigate({ view: "new-product", barcode: code }),
        },
      }),
    onError: (error) => toast.error(sayError(error)),
  });
  return null;
};

type ScanBoxProps = {
  readonly label: string;
  readonly hint?: string;
  /**
   * Takes a read code: what to say when it is taken, a thrown refusal is said as it is. Codes
   * read while one is being taken wait their turn.
   */
  readonly onCode: (code: string) => Promise<string>;
};

/** The box a screen reads codes in: the scanner from anywhere on the page, or typed and Enter. */
const ScanBox = ({ hint, label, onCode }: ScanBoxProps): ReactElement => {
  const settings = useScannerSettings();
  const [typed, setTyped] = useState("");
  const [last, setLast] = useState<{
    readonly text: string;
    readonly isTaken: boolean;
  } | null>(null);
  const queue = useRef(Promise.resolve());
  const scannedAt = useRef(0);
  const take = (code: string): void => {
    setTyped("");
    if (code.trim() === "") return;
    queue.current = queue.current.then(async () => {
      try {
        setLast({ text: await onCode(code), isTaken: true });
      } catch (error) {
        setLast({ text: sayError(error), isTaken: false });
      }
    });
  };
  useScanClaim();
  useBarcodeScanner({
    ...settings,
    scope: "scan-fields",
    onScan: ({ code }) => {
      scannedAt.current = performance.now();
      take(code);
    },
  });
  return (
    <div className="retail-scan">
      <Field label={label} {...(hint === undefined ? {} : { hint })}>
        {(props) => (
          <Input
            {...props}
            autoFocus
            autoComplete="off"
            data-scan-field=""
            data-testid="scan-box"
            value={typed}
            placeholder="Barkodu okutun ya da yazıp Enter'a basın"
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              event.stopPropagation();
              // The scanner's own Enter: its code was taken a moment ago.
              if (performance.now() - scannedAt.current > 50) take(typed);
            }}
          />
        )}
      </Field>
      {last === null ? null : (
        <Alert tone={last.isTaken ? "success" : "danger"} variant="inline">
          {last.text}
        </Alert>
      )}
    </div>
  );
};

export { GlobalScan, ScanBox };
