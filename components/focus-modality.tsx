"use client";

import { useEffect } from "react";

/** Keep focus intact, but reserve its visual indicator for keyboard navigation. */
export function FocusModality() {
  useEffect(() => {
    const root = document.documentElement;
    const onPointerDown = () => root.setAttribute("data-pointer-focus", "true");
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") root.removeAttribute("data-pointer-focus");
    };
    document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      root.removeAttribute("data-pointer-focus");
    };
  }, []);

  return null;
}
