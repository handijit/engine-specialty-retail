import {
  useEngine,
  useLoad,
  sayError,
} from "@handijitcom/app-kit/program-react";
import { hasOpenDialog, useNavigation } from "@handijitcom/app-kit/react";
import { scanCandidates } from "@handijitcom/devices";
import type { ScannerSettings } from "@handijitcom/devices";
import {
  useBarcodeScanner,
  useGlobalScan,
  useScanClaim,
} from "@handijitcom/devices/react";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import { Alert, Field, Input, toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { createContext, useContext, useRef, useState } from "react";

import type { Route } from "./routes";

type Setting = Readonly<Record<string, { readonly value: unknown }>>;

type Scanner = {
  readonly settings: Partial<ScannerSettings>;
  /** Reads the settings again, after Ayarlar › Cihazlar changed them. */
  readonly reload: () => void;
};

const ScannerContext = createContext<Scanner>({
  settings: {},
  reload: () => undefined,
});

/**
 * Holds the scanner's settings of Ayarlar › Cihazlar above the screens. A screen that read them
 * itself would start listening anew when they arrive, and lose the keys of a scan in between.
 */
const ScannerProvider = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(
    () =>
      call<Setting>("core.settings.get", { keys: [SETTING.scanner] }).then(
        (given) => given[SETTING.scanner]?.value as Partial<ScannerSettings>
      ),
    []
  );
  return (
    <ScannerContext.Provider
      value={{ settings: load.data ?? {}, reload: load.reload }}
    >
      {children}
    </ScannerContext.Provider>
  );
};
const useScanner = (): Scanner => useContext(ScannerContext);

type Found = {
  readonly kind: string;
  readonly unitId: string | null;
  readonly variant: { readonly productId: string };
};

/** A code read on any screen without a scan box opens its product; an unknown one offers a card. */
const GlobalScan = (): null => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const { settings } = useScanner();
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
  const { call } = useEngine();
  const { settings } = useScanner();
  const [typed, setTyped] = useState("");
  const [last, setLast] = useState<{
    readonly text: string;
    readonly isTaken: boolean;
  } | null>(null);
  const queue = useRef(Promise.resolve());
  const scannedAt = useRef(0);
  /** The code as printed: a keyboard layout that changed its letters is read back when it helps. */
  const known = async (code: string): Promise<string> => {
    const [asRead = code, repaired] = scanCandidates(code, {
      repairLayout: settings.repairLayout ?? true,
    });
    if (repaired === undefined) return asRead;
    const found = await call("catalog.scan.resolve", { code: repaired });
    return found === null ? asRead : repaired;
  };
  const take = (code: string): void => {
    setTyped("");
    if (code.trim() === "") return;
    queue.current = queue.current.then(async () => {
      try {
        setLast({ text: await onCode(await known(code)), isTaken: true });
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

export { GlobalScan, ScanBox, ScannerProvider, useScanner };
