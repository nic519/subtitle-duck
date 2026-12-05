import { expect, test } from "bun:test";
import { parseAppShortcut } from "./appShortcut";

const route = "subtitle-duck://v1/translate";

test("opens the translation tool without parameters", () => {
  expect(parseAppShortcut(route, true)).toEqual({ tool: "translate", file: null, target: null });
});

for (const [windows, file] of [
  [true, "D:\\字幕 文件\\A+B & 100%#1.SRT"],
  [false, "/Users/test/字幕 文件/A+B & 100%#1.srt"],
] as const) {
  test(`decodes one native path exactly once: ${file}`, () => {
    const query = new URLSearchParams({ file, target: "ja" });
    expect(parseAppShortcut(`${route}?${query}`, windows)).toEqual({ tool: "translate", file, target: "ja" });
    expect(parseAppShortcut(`${route}?${query}`, !windows)).toBeNull();
  });
}

for (const invalid of [
  "https://v1/translate", "subtitle-duck://v2/translate", "subtitle-duck://v1/generate",
  route + "?file=relative.srt", route + "?file=https://example.com/a.srt",
  route + "?file=%2Ftmp%2Fa.ass", route + "?file=%2Fa%00.srt", route + "?file=%XX.srt",
  route + "?target=en&target=ja", route + "?target=unknown", route + "?run=true", route + "#fragment",
]) {
  test(`rejects ${invalid}`, () => expect(parseAppShortcut(invalid, false)).toBeNull());
}

const merge = "subtitle-duck://v1/merge";

test("opens merge with no inputs, a video, or an explicit subtitle", () => {
  const video = "D:\\电影 A+B\\第一集.webm";
  const subtitle = "C:\\字幕\\other.ass";
  expect(parseAppShortcut(merge, true)).toEqual({ tool: "merge", video: null, subtitle: null });
  expect(parseAppShortcut(merge + "?" + new URLSearchParams({ video }), true))
    .toEqual({ tool: "merge", video, subtitle: null });
  expect(parseAppShortcut(merge + "?" + new URLSearchParams({ video, subtitle }), true))
    .toEqual({ tool: "merge", video, subtitle });
  expect(parseAppShortcut(merge + "?video=%2Ftmp%2Fa.mp4", false))
    .toEqual({ tool: "merge", video: "/tmp/a.mp4", subtitle: null });
});

test("rejects incomplete, ambiguous and unsupported merge inputs", () => {
  for (const query of ["video=a.mp4", "video=/a.srt", "subtitle=/a.srt", "video=/a.mp4&target=ja",
    "video=/a.avi&subtitle=/a.vtt", "video=/a.mkv&video=/b.mkv"]) {
    expect(parseAppShortcut(merge + "?" + query, false)).toBeNull();
  }
});
