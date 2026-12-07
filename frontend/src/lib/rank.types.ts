/**
 * 网文榜单类型定义。
 *
 * 字段与后端 `app/rank` 的响应保持 snake_case 一致，不做二次转换——
 * 这一层只是数据形状，没有业务逻辑，转换反而会多一处失真点。
 */

export interface RankSnapshot {
  id: string;
  source_key: string;
  site: string;
  title: string;
  category: string | null;
  rank_type: string;
  gender: string;
  page_title: string | null;
  cutoff_text: string | null;
  captured_at: string;
  status: "ok" | "failed";
  error: string | null;
  item_count: number;
  duration_ms: number;
}

export interface RankSourceSummary {
  key: string;
  title: string;
  site: string;
  category: string | null;
  rank_type: string;
  gender: string;
  enabled: boolean;
  note: string | null;
  url: string;
  latest: RankSnapshot | null;
}

export interface RankSite {
  code: string;
  name: string;
  base_url: string;
  enabled: boolean;
  note: string | null;
  sources: RankSourceSummary[];
}

export interface RankSitesResponse {
  sites: RankSite[];
  stats: { captured_sources: number; snapshot_count: number };
}

export interface RankEntry {
  id: string;
  rank_no: number;
  book_id: string | null;
  book_title: string;
  book_url: string;
  author_name: string | null;
  cover_url: string | null;
  category_name: string | null;
  status_text: string | null;
  intro: string | null;
  metric_name: string | null;
  metric_text: string | null;
  metric_value: number;
  /** 相对基准快照的名次增量，正值代表上升；无基准时退回抓取时页面自带的值。 */
  rank_change: number;
  /** 基准里没有这本（首次进榜）。只在有基准时才可能为真。 */
  is_new: boolean;
  last_chapter_title: string | null;
  last_update_text: string | null;
}

export interface RankSnapshotResponse {
  snapshot: RankSnapshot | null;
  /** 列表里逐行变化所使用的基准快照，为空表示还没有可比对的历史。 */
  base: RankSnapshot | null;
  entries: RankEntry[];
}

export interface RankMover {
  book_title: string;
  author_name: string | null;
  from_rank: number;
  to_rank: number;
  delta: number;
}

export interface RankNewEntry {
  book_title: string;
  author_name: string | null;
  rank_no: number;
  metric_text: string | null;
  metric_value: number;
}

export interface RankDroppedEntry {
  book_title: string;
  author_name: string | null;
  rank_no: number;
  metric_text: string | null;
}

export interface RankAuthorRow {
  author_name: string;
  count: number;
  best_rank: number;
  metric_total: number;
  books: string[];
}

export interface RankCategoryRow {
  name: string;
  count: number;
  share: number;
  metric_total: number;
}

export interface RankAnalysis {
  source_key: string;
  current: RankSnapshot;
  base: RankSnapshot | null;
  stats: {
    count: number;
    new_count: number;
    dropped_count: number;
    rise_count: number;
    fall_count: number;
    metric_total: number;
    metric_median: number;
    author_count: number;
    compared: boolean;
  };
  movers: RankMover[];
  movers_down: RankMover[];
  new_entries: RankNewEntry[];
  dropped: RankDroppedEntry[];
  categories: RankCategoryRow[];
  authors: RankAuthorRow[];
}

export interface RankAnalysisResponse {
  analysis: RankAnalysis | null;
}

export interface RankOverview {
  site: string;
  sources: Array<{
    key: string;
    title: string;
    enabled: boolean;
    note: string | null;
    snapshot: RankSnapshot | null;
  }>;
  categories: RankCategoryRow[];
  authors: Array<{
    author_name: string;
    books: number;
    best_rank: number;
    metric_total: number;
    source_count: number;
  }>;
  captured_sources: number;
  total_sources: number;
}

export interface RankOverviewResponse {
  overview: RankOverview;
}

/** 每日自动抓取的进度。 */
export interface RankAutoRefreshStatus {
  running: boolean;
  total: number;
  done: number;
  failed: number;
  started_at: string | null;
  finished_at: string | null;
  last_error: string | null;
}

export interface RankAutoRefreshResponse {
  status: RankAutoRefreshStatus;
}
