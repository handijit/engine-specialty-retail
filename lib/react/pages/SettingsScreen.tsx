import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  BackupSettings,
  ExportSettings,
  ImportSettings,
  LICENSE_SECTION,
  LicenseSettingsSection,
  SampleSettings,
  useCompanySettings,
  useMessageTextSettings,
} from "@handijitcom/app-kit/program-react";
import { SettingsPage, useNavigation } from "@handijitcom/app-kit/react";
import { MESSAGE_TEXTS } from "@handijitcom/engine-specialty-retail";
import type { FC } from "react";

import type { Route, SettingsSection } from "../routes";
import { useDeviceSettings } from "./device-settings";
import {
  GroupSettings,
  MarginSettings,
  PriceRuleSettings,
  QuickKeySettings,
  ScaleLabelSettings,
  useLabelSettings,
  useLimitSettings,
  WarehouseSettings,
} from "./list-settings";

type SettingsScreenProps = {
  readonly bridge: ProgramBridge;
  readonly section?: SettingsSection;
};

/** Ayarlar (TASARIM section 3): app-kit's sections, the engine's own above Yedekleme. */
const SettingsScreen: FC<SettingsScreenProps> = ({
  bridge,
  section = "company",
}) => {
  const navigation = useNavigation<Route>();
  const company = useCompanySettings();
  const devices = useDeviceSettings();
  const labels = useLabelSettings();
  const limits = useLimitSettings();
  const messages = useMessageTextSettings({ texts: MESSAGE_TEXTS });
  return (
    <SettingsPage<SettingsSection>
      sections={[
        { id: "company", label: "Firma", ...company },
        { id: "groups", label: "Ürün grupları", content: <GroupSettings /> },
        {
          id: "price-rules",
          label: "Fiyat kuralları",
          description:
            "Resmî fiyatla satılan ya da elle fiyatı sınırlanan ürünler.",
          content: <PriceRuleSettings />,
        },
        {
          id: "margins",
          label: "Hedef kâr",
          description:
            "Satış fiyatı, alış fiyatının üstüne bu oran eklenerek önerilir.",
          content: <MarginSettings />,
        },
        {
          id: "scale-labels",
          label: "Tartı etiketi",
          description: "Terazinin bastığı barkoddan gram ya da tutar okunur.",
          content: <ScaleLabelSettings />,
        },
        {
          id: "quick-keys",
          label: "Hızlı tuşlar",
          content: <QuickKeySettings />,
        },
        { id: "warehouses", label: "Depolar", content: <WarehouseSettings /> },
        { id: "labels", label: "Etiket ölçüleri", ...labels },
        { id: "devices", label: "Cihazlar", ...devices },
        { id: "limits", label: "Uyarı ve sınırlar", ...limits },
        ...(MESSAGE_TEXTS.length === 0
          ? []
          : [
              {
                id: "messages" as const,
                label: "Mesaj metinleri",
                ...messages,
              },
            ]),
        {
          id: "import",
          label: "İçe ve dışa aktarma",
          content: (
            <>
              <ImportSettings
                onStart={() => navigation.navigate({ view: "import" })}
              />
              <ExportSettings />
            </>
          ),
        },
        { id: "sample", label: "Örnek veri", content: <SampleSettings /> },
        {
          id: "backup",
          label: "Yedekleme",
          content: <BackupSettings bridge={bridge} />,
        },
        {
          id: LICENSE_SECTION,
          label: "Lisans",
          content: <LicenseSettingsSection />,
        },
      ]}
      current={section}
      onSelect={(next) =>
        navigation.replace({ view: "settings", section: next })
      }
    />
  );
};

export { SettingsScreen };
