import { zodResolver } from "@hookform/resolvers/zod";
import { Box, Dialog, Flex, Button, Text, TextField, TextArea, Separator } from "@radix-ui/themes";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm, Controller, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { Spinner } from "@/components";
import { ModelIdSelect } from "@/components/model-id-select";
import { LabeledSelect } from "@/components/select";
import type {
  AvailableModel,
  Model,
  ModelCreateRequest,
  ModelProvider,
  ModelUpdateRequest,
  TaskType,
  ThinkingMode,
} from "@/lib/model.types";

import {
  detectEmbeddingDimensions,
  fetchModelProviderCatalogModels,
  fetchProviders,
  fetchProviderModels,
} from "../lib/model-api";
import {
  isSelectableModelProvider,
  isCustomProviderType,
  resolveProviderCatalogType,
  resolveProviderDisplayName,
} from "../lib/provider-utils";
import { AdvancedParamsSection } from "./advanced-params-section";
import { ModelMetadataSection } from "./model-metadata-section";
import { ProviderTuningSection } from "./provider-tuning-section";

// 先定义 schema 和类型，以便在 ModelParamField 中使用
// 默认上下文长度。取值偏保守：填大了后端不压缩历史，会把超长请求直接打给服务端
// 触发 400；填小了只是压缩得更勤。Agent 单轮固定开销已接近 15K，所以不能低于 32K。
const DEFAULT_CONTEXT_LENGTH = 32768;

/**
 * 额外请求参数必须是 JSON 对象（留空视为不追加）。
 *
 * 只挡「明显写错」的情况；某个键名厂商是否接受，只能由调用时的报错来回答，
 * 前端不做白名单。
 */
function isValidExtraParams(raw: string | undefined): boolean {
  const text = (raw ?? "").trim();
  if (!text) return true;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

const modelSchema = z.object({
  name: z.string().min(1, "nameRequired"),
  taskType: z.enum(["llm", "embedding", "rerank"]),
  providerId: z.string().min(1, "providerRequired"),
  modelId: z.string().min(1, "modelIdRequired"),
  remark: z.string().optional(),
  temperature: z.number().min(0).max(2),
  topP: z.number().min(0).max(1),
  topK: z.number().int().min(0).max(128),
  minP: z.number().min(0).max(1),
  topA: z.number().min(0).max(1),
  frequencyPenalty: z.number().min(-2).max(2),
  presencePenalty: z.number().min(-2).max(2),
  repetitionPenalty: z.number().min(0).max(2),
  maxTokens: z.number().min(1).nullable().optional(),
  thinking: z.enum(["", "on", "off"]),
  extraParams: z.string().max(4000).refine(isValidExtraParams, "extraParamsInvalid"),
  contextLength: z.number().int().min(0).max(2000000),
  inputPrice: z.number().min(0),
  outputPrice: z.number().min(0),
  cacheReadPrice: z.number().min(0),
  cacheWritePrice: z.number().min(0),
  dimensions: z.number().int("dimensionsRange").min(1, "dimensionsRange").nullable().optional(),
});

type ModelFormData = z.infer<typeof modelSchema>;

interface ModelFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  model?: Model;
  models: Model[];
  onSubmit: (data: ModelCreateRequest | ModelUpdateRequest) => Promise<void>;
  isSubmitting: boolean;
  isAgentSettingsLocked: boolean;
}

