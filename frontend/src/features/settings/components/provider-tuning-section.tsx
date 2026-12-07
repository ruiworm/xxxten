/**
 * 供应商调参区块
 *
 * 思考开关与额外请求参数。不同厂商对「开不开思考」用的是不同字段名
 * （`thinking` / `enable_thinking` / `reasoning`…），这里只记录意图，
 * 具体翻译成哪个请求字段由后端按供应商决定。
 */

import { Flex, Text, TextArea } from "@radix-ui/themes";
import { Controller, type Control, type FieldValues, type Path } from "react-hook-form";
import { useTranslation } from "react-i18next";

import { LabeledSelect } from "@/components/select";

interface ProviderTuningSectionProps<T extends FieldValues> {
  control: Control<T>;
  disabled?: boolean;
  extraParamsError?: string;
}

export function ProviderTuningSection<T extends FieldValues>({
  control,
  disabled = false,
  extraParamsError,
}: ProviderTuningSectionProps<T>) {
  const { t } = useTranslation();

  return (
    <Flex
      direction="column"
      gap="4"
    >
      <Flex
        direction="column"
        gap="1"
      >
        <Text
          size="2"
          weight="medium"
        >
          {t("models.providerTuning")}
        </Text>
        <Text
          size="1"
          color="gray"
        >
          {t("models.providerTuningDesc")}
        </Text>
      </Flex>

      {/* 思考模式 */}
      <Flex
        direction="column"
        gap="2"
      >
        <Text
          size="2"
          weight="medium"
          color="gray"
        >
          {t("models.thinkingMode")}
        </Text>
        <Controller
          name={"thinking" as Path<T>}
          control={control}
          render={({ field }) => (
            <LabeledSelect
              value={(field.value as string) ?? ""}
              options={[
                { value: "", label: t("models.thinkingFollow") },
                { value: "on", label: t("models.thinkingOn") },
                { value: "off", label: t("models.thinkingOff") },
              ]}
              onChange={(value) => field.onChange(value)}
              triggerStyle={{ width: "100%" }}
              disabled={disabled}
            />
          )}
        />
        <Text
          size="1"
          color="gray"
        >
          {t("models.thinkingModeDesc")}
        </Text>
      </Flex>

      {/* 额外请求参数 */}
      <Flex
        direction="column"
        gap="2"
      >
        <Text
          size="2"
          weight="medium"
          color="gray"
        >
          {t("models.extraParams")}
        </Text>
        <Controller
          name={"extraParams" as Path<T>}
          control={control}
          render={({ field }) => (
            <TextArea
              {...field}
              value={(field.value as string) ?? ""}
              placeholder='{"top_k": 20, "seed": 42}'
              rows={3}
              disabled={disabled}
              style={{
                fontFamily: "var(--code-font-family, ui-monospace, monospace)",
                fontSize: "var(--font-size-1)",
              }}
            />
          )}
        />
        {extraParamsError ? (
          <Text
            size="1"
            color="red"
          >
            {extraParamsError}
          </Text>
        ) : (
          <Text
            size="1"
            color="gray"
          >
            {t("models.extraParamsDesc")}
          </Text>
        )}
      </Flex>
    </Flex>
  );
}
