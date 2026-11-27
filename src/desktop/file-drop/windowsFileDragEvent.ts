// Edges in physical pixels, relative to the WebView client area.
export type WindowsDropRect = [number, number, number, number];

export type WindowsFileDragEvent =
  | { kind: "over"; x: number; y: number }
  | { kind: "leave" }
  | { kind: "drop"; x: number; y: number; paths: string[] };
