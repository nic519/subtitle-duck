import { readdir, stat } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, parse } from "node:path";
import { isMuxVideo, subtitleMuxExtensions } from "../../subtitle-mux/subtitleMuxModel";

export async function findMatchingSubtitle(videoPath: string): Promise<string | null> {
  if (!isAbsolute(videoPath) || !isMuxVideo(videoPath)) return null;
  const directory = dirname(videoPath);
  const stem = parse(videoPath).name;
  const files = await readdir(directory, { withFileTypes: true });
  const candidates = files.filter(file => parse(file.name).name === stem);
  for (const extension of subtitleMuxExtensions) {
    for (const file of candidates) {
      if (extname(file.name).toLowerCase() !== extension) continue;
      const path = join(directory, file.name);
      if (file.isFile()) return path;
      if (file.isSymbolicLink() && (await stat(path).catch(() => null))?.isFile()) return path;
    }
    // 由文件系统判断主名的大小写和 Unicode 等价性，兼容不同格式的卷。
    const sibling = join(directory, stem + extension);
    if ((await stat(sibling).catch(() => null))?.isFile()) return sibling;
  }
  return null;
}
