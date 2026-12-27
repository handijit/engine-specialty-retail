import {
  sayError,
  useEngine,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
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
import { requestSerialPort } from "@handijitcom/devices/browser";
import { useScannerTest } from "@handijitcom/devices/react";
import { LABEL_SIZES, SETTING } from "@handijitcom/engine-specialty-retail";
import type {
  DeviceSettings,
  Printer,
  DeviceChoice,
  ScaleSettings,
} from "@handijitcom/engine-specialty-retail";
import {
  Alert,
  Button,
  Checkbox,
  Field,
  FormGrid,
  FormGridItem,
  formatNumber,
  Input,
  Select,
  Text,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import { useDevices } from "../devices";
import { ONE } from "../kit";
import { ScaleLabelList } from "../lists";
import { useSector } from "../program-context";
import { useScaleWeight, WHY } from "../scale";
import { useScanner } from "../scan";

type Form = {
  readonly printer: string;
  readonly host: string;
  readonly port: string;
  readonly minLength: string;
  readonly gap: string;
  readonly suffix: ScannerSettings["suffix"];
  readonly repairLayout: boolean;
  readonly baudRate: string;
  readonly unit: ScaleSettings["unit"];
  readonly customerScreen: string;
  /** The size of each kind of label, by its setting. */
  readonly sizes: Readonly<Record<string, string>>;
};

const SIZE_FIELDS = [
  { key: SETTING.shelfLabel, label: "Raf etiketi", needs: "labels" },
  { key: SETTING.discountLabel, label: "İndirim etiketi", needs: "expiry" },
  { key: SETTING.unitLabel, label: "Takı etiketi", needs: "repairs" },
  { key: SETTING.usageLabel, label: "Kullanım etiketi", needs: "claims" },
] as const;
const BAUD_RATES = ["1200", "2400", "4800", "9600", "19200", "38400", "115200"];
const WEIGHT_UNITS = [
  { value: "g", label: "Gram" },
  { value: "kg", label: "Kilogram" },
] as const;

/** No label printer: labels open in the preview. The option's value, as "" marks an empty box. */
const PREVIEW = "preview";
/** No monitor for the customer, as an option. */
const NO_SCREEN = "none";
const SUFFIXES = [
  { value: "any", label: "Hepsi" },
  { value: "enter", label: "Enter" },
  { value: "tab", label: "Tab" },
] as const;
const MOST_PORT = 65_535;

type Option = { readonly value: string; readonly label: string };
/** The devices in sight, and the chosen one also while it is not attached. */
const withChosen = (
  options: readonly Option[],
  chosen: string,
  name: string
): readonly Option[] =>
  chosen === "" || options.some(({ value }) => value === chosen)
    ? options
    : [...options, { value: chosen, label: `${name} (bağlı değil)` }];

const within = (
  text: string,
  { max, min }: { readonly min: number; readonly max: number }
): boolean => text !== "" && Number(text) >= min && Number(text) <= max;
const isPort = (text: string): boolean =>
  within(text, { min: 1, max: MOST_PORT });
const WRITE_PORT = "Kapı numarasını yazın; çoğu yazıcıda 9100'dür.";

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
        type="button"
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

/**
 * Terazi: the port it is on, chosen by the user, and what it says now. The page asks for the port in
 * the click that lists them, and the main process answers it with the chosen one: no other port is
 * ever opened.
 */
const ScalePortField = ({
  settings,
}: {
  readonly settings: ScaleSettings;
}): ReactElement => {
  const ask = useDevices();
  const [ports, setPorts] = useState<readonly DeviceChoice[] | null>(null);
  const [isBusy, setBusy] = useState(false);
  /** The page's own request, which waits until one of the listed ports is chosen. */
  const asked = useRef<ReturnType<typeof requestSerialPort>>(
    Promise.resolve(null)
  );
  const chosen = useLoad(() => ask<DeviceChoice | null>("hardware:scale"), []);
  const { weight } = useScaleWeight(chosen.data === null ? null : settings);
  const attempt = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(sayError(error));
    } finally {
      setBusy(false);
    }
  };
  const look = () =>
    attempt(async () => {
      const seen = ask<readonly DeviceChoice[]>("hardware:scale-ports");
      // A port that cannot be asked for is one that was not opened: `choose` says it.
      asked.current = requestSerialPort().catch(() => null);
      setPorts(await seen);
    });
  const choose = (id: string) =>
    attempt(async () => {
      await ask("hardware:scale-choose", { id });
      if ((await asked.current) === null)
        toast.error("Terazinin portu açılamadı.");
      else toast.success("Terazi seçildi.");
      setPorts(null);
      chosen.reload();
    });
  return (
    <>
      <FormGridItem span={12}>
        <Text>
          {chosen.data === null
            ? "Terazi seçilmedi; tartılan elle yazılır."
            : `${chosen.data.name}: ${
                weight.state === "stable"
                  ? `${formatNumber(weight.grams / ONE, 3)} g`
                  : WHY[weight.state]
              }`}
        </Text>
      </FormGridItem>
      <FormGridItem span={12}>
        <div className="retail-chosen__actions">
          <WriteButton
            isWrite={false}
            type="button"
            variant={UIVariant.SECONDARY}
            isLoading={isBusy}
            onClick={look}
          >
            {chosen.data === null ? "Teraziyi seç" : "Başka port seç"}
          </WriteButton>
          {chosen.data === null ? null : (
            <WriteButton
              isWrite={false}
              type="button"
              variant={UIVariant.GHOST}
              onClick={() =>
                attempt(async () => {
                  await ask("hardware:scale-forget");
                  chosen.reload();
                })
              }
            >
              Teraziyi kaldır
            </WriteButton>
          )}
        </div>
      </FormGridItem>
      {ports === null ? null : ports.length === 0 ? (
        <FormGridItem span={12}>
          <Alert tone="warning" variant="inline">
            Bağlı port yok. Terazinin kablosunu takıp yeniden deneyin.
          </Alert>
        </FormGridItem>
      ) : (
        <FormGridItem span={12}>
          <Field label="Bağlı portlar">
            {({ id }) => (
              <div id={id} className="retail-chosen__actions">
                {ports.map((port) => (
                  <WriteButton
                    isWrite={false}
                    key={port.id}
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.SECONDARY}
                    onClick={() => choose(port.id)}
                  >
                    {port.name}
                  </WriteButton>
                ))}
              </div>
            )}
          </Field>
        </FormGridItem>
      )}
    </>
  );
};

