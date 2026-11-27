import type { WindowsDropRect, WindowsFileDragEvent } from "../desktop/file-drop/windowsFileDragEvent";

let activeDropzone: Element | null = null;

const mergeZone = "[data-subtitle-merge-dropzone]";
const pickerZone = "[data-file-path-picker-drop]";
const enabledZone = (target: Element | null) => {
  const zone = target?.closest(mergeZone) ?? target?.closest(pickerZone);
  return zone && !zone.hasAttribute("data-drop-disabled") ? zone : null;
};

// Publish layout ahead of the drag so OLE can answer DragEnter/Over/Drop
// synchronously, including when the renderer or the Bun event loop is busy.
export const observeWindowsDropRects = (publish: (rects: WindowsDropRect[]) => void) => {
  let lastLayout = "";
  let frame = 0;
  const observed = new Set<Element>();
  const update = () => {
    frame = 0;
    const rects: WindowsDropRect[] = [];
    const nextObserved = new Set<Element>();
    for (const zone of document.querySelectorAll(`${mergeZone}, ${pickerZone}`)) {
      if (enabledZone(zone) !== zone || getComputedStyle(zone).pointerEvents === "none") continue;
      const bounds = zone.getBoundingClientRect();
      let left = Math.max(0, bounds.left), top = Math.max(0, bounds.top);
      let right = Math.min(innerWidth, bounds.right), bottom = Math.min(innerHeight, bounds.bottom);
      nextObserved.add(zone);
      for (let parent = zone.parentElement; parent; parent = parent.parentElement) {
        nextObserved.add(parent);
        const style = getComputedStyle(parent);
        if (style.overflowX === "visible" && style.overflowY === "visible") continue;
        const box = parent.getBoundingClientRect();
        const x = box.left + parent.clientLeft, y = box.top + parent.clientTop;
        if (style.overflowX !== "visible") {
          left = Math.max(left, x);
          right = Math.min(right, x + parent.clientWidth);
        }
        if (style.overflowY !== "visible") {
          top = Math.max(top, y);
          bottom = Math.min(bottom, y + parent.clientHeight);
        }
      }
      if (left < right && top < bottom && getComputedStyle(zone).visibility === "visible") {
        rects.push([left, top, right, bottom].map(edge => Math.ceil(edge * devicePixelRatio)) as WindowsDropRect);
      }
    }
    for (const element of observed) {
      if (!nextObserved.has(element)) { sizes.unobserve(element); observed.delete(element); }
    }
    for (const element of nextObserved) {
      if (!observed.has(element)) { sizes.observe(element); observed.add(element); }
    }
    const layout = JSON.stringify(rects);
    if (layout !== lastLayout) { lastLayout = layout; publish(rects); }
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
  const sizes = new ResizeObserver(schedule);
  new MutationObserver(schedule).observe(document.documentElement, {
    subtree: true, childList: true, attributes: true,
  });
  window.addEventListener("scroll", schedule, true);
  window.addEventListener("resize", schedule);
  schedule();
};

export const dispatchWindowsFileDrag = (event: WindowsFileDragEvent) => {
  const target = event.kind === "leave" ? null : document.elementFromPoint(
    event.x / window.devicePixelRatio,
    event.y / window.devicePixelRatio,
  );
  const dropzone = enabledZone(target);
  const nextActiveDropzone = event.kind === "over" ? dropzone : null;
  if (activeDropzone === nextActiveDropzone && event.kind !== "drop") return;
  const dataTransfer = new DataTransfer();

  if (activeDropzone !== nextActiveDropzone) {
    activeDropzone?.dispatchEvent(new DragEvent("dragleave", { bubbles: true, dataTransfer }));
    activeDropzone = nextActiveDropzone;
    activeDropzone?.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer }));
  }

  if (event.kind === "drop" && dropzone) {
    // Synthetic events follow the same React drop handler as a browser drop.
    dataTransfer.setData("text/plain", event.paths.join("\n"));
    dropzone.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  }
};
