import { Box, Flex, IconButton, Text, Tooltip } from "@radix-ui/themes";
import { Bot, List, PanelRightOpen } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Group, Panel, Separator } from "react-resizable-panels";
import { useParams } from "react-router";

import "./notes-page.css";

import { PanelLayoutLoading } from "@/components";
import { AssistantSidebarHost, MobileAppSidebarTrigger, useAppShell } from "@/features/app-shell";
import { useAssistantPanelToggle, type AssistantSidebarState } from "@/features/assistant";
import { NoteEditor } from "@/features/writing/components/note-editor";
import { NoteSidebar } from "@/features/writing/components/note-sidebar";
import { useNoteTree } from "@/features/writing/hooks/use-notes";
import { useMobileSidebarSwipe } from "@/hooks/use-mobile-sidebar-swipe";
import { usePersistedPanelLayout } from "@/hooks/use-persisted-panel-layout";
import { isDesktopShell } from "@/lib/desktop-appearance-bridge";
import { getPreference, setPreference } from "@/lib/local-db";
import type { NoteCategoryItem, NoteTreeResponse } from "@/lib/note.types";

const LAST_NOTE_KEY = "notes.lastNoteId";
const PANEL_LAYOUT_KEY = "panel-layout.notes.v2";
const PANEL_IDS = ["notes-list", "notes-editor", "notes-right"];

function collectNoteIds(data: NoteTreeResponse): string[] {
  const ids: string[] = [];
  const walk = (categories: NoteCategoryItem[]) => {
    for (const cat of categories) {
      for (const note of cat.notes) ids.push(note.id);
      walk(cat.categories);
    }
  };
  walk(data.categories);
  for (const note of data.rootNotes) ids.push(note.id);
  return ids;
}

