/**
 * 从「可用模型列表」批量建模型的共用逻辑。
 *
 * 两个入口都要做同一件事：新建连接的向导里测试通过后顺带勾选模型，
 * 以及「模型」页给已有连接补模型。差别只是从哪拿到 provider_id，
 * 元数据补齐与建模型请求体的默认值必须共用一份，否则两处会慢慢漂移。
 */

import type { AvailableModel, ModelCreateRequest } from "@/lib/model.types";

/** 与手动建表单保持一致的兜底上下文长度：低于 32K 会让 Agent 单轮直接溢出。 */
export const DEFAULT_CONTEXT_LENGTH = 32768;

/**
 * 用内置目录按 modelId 补元数据。
 *
 * 实时接口反映该连接真实可用的模型，但中转服务通常不返回上下文与价格；
 * 内置目录元数据齐全，却只覆盖原厂 type。所以以实时列表为准、目录补空字段。
 */
export function mergeCatalogMeta(
  remote: AvailableModel[],
  catalog: AvailableModel[],
): AvailableModel[] {
  if (!catalog.length) return remote;
  const catalogById = new Map(catalog.map((model) => [model.id, model]));
  return remote.map((model) => {
    const meta = catalogById.get(model.id);
    if (!meta) return model;
    return {
      ...model,
      contextWindow: model.contextWindow ?? meta.contextWindow ?? null,
      inputPricePerMillion: model.inputPricePerMillion ?? meta.inputPricePerMillion ?? null,
      outputPricePerMillion: model.outputPricePerMillion ?? meta.outputPricePerMillion ?? null,
      cacheReadPricePerMillion:
        model.cacheReadPricePerMillion ?? meta.cacheReadPricePerMillion ?? null,
      cacheWritePricePerMillion:
        model.cacheWritePricePerMillion ?? meta.cacheWritePricePerMillion ?? null,
      toolCall: model.toolCall ?? meta.toolCall ?? null,
    };
  });
}

/**
 * 勾选模型的建模型请求体。
 *
 * 采样参数沿用建表单默认值，加完仍可在「模型」页微调；上下文与四档价格
 * 取目录元数据，查不到就退到 32K / 0。
 */
export function buildModelPayload(model: AvailableModel, providerId: string): ModelCreateRequest {
  return {
    name: model.name || model.id,
    provider_id: providerId,
    model_id: model.id,
    task_type: model.taskType ?? "llm",
    remark: "",
    temperature: 1,
    top_p: 1,
    top_k: 0,
    min_p: 0,
    top_a: 0,
    frequency_penalty: 0,
    presence_penalty: 0,
    repetition_penalty: 1,
    max_tokens: null,
    context_length: model.contextWindow ?? DEFAULT_CONTEXT_LENGTH,
    input_price: model.inputPricePerMillion ?? 0,
    output_price: model.outputPricePerMillion ?? 0,
    cache_read_price: model.cacheReadPricePerMillion ?? 0,
    cache_write_price: model.cacheWritePricePerMillion ?? 0,
    dimensions: null,
  };
}

/**
 * 打开列表时的预选：优先「声明支持工具调用」的模型，没有该元数据就取前几个。
 * 工具调用是 Agent 写作链路的硬要求，预选错的模型等于让用户多改一步。
 */
export function preselectModels(
  models: AvailableModel[],
  existingIds: ReadonlySet<string>,
  limit: number,
): string[] {
  const candidates = models.filter((model) => !existingIds.has(model.id));
  const toolCapable = candidates.filter((model) => model.toolCall === true);
  const preferred = toolCapable.length > 0 ? toolCapable : candidates;
  return preferred.slice(0, limit).map((model) => model.id);
}
