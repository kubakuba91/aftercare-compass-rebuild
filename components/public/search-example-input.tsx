"use client";

import { useEffect, useState, type ComponentProps } from "react";

const examples = [
  "New Jersey, sober living that allows pets",
  "Gwynn Oak, MD, methadone treatment accepting Medicare",
  "Richmond, VA, outpatient care accepting Medicaid",
  "Philadelphia, PA, men’s sober living, MAT accepted",
  "Columbus, OH, women’s sober living",
  "Orlando, FL, treatment with self-pay options"
];

/** Examples remain placeholders, so they never become a submitted search. */
export function SearchExampleInput({ enabled = true, placeholder, onFocus, onBlur, onChange, ...props }: ComponentProps<"input"> & { enabled?: boolean }) {
  const [prompt, setPrompt] = useState({ index: 0, previous: null as number | null });
  const [focused, setFocused] = useState(false);
  const [hasText, setHasText] = useState(Boolean(props.value ?? props.defaultValue));

  useEffect(() => {
    if (!enabled || focused || hasText) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timer = window.setInterval(() => {
      if (!document.hidden && !reducedMotion.matches) setPrompt(current => ({ previous: current.index, index: (current.index + 1) % examples.length }));
    }, 5000);
    return () => window.clearInterval(timer);
  }, [enabled, focused, hasText]);

  const cycling = enabled && !focused && !hasText;
  return <span className={`ac-example-input${cycling ? " ac-example-input--cycling" : ""}`}>
    <input {...props} placeholder={enabled ? examples[prompt.index] : placeholder}
    onFocus={event => { setFocused(true); onFocus?.(event); }}
    onBlur={event => { setFocused(false); setHasText(Boolean(event.currentTarget.value)); onBlur?.(event); }}
    onChange={event => { setHasText(Boolean(event.currentTarget.value)); onChange?.(event); }}
    />
    {cycling ? <span className="ac-example-prompt" aria-hidden="true">
      <span key={prompt.index} className={`ac-example-prompt-track${prompt.previous !== null ? " ac-example-prompt-track--moving" : ""}`}>
        {prompt.previous !== null ? <span>{examples[prompt.previous]}</span> : null}
        <span>{examples[prompt.index]}</span>
      </span>
    </span> : null}
  </span>;
}
