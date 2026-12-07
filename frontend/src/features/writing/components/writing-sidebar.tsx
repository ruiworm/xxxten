import { ChapterSidebar } from "./chapter-sidebar";

interface WritingSidebarProps {
  projectId: string;
  onChapterSelect: (chapterId: string, chapterTitle: string) => void;
  onAddToConversation?: (markup: string) => void;
  isAgentLocked?: boolean;
  compact?: boolean;
  initialCurrentChapterNavigationKey?: string | null;
  onOpenSummary?: () => void;
}

/**
 * 写作页左侧栏。笔记已迁移到独立的「笔记」页（与世界书、角色库同级），
 * 这里只保留章节树。
 */
export function WritingSidebar({
  projectId,
  onChapterSelect,
  onAddToConversation,
  isAgentLocked = false,
  compact = false,
  initialCurrentChapterNavigationKey = null,
  onOpenSummary,
}: WritingSidebarProps) {
  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: "var(--theme-sidebar-background)",
      }}
    >
      <ChapterSidebar
        projectId={projectId}
        onChapterSelect={onChapterSelect}
        onAddToConversation={onAddToConversation}
        isAgentLocked={isAgentLocked}
        compact={compact}
        initialCurrentChapterNavigationKey={initialCurrentChapterNavigationKey}
        onOpenSummary={onOpenSummary}
      />
    </div>
  );
}
