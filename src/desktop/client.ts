import type { ManagedWhisperRequest, ManagedWhisperSnapshot } from "./transcription/managedWhisper";
import { createSubtitleGenerationBatch } from "../subtitle-mux/subtitleGenerationBatch";
import Electrobun, { Electroview } from "electrobun/view";
import { DESKTOP_RPC_MAX_REQUEST_TIME_MS } from "./rpcRequestPolicy";
import type {
  DesktopRPC,
  ShortcutEvent,
  SubtitleTranslationProgressEvent,
  WhisperTranscriptionProgressEvent,
} from "./rpcTypes";
import type { SubtitleMuxProgress } from "./subtitles/subtitleMux";
import {
  createSubtitleGenerationTaskSession,
} from "../subtitle-mux/subtitleGenerationTaskSession";
import type { WhisperTimeRange } from "./transcription/whisperTranscription";
import { dispatchWindowsFileDrag, observeWindowsDropRects } from "../local-file-import/windowsFileDrop";
import { detectUiPlatform } from "../utils/platform";

const isElectrobun = Boolean(window.__electrobun);
type Listener<T> = (value: T) => void;

const shortcutListeners = new Set<Listener<ShortcutEvent>>();
const muxListeners = new Set<Listener<SubtitleMuxProgress>>();
const translationListeners = new Set<Listener<SubtitleTranslationProgressEvent>>();
const transcriptionListeners = new Set<Listener<WhisperTranscriptionProgressEvent>>();

const rpc = isElectrobun
  ? Electroview.defineRPC<DesktopRPC>({
      maxRequestTime: DESKTOP_RPC_MAX_REQUEST_TIME_MS,
      handlers: {
        requests: {},
        messages: {
          appShortcut: event => shortcutListeners.forEach(listener => listener(event)),
          windowsFileDrag: dispatchWindowsFileDrag,
          subtitleMuxProgress: (progress) => muxListeners.forEach((listener) => listener(progress)),
          subtitleTranslationProgress: (progress) => translationListeners.forEach((listener) => listener(progress)),
          whisperTranscriptionProgress: (progress) => transcriptionListeners.forEach((listener) => listener(progress)),
        },
      },
    })
  : null;

const electrobun = (rpc ? new Electrobun.Electroview({ rpc }) : null) as {
  rpc: NonNullable<typeof rpc>;
} | null;
if (electrobun && detectUiPlatform(undefined, navigator.platform) === "windows") {
  observeWindowsDropRects(electrobun.rpc.send.setWindowsDropRects);
}
const unavailable = (feature: string) => Promise.reject(new Error(`浏览器预览模式无法${feature}`));
const browserConfigGet = (key: string) => localStorage.getItem(key);
const browserConfigSet = (key: string, value: string) => {
  if (value) localStorage.setItem(key, value);
  else localStorage.removeItem(key);
  return value;
};

const subtitleGenerationTaskSession = createSubtitleGenerationTaskSession({
  async run(input, onProgress) {
    if (!electrobun) return unavailable("生成本地字幕");
    const listener = (progress: WhisperTranscriptionProgressEvent) => {
      if (progress.videoPath === input.videoPath) onProgress(progress);
    };
    transcriptionListeners.add(listener);
    try {
      return await electrobun.rpc.request.transcribeVideoSubtitle(input);
    } finally {
      transcriptionListeners.delete(listener);
    }
  },
  async cancel(input) {
    if (!electrobun) return unavailable("停止字幕生成");
    await electrobun.rpc.request.cancelTranscribeVideoSubtitle(input);
  },
});

// 与单视频任务一样保留在桌面客户端，切换页面不会丢失队列和执行状态。
const subtitleGenerationBatch = createSubtitleGenerationBatch({
  probeDuration: async (videoPath) => {
    if (!electrobun) return unavailable("读取视频时长");
    return (await electrobun.rpc.request.getWhisperVideoDuration({ videoPath })).durationMs;
  },
  run: (input) => subtitleGenerationTaskSession.start(input),
  cancel: () => subtitleGenerationTaskSession.cancel(),
});
subtitleGenerationTaskSession.subscribe(task => {
  if (task.input) subtitleGenerationBatch.reportProgress(task.input.videoPath, task.progressPercent, task.progressMessage);
});

