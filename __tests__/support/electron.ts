// Electron as the tests see it (vitest.config.mts aliases "electron" here): the parts the
// engine's main and preload entries and the house packages they use touch, each a plain fake a
// test drives. The real Electron runs only in the host shell (host/).
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";

import { vi } from "vitest";

const paths: Record<string, string> = { appData: tmpdir(), userData: tmpdir() };

class FakeApp extends EventEmitter {
  isPackaged = false;
  getPath = vi.fn((name: string) => paths[name] ?? tmpdir());
  setPath = vi.fn((name: string, path: string) => {
    paths[name] = path;
  });
  getVersion = vi.fn(() => "0.1.0");
  quit = vi.fn();
  relaunch = vi.fn();
  exit = vi.fn();
}

const app = new FakeApp();
const utilityProcess = { fork: vi.fn() };
const dialog = { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() };
const Menu = { buildFromTemplate: vi.fn((items: unknown[]) => ({ items })) };
const nativeImage = { createFromPath: vi.fn(() => ({})) };
const trays: FakeTray[] = [];
class FakeTray {
  menu: unknown = null;
  tooltip = "";
  constructor() {
    trays.push(this);
  }
  setContextMenu(menu: unknown): void {
    this.menu = menu;
  }
  setToolTip(tooltip: string): void {
    this.tooltip = tooltip;
  }
  clicks: (() => void)[] = [];
  on(event: string, listener: () => void): void {
    if (event === "click") this.clicks.push(listener);
  }
  isDestroyed(): boolean {
    return false;
  }
}
const Tray = FakeTray;
/** A window: the hidden print one (`@handijitcom/print/electron` is mocked), or the customer's. */
class BrowserWindow extends EventEmitter {
  static readonly made: BrowserWindow[] = [];
  readonly options: unknown;
  readonly webContents = {
    executeJavaScript: vi
      .fn<(code: string) => Promise<void>>()
      .mockResolvedValue(),
  };
  readonly loadURL = vi
    .fn<(url: string) => Promise<void>>()
    .mockResolvedValue();
  readonly showInactive = vi.fn();
  isGone = false;
  constructor(options: unknown) {
    super();
    this.options = options;
    BrowserWindow.made.push(this);
  }
  isDestroyed(): boolean {
    return this.isGone;
  }
  destroy(): void {
    this.isGone = true;
  }
}
type Display = {
  id: number;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
};
const screen = {
  displays: [] as Display[],
  getAllDisplays: (): Display[] => screen.displays,
  getDisplayMatching: (): Display => screen.displays[0] as Display,
};
const contextBridge = { exposeInMainWorld: vi.fn() };
const ipcRenderer = { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn() };
const ipcMain = { handle: vi.fn(), removeHandler: vi.fn() };
const stub = {};

export {
  app,
  contextBridge,
  dialog,
  ipcMain,
  ipcRenderer,
  Menu,
  nativeImage,
  trays,
  Tray,
  utilityProcess,
  BrowserWindow,
  stub as net,
  stub as nativeTheme,
  stub as powerMonitor,
  stub as protocol,
  stub as safeStorage,
  screen,
  stub as session,
  stub as shell,
  stub as webContents,
};
export default { app };
