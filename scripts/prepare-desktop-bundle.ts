import { copyFileSync } from "node:fs";
import path from "node:path";
import config from "../electrobun.config";

if (Bun.env.ELECTROBUN_OS === "macos") {
  await import("./set-macos-display-name");
} else if (Bun.env.ELECTROBUN_OS === "win") {
  const buildDirectory = Bun.env.ELECTROBUN_BUILD_DIR;
  if (!buildDirectory) throw new Error("Missing Electrobun build directory");
  const channel = Bun.env.ELECTROBUN_BUILD_ENV;
  const appName = channel === "stable" ? config.app.name : `${config.app.name}-${channel}`;
  copyFileSync(
    path.resolve(import.meta.dir, "../native/windows/build/SubtitleDuckShortcut.exe"),
    path.join(buildDirectory, appName, "bin", "SubtitleDuckShortcut.exe"),
  );
  const library = "SubtitleDuckFileDropBridge.dll";
  copyFileSync(
    path.resolve(import.meta.dir, "../native/windows/build", library),
    path.join(buildDirectory, appName, "bin", library),
  );
}