export const desktopApi = {
  findMatchingSubtitle: (videoPath: string) => electrobun?.rpc.request.findMatchingSubtitle({ videoPath }) ?? Promise.resolve(null),
  subscribeAppShortcut(listener: Listener<ShortcutEvent>) {
    let latestRevision = 0;
    const receive = (event: ShortcutEvent | null) => {
      if (event && event.revision > latestRevision && shortcutListeners.has(receive)) {
        latestRevision = event.revision;
        listener(event);
      }
    };
    shortcutListeners.add(receive);
    void electrobun?.rpc.request.getAppShortcut().then(receive);
    return () => { shortcutListeners.delete(receive); };
  },
  isDesktop: isElectrobun,
  // 浏览器预览不模拟原生操作，标题栏按钮由组件禁用。
  isWindowMaximized: () => electrobun?.rpc.request.isWindowMaximized() ?? Promise.resolve(false),
  minimizeWindow: () => electrobun?.rpc.send.minimizeWindow(),
  toggleMaximizeWindow: () => electrobun?.rpc.send.toggleMaximizeWindow(),
  closeWindow: () => electrobun?.rpc.send.closeWindow(),
  subtitleGenerationBatch,
  configGet: (key: string) => electrobun?.rpc.request.configGet({ key }) ?? Promise.resolve(browserConfigGet(key)),
  configSet: (key: string, value: string) => electrobun?.rpc.request.configSet({ key, value }) ?? Promise.resolve(browserConfigSet(key, value)),
  openFilePath: (filePath: string) => electrobun?.rpc.request.openFilePath({ filePath }) ?? unavailable("打开本地文件"),
  revealFilePath: (filePath: string) => electrobun?.rpc.request.revealFilePath({ filePath }) ?? unavailable("打开文件夹"),
  selectSubtitleMuxVideoFile: () => electrobun?.rpc.request.selectSubtitleMuxVideoFile() ?? unavailable("选择本地视频"),
  selectSubtitleMuxSubtitleFile: () => electrobun?.rpc.request.selectSubtitleMuxSubtitleFile() ?? unavailable("选择本地字幕"),
  selectSubtitleTranslationFile: () => electrobun?.rpc.request.selectSubtitleTranslationFile() ?? unavailable("选择本地 SRT 字幕"),
  mergeSubtitleFiles: (input: { partialPath: string; basePath: string }) => electrobun?.rpc.request.mergeSubtitleFiles(input) ?? unavailable("合并本地字幕"),
  selectFfmpegBinaryFile: () => electrobun?.rpc.request.selectFfmpegBinaryFile() ?? unavailable("选择 FFmpeg"),
  selectFasterWhisperPythonFile: () => electrobun?.rpc.request.selectFasterWhisperPythonFile() ?? unavailable("选择 Python"),
  selectFasterWhisperModelDirectory: () => electrobun?.rpc.request.selectFasterWhisperModelDirectory() ?? unavailable("选择 Faster Whisper 模型"),
  consumeLocalFileDrop: () => electrobun?.rpc.request.consumeLocalFileDrop() ?? Promise.resolve({ paths: [] }),
  getVideoMetadata: (videoPath: string) => electrobun?.rpc.request.getVideoMetadata({ videoPath }) ?? unavailable("读取视频信息"),
  getWhisperVideoDuration: (videoPath: string) => electrobun?.rpc.request.getWhisperVideoDuration({ videoPath }) ?? unavailable("读取视频时长"),
  getLocalVideoPreviewUrl: (videoPath: string) => electrobun?.rpc.request.getLocalVideoPreviewUrl({ videoPath }) ?? unavailable("预览本地视频"),
  getCompatibleVideoPreviewUrl: (videoPath: string) => electrobun?.rpc.request.getCompatibleVideoPreviewUrl({ videoPath }) ?? unavailable("转换视频预览"),
  getFfmpegInstallStatus: () => electrobun?.rpc.request.getFfmpegInstallStatus() ?? unavailable("FFmpeg 安装状态"),
  installFfmpeg: () => electrobun?.rpc.request.installFfmpeg() ?? unavailable("安装 FFmpeg"),
  cancelFfmpegInstall: () => electrobun?.rpc.request.cancelFfmpegInstall() ?? unavailable("取消 FFmpeg 安装"),
  getFfmpegStatus: () => electrobun?.rpc.request.getFfmpegStatus() ?? Promise.resolve({ available: false, path: null, version: null, error: "仅桌面端支持" }),
  getManagedWhisper: (): Promise<ManagedWhisperSnapshot | null> => electrobun?.rpc.request.getManagedWhisper() ?? Promise.resolve(null),
  detectWhisperUv: (): Promise<ManagedWhisperSnapshot | null> => electrobun?.rpc.request.detectWhisperUv() ?? Promise.resolve(null),
  startManagedWhisper: (request: ManagedWhisperRequest) => electrobun?.rpc.request.startManagedWhisper(request) ?? unavailable("安装识别环境或下载模型"),
  cancelManagedWhisper: () => electrobun?.rpc.request.cancelManagedWhisper() ?? unavailable("取消下载"),
  getFasterWhisperStatus: () => electrobun?.rpc.request.getFasterWhisperStatus() ?? Promise.resolve({ available: false, path: null, version: null, error: "仅桌面端支持" }),
  mergeVideoWithSubtitle(input: { videoPath: string; subtitlePath: string; outputPath: string }) {
    return electrobun?.rpc.request.mergeVideoWithSubtitle(input) ?? unavailable("封装字幕");
  },
  onSubtitleMuxProgress(listener: Listener<SubtitleMuxProgress>) {
    muxListeners.add(listener);
    return () => { muxListeners.delete(listener); };
  },
  transcribeVideoSubtitle(input: { videoPath: string; ranges: WhisperTimeRange[]; durationMs: number; language: string }) {
    return subtitleGenerationTaskSession.start(input);
  },
  cancelTranscribeVideoSubtitle: (_input: { videoPath: string }) =>
    subtitleGenerationTaskSession.cancel(),
  getWhisperTranscriptionTask: () => subtitleGenerationTaskSession.getSnapshot(),
  onWhisperTranscriptionTaskChange: subtitleGenerationTaskSession.subscribe,
  clearCompletedWhisperTranscriptionTask() {
    subtitleGenerationTaskSession.clear();
  },
  async translateSubtitleFile(input: { subtitlePath: string; targetLanguage?: string | null; sourceLanguage?: string | null; maxBatchCharacters?: number | null }, onProgress?: Listener<SubtitleTranslationProgressEvent>) {
    if (!electrobun) return unavailable("翻译本地字幕");
    const unsubscribe = (progress: SubtitleTranslationProgressEvent) => {
      if (progress.subtitlePath === input.subtitlePath) onProgress?.(progress);
    };
    translationListeners.add(unsubscribe);
    try { return await electrobun.rpc.request.translateSubtitleFile(input); }
    finally { translationListeners.delete(unsubscribe); }
  },
  cancelTranslateSubtitleFile: (input: { subtitlePath: string }) =>
    electrobun?.rpc.request.cancelTranslateSubtitleFile(input) ?? unavailable("停止字幕翻译"),
  testSubtitleTranslationConnection: (proxyUrl?: string | null) =>
    electrobun?.rpc.request.testSubtitleTranslationConnection({ proxyUrl }) ?? unavailable("测试翻译服务"),
  onWhisperTranscriptionProgress(listener: Listener<WhisperTranscriptionProgressEvent>) {
    transcriptionListeners.add(listener);
    return () => { transcriptionListeners.delete(listener); };
  },
};
