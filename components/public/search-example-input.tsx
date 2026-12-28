"use client";

import { useEffect, useState, type ComponentProps } from "react";

const examples = [
  "Philadelphia, PA, men’s sober living, MAT accepted",
  "Coatesville, PA, sober living accepting Suboxone",
  "Gwynn Oak, MD, methadone treatment accepting Medicare",
  "New Jersey, sober living that allows pets"
];

/** Examples remain placeholders, so they never become a submitted search. */
export function SearchExampleInput({ enabled = true, placeholder, onFocus, onBlur, onChange, ...props }: ComponentProps<"input"> & { enabled?: boolean }) {
  const [index, setIndex] = useState(0);
  const [focused, setFocused] = useState(false);
  const [hasText, setHasText] = useState(Boolean(props.value ?? props.defaultValue));

  useEffect(() => {
    if (!enabled || focused || hasText) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timer = window.setInterval(() => {
      if (!document.hidden && !reducedMotion.matches) setIndex(current => (current + 1) % examples.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [enabled, focused, hasText]);

  return <input {...props} placeholder={enabled ? examples[index] : placeholder}
    onFocus={event => { setFocused(true); onFocus?.(event); }}
    onBlur={event => { setFocused(false); setHasText(Boolean(event.currentTarget.value)); onBlur?.(event); }}
    onChange={event => { setHasText(Boolean(event.currentTarget.value)); onChange?.(event); }}
  />;
}
