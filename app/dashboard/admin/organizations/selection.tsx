"use client";
import { useEffect, useRef, useState } from "react";
export function Selection({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLFieldSetElement>(null);
  const [count, setCount] = useState(0);
  function refresh(all?: boolean) {
    const items = box.current?.querySelectorAll<HTMLInputElement>(
      "input[name=profile]:enabled",
    );
    let total = 0;
    items?.forEach((input) => {
      if (all !== undefined) input.checked = all;
      if (input.checked) total++;
    });
    setCount(total);
  }
  useEffect(() => refresh(), [children]);
  return (
    <fieldset ref={box} onChange={() => refresh()}>
      <legend aria-live="polite">{count} selected</legend>
      <button type="button" onClick={() => refresh(true)}>
        Select all eligible
      </button>
      <button type="button" onClick={() => refresh(false)}>
        Clear selection
      </button>
      {children}
    </fieldset>
  );
}
