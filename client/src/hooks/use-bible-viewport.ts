import { useLayoutEffect, useRef } from "react";

// iPadOS can pan the visual viewport even with only the hardware keyboard
// shortcut bar visible. Follow that viewport without scrolling the document.
export function useBibleViewport(ready: boolean) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const shell = ref.current;
    const viewport = window.visualViewport;
    if (!shell || !viewport || !navigator.maxTouchPoints ||
        !CSS.supports("-webkit-touch-callout", "none")) return;

    let frame = 0;
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }
    function update() {
      if (!shell || !viewport) return;
      // Leave pinch zoom and panning under the reader's control.
      if (viewport.scale !== 1 || viewport.height <= 0) return;
      shell.style.top = viewport.offsetTop + "px";
      shell.style.height = viewport.height + "px";

      const field = document.activeElement;
      if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement)
          || !shell.contains(field)) return;
      const panel = field.closest<HTMLElement>(".bible-tab-panel");
      if (!panel) return;
      const bounds = panel.getBoundingClientRect();
      const box = field.getBoundingClientRect();
      if (box.bottom > bounds.bottom - 6) panel.scrollTop += box.bottom - bounds.bottom + 6;
      else if (box.top < bounds.top + 6) panel.scrollTop += box.top - bounds.top - 6;
    }
    shell.classList.add("bible-touch-viewport");
    update();
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    shell.addEventListener("focusin", schedule);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      shell.removeEventListener("focusin", schedule);
      shell.classList.remove("bible-touch-viewport");
      shell.style.removeProperty("top");
      shell.style.removeProperty("height");
    };
  }, [ready]);
  return ref;
}
