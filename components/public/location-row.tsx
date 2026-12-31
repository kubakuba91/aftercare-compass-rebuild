"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MapPin,
} from "lucide-react";
import {
  profilePlaceholderAlt,
  profilePlaceholderImage,
} from "@/lib/public-profile-placeholder";
import styles from "./location-row.module.css";

type Item = {
  slug: string;
  name: string;
  href: string;
  photo?: string;
  type: string;
  number: number;
  city: string;
  price: number | null;
  tags: string[];
  available: boolean;
};

function LocationImage({ item }: { item: Item }) {
  const [failed, setFailed] = useState(false);
  const photo = failed ? undefined : item.photo;
  return (
    <div className={styles.photo}>
      <Image
        src={photo || profilePlaceholderImage(item.type)}
        unoptimized
        fill
        alt={photo ? "" : profilePlaceholderAlt(item.type)}
        onError={photo ? () => setFailed(true) : undefined}
        className="object-cover"
      />
    </div>
  );
}

export function LocationRow({
  name,
  slug,
  items,
  selected,
}: {
  name: string;
  slug: string;
  items: Item[];
  selected: string;
}) {
  const slider = items.length > 2;
  const track = useRef<HTMLDivElement>(null);
  const [first, setFirst] = useState(0);
  const [visible, setVisible] = useState(2);
  const last = items.length - visible;
  const active = items.findIndex((item) => item.slug === selected);
  const trackId = "locations-" + slug;

  const measure = useCallback(() => {
    const el = track.current;
    if (!el || !slider) return;
    const step =
      el.children[1].getBoundingClientRect().left -
      el.children[0].getBoundingClientRect().left;
    if (!step) return;
    const count = step > el.clientWidth * 0.75 ? 1 : 2;
    setVisible(count);
    setFirst(
      Math.max(
        0,
        Math.min(items.length - count, Math.round(el.scrollLeft / step)),
      ),
    );
  }, [slider, items.length]);
  useEffect(() => {
    const el = track.current;
    if (!el || !slider) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [slider, measure]);

  function move(index: number) {
    const el = track.current;
    if (!el) return;
    const target = el.children[
      Math.max(0, Math.min(index, last))
    ] as HTMLElement;
    el.scrollTo({ left: target.offsetLeft });
  }
  useEffect(() => {
    if (active < 0) return;
    const card = document.getElementById("listing-" + selected);
    card?.scrollIntoView({
      block: "center",
      inline: "nearest",
      behavior: "instant",
    });
  }, [selected, active]);
  return (
    <section className={styles.row} aria-label={name}>
      <header className={styles.header}>
        <h2 className="text-lg font-bold leading-tight">
          <a
            className="focus-ring inline-flex items-center gap-1 hover:underline"
            aria-label={name + " organization profile"}
            href={"/organizations/" + slug}
          >
            {name}{" "}
            <ExternalLink size={14} className="shrink-0 text-slate-500" />
          </a>
        </h2>
        {slider && (
          <div className={styles.counter}>
            <span aria-live="polite" aria-atomic="true">
              {first + 1}
              {visible > 1 && "–" + (first + visible)} of {items.length}
            </span>
          </div>
        )}
      </header>
      <div className={styles.viewport}>
        {slider && (
          <div className={styles.controls}>
            <button
              type="button"
              aria-label="Previous locations"
              aria-controls={trackId}
              disabled={first === 0}
              onClick={() => move(first - visible)}
            >
              <ChevronLeft size={22} />
            </button>
            <button
              type="button"
              aria-label="Next locations"
              aria-controls={trackId}
              disabled={first >= last}
              onClick={() => move(first + visible)}
            >
              <ChevronRight size={22} />
            </button>
          </div>
        )}
        <div
          className={styles.cards}
          ref={track}
          data-slider={slider}
          data-at-end={first >= last}
          id={trackId}
          onScroll={measure}
          onKeyDown={(event) => {
            if (!slider || !["ArrowLeft", "ArrowRight"].includes(event.key))
              return;
            event.preventDefault();
            const card = (event.target as HTMLElement).closest("a");
            if (!card) return;
            const next =
              event.key === "ArrowRight"
                ? card.nextElementSibling
                : card.previousElementSibling;
            if (next instanceof HTMLAnchorElement) next.focus();
          }}
        >
          {items.map((item, index) => {
            // Keep snap targets for long directories without mounting hundreds of photos.
            if (Math.abs(index - first) > 5 && active !== index) {
              return (
                <div
                  key={item.slug}
                  id={"listing-" + item.slug}
                  className={styles.card}
                  aria-hidden="true"
                />
              );
            }
            const suffix = item.name.startsWith(name)
              ? item.name
                  .slice(name.length)
                  .replace(/^\s*[-–—:|]\s*/, "")
                  .trim()
              : "";
            const title = suffix && !/^[a-z]/.test(suffix) ? suffix : item.name;
            return (
              <a
                key={item.slug}
                id={"listing-" + item.slug}
                href={item.href}
                aria-label={"View location: " + item.name + " • " + item.city}
                className={styles.card}
                data-selected={item.slug === selected}
              >
                <LocationImage item={item} />
                <div className={styles.body}>
                  <div className="flex items-start gap-2">
                    <span className={styles.number}>{item.number}</span>
                    <h3 className="font-bold leading-snug">{title}</h3>
                  </div>
                  <div className="flex items-center gap-1 text-sm text-slate-600">
                    <MapPin size={14} />
                    {item.city}
                  </div>
                  {(item.available || item.tags.length > 0) && (
                    <div className="flex flex-wrap gap-1">
                      {item.available && (
                        <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">
                          Available now
                        </span>
                      )}
                      {item.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2 text-sm font-semibold text-primary">
                    <span className="inline-flex items-center gap-1">
                      View location <ArrowRight size={15} />
                    </span>
                    {item.price !== null && (
                      <span>
                        ${item.price}
                        <small>/week</small>
                      </span>
                    )}
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      </div>
    </section>
  );
}
