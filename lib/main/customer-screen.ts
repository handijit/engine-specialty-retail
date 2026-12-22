import type { CustomerView } from "@handijitcom/engine-specialty-retail";
import { BrowserWindow, screen } from "electron";

/**
 * The page of the customer's monitor. It has no bridge and no address of its own: what it shows is
 * handed to `show`, which writes texts only, never markup.
 */
const PAGE = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Müşteri ekranı</title><style>
*{box-sizing:border-box;margin:0}
body{height:100vh;display:flex;flex-direction:column;padding:4vh 4vw;gap:3vh;background:#fff;color:#0f172a;
font-family:system-ui,"Segoe UI",sans-serif;font-size:3.2vh;cursor:none;overflow:hidden}
h1{font-size:3.6vh;font-weight:600}
ul{flex:1;min-height:0;padding:0;list-style:none;display:flex;flex-direction:column;overflow:hidden}
li{display:grid;grid-template-columns:1fr auto auto;gap:3vw;padding:1.4vh 0;border-bottom:1px solid #cbd5e1}
li :first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
li span,p strong{font-variant-numeric:tabular-nums}
p{display:flex;justify-content:space-between;align-items:baseline;font-size:5vh}
p strong{font-size:9vh}
body.idle{justify-content:center;text-align:center}
body.idle h1{font-size:9vh}
</style></head><body class="idle"><script>
const add=(parent,tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;parent.append(node);return node};
window.show=({company,lines,total})=>{document.body.replaceChildren();document.body.className=total===null?"idle":"";
add(document.body,"h1",company);if(total===null)return;const list=add(document.body,"ul");
for(const {amount,name,quantity} of lines){const row=add(list,"li");add(row,"span",name);add(row,"span",quantity);add(row,"span",amount)}
const sum=add(document.body,"p");add(sum,"span",total.label);add(sum,"strong",total.amount)};
</script></body></html>`;

type CustomerScreen = {
  /** The monitors other than the one the program is on. */
  readonly list: () => { id: string; name: string }[];
  /** Shows the view on a monitor; an empty id, or one that is not attached, closes the window. */
  readonly show: (id: string, view: CustomerView) => Promise<void>;
};

/** The customer's screen: a window of its own on the second monitor of the same computer. */
const createCustomerScreen = (main: () => BrowserWindow): CustomerScreen => {
  let open: { readonly id: string; readonly window: BrowserWindow } | null =
    null;
  const others = () => {
    const own = screen.getDisplayMatching(main().getBounds()).id;
    return screen.getAllDisplays().filter(({ id }) => id !== own);
  };
  const close = (): void => {
    open?.window.destroy();
    open = null;
  };
  const windowOn = async (id: string): Promise<BrowserWindow | null> => {
    const display = others().find((each) => String(each.id) === id);
    if (display === undefined) {
      close();
      return null;
    }
    if (open?.id === id && !open.window.isDestroyed()) return open.window;
    close();
    const window = new BrowserWindow({
      ...display.bounds,
      show: false,
      frame: false,
      focusable: false,
      skipTaskbar: true,
      backgroundColor: "#ffffff",
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });
    open = { id, window };
    // The program ends with its own window; this one never keeps it alive.
    main().once("closed", close);
    await window.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`
    );
    // The till keeps the keyboard: a scan goes on reaching it.
    window.showInactive();
    return window;
  };
  let queue: Promise<void> = Promise.resolve();
  return {
    list: () =>
      others().map(({ bounds, id, label }) => ({
        id: String(id),
        name: `${label === "" ? "Ekran" : label} (${String(bounds.width)} x ${String(bounds.height)})`,
      })),
    show: (id, view) => {
      // Views are shown in the order they came, also while the window still opens.
      queue = queue
        .then(async () => {
          const window = await windowOn(id);
          await window?.webContents.executeJavaScript(
            `show(${JSON.stringify(view)})`
          );
        })
        .catch(close);
      return queue;
    },
  };
};

export { createCustomerScreen };
