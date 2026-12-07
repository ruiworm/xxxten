/**
 * AI 对话面板的折叠/展开。
 *
 * 写作页、角色页、世界书页、笔记页右侧挂的是同一个 AssistantSidebar，
 * 折叠逻辑必须完全一致：入口统一在桌面壳标题栏（最小化按钮左侧），
 * 面板内不再放第二个按钮。
 *
 * 折叠机制（2026-12-02 重构）：
 * - 不再使用库的 `collapsible`/`resize(0)`：库会在拖拽到 minSize 以下时
 *   把 collapsible 面板 snap 到 collapsedSize(0)，表现成「拖到最小就自动折叠」。
 * - 改为纯状态驱动：把 `isCollapsed` 透传给 Panel 的 `data-collapsed` 属性，
 *   由全局 CSS 用 `flex-grow: 0 !important` 收起；配合全局 `transition: flex-grow`
 *   仍然保留展开/折叠过渡动画。
 * - 面板本身是「非 collapsible」，拖拽尺寸被 minSize 硬性卡住，绝不会折叠。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { PanelImperativeHandle } from "react-resizable-panels";

export function useAssistantPanelToggle() {
  const panelRef = useRef<PanelImperativeHandle | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);

  const toggle = useCallback(() => {
    setIsCollapsed((current) => !current);
  }, []);

  /** 拖拽结束后兜底同步：非 collapsible 面板理论上不会到 1px 以下，仅防御历史持久化数据 */
  const handlePanelResize = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    requestAnimationFrame(() => {
      if (panel.getSize().inPixels <= 1) setIsCollapsed(true);
    });
  }, []);

  // 标题栏按钮通过 preload 转发成页面事件，只挂在当前页面的面板上
  useEffect(() => {
    const onToggle = () => toggle();
    window.addEventListener("openfic:toggle-assistant", onToggle);
    return () => window.removeEventListener("openfic:toggle-assistant", onToggle);
  }, [toggle]);

  return { panelRef, isCollapsed, toggle, handlePanelResize };
}
