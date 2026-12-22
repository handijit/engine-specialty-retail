import { exposeProgramBridge } from "@handijitcom/app-kit/preload";

/**
 * The engine's main-side channels a page reaches. The names are written here, so the program
 * bundles only app-kit's small preload (a test holds them equal to the shared entry's).
 */
const RETAIL_PRELOAD_CHANNELS = Object.freeze({
  invoke: Object.freeze({
    "hardware:printers": true,
    "hardware:print": true,
    "hardware:drawer": true,
    "hardware:scale": true,
    "hardware:scale-ports": true,
    "hardware:scale-choose": true,
    "hardware:scale-forget": true,
    "hardware:screens": true,
    "hardware:customer-screen": true,
    "attachments:call": true,
  } as const),
});

/** The preload of a program on the engine: `window.desktop` with the program's channels. */
const exposeRetailProgramBridge = (): void => {
  exposeProgramBridge(RETAIL_PRELOAD_CHANNELS);
};

export { exposeRetailProgramBridge, RETAIL_PRELOAD_CHANNELS };
