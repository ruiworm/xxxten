import { zodResolver } from "@hookform/resolvers/zod";
import {
  Badge,
  Box,
  Button,
  Checkbox,
  Dialog,
  Flex,
  ScrollArea,
  Text,
  TextField,
} from "@radix-ui/themes";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Component, Plus, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useFieldArray, useForm, Controller, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { ProviderIdSelect, Spinner } from "@/components";
import { showErrorToast, toast } from "@/components/toast";
import type {
  AvailableModel,
  ModelProvider,
  ModelProviderCatalogProvider,
} from "@/lib/model.types";

import { createModel, fetchModelProviderCatalogModels, validateProvider } from "../lib/model-api";
import { buildModelPayload, mergeCatalogMeta, preselectModels } from "../lib/model-import";
import { ProviderIcon } from "../lib/provider-icons";
import { getProviderUrl, isCustomProviderType, OPENAI_ICON_PATH } from "../lib/provider-utils";

import "./connection-form-dialog.css";

/**
 * 新建连接时只展示国内主流服务商，统一中文名，并按实际使用频率排序。
 *
 * 内置目录有 137 个提供商，绝大多数是国外厂商与中小聚合站，对中文创作场景是噪音。
 * 名单外的统一走「第三方自定义」里的 OpenAI / Anthropic / Gemini 兼容选项，
 * 国内中转服务基本都兼容 OpenAI 协议。
 * 编辑已有连接时若类型不在名单内，会临时补进列表，避免下拉显示为空。
 */
const DOMESTIC_PROVIDERS: Array<{ type: string; name: string }> = [
  { type: "deepseek", name: "深度求索 DeepSeek" },
  { type: "alibaba-cn", name: "阿里云百炼（通义千问）" },
  { type: "zhipuai", name: "智谱 AI" },
  { type: "moonshotai-cn", name: "月之暗面 Kimi" },
  { type: "minimax-cn", name: "MiniMax 稀宇" },
  { type: "siliconflow-cn", name: "硅基流动" },
  { type: "stepfun", name: "阶跃星辰" },
  { type: "tencent-tokenhub", name: "腾讯混元" },
  { type: "modelscope", name: "魔搭 ModelScope" },
];

/** 打开模型列表时默认勾几个：与「导入模型」弹窗保持一致。 */
const PRESELECT_LIMIT = 3;

function requiresProviderUrl(
  providerType: string,
  catalogProviders?: ModelProviderCatalogProvider[],
): boolean {
  return Boolean(providerType) && !getProviderUrl(providerType, catalogProviders);
}

const connectionSchema = z.object({
  name: z.string().optional(),
  url: z.string().optional(),
  apiKey: z.string().optional(),
  providerType: z.string().min(1, "providerTypeRequired"),
  customHeaders: z.array(
    z.object({
      key: z.string(),
      value: z.string(),
    }),
  ),
});

type ConnectionFormData = z.infer<typeof connectionSchema>;

const MASKED_CUSTOM_HEADER_VALUE = "••••••••";

function serializeCustomHeaders(headers: ConnectionFormData["customHeaders"]) {
  return headers
    .filter((header) => header.key.trim())
    .map((header) => ({
      key: header.key,
      value: header.value === MASKED_CUSTOM_HEADER_VALUE ? "" : header.value,
    }));
}

interface ConnectionFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connection?: ModelProvider;
  catalogProviders?: ModelProviderCatalogProvider[];
  isCatalogLoading?: boolean;
  /** 新建时返回创建出来的连接，向导拿它去挂模型；编辑时返回 null。 */
  onSubmit: (data: FormData) => Promise<ModelProvider | null>;
  isSubmitting: boolean;
  isAgentSettingsLocked: boolean;
  oauthContent: ReactNode;
  isOAuthAuthenticating: boolean;
  defaultProviderType?: string;
}

