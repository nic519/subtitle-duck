import { isMuxSubtitle, isMuxVideo } from "./subtitleMuxModel";

export const subtitleTranslationLanguageOptions = [
  { value: "zh-CN", label: "中文" },
  { value: "en", label: "英语" },
  { value: "ja", label: "日语" },
  { value: "ko", label: "韩语" },
];

export type AppShortcut =
  | { tool: "translate"; file: string | null; target: string | null }
  | { tool: "merge"; video: string | null; subtitle: string | null };

export function parseAppShortcut(raw: string, windows: boolean): AppShortcut | null {
  if (!/^subtitle-duck:\/\/v1\/(?:translate|merge)(?:\?[^#]*)?$/i.test(raw) || /[\x00-\x20\x7f]/.test(raw)) return null;
  let url: URL;
  try {
    decodeURIComponent(raw);
    url = new URL(raw);
  } catch {
    return null;
  }
  const params = url.searchParams;
  const keys = url.pathname === "/merge" ? ["video", "subtitle"] : ["file", "target"];
  for (const key of params.keys()) {
    if (!keys.includes(key) || params.getAll(key).length !== 1) return null;
  }

  const validPath = (path: string, supports: (value: string) => boolean) => {
    const absolute = windows ? /^[a-z]:[\\/]/i.test(path) : /^\/(?!\/)/.test(path);
    return absolute && !/[\x00-\x1f\x7f]/.test(path) && path.trim() === path && supports(path);
  };
  if (url.pathname === "/merge") {
    const video = params.get("video");
    const subtitle = params.get("subtitle");
    if (video !== null && !validPath(video, isMuxVideo)) return null;
    if (subtitle !== null && (!video || !validPath(subtitle, isMuxSubtitle))) return null;
    return { tool: "merge", video, subtitle };
  }
  if (url.pathname !== "/translate") return null;
  const file = params.get("file");
  const target = params.get("target");
  if (file !== null && !validPath(file, path => /\.srt$/i.test(path))) return null;
  if (target !== null && !subtitleTranslationLanguageOptions.some(option => option.value === target)) return null;
  return { tool: "translate", file, target };
}
