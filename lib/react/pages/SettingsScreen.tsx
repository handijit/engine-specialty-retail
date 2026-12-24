import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
  useDocumentChoiceSettings,
  useEngine,
  useMessageTextSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import type { SettingsSectionId } from "@handijitcom/app-kit/react";
import { MESSAGE_TEXTS } from "@handijitcom/engine-specialty-retail";
import type { FC } from "react";

import { SeriesList } from "../lists";
import type { Route } from "../routes";
import { useDeviceSettings } from "./device-settings";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSectionId;
};

/**
 * Ayarlar: the program itself and nothing of the shop (TASARIM section 2). A small list and a rule
 * stand on the page they are about.
 */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useNavigation<Route>();
  const { has } = useEngine();
  const company = useCompanySettings();
  const documents = useDocumentChoiceSettings();
  const devices = useDeviceSettings();
  const texts = MESSAGE_TEXTS.filter(({ module }) => has(module));
  const messages = useMessageTextSettings({ texts });
  return (
    <SettingsPage
      sections={[
        { id: "company", ...company },
        ...(texts.length === 0
          ? []
          : [{ id: "messages" as const, ...messages }]),
        { id: "documents", ...documents },
        ...(has("documents")
          ? [{ id: "series" as const, content: <SeriesList /> }]
          : []),
        { id: "devices", ...devices },
        {
          id: "transfer",
          content: (
            <>
              <ImportSettings
                onStart={() => navigation.navigate({ view: "import" })}
              />
              <ExportSettings />
            </>
          ),
        },
        { id: "backup", content: <BackupSettings bridge={bridge} /> },
        { id: "sample", content: <SampleSettings /> },
        { id: LICENSE_SECTION, content: <LicenseSettingsSection /> },
      ]}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };
