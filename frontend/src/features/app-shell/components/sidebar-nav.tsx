import { Box, Flex, Text, Tooltip } from "@radix-ui/themes";
import { motion, useReducedMotion } from "motion/react";
import { Link } from "react-router";

import "./sidebar-nav.css";
import {
  SIDEBAR_ICON_SIZE,
  SIDEBAR_ITEM_HEIGHT,
  type AppSidebarNavItem,
} from "./app-sidebar.constants";

interface SidebarNavProps {
  items: AppSidebarNavItem[];
  isExpanded: boolean;
  /** 展开态可以把图标排成一行，塞进底部的工具条里 */
  direction?: "row" | "column";
  /**
   * 传入 layoutId 时，选中块会在同一组内的各个入口之间「滑」过去。
   * 只有「同宽同高」的竖排导航组适合（顶部 + 项目内那两组）；
   * 底部工具排是 36px 方格，滑动要插值宽度会拉变形，保持 CSS 淡入。
   */
  slideIndicatorId?: string;
}

function SidebarNavItem({
  item,
  isExpanded,
  inline,
  slideIndicatorId,
}: {
  item: AppSidebarNavItem;
  isExpanded: boolean;
  inline: boolean;
  slideIndicatorId?: string;
}) {
  const prefersReducedMotion = useReducedMotion();
  const Icon = item.icon;
  const content = (
    <Flex
      align="center"
      className="app-sidebar-nav-item"
      data-active={item.active ? "true" : "false"}
      style={{
        display: "flex",
        alignItems: "center",
        height: SIDEBAR_ITEM_HEIGHT,
      }}
    >
      {/*
       * 选中底色 + 左侧书脊。
       *
       * 竖排导航组（项目库 / 创作 / 世界书 / 角色 / 笔记）用共享 layoutId：
       * 这些入口宽度一致，切换时只有纯位移，motion 只需插值 transform，
       * 不会有插值宽度导致的拉伸与掉帧。
       *
       * 底部工具排（36px 方格）没有 layoutId，走下面的常驻 pill + CSS 淡入。
       */}
      {slideIndicatorId ? (
        item.active ? (
          <motion.span
            aria-hidden
            layoutId={slideIndicatorId}
            className="app-sidebar-nav-item__pill"
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { type: "tween", duration: 0.26, ease: [0.22, 1, 0.36, 1] }
            }
          />
        ) : null
      ) : (
        <span
          aria-hidden
          className="app-sidebar-nav-item__pill"
          data-visible={item.active ? "true" : "false"}
        />
      )}
      <Box
        className="app-sidebar-nav-item__icon-box"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: SIDEBAR_ITEM_HEIGHT,
          height: SIDEBAR_ITEM_HEIGHT,
          flexShrink: 0,
        }}
      >
        <Icon
          size={SIDEBAR_ICON_SIZE}
          color="currentColor"
          className="app-sidebar-nav-item__icon"
        />
      </Box>
      <motion.div
        initial={false}
        animate={{
          opacity: isExpanded ? 1 : 0,
          width: isExpanded ? 132 : 0,
        }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        className="app-sidebar-nav-item__label"
        style={{ pointerEvents: isExpanded ? "auto" : "none" }}
      >
        <Text
          size="2"
          weight={item.active ? "bold" : "medium"}
        >
          {item.label}
        </Text>
      </motion.div>
    </Flex>
  );

  const linked = (
    <Link
      to={item.href}
      aria-label={item.label}
      aria-current={item.active ? "page" : undefined}
      className="app-sidebar-nav-link"
      style={{ display: "block", width: "100%" }}
    >
      {content}
    </Link>
  );

  return isExpanded ? (
    <Box
      key={item.href}
      width="100%"
    >
      {linked}
    </Box>
  ) : (
    <Tooltip
      key={item.href}
      content={item.label}
      side="right"
    >
      <Box width={inline ? "auto" : "100%"}>{linked}</Box>
    </Tooltip>
  );
}

export function SidebarNav({
  items,
  isExpanded,
  direction = "column",
  slideIndicatorId,
}: SidebarNavProps) {
  const inline = direction === "row";

  return (
    <Flex
      direction={direction}
      align="center"
      gap={inline ? "0" : "1"}
      width={inline ? "auto" : "100%"}
      style={inline ? { flexShrink: 0 } : undefined}
    >
      {items.map((item) => (
        <SidebarNavItem
          key={item.href}
          item={item}
          isExpanded={isExpanded}
          inline={inline}
          slideIndicatorId={slideIndicatorId}
        />
      ))}
    </Flex>
  );
}
