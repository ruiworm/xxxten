/**
 * 榜单风向页面。
 *
 * 左侧是榜单源清单（按性别分组、可搜索），右侧从上到下依次是：统计卡片、
 * 排名列表、变化 / 作者 / 分类三块分析。分析结果和列表同屏可见，不需要切页签。
 *
 * 抓取不需要手动点：后端每天第一次启动时把当天缺的源补一遍，页面只负责显示
 * 进度（`自动更新 12/139`），抓完自动刷新。只有「一条数据都没有」时，空状态里
 * 才留一个补救按钮。
 */

import {
  Badge,
  Box,
  Button,
  Flex,
  ScrollArea,
  SegmentedControl,
  Spinner,
  Text,
  TextField,
} from "@radix-ui/themes";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Download, Minus, RefreshCw, Search } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { toast } from "@/components";
import type {
  RankAnalysis,
  RankCategoryRow,
  RankEntry,
  RankSite,
  RankSnapshot,
  RankSourceSummary,
} from "@/lib/rank.types";

import {
  downloadRankCsv,
  fetchRankAnalysis,
  fetchRankAutoRefresh,
  fetchRankCovers,
  fetchRankOverview,
  fetchRankSites,
  fetchRankSnapshot,
  fetchRankSnapshots,
  refreshRankSource,
} from "../lib/rank-api";
import { formatCapturedAt, formatMetric, formatRelative } from "../lib/rank-format";

import "./rank-page.css";

/** 名次增减的箭头 + 数字，颜色遵循红涨绿跌。宽度由外层单元格负责。 */
function ChangeIndicator({ delta }: { delta: number }) {
  if (delta === 0) {
    return (
      <Flex
        align="center"
        gap="1"
        className="rank-change-value rank-change-value--flat"
      >
        <Minus size={12} />
      </Flex>
    );
  }
  const rising = delta > 0;
  return (
    <Flex
      align="center"
      gap="1"
      className={
        rising
          ? "rank-change-value rank-change-value--up"
          : "rank-change-value rank-change-value--down"
      }
    >
      {rising ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
      <span>{Math.abs(delta)}</span>
    </Flex>
  );
}

/**
 * 列表右侧的「变化」单元格。
 *
 * 数据来自后端按基准快照算出的差值（`rank_change`），不再是榜单页自带的那份
 * ——番茄 5130 条里只有 64 条给了非零值，起点移动站干脆没有，直接用会整列显示 0。
 */
function ChangeCell({ delta, isNew }: { delta: number; isNew: boolean }) {
  return (
    <Flex
      align="center"
      justify="end"
      className="rank-change"
    >
      {isNew ? (
        <Badge
          size="1"
          variant="soft"
          color="grass"
        >
          NEW
        </Badge>
      ) : (
        <ChangeIndicator delta={delta} />
      )}
    </Flex>
  );
}

function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <Box className="rank-stat-card">
      <Text
        size="1"
        color="gray"
      >
        {label}
      </Text>
      <Text
        size="5"
        weight="medium"
        className="rank-stat-value"
      >
        {value}
      </Text>
      {hint ? (
        <Text
          size="1"
          color="gray"
        >
          {hint}
        </Text>
      ) : null}
    </Box>
  );
}

function CategoryBars({ rows, emptyText }: { rows: RankCategoryRow[]; emptyText: string }) {
  const max = rows.reduce((acc, row) => Math.max(acc, row.count), 0) || 1;
  if (!rows.length) {
    return (
      <Text
        size="2"
        color="gray"
      >
        {emptyText}
      </Text>
    );
  }
  return (
    <Flex
      direction="column"
      gap="2"
    >
      {rows.map((row) => (
        <Flex
          key={row.name}
          align="center"
          gap="3"
          className="rank-category-row"
        >
          <Text
            size="2"
            className="rank-category-name"
          >
            {row.name}
          </Text>
          <Box className="rank-category-track">
            <Box
              className="rank-category-fill"
              style={{ width: `${Math.max(4, (row.count / max) * 100)}%` }}
            />
          </Box>
          <Text
            size="1"
            color="gray"
            className="rank-category-count"
          >
            {row.count} · {Math.round(row.share * 100)}%
          </Text>
        </Flex>
      ))}
    </Flex>
  );
}

