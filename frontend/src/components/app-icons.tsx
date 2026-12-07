/**
 * 应用自有图标集。
 *
 * 与 lucide 的通用图标不同，这一套是为「写小说的工具」定制的语义：
 * 书架、笔尖、罗盘、双人、节点链、环形表盘。统一 24 网格、1.6 描边、
 * 圆头端点，保证在 16–20px 下与中文字重协调。
 *
 * 只替换导航骨架与品牌相关图标；页面内部的工具性图标（复制、删除、
 * 折叠等）继续用 lucide，避免一次性改动面过大。
 */
import type { ReactNode, SVGProps } from "react";

export interface AppIconProps extends Omit<SVGProps<SVGSVGElement>, "color"> {
  size?: number | string;
  color?: string;
}

function AppIcon({ size = 18, color = "currentColor", children, ...rest }: AppIconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** 项目库：两本立书 + 一本斜靠，留出清晰间距，20px 下不糊成一团 */
export function LibraryIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <rect x="3.7" y="5.1" width="4.9" height="14.2" rx="1.3" />
      <rect x="9.7" y="5.1" width="4.9" height="14.2" rx="1.3" />
      <path d="M16.1 19.3l1.7-12.1 3.4.5-1.7 12.1z" />
    </AppIcon>
  );
}

/** 创作：一支笔落在稿纸上，右下一条未写完的墨线 */
export function ComposeIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <path d="M15.9 4.3l3.8 3.8-8.1 8.1-4.7 1.1 1.1-4.7z" />
      <path d="M13.6 6.6l3.8 3.8" />
      <path d="M4.2 20.2h9.6" />
      <path d="M16.8 20.2h3" />
    </AppIcon>
  );
}

/** 世界观：罗盘 —— 圆盘 + 菱形指针 + 四向刻度 */
export function CompassIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <circle cx="12" cy="12" r="8.1" />
      <path d="M15.4 8.6l-1.9 4.9-4.9 1.9 1.9-4.9z" />
      <path d="M12 3.9v1.3M12 18.8v1.3M3.9 12h1.3M18.8 12h1.3" />
    </AppIcon>
  );
}

/** 角色：一前一后两个半身，暗示人物关系而非单个头像 */
export function PersonasIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <circle cx="9.2" cy="8.7" r="3" />
      <path d="M3.9 19.5c.5-3.1 2.6-4.9 5.3-4.9s4.8 1.8 5.3 4.9" />
      <path d="M16.3 6.5a3 3 0 0 1 0 5.4" />
      <path d="M17.6 14.9c1.6.7 2.6 2.1 2.8 4.1" />
    </AppIcon>
  );
}

/** 笔记：一页纸带折角，两行正文 */
export function NotesIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <path d="M6.2 3.8h8.2l3.4 3.4v12a1 1 0 0 1-1 1H6.2a1 1 0 0 1-1-1V4.8a1 1 0 0 1 1-1z" />
      <path d="M14.4 3.8v3.4h3.4" />
      <path d="M8.6 12.2h6.8M8.6 15.4h4.4" />
    </AppIcon>
  );
}

/** 提示词链：两个节点用折线相连，连接处一颗实心端口 */
export function ChainIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <rect x="3.4" y="4" width="6.6" height="5.2" rx="1.6" />
      <rect x="14" y="14.8" width="6.6" height="5.2" rx="1.6" />
      <path d="M10 6.6h3a1.8 1.8 0 0 1 1.8 1.8v6.4" />
      <circle cx="14.8" cy="14.8" r="1" fill="currentColor" stroke="none" />
    </AppIcon>
  );
}

/** 仪表盘：四分之三环形量表 + 指针，避免和柱状图撞脸 */
export function GaugeIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <path d="M4.1 16.8a8.4 8.4 0 1 1 15.8 0" />
      <path d="M12 12.4l3.4-3" />
      <circle cx="12" cy="12.4" r="1.25" fill="currentColor" stroke="none" />
      <path d="M3.4 20.3h17.2" />
    </AppIcon>
  );
}

/** 榜单：三级领奖台，中间高、两侧低，18px 下仍能看出名次差 */
export function RankIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <rect x="3.2" y="12.6" width="5.2" height="7.4" rx="1.2" />
      <rect x="9.4" y="7.2" width="5.2" height="12.8" rx="1.2" />
      <rect x="15.6" y="10.4" width="5.2" height="9.6" rx="1.2" />
      <path d="M11 4.4l1-1 1 1" />
    </AppIcon>
  );
}

/** 语言：地球 + 经纬 */
export function LanguageIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <circle cx="12" cy="12" r="7.9" />
      <path d="M4.2 12h15.6" />
      <path d="M12 4.1c2.1 2.2 3.2 5 3.2 7.9s-1.1 5.7-3.2 7.9c-2.1-2.2-3.2-5-3.2-7.9S9.9 6.3 12 4.1z" />
    </AppIcon>
  );
}

/** 浅色态：月亮 */
export function MoonIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <path d="M20.2 13.4A8.3 8.3 0 0 1 10.6 3.8a8.4 8.4 0 1 0 9.6 9.6z" />
    </AppIcon>
  );
}

/** 深色态：太阳 */
export function SunIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3.4v2M12 18.6v2M3.4 12h2M18.6 12h2M6.1 6.1l1.4 1.4M16.5 16.5l1.4 1.4M17.9 6.1l-1.4 1.4M7.5 16.5l-1.4 1.4" />
    </AppIcon>
  );
}

/** 跟随系统：半明半暗 */
export function SystemThemeIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <circle cx="12" cy="12" r="7.9" />
      <path d="M12 4.1a7.9 7.9 0 0 1 0 15.8z" fill="currentColor" stroke="none" />
    </AppIcon>
  );
}

/** 设置：三条滑杆，比齿轮更贴「可调」的语义 */
export function SettingsIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <path d="M4 7.6h4.6M13.4 7.6H20M4 12h8.6M17.4 12H20M4 16.4h3.6M12.4 16.4H20" />
      <circle cx="11" cy="7.6" r="2" />
      <circle cx="15" cy="12" r="2" />
      <circle cx="10" cy="16.4" r="2" />
    </AppIcon>
  );
}

/** 搜索 */
export function SearchIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <circle cx="10.8" cy="10.8" r="6.2" />
      <path d="M15.4 15.4l4 4" />
    </AppIcon>
  );
}

/** 新建 */
export function PlusIcon(props: AppIconProps) {
  return (
    <AppIcon {...props}>
      <path d="M12 5.4v13.2M5.4 12h13.2" />
    </AppIcon>
  );
}
