/**
 * 榜单展示用的小格式化函数。
 */

/** 把 1706000 显示成「170.6万」，小于一万保留原数。 */
export function formatMetric(value: number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num <= 0) return "—";
  if (num >= 100_000_000) return `${(num / 100_000_000).toFixed(2).replace(/\.?0+$/, "")}亿`;
  if (num >= 10_000) return `${(num / 10_000).toFixed(1).replace(/\.0$/, "")}万`;
  return String(num);
}

/** ISO 时间 → 「12-03 24:00」（本地时区，榜单按天看，年份没意义）。 */
export function formatCapturedAt(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return `${month}-${day} ${time}`;
}

/** 相对时间：3 分钟前 / 2 小时前 / 3 天前。 */
export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 60_000) return "刚刚";
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  return `${days} 天前`;
}
