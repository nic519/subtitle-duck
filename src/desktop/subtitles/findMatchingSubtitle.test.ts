import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findMatchingSubtitle } from "./findMatchingSubtitle";

test("matches only sibling subtitle files with the whole stem, in format order", async () => {
  const dir = await mkdtemp(join(tmpdir(), "subtitle-duck-match-"));
  const video = join(dir, "第 1 集.1080p.mp4");
  try {
    await mkdir(join(dir, "第 1 集.1080p.srt"));
    for (const name of ["第 1 集.1080p.zh.srt", "第 1 集.srt", "第 1 集.1080p.vtt"]) {
      await writeFile(join(dir, name), "");
    }
    expect(await findMatchingSubtitle(video)).toBeNull();
    for (const ext of ["ssa", "ASS", "srt"]) {
      const subtitle = join(dir, "第 1 集.1080p." + ext);
      if (ext === "srt") await rm(subtitle, { recursive: true });
      await writeFile(subtitle, "");
      expect(await findMatchingSubtitle(video)).toBe(subtitle);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test.skipIf(process.platform === "win32")("uses a linked subtitle and skips a broken link", async () => {
  const dir = await mkdtemp(join(tmpdir(), "subtitle-duck-link-"));
  try {
    await writeFile(join(dir, "source.ass"), "");
    await symlink("missing.srt", join(dir, "movie.srt"));
    await symlink("source.ass", join(dir, "movie.ass"));
    expect(await findMatchingSubtitle(join(dir, "movie.mp4"))).toBe(join(dir, "movie.ass"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("matches differently cased stems only when the volume resolves them", async () => {
  const dir = await mkdtemp(join(tmpdir(), "subtitle-duck-case-"));
  try {
    await writeFile(join(dir, "Episode.SRT"), "");
    const candidate = join(dir, "episode.srt");
    const readable = await stat(candidate).then(() => true, () => false);
    expect(await findMatchingSubtitle(join(dir, "episode.mp4"))).toBe(readable ? candidate : null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
