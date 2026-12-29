import {
  useEngine,
  useLoad,
  sayError,
} from "@handijitcom/app-kit/program-react";
import {
  hasOpenDialog,
  useNavigation,
  useShellNavigate,
} from "@handijitcom/app-kit/react";
import {
  ScanDetector,
  SCANNER_DEFAULTS,
  scanCandidates,
} from "@handijitcom/devices";
import type { ScannerSettings } from "@handijitcom/devices";
import {
  useBarcodeScanner,
  useGlobalScan,
  useScanClaim,
} from "@handijitcom/devices/react";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import { Alert, Field, Input, toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { createContext, useContext, useEffect, useRef, useState } from "react";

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
  const openInShell = useShellNavigate<Route>();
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
          onClick: () => openInShell({ view: "new-product", barcode: code }),
        },
      }),
    onError: (error) => toast.error(sayError(error)),
  });
  return null;
};

/**
 * A code as printed: a keyboard layout that changed its letters is read back when that finds a
 * product.
 */
const useKnownCode = (): ((code: string) => Promise<string>) => {
  const { call } = useEngine();
  const { settings } = useScanner();
  return async (code) => {
    const [asRead = code, repaired] = scanCandidates(code, {
      repairLayout: settings.repairLayout ?? true,
    });
    if (repaired === undefined) return asRead;
    const found = await call("catalog.scan.resolve", { code: repaired });
    return found === null ? asRead : repaired;
  };
};

/**
 * A box that is typed into, but neither a scan box nor a search that takes codes itself (the
 * program's own and a product's). Any other choice, as how it is paid, takes no code: read into
 * it, one would be searched among its options.
 */
const strayField = (target: EventTarget | null): HTMLInputElement | null =>
  target instanceof HTMLInputElement &&
  target.dataset.scanField === undefined &&
  !(
    target.getAttribute("aria-autocomplete") === "list" &&
    (target.type === "search" || target.closest("[data-takes-codes]") !== null)
  )
    ? target
    : null;

/** Puts a box back as it was, through React's own reading of it. */
const restore = (field: HTMLInputElement, text: string): void => {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
};

/**
 * Codes a reader typed into another box of the screen (an amount, a note), also when the box
 * took the focus in the middle of one. The reader's Enter sends nothing. A product's code is
 * taken out of the box and given to the screen; any other stays: it may be a batch's own code.
 */
