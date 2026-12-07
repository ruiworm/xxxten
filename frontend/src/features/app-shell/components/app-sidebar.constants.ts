import type { ReactElement } from "react";

import type { AppIconProps } from "@/components/app-icons";

export const SIDEBAR_COLLAPSED_WIDTH = 64;
export const SIDEBAR_EXPANDED_WIDTH = 232;
export const SIDEBAR_ITEM_HEIGHT = 40;
export const SIDEBAR_ICON_SIZE = 20;
export const SIDEBAR_ICON_ACTIVE_COLOR = "var(--accent-11)";

export const sidebarActionButtonStyle = {
  width: SIDEBAR_ITEM_HEIGHT,
  height: SIDEBAR_ITEM_HEIGHT,
  borderRadius: "var(--app-radius-control)",
} as const;

export type SidebarIconComponent = (props: AppIconProps) => ReactElement;

export interface AppSidebarNavItem {
  label: string;
  href: string;
  icon: SidebarIconComponent;
  active: boolean;
}