/**
 * 新建连接的弹窗，做成两步向导。
 *
 * 以前是「建连接」和「加模型」两件事分在两个页面：这里建完连接弹窗就关，
 * 用户还得去「模型」页找到这条连接点「导入模型」。但 `POST /model-providers/validate`
 * 本来就返回该服务商的模型清单，测试成功那一刻列表已经在手里了，没有理由
 * 让用户再走一趟。现在：填地址与密钥 → 测试并取回模型 → 勾选 → 一次提交
 * （先建连接，再按勾选批量建模型）。服务商不返回模型列表时，退回「只保存连接」。
 */
export function ConnectionFormDialog({
  open,
  onOpenChange,
  connection,
  catalogProviders,
  isCatalogLoading = false,
  onSubmit,
  isSubmitting,
  isAgentSettingsLocked,
  oauthContent,
  isOAuthAuthenticating,
  defaultProviderType = "",
}: ConnectionFormDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const isEditing = !!connection;

  const [validationStatus, setValidationStatus] = useState<
    "idle" | "validating" | "success" | "error"
  >("idle");

  /** 向导第二步：从测试结果里挑模型。编辑模式永远停在第一步。 */
  const [step, setStep] = useState<"form" | "models">("form");
  const [availableModels, setAvailableModels] = useState<AvailableModel[]>([]);
  const [selectedModelIds, setSelectedModelIds] = useState<Set<string>>(new Set());
  const [modelKeyword, setModelKeyword] = useState("");
  /** 建连接 + 批量建模型这一整段，比单次请求长，单独标记。 */
  const [isFinishing, setIsFinishing] = useState(false);

  const initialFormValues = useMemo<ConnectionFormData>(
    () =>
      connection
        ? {
            name: connection.name || "",
            url: connection.url || "",
            apiKey: "",
            providerType: connection.providerType || "",
            customHeaders: (connection.customHeaderNames || []).map((key) => ({
              key,
              value: MASKED_CUSTOM_HEADER_VALUE,
            })),
          }
        : {
            name: "",
            url: "",
            apiKey: "",
            providerType: defaultProviderType,
            customHeaders: [],
          },
    [connection, defaultProviderType],
  );

  const {
    control,
    handleSubmit,
    formState: { errors },
    getValues,
    reset,
    setValue,
  } = useForm<ConnectionFormData>({
    resolver: zodResolver(connectionSchema),
    values: initialFormValues,
  });

  const {
    fields: customHeaderFields,
    append,
    remove,
  } = useFieldArray({
    control,
    name: "customHeaders",
  });

  const providerType = useWatch({ control, name: "providerType" });
  const isOAuthProvider = providerType === "openai-codex";

  /** 只保留国内服务商并换成中文名，顺序按白名单里的常用度；编辑老连接时补回当前类型 */
  const visibleProviders = useMemo<ModelProviderCatalogProvider[]>(() => {
    const all = catalogProviders ?? [];
    const byType = new Map(all.map((provider) => [provider.providerType, provider]));
    const domestic = DOMESTIC_PROVIDERS.flatMap(({ type, name }) => {
      const provider = byType.get(type);
      return provider ? [{ ...provider, displayName: name }] : [];
    });
    const current = all.find((provider) => provider.providerType === providerType);
    if (current && !domestic.some((provider) => provider.providerType === current.providerType)) {
      return [...domestic, current];
    }
    return domestic;
  }, [catalogProviders, providerType]);

  const url = useWatch({ control, name: "url" });
  const apiKey = useWatch({ control, name: "apiKey" });
  const selectedCatalogProvider = useMemo(
    () => catalogProviders?.find((provider) => provider.providerType === providerType),
    [catalogProviders, providerType],
  );
  const providerIconPath =
    selectedCatalogProvider?.iconPath ||
    connection?.iconPath ||
    (isOAuthProvider
      ? (catalogProviders?.find((provider) => provider.providerType === "openai")?.iconPath ??
        OPENAI_ICON_PATH)
      : null);

  // 切换到需要用户提供地址的提供商时，只清空一次 URL。
  useEffect(() => {
    if (!providerType) return;

    if (requiresProviderUrl(providerType, catalogProviders)) {
      if (!isEditing || connection?.providerType !== providerType) {
        setValue("url", "");
      }
    }
  }, [providerType, catalogProviders, setValue, isEditing, connection]);

  // 当提供商类型改变时，自动设置固定 URL
  useEffect(() => {
    if (!providerType || requiresProviderUrl(providerType, catalogProviders)) {
      return;
    }

    // 其他提供商类型，使用固定 URL
    const fixedUrl = getProviderUrl(providerType, catalogProviders);
    if (fixedUrl) {
      // 在新建模式下，自动设置固定 URL
      // 在编辑模式下，如果当前 URL 为空或者是固定 URL，则更新为新的固定 URL
      if (!isEditing) {
        setValue("url", fixedUrl);
      } else {
        // 编辑模式下，检查当前 URL 是否为空或等于旧的固定 URL
        const currentUrl = url;
        const oldFixedUrl = connection?.providerType
          ? getProviderUrl(connection.providerType, catalogProviders)
          : null;

        // 如果当前 URL 为空，或者是旧的固定 URL，则更新为新的固定 URL
        if (!currentUrl || currentUrl.trim() === "" || currentUrl === oldFixedUrl) {
          setValue("url", fixedUrl);
        }
      }
    }
  }, [providerType, setValue, isEditing, url, connection, catalogProviders]);

  // 地址、密钥、服务商任一改动，之前拉到的模型清单就不再可信，退回第一步重测
  const resetFetchedModels = useCallback(() => {
    setAvailableModels([]);
    setSelectedModelIds(new Set());
    setModelKeyword("");
    setStep("form");
  }, []);

  /** 表单值 → 提交用的 FormData，URL 缺省时回退到服务商固定地址。 */
  const buildFormData = useCallback(
    (data: ConnectionFormData): FormData | null => {
      let finalUrl = data.url;
      if (!finalUrl || finalUrl.trim() === "") {
        const fixedUrl = getProviderUrl(data.providerType, catalogProviders);
        if (fixedUrl) {
          finalUrl = fixedUrl;
        }
      }
      if (!finalUrl) return null;

      const formData = new FormData();
      formData.append("name", data.name || "");
      formData.append("url", finalUrl);
      formData.append("provider_type", data.providerType);
      if (data.apiKey) {
        formData.append("api_key", data.apiKey);
      }
      if (isCustomProviderType(data.providerType)) {
        formData.append(
          "custom_headers",
          JSON.stringify(serializeCustomHeaders(data.customHeaders)),
        );
      }
      return formData;
    },
    [catalogProviders],
  );

  /** 实时列表为主、内置目录补上下文与价格。目录取不到就只用实时列表。 */
  const loadModels = useCallback(
    async (type: string, remote: AvailableModel[]): Promise<AvailableModel[]> => {
      if (!remote.length || !type) return remote;
      try {
        const catalog = (await fetchModelProviderCatalogModels(type, "llm")).models ?? [];
        return mergeCatalogMeta(remote, catalog);
      } catch {
        // 自定义类型（openai-compatible）没有目录条目，属正常情况
        return remote;
      }
    },
    [],
  );

  // 验证连接：后端会访问 URL/models，顺带把模型清单带回来
  const handleValidate = useCallback(async () => {
    const formData = getValues();

    if (!formData.providerType) {
      return;
    }

    // 确定要使用的 URL
    let validateUrl = formData.url;
    if (!validateUrl || validateUrl.trim() === "") {
      const fixedUrl = getProviderUrl(formData.providerType, catalogProviders);
      if (fixedUrl) {
        validateUrl = fixedUrl;
      } else {
        // OpenAI 兼容模式必须提供 URL
        setValidationStatus("error");
        showErrorToast(t("connections.validateFailed"), t("connections.urlRequired"));
        return;
      }
    }

    // 如果没有apiKey且是新建模式，显示错误
    if (!isEditing && !formData.apiKey) {
      setValidationStatus("error");
      showErrorToast(t("connections.validateFailed"), t("connections.apiKeyRequired"));
      return;
    }

    setValidationStatus("validating");

    try {
      // 通过后端验证连接（后端会访问 URL/models 接口）
      const result = await validateProvider({
        provider_type: formData.providerType,
        url: validateUrl,
        api_key: formData.apiKey || "", // 编辑时可以为空
        custom_headers: isCustomProviderType(formData.providerType)
          ? serializeCustomHeaders(formData.customHeaders)
          : [],
      });

      if (!result.success) {
        setValidationStatus("error");
        setAvailableModels([]);
        showErrorToast(t("connections.validateFailed"), result.message);
        return;
      }

      setValidationStatus("success");
      const models = await loadModels(formData.providerType, result.models ?? []);
      setAvailableModels(models);

      // 新建且能列出模型：直接进第二步勾选，省掉去「模型」页再导入一趟
      if (!isEditing && models.length > 0) {
        setSelectedModelIds(new Set(preselectModels(models, new Set(), PRESELECT_LIMIT)));
        setStep("models");
      }
    } catch (error) {
      setValidationStatus("error");
      showErrorToast(t("connections.validateFailed"), error);
    }
  }, [catalogProviders, getValues, isEditing, loadModels, t]);

  /** 建连接 → 按勾选批量建模型 → 关窗。单个模型失败只跳过，不回滚连接。 */
  const finishCreate = useCallback(
    async (formData: FormData, modelIds: Set<string>) => {
      if (isFinishing) return;
      setIsFinishing(true);
      try {
        const provider = await onSubmit(formData);
        if (!provider) return;

        let created = 0;
        let failed = 0;
        if (modelIds.size > 0) {
          const byId = new Map(availableModels.map((model) => [model.id, model]));
          for (const modelId of modelIds) {
            const model = byId.get(modelId);
            if (!model) {
              failed += 1;
              continue;
            }
            try {
              await createModel(buildModelPayload(model, provider.id));
              created += 1;
            } catch {
              failed += 1;
            }
          }
        }

        if (created > 0) {
          // 新建的模型要让「模型」页与各处模型下拉立刻看到
          void queryClient.invalidateQueries({ queryKey: ["models"] });
          toast.success(t("connections.modelsAdded", { count: created }));
        }
        if (failed > 0) {
          toast.info(t("connections.modelsAddSkipped", { count: failed }));
        }
        reset();
        setValidationStatus("idle");
        resetFetchedModels();
        onOpenChange(false);
      } catch {
        // 建连接失败已由上层弹提示，停在这一步让用户改
      } finally {
        setIsFinishing(false);
      }
    },
    [
      availableModels,
      isFinishing,
      onOpenChange,
      onSubmit,
      queryClient,
      reset,
      resetFetchedModels,
      t,
    ],
  );

  // 提交表单：编辑走保存；新建的兜底路径等同于「只保存连接」
  const onFormSubmit = useCallback(
    async (data: ConnectionFormData) => {
      if (data.providerType === "openai-codex") return;
      if (!isEditing && !data.apiKey?.trim()) {
        return;
      }

      const formData = buildFormData(data);
      if (!formData) {
        setValidationStatus("error");
        return;
      }

      if (isEditing) {
        try {
          await onSubmit(formData);
          reset();
          setValidationStatus("idle");
          onOpenChange(false);
        } catch {
          // 上层已提示
        }
        return;
      }

      await finishCreate(formData, new Set());
    },
    [buildFormData, finishCreate, isEditing, onOpenChange, onSubmit, reset],
  );

  const handleSaveWithoutModels = useCallback(() => {
    const formData = buildFormData(getValues());
    if (!formData) {
      setValidationStatus("error");
      return;
    }
    void finishCreate(formData, new Set());
  }, [buildFormData, finishCreate, getValues]);

  const handleFinishWithModels = useCallback(() => {
    const formData = buildFormData(getValues());
    if (!formData) {
      setValidationStatus("error");
      return;
    }
    void finishCreate(formData, selectedModelIds);
  }, [buildFormData, finishCreate, getValues, selectedModelIds]);

  const handleOpenChange = useCallback(
    (newOpen: boolean) => {
      if (!newOpen) {
        setValidationStatus("idle");
        resetFetchedModels();
      }
      onOpenChange(newOpen);
    },
    [onOpenChange, resetFetchedModels],
  );

  const canValidate = useMemo(() => {
    if (!providerType || isOAuthProvider) return false;
    if (requiresProviderUrl(providerType, catalogProviders) && (!url || !url.trim())) return false;
    if (!isEditing && !apiKey) return false;
    return true;
  }, [providerType, isOAuthProvider, catalogProviders, url, isEditing, apiKey]);

  const visibleModels = useMemo(() => {
    const keyword = modelKeyword.trim().toLowerCase();
    if (!keyword) return availableModels;
    return availableModels.filter(
      (model) =>
        model.id.toLowerCase().includes(keyword) || model.name.toLowerCase().includes(keyword),
    );
  }, [availableModels, modelKeyword]);

  const toggleModel = useCallback((modelId: string) => {
    setSelectedModelIds((current) => {
      const next = new Set(current);
      if (next.has(modelId)) next.delete(modelId);
      else next.add(modelId);
      return next;
    });
  }, []);

  const selectAllVisible = useCallback(
    (checked: boolean) => {
      setSelectedModelIds((current) => {
        const next = new Set(current);
        for (const model of visibleModels) {
          if (checked) next.add(model.id);
          else next.delete(model.id);
        }
        return next;
      });
    },
    [visibleModels],
  );

  const pending = isSubmitting || isFinishing;
  const showModelStep = !isEditing && step === "models";
  const canSaveOnly = validationStatus === "success" && availableModels.length === 0;

  const title = showModelStep ? (
    <>{t("connections.selectModelsTitle")}</>
  ) : (
    <Flex
      align="center"
      gap="2"
    >
      {providerIconPath ? (
        <ProviderIcon
          iconPath={providerIconPath}
          size={20}
        />
      ) : null}
      {isEditing ? t("connections.editConnection") : t("connections.createConnection")}
    </Flex>
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={handleOpenChange}
    >
      <Dialog.Content
        maxWidth="1180px"
        className="settings-background-panel"
        style={{ maxHeight: "88vh", overflowY: "auto" }}
        onInteractOutside={(event) => {
          if (event.target instanceof Element && event.target.closest("[data-sonner-toaster]")) {
            event.preventDefault();
          }
        }}
        onOpenAutoFocus={(event) => {
          if (window.innerWidth < 768) event.preventDefault();
        }}
      >
        <Dialog.Title>{title}</Dialog.Title>

        {showModelStep ? (
          <Flex
            direction="column"
            gap="3"
            mt="3"
          >
            <Flex
              align="center"
              justify="between"
              gap="3"
              wrap="wrap"
            >
              <Text
                size="1"
                color="gray"
              >
                {t("connections.modelsFetched", { count: availableModels.length })}
              </Text>
              <Flex
                align="center"
                gap="2"
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="1"
                  onClick={() => selectAllVisible(true)}
                >
                  {t("connections.selectAll")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="1"
                  onClick={() => selectAllVisible(false)}
                >
                  {t("connections.selectNone")}
                </Button>
              </Flex>
            </Flex>

            <TextField.Root
              size="2"
              placeholder={t("connections.searchModels")}
              value={modelKeyword}
              onChange={(event) => setModelKeyword(event.target.value)}
            >
              <TextField.Slot>
                <Search size={14} />
              </TextField.Slot>
            </TextField.Root>

            <ScrollArea
              className="connection-models-scroll"
              type="auto"
            >
              {visibleModels.length === 0 ? (
                <Text
                  size="2"
                  color="gray"
                >
                  {t("models.importEmpty")}
                </Text>
              ) : (
                <Flex
                  direction="column"
                  gap="1"
                  pr="2"
                >
                  {visibleModels.map((model) => {
                    const checked = selectedModelIds.has(model.id);
                    return (
                      <Flex
                        key={model.id}
                        align="center"
                        gap="3"
                        px="2"
                        py="2"
                        className="connection-model-row"
                        data-checked={checked ? "true" : "false"}
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleModel(model.id)}
                          disabled={pending}
                        />
                        <Box className="connection-model-main">
                          <Text
                            size="2"
                            className="connection-model-name"
                          >
                            {model.name || model.id}
                          </Text>
                          <Text
                            size="1"
                            color="gray"
                            className="connection-model-id"
                          >
                            {model.id}
                          </Text>
                        </Box>
                        {model.toolCall ? (
                          <Badge
                            size="1"
                            variant="soft"
                            color="grass"
                          >
                            Tools
                          </Badge>
                        ) : null}
                        {model.contextWindow ? (
                          <Badge
                            size="1"
                            variant="soft"
                            color="gray"
                          >
                            {Math.round(model.contextWindow / 1000)}K
                          </Badge>
                        ) : null}
                      </Flex>
                    );
                  })}
                </Flex>
              )}
            </ScrollArea>

            <Flex
              align="center"
              justify="between"
              gap="3"
              wrap="wrap"
            >
              <Text
                size="1"
                color="gray"
              >
                {t("connections.modelsSelected", { count: selectedModelIds.size })}
              </Text>
              <Flex
                align="center"
                gap="3"
              >
                <Button
                  type="button"
                  variant="soft"
                  color="gray"
                  onClick={() => setStep("form")}
                  disabled={pending}
                >
                  {t("connections.backToForm")}
                </Button>
                <Dialog.Close>
                  <Button
                    type="button"
                    variant="soft"
                    color="gray"
                    disabled={pending}
                  >
                    {t("common.cancel")}
                  </Button>
                </Dialog.Close>
                <Button
                  type="button"
                  onClick={handleFinishWithModels}
                  disabled={pending || isAgentSettingsLocked}
                >
                  {pending ? <Spinner size={18} /> : null}
                  {pending
                    ? t("connections.addingModels")
                    : t("connections.finishCreate", { count: selectedModelIds.size })}
                </Button>
              </Flex>
            </Flex>
          </Flex>
        ) : (
          <form onSubmit={handleSubmit(onFormSubmit)}>
            <Flex
              direction="column"
              gap="4"
              mt="4"
            >
              {/* 第一行：目录图标和基本信息 */}
              <Flex
                gap="3"
                align="center"
              >
                <Box
                  style={{
                    display: "none",
                  }}
                >
                  {providerIconPath ? (
                    <ProviderIcon
                      iconPath={providerIconPath}
                      size={32}
                    />
                  ) : isCustomProviderType(providerType) || isOAuthProvider ? (
                    <Component
                      size={32}
                      aria-hidden="true"
                    />
                  ) : null}
                </Box>

                {/* 右侧：备注名称和提供商类型 */}
                <Flex
                  direction="column"
                  gap="3"
                  style={{ flex: 1 }}
                >
                  {/* 备注名称 */}
                  {!isOAuthProvider && (
                    <Flex
                      direction="column"
                      gap="2"
                    >
                      <Text
                        size="2"
                        weight="medium"
                        color="gray"
                      >
                        {t("connections.name")}
                      </Text>
                      <Controller
                        name="name"
                        control={control}
                        render={({ field }) => (
                          <TextField.Root
                            {...field}
                            placeholder={t("connections.namePlaceholder")}
                            disabled={isAgentSettingsLocked}
                          />
                        )}
                      />
                    </Flex>
                  )}

                  {/* 提供商类型 */}
                  <Flex
                    direction="column"
                    gap="2"
                  >
                    <Text
                      size="2"
                      weight="medium"
                      color="gray"
                    >
                      {t("connections.providerType")}{" "}
                      <Text
                        color="red"
                        style={{ display: "inline" }}
                      >
                        *
                      </Text>
                    </Text>
                    <Controller
                      name="providerType"
                      control={control}
                      render={({ field }) => (
                        <ProviderIdSelect
                          value={field.value}
                          onChange={(value) => {
                            field.onChange(value);
                            resetFetchedModels();
                          }}
                          providers={visibleProviders}
                          includeCodex={false}
                          sortOptions={false}
                          placeholder={t("connections.providerTypePlaceholder")}
                          disabled={isAgentSettingsLocked || isEditing || isOAuthAuthenticating}
                        />
                      )}
                    />
                    {errors.providerType && (
                      <Text
                        size="1"
                        color="red"
                      >
                        {t(`connections.${errors.providerType.message}`)}
                      </Text>
                    )}
                    {!isEditing && isCatalogLoading && (
                      <Text
                        size="1"
                        color="gray"
                      >
                        {t("connections.catalogLoading")}
                      </Text>
                    )}
                  </Flex>
                </Flex>
              </Flex>

              {isOAuthProvider && oauthContent}

              {requiresProviderUrl(providerType, catalogProviders) && (
                <Flex
                  direction="column"
                  gap="2"
                >
                  <Text
                    size="2"
                    weight="medium"
                    color="gray"
                  >
                    {t("connections.url")}{" "}
                    <Text
                      color="red"
                      style={{ display: "inline" }}
                    >
                      *
                    </Text>
                  </Text>
                  <Controller
                    name="url"
                    control={control}
                    render={({ field }) => (
                      <TextField.Root
                        {...field}
                        onChange={(event) => {
                          field.onChange(event);
                          resetFetchedModels();
                        }}
                        placeholder={t("connections.urlPlaceholder")}
                        disabled={isAgentSettingsLocked}
                      />
                    )}
                  />
                  {errors.url && (
                    <Text
                      size="1"
                      color="red"
                    >
                      {t(`connections.${errors.url.message}`)}
                    </Text>
                  )}
                </Flex>
              )}

              {/* API Key */}
              {!isOAuthProvider && (
                <Flex
                  direction="column"
                  gap="2"
                >
                  <Text
                    size="2"
                    weight="medium"
                    color="gray"
                  >
                    {t("connections.apiKey")}
                    {!isEditing && (
                      <Text
                        color="red"
                        style={{ display: "inline" }}
                      >
                        {" "}
                        *
                      </Text>
                    )}
                  </Text>
                  {isEditing ? (
                    <Box>
                      <TextField.Root
                        value={apiKey || ""}
                        onChange={(e) => {
                          const form = getValues();
                          reset({
                            ...form,
                            apiKey: e.target.value,
                          });
                        }}
                        type="password"
                        placeholder={
                          apiKey ? t("connections.apiKeyPlaceholderEdit") : "••••••••••••••••"
                        }
                        disabled={isAgentSettingsLocked}
                      />
                      <Text
                        size="1"
                        color="gray"
                        mt="1"
                      >
                        {t("connections.apiKeyEditHint")}
                      </Text>
                    </Box>
                  ) : (
                    <Controller
                      name="apiKey"
                      control={control}
                      render={({ field }) => (
                        <TextField.Root
                          {...field}
                          onChange={(event) => {
                            field.onChange(event);
                            resetFetchedModels();
                          }}
                          type="password"
                          placeholder={t("connections.apiKeyPlaceholder")}
                          disabled={isAgentSettingsLocked}
                        />
                      )}
                    />
                  )}
                  {errors.apiKey && (
                    <Text
                      size="1"
                      color="red"
                    >
                      {t(`connections.${errors.apiKey.message}`)}
                    </Text>
                  )}
                </Flex>
              )}

              {isCustomProviderType(providerType) && (
                <Flex
                  direction="column"
                  gap="2"
                >
                  <Flex
                    align="center"
                    justify="between"
                  >
                    <Text
                      size="2"
                      weight="medium"
                      color="gray"
                    >
                      {t("connections.customHeaders")}
                    </Text>
                    <Button
                      type="button"
                      variant="ghost"
                      size="2"
                      className="connection-form-dialog__header-action"
                      aria-label={t("connections.addCustomHeader")}
                      onClick={() => append({ key: "", value: "" })}
                      disabled={isAgentSettingsLocked}
                    >
                      <Plus size={16} />
                    </Button>
                  </Flex>
                  <Box className="connection-form-dialog__headers-list">
                    <Flex
                      direction="column"
                      gap="2"
                    >
                      {customHeaderFields.map((field, index) => (
                        <Flex
                          key={field.id}
                          className="connection-form-dialog__header-row"
                          align="center"
                          gap="2"
                        >
                          <Controller
                            name={`customHeaders.${index}.key`}
                            control={control}
                            render={({ field: inputField }) => (
                              <TextField.Root
                                {...inputField}
                                className="connection-form-dialog__header-input"
                                placeholder={t("connections.customHeaderKeyPlaceholder")}
                                disabled={isAgentSettingsLocked}
                              />
                            )}
                          />
                          <Controller
                            name={`customHeaders.${index}.value`}
                            control={control}
                            render={({ field: inputField }) => (
                              <TextField.Root
                                {...inputField}
                                className="connection-form-dialog__header-input"
                                placeholder={t("connections.customHeaderValuePlaceholder")}
                                disabled={isAgentSettingsLocked}
                              />
                            )}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="2"
                            className="connection-form-dialog__header-action connection-form-dialog__header-action--delete"
                            aria-label={t("connections.removeCustomHeader")}
                            onClick={() => remove(index)}
                            disabled={isAgentSettingsLocked}
                          >
                            <Trash2 size={16} />
                          </Button>
                        </Flex>
                      ))}
                    </Flex>
                  </Box>
                </Flex>
              )}

              {/* 操作按钮 */}
              <Flex
                gap="3"
                mt="2"
                justify={isOAuthProvider ? "end" : "between"}
                align="center"
                wrap="wrap"
              >
                {!isOAuthProvider && (
                  <Button
                    type="button"
                    variant="soft"
                    onClick={handleValidate}
                    disabled={isAgentSettingsLocked || !canValidate || pending}
                    style={{
                      backgroundColor:
                        validationStatus === "success"
                          ? "var(--green-a3)"
                          : validationStatus === "error"
                            ? "var(--red-a3)"
                            : undefined,
                      color:
                        validationStatus === "success"
                          ? "var(--green-11)"
                          : validationStatus === "error"
                            ? "var(--red-11)"
                            : undefined,
                    }}
                  >
                    {validationStatus === "validating" ? <Spinner size={18} /> : null}
                    {validationStatus === "success" && <Check size={16} />}
                    {validationStatus === "error" && <X size={16} />}
                    {validationStatus === "validating"
                      ? t("connections.fetchingModels")
                      : validationStatus === "success"
                        ? t("connections.validateSuccess")
                        : validationStatus === "error"
                          ? t("connections.validateFailed")
                          : t("connections.fetchModels")}
                  </Button>
                )}

                {!isEditing && canSaveOnly ? (
                  <Text
                    size="1"
                    color="gray"
                    className="connection-form-dialog__hint"
                  >
                    {t("connections.noModelsHint")}
                  </Text>
                ) : null}

                <Flex
                  gap="3"
                  align="center"
                >
                  <Dialog.Close>
                    <Button
                      type="button"
                      variant="soft"
                      color="gray"
                      disabled={pending}
                    >
                      {t("common.cancel")}
                    </Button>
                  </Dialog.Close>
                  {!isOAuthProvider && (
                    <Button
                      type={isEditing ? "submit" : "button"}
                      onClick={isEditing ? undefined : handleSaveWithoutModels}
                      disabled={isAgentSettingsLocked || pending || (!isEditing && !apiKey?.trim())}
                    >
                      {pending ? <Spinner size={18} /> : null}
                      {isEditing
                        ? t("common.save")
                        : canSaveOnly
                          ? t("connections.saveWithoutModels")
                          : t("common.create")}
                    </Button>
                  )}
                </Flex>
              </Flex>
            </Flex>
          </form>
        )}
      </Dialog.Content>
    </Dialog.Root>
  );
}
