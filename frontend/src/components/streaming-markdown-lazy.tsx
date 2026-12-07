/* oxlint-disable react-refresh/only-export-components */
import { lazy, Suspense } from "react";
import type { ComponentProps } from "react";

/**
 * Streamdown 渲染栈（streamdown + mermaid + KaTeX + Shiki）压缩后接近 1MB，
 * 但只有助手消息真正要渲染 Markdown 时才用得上。这里把它从首屏模块图里摘出去：
 * 首屏不再预加载这些分块，等助手面板渲染内容时再按需拉取。
 *
 * 调用方通过 `preloadStreamingMarkdown()` 可以在空闲时段预热，避免首次渲染空档。
 */
const loadStreamingMarkdownModule = () => import("./streaming-markdown");

type StreamingMarkdownModule = Awaited<ReturnType<typeof loadStreamingMarkdownModule>>;

const StreamingMarkdownImpl = lazy(async () => {
  const module = await loadStreamingMarkdownModule();
  return { default: module.StreamingMarkdown };
});

export type StreamingMarkdownProps = ComponentProps<
  StreamingMarkdownModule["StreamingMarkdown"]
>;

let preloadPromise: Promise<unknown> | null = null;

/** 空闲预热：失败不影响后续按需加载，下次调用会重新尝试。 */
export function preloadStreamingMarkdown(): void {
  if (preloadPromise) return;
  preloadPromise = loadStreamingMarkdownModule().catch(() => {
    preloadPromise = null;
  });
}

export function StreamingMarkdown(props: StreamingMarkdownProps) {
  return (
    <Suspense fallback={null}>
      <StreamingMarkdownImpl {...props} />
    </Suspense>
  );
}
