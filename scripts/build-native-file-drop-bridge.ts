import { mkdirSync } from "node:fs";
import path from "node:path";

if (process.platform !== "darwin" && process.platform !== "win32") process.exit(0);

const projectRoot = path.resolve(import.meta.dir, "..");
const windows = process.platform === "win32";
const sourcePath = path.join(
  projectRoot,
  windows ? "native/windows/LocalFileDropBridge.cpp" : "native/macos/LocalFileDropBridge.mm"
);
const outputDirectory = path.join(projectRoot, windows ? "native/windows/build" : "native/macos/build");
const outputPath = path.join(
  outputDirectory,
  windows ? "SubtitleDuckFileDropBridge.dll" : "libSubtitleDuckFileDropBridge.dylib"
);

mkdirSync(outputDirectory, { recursive: true });

const bridgeCommand = windows ? [
  "zig", "c++", sourcePath, "-o", outputPath, "-shared", "-O2",
  "-DUNICODE", "-D_UNICODE", "-lole32", "-lshell32", "-lgdi32", "-luuid",
] : [
  "xcrun",
  "--sdk",
  "macosx",
  "clang++",
  sourcePath,
  "-o",
  outputPath,
  "-fobjc-arc",
  "-std=c++20",
  "-framework",
  "Cocoa",
  "-shared",
  "-install_name",
  "@executable_path/libSubtitleDuckFileDropBridge.dylib",
];
const result = Bun.spawnSync(bridgeCommand, { cwd: outputDirectory });

if (result.exitCode !== 0) {
  process.stderr.write(result.stderr.toString());
  throw new Error(`Failed to build native file drop bridge (${result.exitCode})`);
}

console.log(`[subtitle-duck] built native file drop bridge: ${outputPath}`);

if (windows) {
  const shortcut = Bun.spawnSync([
    bridgeCommand[0], "c++", path.join(projectRoot, "native/windows/AppShortcut.cpp"),
    "-o", path.join(outputDirectory, "SubtitleDuckShortcut.exe"),
    "-O2", "-municode", "-mwindows", "-lshell32",
  ]);
  if (shortcut.exitCode !== 0) throw new Error(shortcut.stderr.toString());
}
