import { dlopen, JSCallback, ptr, toArrayBuffer, type Pointer } from "bun:ffi";
import path from "node:path";
import type { WindowsDropRect, WindowsFileDragEvent } from "./windowsFileDragEvent";

export const loadWindowsFileDropBridge = (window: Pointer, onEvent: (event: WindowsFileDragEvent) => void) => {
  const library = dlopen(path.join(process.cwd(), "SubtitleDuckFileDropBridge.dll"), {
    subtitle_duck_attach_file_drop: { args: ["ptr", "function"], returns: "ptr" },
    subtitle_duck_update_drop_rects: { args: ["ptr", "u32"], returns: "void" },
    subtitle_duck_free_drop_paths: { args: ["ptr"], returns: "void" },
  });
  const decoder = new TextDecoder("utf-16le");
  const callback = new JSCallback((kind, x, y, buffer, bytes) => {
    if (kind === 0) onEvent({ kind: "over", x, y });
    if (kind === 1) onEvent({ kind: "leave" });
    if (kind === 2) {
      let paths: string[] = [];
      if (buffer && bytes) {
        try {
          paths = decoder.decode(toArrayBuffer(buffer, 0, bytes))
            .split("\0")
            .filter((file) => path.isAbsolute(file));
        } finally {
          library.symbols.subtitle_duck_free_drop_paths(buffer);
        }
      }
      onEvent({ kind: "drop", x, y, paths });
    }
  }, { args: ["i32", "i32", "i32", "ptr", "u32"], returns: "void", threadsafe: true });

  // Windows may still hold a reference during an active OLE drag. The native
  // registration belongs to the window, and the library stays loaded until exit.
  const target = library.symbols.subtitle_duck_attach_file_drop(window, callback.ptr);
  if (!target) {
    callback.close();
    library.close();
    throw new Error("Windows file drop target registration failed");
  }
  return (rects: WindowsDropRect[]) => {
    const edges = Int32Array.from(rects.flat());
    library.symbols.subtitle_duck_update_drop_rects(edges.length ? ptr(edges) : null, Math.floor(edges.length / 4));
  };
};
