/**
 * 榜单 API。
 *
 * 所有接口都用查询参数传 `source_key`（形如 `fanqie:1_2_1014`），
 * 不用路径段——冒号在路径里容易被不同客户端做不同的编码。
 */

import { apiClient } from "@/lib/api-client";
import type {
  RankAnalysisResponse,
  RankAutoRefreshResponse,
  RankOverviewResponse,
  RankSitesResponse,
  RankSnapshot,
  RankSnapshotResponse,
} from "@/lib/rank.types";

export async function fetchRankSites(): Promise<RankSitesResponse> {
  const response = await apiClient.get<RankSitesResponse>("/rank/sites");
  return response.data;
}

/** 每日自动抓取的进度（应用启动后后台执行）。 */
export async function fetchRankAutoRefresh(): Promise<RankAutoRefreshResponse> {
  const response = await apiClient.get<RankAutoRefreshResponse>("/rank/auto-refresh");
  return response.data;
}

/**
 * 当前快照的条目列表。
 *
 * `baseId` 决定每一行「名次变化」的对比对象：后端会顺手把逐本 delta 与新上榜
 * 标记一起算回来，前端不再自己拿两份 entries 做 diff。
 */
export async function fetchRankSnapshot(
  sourceKey: string,
  snapshotId?: string | null,
  baseId?: string | null,
): Promise<RankSnapshotResponse> {
  const response = await apiClient.get<RankSnapshotResponse>("/rank/snapshot", {
    params: {
      source_key: sourceKey,
      snapshot_id: snapshotId ?? undefined,
      base_id: baseId ?? undefined,
    },
  });
  return response.data;
}

export async function fetchRankSnapshots(sourceKey: string, limit = 20): Promise<RankSnapshot[]> {
  const response = await apiClient.get<{ snapshots: RankSnapshot[] }>("/rank/snapshots", {
    params: { source_key: sourceKey, limit },
  });
  return response.data.snapshots;
}

/**
 * 补齐当前快照的封面（目前只有番茄需要）。
 *
 * 番茄的榜单页只有骨架占位图，封面得按书号一本一请求，所以放在用户真正翻
 * 这个榜单时补，补完就落库——同一份快照只会请求一次。
 */
export async function fetchRankCovers(
  sourceKey: string,
  snapshotId?: string | null,
): Promise<{ covers: Record<string, string>; blocked: boolean }> {
  const response = await apiClient.get<{ covers: Record<string, string>; blocked: boolean }>(
    "/rank/covers",
    { params: { source_key: sourceKey, snapshot_id: snapshotId ?? undefined } },
  );
  return response.data;
}

export async function refreshRankSource(
  sourceKey: string,
  force = true,
): Promise<{ snapshot: RankSnapshot; cached: boolean }> {
  const response = await apiClient.post<{ snapshot: RankSnapshot; cached: boolean }>(
    "/rank/refresh",
    null,
    { params: { source_key: sourceKey, force } },
  );
  return response.data;
}

export async function fetchRankAnalysis(
  sourceKey: string,
  baseId?: string | null,
): Promise<RankAnalysisResponse> {
  const response = await apiClient.get<RankAnalysisResponse>("/rank/analysis", {
    params: { source_key: sourceKey, base_id: baseId ?? undefined },
  });
  return response.data;
}

export async function fetchRankOverview(site: string): Promise<RankOverviewResponse> {
  const response = await apiClient.get<RankOverviewResponse>("/rank/overview", {
    params: { site },
  });
  return response.data;
}

/** 导出 CSV 并触发浏览器下载。 */
export async function downloadRankCsv(
  sourceKey: string,
  snapshotId?: string | null,
  fallbackName = "rank",
  baseId?: string | null,
): Promise<void> {
  const response = await apiClient.get<Blob>("/rank/export", {
    params: {
      source_key: sourceKey,
      snapshot_id: snapshotId ?? undefined,
      base_id: baseId ?? undefined,
    },
    responseType: "blob",
  });

  const disposition = String(response.headers["content-disposition"] ?? "");
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const filename = encoded ? decodeURIComponent(encoded) : `${fallbackName}.csv`;

  const url = URL.createObjectURL(response.data);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