function EntryCover({ title, url }: { title: string; url: string | null }) {
  const [failed, setFailed] = useState(false);
  const initial = title.trim().slice(0, 1) || "书";
  if (!url || failed) {
    return (
      <Box
        className="rank-entry-cover rank-entry-cover-fallback"
        aria-hidden="true"
      >
        {initial}
      </Box>
    );
  }
  return (
    <img
      className="rank-entry-cover"
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

function EntryRow({ entry, cover }: { entry: RankEntry; cover?: string }) {
  const { t } = useTranslation();
  return (
    <Flex
      align="center"
      gap="3"
      className="rank-entry-row"
    >
      <Text className="rank-entry-rank">{String(entry.rank_no).padStart(2, "0")}</Text>
      <EntryCover
        title={entry.book_title}
        url={cover ?? entry.cover_url}
      />
      <Box className="rank-entry-main">
        <Flex
          align="center"
          gap="2"
        >
          <a
            href={entry.book_url}
            target="_blank"
            rel="noreferrer"
            className="rank-entry-title"
            title={entry.book_title}
          >
            {entry.book_title}
          </a>
          {entry.status_text ? (
            <Badge
              size="1"
              variant="soft"
              color={entry.status_text.includes("完结") ? "gray" : "grass"}
            >
              {entry.status_text}
            </Badge>
          ) : null}
        </Flex>
        <Flex
          align="center"
          gap="2"
          wrap="wrap"
        >
          <Text
            size="1"
            color="gray"
          >
            {entry.author_name || t("rank.unknownAuthor")}
          </Text>
          {entry.category_name ? (
            <Text
              size="1"
              color="gray"
            >
              · {entry.category_name}
            </Text>
          ) : null}
          {entry.last_update_text ? (
            <Text
              size="1"
              color="gray"
            >
              · {entry.last_update_text}
            </Text>
          ) : null}
        </Flex>
      </Box>
      <ChangeCell
        delta={entry.rank_change}
        isNew={entry.is_new}
      />
      <Flex
        direction="column"
        align="end"
        className="rank-entry-metric"
      >
        <Text size="2">{entry.metric_text || formatMetric(entry.metric_value)}</Text>
        <Text
          size="1"
          color="gray"
        >
          {entry.metric_name || ""}
        </Text>
      </Flex>
    </Flex>
  );
}

function SourceListItem({
  source,
  active,
  onSelect,
}: {
  source: RankSourceSummary;
  active: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const latest = source.latest;
  return (
    <button
      type="button"
      className="rank-source-item"
      data-active={active ? "true" : "false"}
      data-disabled={source.enabled ? "false" : "true"}
      onClick={onSelect}
      disabled={!source.enabled}
    >
      <span className="rank-source-title">{source.title}</span>
      <span className="rank-source-meta">
        {!source.enabled
          ? t("rank.sourceDisabled")
          : latest
            ? latest.status === "ok"
              ? `${formatRelative(latest.captured_at)} · ${latest.item_count}`
              : t("rank.failed")
            : t("rank.never")}
      </span>
    </button>
  );
}

/**
 * 变化摘要每组最多铺几行。
 *
 * 逐本的名次变化已经标在列表行里（↑↓ / NEW），这块只回答「谁最猛」：
 * 每组取前三名，超出部分不再列出，头部用计数交代总量。
 */
const SUMMARY_LIMIT = 3;
const AUTHOR_LIMIT = 10;
const CATEGORY_LIMIT = 10;

/** 稳定的空数组：`?? []` 每次渲染都给新引用，会让补封面的 effect 每帧重跑。 */
const EMPTY_ENTRIES: RankEntry[] = [];

/** 摘要里的一个分组：标题 + 总量 + 前几条，空态一句话。 */
function SummaryGroup({
  title,
  count,
  emptyText,
  children,
}: {
  title: string;
  count: number;
  emptyText: string;
  children: ReactNode;
}) {
  return (
    <Box className="rank-summary-group">
      <Flex
        align="center"
        justify="between"
        gap="2"
      >
        <Text
          size="1"
          weight="medium"
          className="rank-summary-title"
        >
          {title}
        </Text>
        {count ? (
          <Text
            size="1"
            color="gray"
            className="rank-summary-count"
          >
            {count}
          </Text>
        ) : null}
      </Flex>
      {count ? (
        <Flex
          direction="column"
          gap="1"
        >
          {children}
        </Flex>
      ) : (
        <Text
          size="1"
          color="gray"
          className="rank-summary-empty"
        >
          {emptyText}
        </Text>
      )}
    </Box>
  );
}

/** 摘要单行：指示 + 书名 + 右侧名次。宽度只有四分之一时必须压成一行。 */
function SummaryRow({
  title,
  meta,
  indicator,
}: {
  title: string;
  meta?: string;
  indicator?: ReactNode;
}) {
  return (
    <Flex
      align="center"
      gap="2"
      className="rank-summary-row"
    >
      {indicator}
      <Text
        size="1"
        className="rank-summary-row-title"
        title={title}
      >
        {title}
      </Text>
      {meta ? (
        <Text
          size="1"
          color="gray"
          className="rank-summary-row-meta"
        >
          {meta}
        </Text>
      ) : null}
    </Flex>
  );
}

export function RankPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [siteCode, setSiteCode] = useState("fanqie");
  const [sourceKey, setSourceKey] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [baseId, setBaseId] = useState<string | null>(null);

  const sitesQuery = useQuery({
    queryKey: ["rank-sites"],
    queryFn: fetchRankSites,
    staleTime: 30_000,
  });

  const sites = useMemo(() => sitesQuery.data?.sites ?? [], [sitesQuery.data]);
  const stats = sitesQuery.data?.stats;

  // 每日自动抓取：抓取期间轮询进度，结束那一刻把列表与统计刷一遍
  const autoRefreshQuery = useQuery({
    queryKey: ["rank-auto-refresh"],
    queryFn: fetchRankAutoRefresh,
    refetchInterval: (query) => (query.state.data?.status.running ? 2500 : 8000),
  });
  const autoStatus = autoRefreshQuery.data?.status ?? null;
  const autoRunning = Boolean(autoStatus?.running);
  const wasAutoRunning = useRef(false);

  useEffect(() => {
    if (wasAutoRunning.current && !autoRunning) {
      for (const key of [
        "rank-sites",
        "rank-snapshot",
        "rank-snapshots",
        "rank-analysis",
        "rank-overview",
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    }
    wasAutoRunning.current = autoRunning;
  }, [autoRunning, queryClient]);

  const site: RankSite | null = useMemo(
    () => sites.find((item) => item.code === siteCode) ?? null,
    [sites, siteCode],
  );

  // 切换站点后自动落到第一个可用源
  useEffect(() => {
    if (!site) return;
    const usable = site.sources.filter((item) => item.enabled);
    if (!usable.length) {
      setSourceKey(null);
      return;
    }
    if (sourceKey && usable.some((item) => item.key === sourceKey)) return;
    const withData = usable.find((item) => item.latest?.status === "ok");
    setSourceKey((withData ?? usable[0]).key);
  }, [site, sourceKey]);

  const selectedSource = useMemo(
    () => site?.sources.find((item) => item.key === sourceKey) ?? null,
    [site, sourceKey],
  );

  // 列表与统计共用同一个对比基准：下拉一改，行内的 ↑↓ 和分析区一起重算
  const snapshotQuery = useQuery({
    queryKey: ["rank-snapshot", sourceKey, baseId],
    queryFn: () => fetchRankSnapshot(sourceKey as string, null, baseId),
    enabled: Boolean(sourceKey),
  });

  const snapshotsQuery = useQuery({
    queryKey: ["rank-snapshots", sourceKey],
    queryFn: () => fetchRankSnapshots(sourceKey as string, 20),
    enabled: Boolean(sourceKey),
  });

  const analysisQuery = useQuery({
    queryKey: ["rank-analysis", sourceKey, baseId],
    queryFn: () => fetchRankAnalysis(sourceKey as string, baseId),
    enabled: Boolean(sourceKey),
  });

  const overviewQuery = useQuery({
    queryKey: ["rank-overview", siteCode],
    queryFn: () => fetchRankOverview(siteCode),
    enabled: Boolean(site?.enabled),
  });

  const refreshMutation = useMutation({
    mutationFn: () => refreshRankSource(sourceKey as string, true),
    onSuccess: (result) => {
      if (result.cached) {
        toast.info(t("rank.cached"));
      } else {
        toast.success(t("rank.refreshed", { count: result.snapshot.item_count }));
      }
      void queryClient.invalidateQueries({ queryKey: ["rank-sites"] });
      void queryClient.invalidateQueries({ queryKey: ["rank-snapshot", sourceKey] });
      void queryClient.invalidateQueries({ queryKey: ["rank-snapshots", sourceKey] });
      void queryClient.invalidateQueries({ queryKey: ["rank-analysis", sourceKey] });
      void queryClient.invalidateQueries({ queryKey: ["rank-overview", siteCode] });
    },
    onError: (error: unknown) => {
      const message =
        (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail ??
        (error as Error)?.message ??
        t("rank.refreshFailed");
      toast.error(message);
    },
  });

  const exportMutation = useMutation({
    mutationFn: () =>
      downloadRankCsv(
        sourceKey as string,
        snapshotQuery.data?.snapshot?.id ?? null,
        selectedSource?.title ?? "rank",
        baseId,
      ),
    onSuccess: () => toast.success(t("rank.exported")),
    onError: () => toast.error(t("rank.exportFailed")),
  });

  const filteredSources = useMemo(() => {
    if (!site) return { male: [], female: [] };
    const keyword = search.trim().toLowerCase();
    const match = (item: RankSourceSummary) =>
      !keyword || item.title.toLowerCase().includes(keyword);
    const enabled = site.sources.filter((item) => item.enabled && match(item));
    return {
      male: enabled.filter((item) => item.gender === "male"),
      female: enabled.filter((item) => item.gender === "female"),
    };
  }, [site, search]);

  const snapshot: RankSnapshot | null = snapshotQuery.data?.snapshot ?? null;
  const entries = snapshotQuery.data?.entries ?? EMPTY_ENTRIES;
  const analysis: RankAnalysis | null = analysisQuery.data?.analysis ?? null;

  // movers 按 delta 降序、movers_down 按升序，先过滤方向再截断，
  // 否则首份快照里「涨 1 名」的小波动会把真正的大涨挤出摘要。
  const riseEntries = useMemo(
    () => (analysis?.movers ?? []).filter((item) => item.delta > 0).slice(0, SUMMARY_LIMIT),
    [analysis],
  );
  const fallEntries = useMemo(
    () => (analysis?.movers_down ?? []).filter((item) => item.delta < 0).slice(0, SUMMARY_LIMIT),
    [analysis],
  );
  const overview = overviewQuery.data?.overview ?? null;

  // 番茄的榜单页只有骨架占位图，封面得按书号一本一请求。只在「这份快照还有书没
  // 封面」时补一次，后端补完会写库，同一份快照不会重复请求。
  const [covers, setCovers] = useState<Record<string, string>>({});
  const coversFilledFor = useRef<string | null>(null);

  useEffect(() => {
    if (!sourceKey || !snapshot) return;
    if (coversFilledFor.current === snapshot.id) return;
    if (!entries.some((entry) => !entry.cover_url && entry.book_id)) return;
    coversFilledFor.current = snapshot.id;
    let cancelled = false;
    void fetchRankCovers(sourceKey, snapshot.id)
      .then((result) => {
        if (cancelled || !Object.keys(result.covers).length) return;
        setCovers((previous) => ({ ...previous, ...result.covers }));
      })
      .catch(() => {
        // 补封面失败不影响列表本身，卡片会退化成书名首字占位
      });
    return () => {
      cancelled = true;
    };
  }, [sourceKey, snapshot, entries]);

  const siteOptions = sites.map((item) => ({
    value: item.code,
    label: t(`rank.sites.${item.code}`),
    disabled: !item.enabled,
  }));

  const handleSiteChange = (value: string) => {
    if (value === siteCode) return;
    // 未开放的站点（如起点女频被拦截）条目仍可见但不可切换
    const next = sites.find((item) => item.code === value);
    if (next && !next.enabled) return;
    setSiteCode(value);
    setSourceKey(null);
    setBaseId(null);
  };

  const handleSourceSelect = (key: string) => {
    setSourceKey(key);
    setBaseId(null);
  };

  const renderContent = () => {
    if (!site?.enabled) {
      return (
        <Box className="rank-notice">
          <Text
            size="2"
            weight="medium"
          >
            {t("rank.qidianTitle")}
          </Text>
          <Text
            size="2"
            color="gray"
          >
            {t("rank.qidianNotice")}
          </Text>
        </Box>
      );
    }

    if (!sourceKey) {
      return (
        <Box className="rank-empty">
          <Text
            size="2"
            color="gray"
          >
            {t("rank.noSource")}
          </Text>
        </Box>
      );
    }

    if (snapshotQuery.isLoading) {
      return (
        <Flex
          align="center"
          justify="center"
          className="rank-empty"
        >
          <Spinner size="2" />
        </Flex>
      );
    }

    if (!snapshot) {
      return (
        <Box className="rank-empty">
          <Text
            size="3"
            weight="medium"
          >
            {autoRunning ? t("rank.autoFetchingTitle") : t("rank.emptyTitle")}
          </Text>
          <Text
            size="2"
            color="gray"
          >
            {autoRunning
              ? t("rank.autoFetchingDesc", {
                  done: autoStatus?.done ?? 0,
                  total: autoStatus?.total ?? 0,
                })
              : t("rank.emptyDesc")}
          </Text>
          {autoRunning ? (
            <Spinner size="2" />
          ) : (
            <Button
              variant="soft"
              color="gray"
              onClick={() => refreshMutation.mutate()}
              disabled={refreshMutation.isPending}
            >
              {refreshMutation.isPending ? <Spinner size="1" /> : <RefreshCw size={14} />}
              {refreshMutation.isPending ? t("rank.refreshing") : t("rank.emptyAction")}
            </Button>
          )}
        </Box>
      );
    }

    return (
      <>
        <Flex
          align="start"
          justify="between"
          gap="3"
          wrap="wrap"
          className="rank-toolbar"
        >
          <Box>
            <Flex
              align="center"
              gap="2"
            >
              <Text
                size="4"
                weight="medium"
                className="rank-source-heading"
              >
                {snapshot.title}
              </Text>
              <Badge
                size="1"
                variant="soft"
              >
                {t("rank.items", { count: snapshot.item_count })}
              </Badge>
            </Flex>
            <Text
              size="1"
              color="gray"
            >
              {t("rank.capturedAt", { time: formatCapturedAt(snapshot.captured_at) })}
              {snapshot.cutoff_text ? ` · ${snapshot.cutoff_text}` : ""}
            </Text>
          </Box>
          <Flex
            align="center"
            gap="3"
            wrap="wrap"
          >
            {snapshotsQuery.data && snapshotsQuery.data.length > 1 ? (
              <label className="rank-base-select">
                <Text
                  size="1"
                  color="gray"
                >
                  {t("rank.baseLabel")}
                </Text>
                <select
                  value={baseId ?? ""}
                  onChange={(event) => setBaseId(event.target.value || null)}
                >
                  <option value="">{t("rank.basePrevious")}</option>
                  {snapshotsQuery.data
                    .filter((item) => item.id !== snapshot.id)
                    .map((item) => (
                      <option
                        key={item.id}
                        value={item.id}
                      >
                        {formatCapturedAt(item.captured_at)}
                      </option>
                    ))}
                </select>
              </label>
            ) : null}
            <Flex
              align="center"
              gap="1"
              className="rank-auto-hint"
            >
              {autoRunning ? <Spinner size="1" /> : null}
              <Text
                size="1"
                color="gray"
              >
                {autoRunning
                  ? t("rank.autoRunning", {
                      done: autoStatus?.done ?? 0,
                      total: autoStatus?.total ?? 0,
                    })
                  : t("rank.autoIdle")}
              </Text>
            </Flex>
            <Button
              variant="soft"
              color="gray"
              onClick={() => exportMutation.mutate()}
              disabled={exportMutation.isPending || !entries.length}
            >
              <Download size={14} />
              {t("rank.export")}
            </Button>
          </Flex>
        </Flex>

        <div className="rank-stat-grid">
          <StatCard
            label={t("rank.statCount")}
            value={analysis?.stats.count ?? snapshot.item_count}
          />
          <StatCard
            label={t("rank.statNew")}
            value={analysis?.stats.new_count ?? 0}
            hint={analysis?.stats.compared ? t("rank.vsPrevious") : t("rank.noBaseline")}
          />
          <StatCard
            label={t("rank.statDropped")}
            value={analysis?.stats.dropped_count ?? 0}
          />
          <StatCard
            label={t("rank.statMedian")}
            value={formatMetric(analysis?.stats.metric_median ?? 0)}
          />
        </div>

        <Box className="rank-list">
          {entries.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              cover={entry.book_id ? covers[entry.book_id] : undefined}
            />
          ))}
        </Box>

        <Box className="rank-insights">
          <Box className="rank-panel rank-insights-wide">
            <Flex
              align="center"
              justify="between"
              gap="2"
            >
              <Text
                size="2"
                weight="medium"
              >
                {t("rank.tabs.changes")}
              </Text>
              {analysis && !analysis.stats.compared ? (
                <Text
                  size="1"
                  color="gray"
                >
                  {t("rank.needTwoSnapshots")}
                </Text>
              ) : (
                <Text
                  size="1"
                  color="gray"
                >
                  {t("rank.changesHint")}
                </Text>
              )}
            </Flex>
            <Box className="rank-summary-grid">
              <SummaryGroup
                title={t("rank.riseTop")}
                count={riseEntries.length}
                emptyText={t("rank.noRises")}
              >
                {riseEntries.map((item) => (
                  <SummaryRow
                    key={`${item.book_title}-${item.from_rank}`}
                    title={item.book_title}
                    meta={`#${item.from_rank}→#${item.to_rank}`}
                    indicator={<ChangeIndicator delta={item.delta} />}
                  />
                ))}
              </SummaryGroup>

              <SummaryGroup
                title={t("rank.fallTop")}
                count={fallEntries.length}
                emptyText={t("rank.noFalls")}
              >
                {fallEntries.map((item) => (
                  <SummaryRow
                    key={`${item.book_title}-${item.from_rank}`}
                    title={item.book_title}
                    meta={`#${item.from_rank}→#${item.to_rank}`}
                    indicator={<ChangeIndicator delta={item.delta} />}
                  />
                ))}
              </SummaryGroup>

              <SummaryGroup
                title={t("rank.newEntries")}
                count={analysis?.new_entries.length ?? 0}
                emptyText={t("rank.noneNew")}
              >
                {(analysis?.new_entries ?? []).slice(0, SUMMARY_LIMIT).map((item) => (
                  <SummaryRow
                    key={`${item.book_title}-${item.rank_no}`}
                    title={item.book_title}
                    meta={`#${item.rank_no}`}
                    indicator={
                      <Badge
                        size="1"
                        color="grass"
                        variant="soft"
                      >
                        NEW
                      </Badge>
                    }
                  />
                ))}
              </SummaryGroup>

              <SummaryGroup
                title={t("rank.droppedEntries")}
                count={analysis?.dropped.length ?? 0}
                emptyText={t("rank.noneDropped")}
              >
                {(analysis?.dropped ?? []).slice(0, SUMMARY_LIMIT).map((item) => (
                  <SummaryRow
                    key={`${item.book_title}-${item.rank_no}`}
                    title={item.book_title}
                    meta={`#${item.rank_no}`}
                    indicator={
                      <Badge
                        size="1"
                        color="red"
                        variant="soft"
                      >
                        OUT
                      </Badge>
                    }
                  />
                ))}
              </SummaryGroup>
            </Box>
          </Box>

          <Box className="rank-panel">
            <Flex
              align="center"
              justify="between"
              gap="2"
            >
              <Text
                size="2"
                weight="medium"
              >
                {t("rank.topAuthors")}
              </Text>
              <Text
                size="1"
                color="gray"
              >
                {t("rank.authorScope", { count: overview?.captured_sources ?? 0 })}
              </Text>
            </Flex>
            {overview?.authors.length ? (
              <Flex
                direction="column"
                gap="2"
              >
                {overview.authors.slice(0, AUTHOR_LIMIT).map((author, index) => (
                  <Flex
                    key={author.author_name}
                    align="center"
                    gap="2"
                    className="rank-move-row"
                  >
                    <Text
                      size="1"
                      color="gray"
                      className="rank-row-index"
                    >
                      {String(index + 1).padStart(2, "0")}
                    </Text>
                    <Text
                      size="2"
                      className="rank-move-title"
                      title={author.author_name}
                    >
                      {author.author_name}
                    </Text>
                    <Text
                      size="1"
                      color="gray"
                      className="rank-row-meta"
                    >
                      {t("rank.booksCount", { count: author.books })}
                    </Text>
                  </Flex>
                ))}
              </Flex>
            ) : (
              <Text
                size="2"
                color="gray"
              >
                {t("rank.noAuthors")}
              </Text>
            )}
          </Box>

          <Box className="rank-panel">
            <Flex
              align="center"
              justify="between"
              gap="2"
            >
              <Text
                size="2"
                weight="medium"
              >
                {t("rank.categoryShare")}
              </Text>
              {overview ? (
                <Text
                  size="1"
                  color="gray"
                >
                  {t("rank.overviewCaptured", {
                    captured: overview.captured_sources,
                    total: overview.total_sources,
                  })}
                </Text>
              ) : null}
            </Flex>
            <CategoryBars
              rows={overview?.categories.slice(0, CATEGORY_LIMIT) ?? []}
              emptyText={t("rank.noCategories")}
            />
          </Box>
        </Box>
      </>
    );
  };

  return (
    <Box className="rank-page-root">
      <Flex
        align="start"
        justify="between"
        gap="3"
        wrap="wrap"
        className="rank-page-header"
      >
        <Box>
          <Text
            size="5"
            weight="medium"
            className="rank-page-title"
          >
            {t("rank.title")}
          </Text>
          <Text
            size="2"
            color="gray"
            className="rank-page-subtitle"
          >
            {t("rank.subtitle")}
            {stats
              ? ` · ${t("rank.capturedSources", {
                  captured: stats.captured_sources,
                  total: sites.reduce((acc, item) => acc + item.sources.length, 0),
                })}`
              : ""}
          </Text>
        </Box>
        <SegmentedControl.Root
          value={siteCode}
          onValueChange={handleSiteChange}
          size="1"
        >
          {siteOptions.map((option) => (
            // Radix 的分段控件条目在类型上就删掉了 disabled（内部用 ToggleGroup），
            // 所以禁用的站点靠 class 置灰 + handleSiteChange 里挡掉点击。
            <SegmentedControl.Item
              key={option.value}
              value={option.value}
              className={option.disabled ? "rank-site-tab--disabled" : undefined}
              title={option.disabled ? t("rank.sourceDisabled") : undefined}
            >
              {option.label}
            </SegmentedControl.Item>
          ))}
        </SegmentedControl.Root>
      </Flex>

      <Box className="rank-page-body">
        <Box className="rank-sidebar">
          <TextField.Root
            size="1"
            placeholder={t("rank.searchSource")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          >
            <TextField.Slot>
              <Search size={13} />
            </TextField.Slot>
          </TextField.Root>
          <ScrollArea className="rank-sidebar-scroll">
            {(["male", "female"] as const).map((gender) =>
              filteredSources[gender].length ? (
                <Box
                  key={gender}
                  className="rank-source-group"
                >
                  <Text
                    size="1"
                    color="gray"
                    className="rank-source-group-title"
                  >
                    {t(`rank.gender.${gender}`)}
                  </Text>
                  {filteredSources[gender].map((source) => (
                    <SourceListItem
                      key={source.key}
                      source={source}
                      active={source.key === sourceKey}
                      onSelect={() => handleSourceSelect(source.key)}
                    />
                  ))}
                </Box>
              ) : null,
            )}
            {!filteredSources.male.length && !filteredSources.female.length ? (
              <Text
                size="1"
                color="gray"
              >
                {site?.sources.length ? t("rank.noMatch") : t("rank.noSourcesAtAll")}
              </Text>
            ) : null}
          </ScrollArea>
        </Box>

        <Box className="rank-content">{renderContent()}</Box>
      </Box>
    </Box>
  );
}