const useStrayScans = (onProduct: (code: string) => void): void => {
  const { call } = useEngine();
  const { settings } = useScanner();
  const known = useKnownCode();
  const latest = useRef({ call, known, onProduct });
  useEffect(() => {
    latest.current = { call, known, onProduct };
  });
  const {
    maxInterKeyMs = SCANNER_DEFAULTS.maxInterKeyMs,
    minLength = SCANNER_DEFAULTS.minLength,
  } = settings;
  useEffect(() => {
    const detector = new ScanDetector({
      minLength,
      maxInterKeyMs,
      suffix: "any",
    });
    let before: { field: HTMLInputElement; text: string } | null = null;
    const onKeyDown = (event: KeyboardEvent): void => {
      const field = strayField(event.target);
      if (detector.pending === 0) before = null;
      const { isBurst, scan } = detector.key(event);
      // One key alone may be anybody's: the box is remembered as it was before it.
      if (!isBurst) before = null;
      if (field !== null && field !== before?.field)
        before = { field, text: field.value };
      if (field === null || scan === null || scan.suffix === "none") return;
      event.preventDefault();
      event.stopPropagation();
      const was = before;
      before = null;
      void (async () => {
        const code = await latest.current.known(scan.code);
        const found = await latest.current.call("catalog.scan.resolve", {
          code,
        });
        if (found === null) return;
        if (was !== null && was.field.isConnected) restore(field, was.text);
        latest.current.onProduct(code);
      })().catch((error: unknown) => toast.error(sayError(error)));
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [maxInterKeyMs, minLength]);
};

type Said = { readonly text: string; readonly isTaken: boolean };

/** How long after a scan its own Enter may still come, in ms. */
const OWN_ENTER_MS = 50;

/** What to say of the code read last; a refusal the next code would wipe away stays as a message. */
const useLastCode = (): readonly [
  Said | null,
  (said: Said | null) => void,
  () => void,
] => {
  const [last, setLast] = useState<Said | null>(null);
  const shown = useRef<Said | null>(null);
  return [
    last,
    (said) => {
      if (shown.current?.isTaken === false) toast.error(shown.current.text);
      shown.current = said;
      setLast(said);
    },
    () => {
      shown.current = null;
      setLast(null);
    },
  ];
};

/**
 * The register's scan bar: a code read anywhere on the page is taken once, also when the bar it
 * was typed into sends it again with its Enter. Codes are taken in the order they were read.
 */
const useRegisterScan = (
  /** Takes a code; one typed by hand may be a product's name instead. */
  take: (code: string, isTyped: boolean) => Promise<boolean>
): {
  /** Why the last code was not taken. */
  readonly miss: string | null;
  readonly onScan: (text: string) => boolean;
  /** The sale went on without that code: what was said of it goes. */
  readonly forget: () => void;
} => {
  const { settings } = useScanner();
  const known = useKnownCode();
  const scannedAt = useRef(-OWN_ENTER_MS);
  const queue = useRef(Promise.resolve());
  const [last, setLast, forget] = useLastCode();
  const read = (text: string, isTyped: boolean): void => {
    queue.current = queue.current.then(async () => {
      setLast(null);
      try {
        if (!(await take(await known(text), isTyped)))
          setLast({ text: `${text} kayıtlı değil.`, isTaken: false });
      } catch (error) {
        setLast({ text: sayError(error), isTaken: false });
      }
    });
  };
  // Paying or changing a line: the sale stays as it is, and the reader is told.
  const taken = (code: string): void => {
    if (hasOpenDialog())
      toast.warning(
        `${code} satışa eklenmedi; önce açık pencereyi tamamlayın.`
      );
    else read(code, false);
  };
  useScanClaim();
  useStrayScans(taken);
  useBarcodeScanner({
    ...settings,
    scope: "scan-fields",
    onScan: ({ code }) => {
      scannedAt.current = performance.now();
      taken(code);
    },
  });
  return {
    forget,
    miss: last?.text ?? null,
    onScan: (text) => {
      if (performance.now() - scannedAt.current > OWN_ENTER_MS)
        read(text, true);
      return true;
    },
  };
};

/**
 * A window a read code asks for (its batch, its card). The codes read meanwhile wait for it, so
 * one never takes the window of another.
 */
const useAsked = <Window,>(): {
  readonly asked: Window | null;
  /** A key for the window: the next one asked for starts empty, also for the same code. */
  readonly round: number;
  readonly ask: (window: Window) => void;
  readonly close: () => void;
  readonly closed: () => Promise<void>;
} => {
  const [asked, setAsked] = useState<Window | null>(null);
  const [round, setRound] = useState(0);
  const open = useRef<{
    readonly closed: Promise<void>;
    readonly close: () => void;
  } | null>(null);
  return {
    asked,
    round,
    ask: (window) => {
      if (open.current === null) {
        let close = (): void => undefined;
        const closed = new Promise<void>((resolve) => {
          close = resolve;
        });
        open.current = { closed, close };
      }
      setAsked(window);
      setRound((before) => before + 1);
    },
    close: () => {
      open.current?.close();
      open.current = null;
      setAsked(null);
    },
    closed: () => open.current?.closed ?? Promise.resolve(),
  };
};

type ScanBoxProps = {
  readonly label: string;
  readonly hint?: string;
  readonly placeholder?: string;
  /**
   * Takes a read code: what to say when it is taken, a thrown refusal is said as it is. Codes
   * read while one is being taken wait their turn.
   */
  readonly onCode: (code: string) => Promise<string>;
  /** Until when a code waits: the window the one before opened is closed. */
  readonly until?: () => Promise<void>;
};

/** The box a screen reads codes in: the scanner from anywhere on the page, or typed and Enter. */
const ScanBox = ({
  hint,
  label,
  onCode,
  placeholder = "Barkodu okutun ya da yazıp Enter'a basın",
  until,
}: ScanBoxProps): ReactElement => {
  const { settings } = useScanner();
  const known = useKnownCode();
  const [typed, setTyped] = useState("");
  const [last, setLast] = useLastCode();
  const queue = useRef(Promise.resolve());
  const scannedAt = useRef(0);
  const take = (code: string): void => {
    setTyped("");
    if (code.trim() === "") return;
    queue.current = queue.current.then(async () => {
      await until?.();
      try {
        setLast({ text: await onCode(await known(code)), isTaken: true });
      } catch (error) {
        setLast({ text: `${code}: ${sayError(error)}`, isTaken: false });
      }
    });
  };
  useScanClaim();
  useStrayScans(take);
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
            placeholder={placeholder}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              event.stopPropagation();
              // The scanner's own Enter: its code was taken a moment ago.
              if (performance.now() - scannedAt.current > OWN_ENTER_MS)
                take(typed);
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

export {
  GlobalScan,
  ScanBox,
  ScannerProvider,
  useAsked,
  useRegisterScan,
  useScanner,
};