export function ModelFormDialog({
  open,
  onOpenChange,
  model,
  models,
  onSubmit,
  isSubmitting,
  isAgentSettingsLocked,
}: ModelFormDialogProps) {
  const { t } = useTranslation();
  const isEditing = !!model;

  const [availableModels, setAvailableModels] = useState<AvailableModel[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string>("");
  const [modelOptionsSource, setModelOptionsSource] = useState<"catalog" | "remote" | null>(null);
  const [isDetectingDimensions, setIsDetectingDimensions] = useState(false);
  const [dimensionsError, setDimensionsError] = useState("");
  const dimensionsRequestId = useRef(0);

  const {
    control,
    handleSubmit,
    formState: { errors },
    getValues,
    setValue,
    reset,
  } = useForm<ModelFormData>({
    resolver: zodResolver(modelSchema),
    defaultValues: {
      name: "",
      taskType: "llm" as TaskType,
      providerId: "",
      modelId: "",
      remark: "",
      temperature: 1,
      topP: 1,
      topK: 0,
      minP: 0,
      topA: 0,
      frequencyPenalty: 0,
      presencePenalty: 0,
      repetitionPenalty: 1,
      maxTokens: null,
      thinking: "" as ThinkingMode,
      extraParams: "",
      contextLength: DEFAULT_CONTEXT_LENGTH,
      inputPrice: 0,
      outputPrice: 0,
      cacheReadPrice: 0,
      cacheWritePrice: 0,
      dimensions: null,
    },
  });

  // 当对话框打开或模型改变时，重置表单值
  useEffect(() => {
    dimensionsRequestId.current += 1;
    queueMicrotask(() => {
      setIsDetectingDimensions(false);
      setDimensionsError("");
    });
    if (open) {
      if (model) {
        // 编辑模式：回填所有值
        reset({
          name: model.name || "",
          taskType: (model.taskType as TaskType) || "llm",
          providerId: model.providerId || "",
          modelId: model.modelId || "",
          remark: model.remark || "",
          temperature: model.temperature ?? 1,
          topP: model.topP ?? 1,
          topK: model.topK ?? 0,
          minP: model.minP ?? 0,
          topA: model.topA ?? 0,
          frequencyPenalty: model.frequencyPenalty ?? 0,
          presencePenalty: model.presencePenalty ?? 0,
          repetitionPenalty: model.repetitionPenalty ?? 1,
          maxTokens: model.maxTokens ?? null,
          thinking: (model.thinking ?? "") as ThinkingMode,
          extraParams: model.extraParams ?? "",
          contextLength: model.contextLength ?? DEFAULT_CONTEXT_LENGTH,
          inputPrice: model.inputPrice ?? 0,
          outputPrice: model.outputPrice ?? 0,
          cacheReadPrice: model.cacheReadPrice ?? 0,
          cacheWritePrice: model.cacheWritePrice ?? 0,
          dimensions: model.dimensions ?? null,
        });
      } else {
        // 新建模式：重置为空
        reset({
          name: "",
          taskType: "llm" as TaskType,
          providerId: "",
          modelId: "",
          remark: "",
          temperature: 1,
          topP: 1,
          topK: 0,
          minP: 0,
          topA: 0,
          frequencyPenalty: 0,
          presencePenalty: 0,
          repetitionPenalty: 1,
          maxTokens: null,
          thinking: "" as ThinkingMode,
          extraParams: "",
          contextLength: DEFAULT_CONTEXT_LENGTH,
          inputPrice: 0,
          outputPrice: 0,
          cacheReadPrice: 0,
          cacheWritePrice: 0,
          dimensions: null,
        });
      }
    } else {
      reset();
      queueMicrotask(() => {
        setAvailableModels([]);
        setLoadingModels(false);
        setModelsError("");
        setModelOptionsSource(null);
      });
    }
  }, [open, model, reset]);

  const providerId = useWatch({ control, name: "providerId" });
  const taskType = useWatch({ control, name: "taskType" });
  const modelId = useWatch({ control, name: "modelId" });
  const name = useWatch({ control, name: "name" });
  const hasDuplicateName = models.some((entry) => entry.id !== model?.id && entry.name === name);
  // 获取提供商列表
  const { data: providers } = useQuery({
    queryKey: ["model-providers"],
    queryFn: fetchProviders,
    staleTime: 5 * 60 * 1000,
  });

  // 模型目录可能缺少实际支持的任务类型，因此只排除内置提供商。
  const filteredProviders = useMemo(() => {
    if (!providers) return [];
    return providers.filter(isSelectableModelProvider);
  }, [providers]);

  const selectedProvider = useMemo(
    () => providers?.find((p) => p.id === providerId),
    [providers, providerId],
  );
  const isModelSelectionDisabled = !providerId;

  const getProviderOptionLabel = useCallback((provider: ModelProvider) => {
    return provider.name || provider.url || resolveProviderDisplayName(provider);
  }, []);

  /**
   * 直接向连接拉取可用模型（GET /model-providers/{id}/models）。
   *
   * 内置目录（Models.dev 快照）不再作为模型来源——它列的是「该厂商理论上
   * 有哪些模型」，包含这个连接实际调不通的条目。目录只用于给拉取结果补
   * 上下文长度 / 价格这类元数据，失败也不影响列表本身。
   */
  const loadModelsForProvider = useCallback(
    async (provId: string, currentTaskType: TaskType) => {
      const provider = providers?.find((p) => p.id === provId);
      if (!provider) return;

      setLoadingModels(true);
      setAvailableModels([]);
      setModelsError("");
      setModelOptionsSource("remote");

      try {
        const result = await fetchProviderModels(provId, currentTaskType);
        if (!result.success) {
          setAvailableModels([]);
          setModelsError(result.message || t("models.fetchModelsFailed"));
          return;
        }

        const remote = result.models ?? [];
        const catalogProviderType = resolveProviderCatalogType(provider);
        let models = remote;

        if (catalogProviderType && remote.length > 0) {
          try {
            const catalog = await fetchModelProviderCatalogModels(catalogProviderType, currentTaskType);
            const catalogById = new Map(catalog.models.map((entry) => [entry.id, entry]));
            models = remote.map((model) => {
              const meta = catalogById.get(model.id);
              if (!meta) return model;
              return {
                ...model,
                contextWindow: model.contextWindow ?? meta.contextWindow ?? null,
                inputPricePerMillion:
                  model.inputPricePerMillion ?? meta.inputPricePerMillion ?? null,
                outputPricePerMillion:
                  model.outputPricePerMillion ?? meta.outputPricePerMillion ?? null,
                cacheReadPricePerMillion:
                  model.cacheReadPricePerMillion ?? meta.cacheReadPricePerMillion ?? null,
                cacheWritePricePerMillion:
                  model.cacheWritePricePerMillion ?? meta.cacheWritePricePerMillion ?? null,
                toolCall: model.toolCall ?? meta.toolCall ?? null,
                reasoning: model.reasoning ?? meta.reasoning ?? null,
              };
            });
          } catch {
            // 目录仅补元数据，失败时保留实时列表
          }
        }

        setAvailableModels(models);
      } catch (error) {
        console.error("Failed to load models:", error);
        setAvailableModels([]);
        setModelsError(error instanceof Error ? error.message : t("models.networkRequestFailed"));
      } finally {
        setLoadingModels(false);
      }
    },
    [providers, t],
  );

  const handleRefreshRemoteModels = useCallback(() => {
    if (!providerId) {
      return;
    }

    void loadModelsForProvider(providerId, taskType as TaskType);
  }, [loadModelsForProvider, providerId, taskType]);

  // 选定提供商后直接拉取该连接可用的模型。
  useEffect(() => {
    if (!open || !selectedProvider) {
      return;
    }

    queueMicrotask(() => {
      void loadModelsForProvider(selectedProvider.id, taskType as TaskType);
    });
  }, [loadModelsForProvider, open, selectedProvider, taskType]);

  // 仅在创建表单没有提供商时清空模型选择。
  // 编辑表单的 reset() 会在 watch 值同步前触发，不能据此清空已保存的模型 ID。
  useEffect(() => {
    if (!providerId && !isEditing) {
      queueMicrotask(() => {
        setValue("modelId", "");
        setAvailableModels([]);
        setModelsError("");
        setModelOptionsSource(null);
      });
    }
  }, [isEditing, providerId, setValue]);

  const invalidateDimensionsDetection = useCallback(() => {
    dimensionsRequestId.current += 1;
    setIsDetectingDimensions(false);
    setDimensionsError("");
  }, []);

  const handleDetectDimensions = useCallback(async () => {
    const currentProviderId = getValues("providerId");
    const currentModelId = getValues("modelId");
    if (!currentProviderId || !currentModelId.trim() || isAgentSettingsLocked) return;

    const requestId = ++dimensionsRequestId.current;
    setIsDetectingDimensions(true);
    setDimensionsError("");
    try {
      const dimensions = await detectEmbeddingDimensions(currentProviderId, currentModelId);
      if (requestId !== dimensionsRequestId.current) return;
      setValue("dimensions", dimensions, { shouldValidate: true });
    } catch (error) {
      if (requestId === dimensionsRequestId.current) {
        setDimensionsError(
          error instanceof Error ? error.message : t("models.detectDimensionsFailed"),
        );
      }
    } finally {
      if (requestId === dimensionsRequestId.current) setIsDetectingDimensions(false);
    }
  }, [getValues, isAgentSettingsLocked, setValue, t]);

  const handleProviderChange = useCallback(
    (nextProviderId: string) => {
      invalidateDimensionsDetection();
      setValue("dimensions", null);
      setValue("providerId", nextProviderId);
      setValue("modelId", "");
    },
    [invalidateDimensionsDetection, setValue],
  );

  const handleTaskTypeChange = useCallback(
    (nextTaskType: string) => {
      invalidateDimensionsDetection();
      setValue("taskType", nextTaskType as TaskType);
      setValue("modelId", "");
      if (nextTaskType !== "embedding") {
        setValue("dimensions", null);
      }
    },
    [invalidateDimensionsDetection, setValue],
  );

  // 处理模型ID选择
  const handleModelIdChange = useCallback(
    (modelId: string, modelName?: string) => {
      invalidateDimensionsDetection();
      setValue("dimensions", null);
      setValue("modelId", modelId);
      if (modelName && !getValues("name")) {
        setValue("name", modelName);
      }
      const catalogModel = availableModels.find((entry) => entry.id === modelId);
      if (
        catalogModel &&
        (catalogModel.source === "catalog" ||
          catalogModel.contextWindow !== null ||
          catalogModel.cost !== null) &&
        typeof catalogModel.contextWindow === "number" &&
        catalogModel.contextWindow >= 0 &&
        catalogModel.contextWindow <= 2000000
      ) {
        setValue("contextLength", catalogModel.contextWindow);
      }
      setValue("inputPrice", catalogModel?.inputPricePerMillion ?? getValues("inputPrice"));
      setValue("outputPrice", catalogModel?.outputPricePerMillion ?? getValues("outputPrice"));
      setValue(
        "cacheReadPrice",
        catalogModel?.cacheReadPricePerMillion ?? getValues("cacheReadPrice"),
      );
      setValue(
        "cacheWritePrice",
        catalogModel?.cacheWritePricePerMillion ?? getValues("cacheWritePrice"),
      );
    },
    [availableModels, getValues, invalidateDimensionsDetection, setValue],
  );

  // 提交表单
  const onFormSubmit = useCallback(
    async (data: ModelFormData) => {
      // LLM模型的高级参数必须有实际值（使用默认值替代null）
      const requestData = {
        name: data.name,
        task_type: data.taskType,
        provider_id: data.providerId,
        model_id: data.modelId,
        remark: data.remark || "",
        temperature: data.taskType === "llm" ? data.temperature : null,
        top_p: data.taskType === "llm" ? data.topP : null,
        top_k: data.taskType === "llm" ? data.topK : null,
        min_p: data.taskType === "llm" ? data.minP : null,
        top_a: data.taskType === "llm" ? data.topA : null,
        frequency_penalty: data.taskType === "llm" ? data.frequencyPenalty : null,
        presence_penalty: data.taskType === "llm" ? data.presencePenalty : null,
        repetition_penalty: data.taskType === "llm" ? data.repetitionPenalty : null,
        max_tokens: data.taskType === "llm" ? data.maxTokens : null,
        thinking: data.taskType === "llm" ? data.thinking : "",
        extra_params: data.taskType === "llm" ? data.extraParams : "",
        context_length: data.taskType === "llm" ? data.contextLength : 128000,
        input_price: data.taskType === "llm" ? data.inputPrice : 0,
        output_price: data.taskType === "llm" ? data.outputPrice : 0,
        cache_read_price: data.taskType === "llm" ? data.cacheReadPrice : 0,
        cache_write_price: data.taskType === "llm" ? data.cacheWritePrice : 0,
        dimensions: data.taskType === "embedding" ? data.dimensions : null,
      };

      try {
        await onSubmit(requestData);
        reset();
      } catch (error) {
        console.error("提交失败:", error);
        throw error;
      }
    },
    [onSubmit, reset],
  );

  const handleOpenChange = useCallback(
    (newOpen: boolean) => {
      if (!newOpen) {
        dimensionsRequestId.current += 1;
        reset();
      }
      onOpenChange(newOpen);
    },
    [onOpenChange, reset],
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={handleOpenChange}
    >
      <Dialog.Content
        maxWidth="600px"
        className="settings-background-panel"
        onOpenAutoFocus={(event) => {
          if (window.innerWidth < 768) event.preventDefault();
        }}
        style={{
          maxHeight: "90vh",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Dialog.Title>{isEditing ? t("models.editModel") : t("models.createModel")}</Dialog.Title>

        <Box
          style={{
            flex: 1,
            overflowY: "auto",
            overflowX: "hidden",
            paddingRight: "var(--space-2)",
            scrollbarWidth: "none", // Firefox
            msOverflowStyle: "none", // IE and Edge
          }}
          className="hide-scrollbar"
        >
          <form
            onSubmit={handleSubmit(onFormSubmit, (errors) => {
              console.error("表单验证错误:", errors);
            })}
          >
            <Flex
              direction="column"
              gap="4"
              mt="4"
            >
              {/* 模型名称 */}
              <Flex
                direction="column"
                gap="2"
              >
                <Text
                  size="2"
                  weight="medium"
                  color="gray"
                >
                  {t("models.name")}{" "}
                  <Text
                    color="red"
                    style={{ display: "inline" }}
                  >
                    *
                  </Text>
                </Text>
                <Controller
                  name="name"
                  control={control}
                  render={({ field }) => (
                    <TextField.Root
                      {...field}
                      placeholder={t("models.namePlaceholder")}
                      disabled={isAgentSettingsLocked}
                      color={hasDuplicateName ? "red" : undefined}
                    />
                  )}
                />
                {hasDuplicateName && (
                  <Text
                    size="1"
                    color="red"
                  >
                    {t("models.nameDuplicate")}
                  </Text>
                )}
                {errors.name && (
                  <Text
                    size="1"
                    color="red"
                  >
                    {t(`models.${errors.name.message}`)}
                  </Text>
                )}
              </Flex>

              {/* 任务类型 */}
              <Flex
                direction="column"
                gap="2"
              >
                <Text
                  size="2"
                  weight="medium"
                  color="gray"
                >
                  {t("models.taskType")}{" "}
                  <Text
                    color="red"
                    style={{ display: "inline" }}
                  >
                    *
                  </Text>
                </Text>
                <Controller
                  name="taskType"
                  control={control}
                  render={({ field }) => (
                    <LabeledSelect
                      value={field.value}
                      options={[
                        { value: "llm", label: t("models.taskTypeLLM") },
                        { value: "embedding", label: t("models.taskTypeEmbedding") },
                        { value: "rerank", label: t("models.taskTypeRerank") },
                      ]}
                      onChange={handleTaskTypeChange}
                      triggerStyle={{ width: "100%" }}
                      placeholder={t("models.taskTypePlaceholder")}
                      disabled={isAgentSettingsLocked}
                    />
                  )}
                />
                {errors.taskType && (
                  <Text
                    size="1"
                    color="red"
                  >
                    {t(`models.${errors.taskType.message}`)}
                  </Text>
                )}
              </Flex>

              {/* 提供商 */}
              <Flex
                direction="column"
                gap="2"
              >
                <Text
                  size="2"
                  weight="medium"
                  color="gray"
                >
                  {t("models.provider")}{" "}
                  <Text
                    color="red"
                    style={{ display: "inline" }}
                  >
                    *
                  </Text>
                </Text>
                <Controller
                  name="providerId"
                  control={control}
                  render={({ field }) => (
                    <LabeledSelect
                      value={field.value}
                      options={filteredProviders.map((p) => ({
                        value: p.id,
                        label: getProviderOptionLabel(p),
                      }))}
                      onChange={handleProviderChange}
                      triggerStyle={{ width: "100%" }}
                      placeholder={t("models.providerPlaceholder")}
                      disabled={isAgentSettingsLocked}
                    />
                  )}
                />
                {errors.providerId && (
                  <Text
                    size="1"
                    color="red"
                  >
                    {t(`models.${errors.providerId.message}`)}
                  </Text>
                )}
                {!providers || providers.length === 0 ? (
                  <Text
                    size="1"
                    color="gray"
                  >
                    {t("models.noProviders")}
                  </Text>
                ) : null}
              </Flex>

              {/* 模型 - 使用高级选择器 */}
              <Flex
                direction="column"
                gap="2"
                style={{
                  opacity: isModelSelectionDisabled ? 0.5 : 1,
                }}
              >
                <Text
                  size="2"
                  weight="medium"
                  color="gray"
                >
                  {t("models.modelId")}{" "}
                  <Text
                    color="red"
                    style={{ display: "inline" }}
                  >
                    *
                  </Text>
                </Text>
                <Controller
                  name="modelId"
                  control={control}
                  render={({ field }) => (
                    <ModelIdSelect
                      value={field.value}
                      onChange={handleModelIdChange}
                      models={availableModels}
                      isLoading={loadingModels}
                      placeholder={t("models.modelIdPlaceholder")}
                      disabled={isAgentSettingsLocked || isModelSelectionDisabled}
                      taskType={taskType as TaskType}
                      error={modelsError}
                      showRefreshButton
                      onRefresh={handleRefreshRemoteModels}
                      isRefreshing={loadingModels && modelOptionsSource === "remote"}
                      refreshDisabled={!providerId || loadingModels}
                      triggerClassName="select-trigger--background"
                      contentClassName="settings-background-panel"
                    />
                  )}
                />
                {errors.modelId && (
                  <Text
                    size="1"
                    color="red"
                  >
                    {t(`models.${errors.modelId.message}`)}
                  </Text>
                )}
                {selectedProvider &&
                  isCustomProviderType(selectedProvider.providerType) &&
                  !resolveProviderCatalogType(selectedProvider) &&
                  !loadingModels && (
                    <Text
                      size="1"
                      color="gray"
                    >
                      {t("models.noCatalogMatchHint")}
                    </Text>
                  )}
              </Flex>

              {taskType === "embedding" && (
                <Flex
                  direction="column"
                  gap="2"
                >
                  <Text
                    size="2"
                    weight="medium"
                    color="gray"
                  >
                    {t("models.dimensions")}
                  </Text>
                  <Flex
                    gap="2"
                    align="center"
                  >
                    <Controller
                      name="dimensions"
                      control={control}
                      render={({ field }) => (
                        <TextField.Root
                          type="number"
                          min={1}
                          value={field.value?.toString() || ""}
                          onChange={(e) => {
                            dimensionsRequestId.current += 1;
                            setIsDetectingDimensions(false);
                            setDimensionsError("");
                            const val = e.target.value;
                            field.onChange(val === "" ? null : Number(val));
                          }}
                          placeholder={t("models.dimensionsPlaceholder")}
                          disabled={isAgentSettingsLocked || isDetectingDimensions}
                          style={{ flex: 1, minWidth: 0 }}
                        />
                      )}
                    />
                    <Button
                      type="button"
                      variant="soft"
                      disabled={
                        isAgentSettingsLocked ||
                        isSubmitting ||
                        isDetectingDimensions ||
                        !providerId ||
                        !modelId.trim()
                      }
                      onClick={() => void handleDetectDimensions()}
                      style={{ flexShrink: 0 }}
                    >
                      {isDetectingDimensions ? <Spinner size={18} /> : null}
                      {t("models.detectDimensions")}
                    </Button>
                  </Flex>
                  {dimensionsError && (
                    <Text
                      size="1"
                      color="red"
                      role="alert"
                    >
                      {dimensionsError}
                    </Text>
                  )}
                  {errors.dimensions && (
                    <Text
                      size="1"
                      color="red"
                    >
                      {t(`models.${errors.dimensions.message}`)}
                    </Text>
                  )}
                  <Text
                    size="1"
                    color="gray"
                  >
                    {t("models.dimensionsDesc")}
                  </Text>
                </Flex>
              )}

              {/* 备注 */}
              <Flex
                direction="column"
                gap="2"
              >
                <Text
                  size="2"
                  weight="medium"
                  color="gray"
                >
                  {t("models.remark")}
                </Text>
                <Controller
                  name="remark"
                  control={control}
                  render={({ field }) => (
                    <TextArea
                      {...field}
                      placeholder={t("models.remarkPlaceholder")}
                      rows={2}
                      disabled={isAgentSettingsLocked}
                    />
                  )}
                />
              </Flex>

              <Separator size="4" />

              {/* 高级参数 - 仅 LLM 模式 */}
              {taskType === "llm" && (
                <>
                  <ProviderTuningSection
                    control={control}
                    disabled={isAgentSettingsLocked}
                    extraParamsError={
                      errors.extraParams
                        ? t(`models.${errors.extraParams.message}`)
                        : undefined
                    }
                  />
                  <Separator size="4" />
                  <ModelMetadataSection
                    control={control}
                    modelId={model?.id}
                    disabled={isAgentSettingsLocked}
                  />
                  <AdvancedParamsSection
                    control={control}
                    modelId={model?.id}
                  />
                </>
              )}

              {/* 操作按钮 */}
              <Flex
                gap="3"
                mt="2"
                justify="end"
                style={{ flexShrink: 0 }}
              >
                <Dialog.Close>
                  <Button
                    type="button"
                    variant="soft"
                    color="gray"
                    disabled={isSubmitting}
                  >
                    {t("common.cancel")}
                  </Button>
                </Dialog.Close>
                <Button
                  type="submit"
                  disabled={
                    isAgentSettingsLocked ||
                    isSubmitting ||
                    isDetectingDimensions ||
                    hasDuplicateName
                  }
                >
                  {isSubmitting ? <Spinner size={18} /> : null}
                  {isEditing ? t("common.save") : t("common.create")}
                </Button>
              </Flex>
            </Flex>
          </form>
        </Box>
      </Dialog.Content>
    </Dialog.Root>
  );
}
