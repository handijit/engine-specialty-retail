import "@handijitcom/engine-specialty-retail/styles.css";

import type { ProgramBridge } from "@handijitcom/app-kit";
import { createClient } from "@handijitcom/electron/renderer";
import { RetailProgram } from "@handijitcom/engine-specialty-retail/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { PROGRAM } from "../../program";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <RetailProgram
      program={PROGRAM}
      bridge={createClient() as unknown as ProgramBridge}
    />
  </StrictMode>
);
