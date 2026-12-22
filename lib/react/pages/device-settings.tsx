import {
  sayError,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import {
  SettingsBlock,
  SettingsGroup,
  WholeNumberInput,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  describeScan,
  findingText,
  findingTone,
  SCANNER_LIMITS,
} from "@handijitcom/devices";
import type { ScannerSettings } from "@handijitcom/devices";
import { useScannerTest } from "@handijitcom/devices/react";
import { SETTING } from "@handijitcom/engine-specialty-retail";
import type {
  DeviceSettings,
  Printer,
} from "@handijitcom/engine-specialty-retail";
import {
  Alert,
  Button,
  Checkbox,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Select,
  Text,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useDevices } from "../devices";
import { useScanner } from "../scan";

type Form = {
  readonly printer: string;
  readonly host: string;
  readonly port: string;
  readonly minLength: string;
  readonly gap: string;
  readonly suffix: ScannerSettings["suffix"];
  readonly repairLayout: boolean;
};

/** No label printer: labels open in the preview. The option's value, as "" marks an empty box. */
const PREVIEW = "preview";
const SUFFIXES = [
  { value: "any", label: "Hepsi" },
  { value: "enter", label: "Enter" },
  { value: "tab", label: "Tab" },
] as const;
const MOST_PORT = 65_535;

const within = (
  text: string,
  { max, min }: { readonly min: number; readonly max: number }
): boolean => text !== "" && Number(text) >= min && Number(text) <= max;

/** Okuyucuyu dene: a read code, how fast it came and what is wrong with the scanner. */
const ScannerTest = ({ gap }: { readonly gap: number }): ReactElement => {
  const [isArmed, setArmed] = useState(false);
  const { findings, last, reset } = useScannerTest({
    isArmed,
    maxInterKeyMs: gap,
  });
  const facts = last === null ? null : describeScan(last);
  return (
    <SettingsBlock>
      <Button
        variant={UIVariant.SECONDARY}
        onClick={() => {
          reset();
          setArmed(!isArmed);
        }}
      >
        {isArmed ? "Denemeyi bitir" : "Okuyucuyu dene"}
      </Button>
      <div role="status">
        {!isArmed ? null : facts === null ? (
          <Text>Bir ürünün barkodunu okutun.</Text>
        ) : (
          <Text>{`${facts.code} okundu. ${facts.speed}, ${facts.suffix}.`}</Text>
        )}
      </div>
      {isArmed
        ? findings.map((finding) => (
            <Alert
              key={finding.kind}
              tone={findingTone(finding)}
              variant="inline"
            >
              {findingText(finding)}
            </Alert>
          ))
        : null}
    </SettingsBlock>
  );
};

/** Ayarlar › Cihazlar: the label printer, the cash drawer and the barcode scanner. */
const useDeviceSettings = (): {
  readonly content: ReactElement;
  readonly onSave: () => Promise<void>;
  readonly isDirty: boolean;
  readonly isSaving: boolean;
} => {
  const ask = useDevices();
  const { reload } = useScanner();
  const printers = useLoad(
    () => ask<readonly Printer[]>("hardware:printers"),
    []
  );
  const [isOpening, setOpening] = useState(false);
  const settings = useSettingsForm<Form>({
    keys: [SETTING.labelPrinter, SETTING.drawer, SETTING.scanner],
    read: (values) => {
      const drawer = values[SETTING.drawer] as DeviceSettings["drawer"];
      const scanner = values[SETTING.scanner] as ScannerSettings;
      return {
        printer: values[SETTING.labelPrinter] as string,
        host: drawer.host,
        port: String(drawer.port),
        minLength: String(scanner.minLength),
        gap: String(scanner.maxInterKeyMs),
        suffix: scanner.suffix,
        repairLayout: scanner.repairLayout,
      };
    },
    write: (form) => ({
      [SETTING.labelPrinter]: form.printer,
      [SETTING.drawer]: { host: form.host.trim(), port: Number(form.port) },
      [SETTING.scanner]: {
        minLength: Number(form.minLength),
        maxInterKeyMs: Number(form.gap),
        suffix: form.suffix,
        repairLayout: form.repairLayout,
      },
    }),
    check: (form): Record<string, string> => ({
      ...(within(form.port, { min: 1, max: MOST_PORT })
        ? {}
        : { port: "Kapı numarasını yazın; çoğu yazıcıda 9100'dür." }),
      ...(within(form.minLength, SCANNER_LIMITS.minLength)
        ? {}
        : { minLength: "2 ile 32 arasında bir sayı yazın." }),
      ...(within(form.gap, SCANNER_LIMITS.maxInterKeyMs)
        ? {}
        : { gap: "10 ile 150 arasında bir sayı yazın." }),
    }),
    savedText: "Cihaz ayarları kaydedildi.",
  });
  const { errors, form, setForm } = settings;
  const set = (patch: Partial<Form>): void => {
    if (form !== null) setForm({ ...form, ...patch });
  };
  const chosen = form?.printer ?? "";
  const known = printers.data ?? [];
  const openDrawer = async (): Promise<void> => {
    if (form === null) return;
    setOpening(true);
    try {
      const { error } = await ask<{ error: string | null }>("hardware:drawer", {
        host: form.host.trim(),
        port: Number(form.port),
      });
      if (error === null) toast.success("Çekmece açıldı.");
      else toast.error(error);
    } catch (error) {
      toast.error(sayError(error));
    } finally {
      setOpening(false);
    }
  };
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: () => settings.save().then(reload),
    content: (
      <>
        <SettingsGroup title="Etiket yazıcısı">
          <SettingsBlock>
            <FormGrid>
              <FormGridItem span={6}>
                <Field
                  label="Yazıcı"
                  hint="Seçilen yazıcıdan etiketler sorulmadan basılır."
                >
                  {(props) => (
                    <Select
                      {...props}
                      label="Yazıcı"
                      value={chosen === "" ? PREVIEW : chosen}
                      onChange={(value) =>
                        set({ printer: value === PREVIEW ? "" : value })
                      }
                      options={[
                        { value: PREVIEW, label: "Önce ekranda göster" },
                        ...known.map(({ displayName, name }) => ({
                          value: name,
                          label: displayName,
                        })),
                        ...(chosen === "" ||
                        known.some(({ name }) => name === chosen)
                          ? []
                          : [
                              {
                                value: chosen,
                                label: `${chosen} (bağlı değil)`,
                              },
                            ]),
                      ]}
                    />
                  )}
                </Field>
              </FormGridItem>
            </FormGrid>
          </SettingsBlock>
        </SettingsGroup>
        <SettingsGroup title="Para çekmecesi">
          <SettingsBlock>
            <FormGrid>
              <FormGridItem span={6}>
                <Field
                  label="Fiş yazıcısının ağ adresi"
                  hint="Çekmece bu yazıcıya bağlıdır. Çekmece yoksa boş bırakın."
                >
                  {(props) => (
                    <Input
                      {...props}
                      placeholder="192.168.1.50"
                      maxLength={255}
                      value={form?.host ?? ""}
                      onChange={(event) => set({ host: event.target.value })}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={3}>
                <Field label="Kapı" error={errors["port"]}>
                  {(props) => (
                    <Input
                      {...props}
                      data-qa-code=""
                      inputMode="numeric"
                      maxLength={5}
                      value={form?.port ?? ""}
                      onChange={(event) =>
                        set({ port: event.target.value.replace(/\D/g, "") })
                      }
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={12}>
                <WriteButton
                  variant={UIVariant.SECONDARY}
                  isLoading={isOpening}
                  disabled={(form?.host ?? "").trim() === ""}
                  disabledReason="Önce yazıcının adresini yazın."
                  onClick={() => void openDrawer()}
                >
                  Çekmeceyi aç
                </WriteButton>
              </FormGridItem>
            </FormGrid>
          </SettingsBlock>
        </SettingsGroup>
        <SettingsGroup title="Barkod okuyucu">
          <SettingsBlock>
            <FormGrid>
              <FormGridItem span={4}>
                <Field label="Okutmanın sonunda gelen tuş">
                  {(props) => (
                    <Select
                      {...props}
                      label="Okutmanın sonunda gelen tuş"
                      value={form?.suffix ?? "any"}
                      onChange={(suffix) => set({ suffix })}
                      options={[...SUFFIXES]}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={4}>
                <Field label="En kısa barkod" error={errors["minLength"]}>
                  {(props) => (
                    <WholeNumberInput
                      {...props}
                      unit="hane"
                      value={form?.minLength ?? ""}
                      onChange={(minLength) => set({ minLength })}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={4}>
                <Field
                  label="İki tuş arası en çok"
                  hint="Yavaş okuyucuda yükseltin."
                  error={errors["gap"]}
                >
                  {(props) => (
                    <WholeNumberInput
                      {...props}
                      unit="ms"
                      value={form?.gap ?? ""}
                      onChange={(gap) => set({ gap })}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={12}>
                <Checkbox
                  label="Türkçe klavyede bozulan barkodu düzelt"
                  checked={form?.repairLayout ?? true}
                  onChange={(event) =>
                    set({ repairLayout: event.target.checked })
                  }
                />
              </FormGridItem>
            </FormGrid>
          </SettingsBlock>
          <ScannerTest gap={Number(form?.gap ?? "") || 35} />
        </SettingsGroup>
      </>
    ),
  };
};

export { useDeviceSettings };