export function NotesPage() {
  const { t } = useTranslation();
  const { projectId } = useParams<{ projectId: string }>();
  const { isMobile, isAssistantSidebarOpen, openAssistantSidebar, appendToAssistant } =
    useAppShell();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [currentNoteId, setCurrentNoteId] = useState<string | null>(null);

  const mobileSidebarSwipeRef = useMobileSidebarSwipe({
    isEnabled: isMobile && Boolean(projectId),
    isOpen: sidebarOpen,
    onOpen: () => setSidebarOpen(true),
    onClose: () => setSidebarOpen(false),
  });

  const { data: noteTreeData } = useNoteTree(projectId ?? "");

  // 与写作页 / 角色页 / 世界书页共用同一套折叠逻辑，入口在桌面壳标题栏
  const {
    panelRef: assistantPanelRef,
    isCollapsed: isAssistantPanelCollapsed,
    toggle: toggleAssistantPanel,
    handlePanelResize: handleAssistantPanelResize,
  } = useAssistantPanelToggle();

  const [assistantState, setAssistantState] = useState<AssistantSidebarState>({
    agentStatus: "idle",
    isAgentRunning: false,
  });

  const panelLayout = usePersistedPanelLayout(PANEL_LAYOUT_KEY, PANEL_IDS, !isMobile);

  // 切换项目时清空当前选中笔记，避免跨项目残留
  useEffect(() => {
    setCurrentNoteId(null);
  }, [projectId]);

  // 进入页面时恢复上次打开的笔记（与角色页 / 世界书页一致）
  useEffect(() => {
    const restoreNote = async () => {
      if (!projectId || currentNoteId || !noteTreeData) return;
      const noteIds = collectNoteIds(noteTreeData);
      if (noteIds.length === 0) return;
      const cachedNoteId = await getPreference(LAST_NOTE_KEY);
      setCurrentNoteId(cachedNoteId && noteIds.includes(cachedNoteId) ? cachedNoteId : noteIds[0]);
    };

    void restoreNote();
  }, [projectId, currentNoteId, noteTreeData]);

  useEffect(() => {
    if (currentNoteId) void setPreference(LAST_NOTE_KEY, currentNoteId);
  }, [currentNoteId]);

  const handleNoteSelect = useCallback((noteId: string) => {
    setCurrentNoteId(noteId);
    setSidebarOpen(false);
  }, []);

  const handleAddToConversation = useCallback(
    (markup: string) => {
      if (!markup.trim()) return;
      if (isMobile && !isAssistantSidebarOpen) {
        openAssistantSidebar();
        window.requestAnimationFrame(() => {
          appendToAssistant(markup);
        });
        return;
      }
      appendToAssistant(markup);
    },
    [appendToAssistant, isAssistantSidebarOpen, isMobile, openAssistantSidebar],
  );

  const isAgentLocked = assistantState.isAgentRunning;

  const sidebarContent = projectId ? (
    <NoteSidebar
      projectId={projectId}
      selectedNoteId={currentNoteId}
      onNoteSelect={handleNoteSelect}
      onAddToConversation={handleAddToConversation}
      isAgentLocked={isAgentLocked}
    />
  ) : (
    <Flex
      align="center"
      justify="center"
      height="100%"
      p="4"
    >
      <Text
        size="2"
        color="gray"
        align="center"
      >
        {t("notes.noProject")}
      </Text>
    </Flex>
  );

  const editorContent = projectId ? (
    <Box className="notes-page-content-fill">
      <NoteEditor
        noteId={currentNoteId}
        projectId={projectId}
        isAgentLocked={isAgentLocked}
      />
    </Box>
  ) : (
    <Flex
      align="center"
      justify="center"
      height="100%"
      p="4"
    >
      <Text
        size="2"
        color="gray"
        align="center"
      >
        {t("notes.noProject")}
      </Text>
    </Flex>
  );

  const agentSidebarContent = projectId ? (
    <AssistantSidebarHost
      projectId={projectId}
      onStateChange={setAssistantState}
      isMobileOverlay={isMobile}
    />
  ) : (
    <Flex
      align="center"
      justify="center"
      height="100%"
      p="4"
    >
      <Text
        size="2"
        color="gray"
        align="center"
      >
        {t("notes.noProject")}
      </Text>
    </Flex>
  );

  return (
    <Flex
      {...mobileSidebarSwipeRef}
      className="notes-page mobile-sidebar-swipe-surface"
      direction="column"
      style={{ height: "100%", minHeight: 0, overflow: "hidden" }}
    >
      {!isMobile && projectId && panelLayout.isLoaded ? (
        <Group
          orientation="horizontal"
          className="notes-page-group"
          defaultLayout={panelLayout.defaultLayout}
          onLayoutChanged={panelLayout.onLayoutChanged}
        >
          <Panel
            id="notes-list"
            defaultSize={300}
            minSize={250}
            maxSize={400}
            collapsible={false}
          >
            <Box className="notes-page-sidebar">{sidebarContent}</Box>
          </Panel>

          <Separator className="resize-handle notes-page-separator" />

          <Panel
            id="notes-editor"
            minSize={30}
          >
            <Box className="notes-page-editor-shell">{editorContent}</Box>
          </Panel>

          <Separator className="resize-handle notes-page-separator" />

          <Panel
            id="notes-right"
            panelRef={assistantPanelRef}
            data-collapsed={String(isAssistantPanelCollapsed)}
            defaultSize={300}
            minSize={280}
            maxSize={600}
            onResize={handleAssistantPanelResize}
          >
            <Box className="notes-page-sidebar">{agentSidebarContent}</Box>
          </Panel>
        </Group>
      ) : projectId && isMobile ? (
        <Flex className="notes-page-mobile-layout">
          <Box className="notes-page-editor-shell notes-page-editor-shell--mobile">
            <Flex
              align="center"
              justify="between"
              px="3"
              py="2"
              className="notes-page-mobile-topbar"
            >
              <Flex
                align="center"
                gap="1"
              >
                <MobileAppSidebarTrigger />
                <Tooltip content={t("topbar.notes")}>
                  <IconButton
                    variant="ghost"
                    color="gray"
                    highContrast
                    size="2"
                    aria-label={t("topbar.notes")}
                    onClick={() => setSidebarOpen(!sidebarOpen)}
                  >
                    <List size={18} />
                  </IconButton>
                </Tooltip>
              </Flex>

              <Tooltip content={t("assistant.mobileTitle")}>
                <IconButton
                  variant="ghost"
                  color="gray"
                  highContrast
                  size="2"
                  aria-label={t("assistant.mobileTitle")}
                  onClick={openAssistantSidebar}
                >
                  <Bot size={18} />
                </IconButton>
              </Tooltip>
            </Flex>

            <Box className="notes-page-content-fill">{editorContent}</Box>

            <motion.div
              initial={false}
              animate={{ opacity: sidebarOpen ? 1 : 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              onClick={() => setSidebarOpen(false)}
              className="notes-page-mobile-sidebar-backdrop"
              style={{ pointerEvents: sidebarOpen ? "auto" : "none" }}
            />

            <Box
              className="mobile-sidebar-sheet notes-page-mobile-sidebar-sheet"
              data-open={String(sidebarOpen)}
            >
              {sidebarContent}
            </Box>
          </Box>
        </Flex>
      ) : projectId ? (
        <PanelLayoutLoading />
      ) : (
        <Flex
          align="center"
          justify="center"
          height="100%"
          direction="column"
          gap="2"
        >
          <Text
            size="3"
            weight="medium"
          >
            {t("notes.noProject")}
          </Text>
          <Text
            size="2"
            color="gray"
          >
            {t("notes.noProjectHint")}
          </Text>
        </Flex>
      )}

      {/*
        AI 面板折叠后宽度为 0，桌面壳里由标题栏按钮展开；
        浏览器里没有壳层，保留页面内的兜底入口。
      */}
      {!isMobile && projectId && isAssistantPanelCollapsed && !isDesktopShell() ? (
        <Tooltip content={t("assistant.expandPanel")}>
          <IconButton
            style={{
              position: "absolute",
              top: "50%",
              right: 8,
              zIndex: 20,
              transform: "translateY(-50%)",
              boxShadow: "0 1px 6px var(--gray-a4)",
            }}
            variant="soft"
            color="gray"
            size="1"
            aria-label={t("assistant.expandPanel")}
            onClick={toggleAssistantPanel}
          >
            <PanelRightOpen size={16} />
          </IconButton>
        </Tooltip>
      ) : null}

      {isMobile && projectId ? agentSidebarContent : null}
    </Flex>
  );
}
