import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { today } from "@handijitcom/date";
import {
  Alert,
  Button,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatNumber,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { FC } from "react";
import { useState } from "react";

import { Fact, useRun } from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";
import { useSheet } from "../use-sheet";

type Row = { readonly code: string; readonly price: number };
type Result = {
  readonly changed: number;
  readonly same: number;
  readonly missingCount: number;
  readonly missing: readonly string[];
};
const OFFICIAL = { kind: ["official_price"], active: true } as const;

/** Fiyat listesi içe al: an official list from its file, tried first, then made the price. */
const OfficialPricesPage: FC = () => {
  const navigation = useNavigation<Route>();
  const { call, term } = useEngine();
  const { isBusy, run } = useRun();
  const { isReading, readLines } = useSheet();
  const [day, setDay] = useState(today());
  const [file, setFile] = useState<{
    readonly name: string;
    readonly rows: readonly Row[];
    readonly result: Result;
  } | null>(null);
  const rules = useLoad(
    () =>
      call<Page<unknown>>("pricing.rule:list", { filters: OFFICIAL, limit: 1 }),
    []
  );
  const tried = async (
    name: string,
    rows: readonly Row[],
    from: string
  ): Promise<void> => {
    try {
      const result = await call<Result>("pricing.officialList.import", {
        day: from,
        rows,
      });
      setFile({ name, rows, result });
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  const pick = async (): Promise<void> => {
    const read = await readLines("price");
    if (read === null) return;
    await tried(
      read.fileName,
      read.lines.map(({ code, price }) => ({ code, price: price as number })),
      day
    );
  };
  const back = (): void => navigation.navigate({ view: "products" });
  return (
    <RecordPage
      testId="official-prices"
      title="Fiyat listesi içe al"
      back={{ label: term("productsMenu"), onClick: back }}
      tabs={[
        {
          id: "list",
          label: "Liste",
          frame: "cards",
          content: (
            <>
              {rules.data?.total === 0 ? (
                <Alert
                  tone="warning"
                  title="Resmî fiyatla satılan ürün grubu yok"
                  action={
                    <Button
                      type="button"
                      variant={UIVariant.SECONDARY}
                      onClick={() =>
                        navigation.navigate({
                          view: "products",
                          tab: "rules",
                        })
                      }
                    >
                      Fiyat kurallarını aç
                    </Button>
                  }
                >
                  Listedeki fiyat yalnız resmî fiyatla satılan ürünlerde geçerli
                  olur. Önce hangi grupların böyle satıldığını seçin.
                </Alert>
              ) : null}
              <ContentCard title="Dosya">
                <FormGrid>
                  <FormGridItem span={4}>
                    <Field
                      label="Geçerlilik başlangıcı"
                      hint="Fiyatlar bu günden sonra geçerli olur"
                    >
                      {(props) => (
                        <DateField
                          {...props}
                          value={day}
                          onChange={(event) => {
                            const from = event.target.value;
                            setDay(from);
                            if (file !== null && from !== "")
                              void tried(file.name, file.rows, from);
                          }}
                        />
                      )}
                    </Field>
                  </FormGridItem>
                  <Fact label="Seçilen dosya" value={file?.name ?? null} />
                  <FormGridItem span={12}>
                    <Button
                      type="button"
                      variant={
                        file === null ? UIVariant.PRIMARY : UIVariant.SECONDARY
                      }
                      isLoading={isReading}
                      onClick={() => void pick()}
                    >
                      {file === null ? "Dosya seç" : "Başka dosya seç"}
                    </Button>
                  </FormGridItem>
                </FormGrid>
              </ContentCard>
              {file === null ? null : (
                <TableCard
                  title="Ne değişecek"
                  toolbar={
                    <WriteButton
                      type="button"
                      variant={UIVariant.PRIMARY}
                      isLoading={isBusy}
                      disabled={file.result.changed === 0 || day === ""}
                      disabledReason="Bu listede değişen fiyat yok."
                      onClick={() => {
                        return run(
                          "pricing.officialList.import",
                          { day, rows: file.rows, dryRun: false },
                          {
                            done: `${formatNumber(file.result.changed)} ürünün fiyatı yazıldı.`,
                            onUndone: () => undefined,
                          }
                        ).then((answer) => {
                          if (answer !== undefined) back();
                        });
                      }}
                    >
                      Fiyatları yaz
                    </WriteButton>
                  }
                >
                  <FormGrid>
                    <Fact
                      label="Fiyatı değişecek ürün"
                      value={formatNumber(file.result.changed)}
                    />
                    <Fact
                      label="Fiyatı aynı kalan ürün"
                      value={formatNumber(file.result.same)}
                    />
                    <Fact
                      label="Sizde kayıtlı olmayan barkod"
                      value={formatNumber(file.result.missingCount)}
                    />
                  </FormGrid>
                  {file.result.missing.length === 0 ? null : (
                    <DataTable<{ readonly code: string }>
                      label="Kayıtlı olmayan barkodlar"
                      rows={file.result.missing.map((code) => ({ code }))}
                      getRowKey={({ code }) => code}
                      columns={[
                        {
                          key: "code",
                          label: "Kayıtlı olmayan barkod",
                          isAlwaysVisible: true,
                          render: ({ code }) => code,
                        },
                      ]}
                    />
                  )}
                </TableCard>
              )}
            </>
          ),
        },
      ]}
    />
  );
};

export { OfficialPricesPage };