/** Ayarlar › Cihazlar: the printers and their labels, the drawer, the scanner and the scale. */
const useDeviceSettings = (): SettingsSectionState => {
  const { has } = useEngine();
  const { isLoose } = useSector();
  const sizeFields = SIZE_FIELDS.filter(({ needs }) => has(needs));
  const ask = useDevices();
  const { reload } = useScanner();
  const printers = useLoad(
    () => ask<readonly Printer[]>("hardware:printers"),
    []
  );
  const screens = useLoad(
    () => ask<readonly DeviceChoice[]>("hardware:screens"),
    []
  );
  const [isOpening, setOpening] = useState(false);
  const settings = useSettingsForm<Form>({
    keys: [
      SETTING.labelPrinter,
      SETTING.drawer,
      SETTING.scanner,
      SETTING.scale,
      SETTING.customerScreen,
      ...SIZE_FIELDS.map(({ key }) => key),
    ],
    read: (values) => {
      const drawer = values[SETTING.drawer] as DeviceSettings["drawer"];
      const scanner = values[SETTING.scanner] as ScannerSettings;
      const scale = values[SETTING.scale] as ScaleSettings;
      return {
        printer: values[SETTING.labelPrinter] as string,
        host: drawer.host,
        port: String(drawer.port),
        minLength: String(scanner.minLength),
        gap: String(scanner.maxInterKeyMs),
        suffix: scanner.suffix,
        repairLayout: scanner.repairLayout,
        baudRate: String(scale.baudRate),
        unit: scale.unit,
        customerScreen: values[SETTING.customerScreen] as string,
        sizes: Object.fromEntries(
          SIZE_FIELDS.map(({ key }) => [key, values[key] as string])
        ),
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
      [SETTING.scale]: { baudRate: Number(form.baudRate), unit: form.unit },
      [SETTING.customerScreen]: form.customerScreen,
      ...form.sizes,
    }),
    check: (form): Record<string, string> => ({
      ...(isPort(form.port) ? {} : { port: WRITE_PORT }),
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
  const hasHost = (form?.host ?? "").trim() !== "";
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
    onSave: () =>
      settings.save().then(() => {
        reload();
        // Another monitor, or none: the window that is open closes; the till opens the new one.
        void ask("hardware:customer-screen", {
          screen: "",
          view: { company: "", lines: [], total: null },
        });
      }),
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
                        ...withChosen(
                          known.map(({ displayName, name }) => ({
                            value: name,
                            label: displayName,
                          })),
                          chosen,
                          chosen
                        ),
                      ]}
                    />
                  )}
                </Field>
              </FormGridItem>
              {sizeFields.map(({ key, label }) => (
                <FormGridItem key={key} span={6}>
                  <Field label={label}>
                    {(props) => (
                      <Select
                        {...props}
                        label={label}
                        value={form?.sizes[key] ?? null}
                        onChange={(size) =>
                          set({ sizes: { ...form?.sizes, [key]: size } })
                        }
                        options={(LABEL_SIZES[key] as readonly string[]).map(
                          (size) => ({
                            value: size,
                            label: `${size.replace("x", " x ")} mm`,
                          })
                        )}
                      />
                    )}
                  </Field>
                </FormGridItem>
              ))}
            </FormGrid>
          </SettingsBlock>
        </SettingsGroup>
        <SettingsGroup title="Terazi">
          <SettingsBlock>
            <FormGrid>
              <FormGridItem span={6}>
                <Field label="Hız" hint="Terazinin kitapçığında yazar.">
                  {(props) => (
                    <Select
                      {...props}
                      label="Hız"
                      value={form?.baudRate ?? "9600"}
                      onChange={(baudRate) => set({ baudRate })}
                      options={BAUD_RATES.map((rate) => ({
                        value: rate,
                        label: rate,
                      }))}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={6}>
                <Field
                  label="Birim"
                  hint="Terazi birimini göndermiyorsa bu geçerlidir."
                >
                  {(props) => (
                    <Select
                      {...props}
                      label="Birim"
                      value={form?.unit ?? "g"}
                      onChange={(unit) => set({ unit })}
                      options={[...WEIGHT_UNITS]}
                    />
                  )}
                </Field>
              </FormGridItem>
              <ScalePortField
                settings={{
                  baudRate: Number(form?.baudRate ?? 9_600),
                  unit: form?.unit ?? "g",
                }}
              />
            </FormGrid>
          </SettingsBlock>
          {isLoose ? (
            <SettingsBlock>
              <ScaleLabelList />
            </SettingsBlock>
          ) : null}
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
                  type="button"
                  variant={UIVariant.SECONDARY}
                  isLoading={isOpening}
                  disabled={!hasHost || !isPort(form?.port ?? "")}
                  disabledReason={
                    hasHost ? WRITE_PORT : "Önce yazıcının adresini yazın."
                  }
                  onClick={() => void openDrawer()}
                >
                  Çekmeceyi aç
                </WriteButton>
              </FormGridItem>
            </FormGrid>
          </SettingsBlock>
        </SettingsGroup>
        <SettingsGroup title="Müşteri ekranı">
          <SettingsBlock>
            <FormGrid>
              <FormGridItem span={6}>
                <Field
                  label="Ekran"
                  hint="Satışın ürünleri ve toplamı müşteriye bu ekranda görünür."
                >
                  {(props) => (
                    <Select
                      {...props}
                      label="Ekran"
                      value={form?.customerScreen || NO_SCREEN}
                      onChange={(value) =>
                        set({
                          customerScreen: value === NO_SCREEN ? "" : value,
                        })
                      }
                      options={[
                        { value: NO_SCREEN, label: "Yok" },
                        ...withChosen(
                          (screens.data ?? []).map(({ id, name }) => ({
                            value: id,
                            label: name,
                          })),
                          form?.customerScreen ?? "",
                          "Seçilen ekran"
                        ),
                      ]}
                    />
                  )}
                </Field>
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
