"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";

const examplesByType = {
  sober_living: [
    "New Jersey, sober living that allows pets",
    "Richmond, VA, women’s sober living",
    "Columbus, OH, men’s recovery housing",
    "Orlando, FL, sober living, MAT accepted",
    "Baltimore, MD, sober living under $200 per week",
    "Philadelphia, PA, sober living accepting Suboxone"
  ],
  continued_care: [
    "Gwynn Oak, MD, methadone treatment accepting Medicare",
    "Richmond, VA, outpatient care accepting Medicaid",
    "New Jersey, intensive outpatient accepting insurance",
    "Orlando, FL, treatment with self-pay options",
    "Columbus, OH, outpatient counseling for adults",
    "Philadelphia, PA, treatment offering buprenorphine"
  ]
};
type SearchType = keyof typeof examplesByType;

/** Examples remain placeholders, so they never become a submitted search. */
export function SearchExampleInput({ enabled = true, searchType = "sober_living", placeholder, onFocus, onBlur, onChange, ...props }: ComponentProps<"input"> & { enabled?: boolean; searchType?: SearchType }) {
  const input = useRef<HTMLInputElement>(null);
  const [selectedType, setSelectedType] = useState<SearchType>(searchType);
  const [prompt, setPrompt] = useState({ index: 0, previous: null as number | null });
  const [focused, setFocused] = useState(false);
  const [hasText, setHasText] = useState(Boolean(props.value ?? props.defaultValue));
  const examples = examplesByType[selectedType];

  useEffect(() => {
    const form = input.current?.form;
    const syncType = () => {
      const checked = form?.querySelector<HTMLInputElement>('input[name="type"]:checked')?.value;
      setSelectedType(checked === "continued_care" || checked === "sober_living" ? checked : searchType);
      setPrompt({ index: 0, previous: null });
    };
    const onTypeChange = (event: Event) => {
      if (event.target instanceof HTMLInputElement && event.target.name === "type") syncType();
    };
    syncType();
    form?.addEventListener("change", onTypeChange);
    return () => form?.removeEventListener("change", onTypeChange);
  }, [searchType]);

  useEffect(() => {
    if (!enabled || focused || hasText) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timer = window.setInterval(() => {
      if (!document.hidden && !reducedMotion.matches) setPrompt(current => ({ previous: current.index, index: (current.index + 1) % examples.length }));
    }, 5000);
    return () => window.clearInterval(timer);
  }, [enabled, focused, hasText, selectedType, examples.length]);

  const cycling = enabled && !focused && !hasText;
  return <span className={`ac-example-input${cycling ? " ac-example-input--cycling" : ""}`}>
    <input {...props} ref={input} placeholder={enabled ? examples[prompt.index] : placeholder}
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
