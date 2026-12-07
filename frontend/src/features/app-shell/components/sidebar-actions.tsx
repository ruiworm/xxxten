import { IconButton, Tooltip } from "@radix-ui/themes";
import { motion } from "motion/react";

import { LanguageIcon, MoonIcon, SettingsIcon, SunIcon, SystemThemeIcon } from "@/components/app-icons";
import type { ThemeMode } from "@/lib/theme";

import { SIDEBAR_ICON_SIZE, sidebarActionButtonStyle } from "./app-sidebar.constants";

interface SidebarActionsProps {
  appearance: "light" | "dark";
  themeMode: ThemeMode;
  isExpanded: boolean;
  shouldAnimateTheme: boolean;
  languageLabel: string;
  languageTooltip: string;
  settingsLabel: string;
  toggleThemeLabel: string;
  themeTooltip: string;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

export function SidebarActions({
  appearance,
  themeMode,
  isExpanded,
  shouldAnimateTheme,
  languageLabel,
  languageTooltip,
  settingsLabel,
  toggleThemeLabel,
  themeTooltip,
  onToggleLanguage,
  onToggleTheme,
  onOpenSettings,
}: SidebarActionsProps) {
  const tooltipSide = isExpanded ? "top" : "right";

  return (
    <>
      {/* 只有中英两种语言，点一下直接换，不再弹选择菜单 */}
      <motion.div
        layout
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        <Tooltip
          content={languageTooltip}
          side={tooltipSide}
        >
          <IconButton
            variant="ghost"
            color="gray"
            size="2"
            className="app-sidebar-action-button"
            onClick={onToggleLanguage}
            aria-label={languageLabel}
            style={sidebarActionButtonStyle}
          >
            <LanguageIcon
              size={SIDEBAR_ICON_SIZE}
              color="currentColor"
            />
          </IconButton>
        </Tooltip>
      </motion.div>

      <motion.div
        layout
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        <Tooltip
          side={tooltipSide}
          content={themeTooltip}
        >
          <IconButton
            variant="ghost"
            color="gray"
            size="2"
            className="app-sidebar-action-button"
            onClick={onToggleTheme}
            aria-label={toggleThemeLabel}
            style={sidebarActionButtonStyle}
          >
            <motion.div
              key={shouldAnimateTheme ? `${themeMode}:${appearance}` : "static"}
              initial={shouldAnimateTheme ? { rotate: -90, opacity: 0 } : false}
              animate={{ rotate: 0, opacity: 1 }}
              transition={{ duration: 0.2 }}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {themeMode === "system" ? (
                <SystemThemeIcon
                  size={SIDEBAR_ICON_SIZE}
                  color="currentColor"
                />
              ) : themeMode === "light" ? (
                <MoonIcon
                  size={SIDEBAR_ICON_SIZE}
                  color="currentColor"
                />
              ) : (
                <SunIcon
                  size={SIDEBAR_ICON_SIZE}
                  color="currentColor"
                />
              )}
            </motion.div>
          </IconButton>
        </Tooltip>
      </motion.div>

      <motion.div
        layout
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        <Tooltip
          content={settingsLabel}
          side={tooltipSide}
        >
          <IconButton
            variant="ghost"
            color="gray"
            size="2"
            className="app-sidebar-action-button"
            onClick={onOpenSettings}
            aria-label={settingsLabel}
            style={sidebarActionButtonStyle}
          >
            <SettingsIcon
              size={SIDEBAR_ICON_SIZE}
              color="currentColor"
            />
          </IconButton>
        </Tooltip>
      </motion.div>
    </>
  );
}
