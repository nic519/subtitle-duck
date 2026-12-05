import { useEffect, useRef, useState } from "react";
import { useTheme } from "../../contexts/ThemeContext";
import { desktopApi } from "../../desktop/client";
import { SubtitleMuxPageContent } from "./SubtitleMuxPageContent";
import type { ShortcutEvent } from "../../desktop/rpcTypes";
import type { SubtitleToolId } from "./subtitleMuxPageTypes";
import { useSubtitleGeneration } from "./useSubtitleGeneration";
import { useSubtitleMerge } from "./useSubtitleMerge";
import { useSubtitleTranslation } from "./useSubtitleTranslation";
const SUBTITLE_MUX_ACTIVE_TOOL_CONFIG_KEY = "subtitle_mux_active_tool";
const isSubtitleToolId = (value: string | null): value is SubtitleToolId =>
  value === "merge" || value === "generate" || value === "translate";
interface SubtitleMuxPageProps {
  initialActiveTool?: SubtitleToolId;
}
/** 页面只负责主题与工具导航，三个工作流独立持有状态并保持挂载。 */
export const SubtitleMuxPage = ({
  initialActiveTool = "merge",
}: SubtitleMuxPageProps) => {
  const { darkMode } = useTheme();

  const [activeTool, setActiveTool] =
    useState<SubtitleToolId>(initialActiveTool);

  const navigationChosen = useRef(false);
  const [pendingShortcut, setPendingShortcut] = useState<ShortcutEvent | null>(null);
  useEffect(() => desktopApi.subscribeAppShortcut(event => {
    navigationChosen.current = true;
    setActiveTool(event.tool);
    setPendingShortcut(event);
  }), []);

  useEffect(() => {
    if (initialActiveTool !== "merge") {
      void desktopApi.configSet(
        SUBTITLE_MUX_ACTIVE_TOOL_CONFIG_KEY,
        initialActiveTool,
      );
      return;
    }
    void desktopApi
      .configGet(SUBTITLE_MUX_ACTIVE_TOOL_CONFIG_KEY)
      .then((value) => {
        if (!navigationChosen.current && isSubtitleToolId(value)) setActiveTool(value);
      });
  }, [initialActiveTool]);

  const handleChangeActiveTool = (toolId: SubtitleToolId) => {
    navigationChosen.current = true;
    setActiveTool(toolId);
    void desktopApi.configSet(SUBTITLE_MUX_ACTIVE_TOOL_CONFIG_KEY, toolId);
  };
  const merge = useSubtitleMerge();
  const translation = useSubtitleTranslation();
  useEffect(() => {
    if (!pendingShortcut) return;
    if (pendingShortcut.tool === "merge") {
      if (merge.isMerging) return;
      if (pendingShortcut.video) {
        const paths = [pendingShortcut.video];
        if (pendingShortcut.subtitle) paths.push(pendingShortcut.subtitle);
        merge.onDropPaths(paths, true);
      }
    } else {
      if (translation.isTranslatingSubtitle) return;
      if (pendingShortcut.file) translation.onUseSubtitleTranslationPath(pendingShortcut.file);
      if (pendingShortcut.target) translation.onChangeSubtitleTranslationTargetLanguage(pendingShortcut.target);
    }
    setPendingShortcut(null);
  }, [pendingShortcut, merge, translation]);

  const generation = useSubtitleGeneration();
  return (
    <div
      className={`flex h-full flex-col overflow-hidden bg-[var(--settings-bg)] ${
        darkMode ? "text-white" : "text-gray-900"
      }`}
    >
      <SubtitleMuxPageContent
        darkMode={darkMode}
        activeTool={activeTool}
        onChangeActiveTool={handleChangeActiveTool}
        {...merge}
        {...translation}
        {...generation}
      />
    </div>
  );
};
