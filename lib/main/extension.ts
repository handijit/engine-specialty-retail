import type { ProgramOptions } from "@handijitcom/app-kit/program";
import { createAttachmentExtension } from "@handijitcom/domain-attachment/electron";
import { ATTACHMENTS_CHANNEL } from "@handijitcom/engine-specialty-retail";
import { app, nativeImage, shell } from "electron";

import { HARDWARE_CONTRACT, hardwareHandlers } from "./hardware";

type Extension = NonNullable<ProgramOptions["extension"]>;

/** The engine's own channels in main: the devices, and the photos and papers. */
const createRetailExtension = (): Extension => {
  const attachments = createAttachmentExtension({
    channel: ATTACHMENTS_CHANNEL,
    electron: { app, nativeImage, shell },
  });
  return {
    contract: {
      invoke: { ...HARDWARE_CONTRACT.invoke, ...attachments.contract.invoke },
      events: {},
    },
    handlers: (context) =>
      ({
        ...hardwareHandlers(context),
        ...attachments.handlers(context),
      }) as never,
    atQuit: attachments.atQuit,
  };
};

export { createRetailExtension };
