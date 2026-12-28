"use client";
import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import type { SearchObservation } from "@/lib/search-tracking/contract";

type Event = {
  eventId: string;
  attemptId: string;
  action:
    | "search_submitted"
    | "search_refined"
    | "results_viewed"
    | "profile_opened"
    | "call_clicked"
    | "contact_clicked";
  observation: string;
  listing?: string;
};
type Session = {
  journeyId: string;
  attemptId: string;
  updated: number;
  fingerprint: string;
  page: string;
  pending: boolean;
  queue: Event[];
};
const storageKey = "aftercare-search-tracking-v1";
let flushing = false;
export function SearchTracker({
  token,
  observation,
}: {
  token: string;
  observation: Pick<SearchObservation, "fingerprint" | "page">;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const route = `${pathname}?${params}`;
  useEffect(() => {
    if (
      navigator.doNotTrack === "1" ||
      (navigator as Navigator & { globalPrivacyControl?: boolean })
        .globalPrivacyControl
    )
      return;
    let state: Session;
    try {
      const saved = JSON.parse(
        sessionStorage.getItem(storageKey) || "null",
      ) as Session | null;
      state =
        saved && Date.now() - saved.updated < 30 * 60 * 1000
          ? saved
          : {
              journeyId: crypto.randomUUID(),
              attemptId: crypto.randomUUID(),
              updated: Date.now(),
              fingerprint: "",
              page: "",
              pending: false,
              queue: [],
            };
    } catch {
      return;
    }
    const save = (activity = false) => {
      if (activity) state.updated = Date.now();
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(state));
      } catch {
        /* Search remains available without storage. */
      }
    };
    const enqueue = (action: Event["action"], listing?: string) => {
      if (state.queue.length >= 100) return;
      const event: Event = {
        eventId: crypto.randomUUID(),
        attemptId: state.attemptId,
        action,
        observation: token,
        ...(listing ? { listing } : {}),
      };
      state.queue.push(event);
      save(true);
      return event;
    };
    const beacon = (events: Event[]) => {
      if (!events.length) return;
      try {
        navigator.sendBeacon(
          "/api/search-tracking/events",
          new Blob([JSON.stringify({ journeyId: state.journeyId, events })], {
            type: "application/json",
          }),
        );
      } catch {
        /* The tab queue still retries unacknowledged events on return. */
      }
    };
    const flush = async () => {
      if (flushing || !state.queue.length) return;
      state.queue = state.queue.filter((event) => {
        try {
          const encoded = event.observation
            .split(".")[0]
            .replaceAll("-", "+")
            .replaceAll("_", "/");
          return JSON.parse(atob(encoded)).expires * 1000 > Date.now();
        } catch {
          return false;
        }
      });
      save();
      flushing = true;
      try {
        while (state.queue.length) {
          const batch = state.queue.slice(0, 3);
          const response = await fetch("/api/search-tracking/events", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ journeyId: state.journeyId, events: batch }),
            keepalive: true,
          });
          if (!response.ok) break;
          // Preserve any events appended by another render while this request was in flight.
          const current = JSON.parse(
            sessionStorage.getItem(storageKey) || "null",
          ) as Session | null;
          if (current?.journeyId !== state.journeyId) break;
          const ids = new Set(batch.map((event) => event.eventId));
          state = {
            ...current,
            queue: current.queue.filter((event) => !ids.has(event.eventId)),
          };
          save();
        }
      } catch {
        /* The bounded tab queue is retried while open and on return. */
      } finally {
        flushing = false;
      }
    };
    const changed = state.fingerprint !== observation.fingerprint;
    if (!state.fingerprint) enqueue("search_submitted");
    else if (changed && !state.pending) {
      state.attemptId = crypto.randomUUID();
      enqueue("search_refined");
    }
    if (changed || state.page !== observation.page || state.pending) {
      enqueue("results_viewed");
      state.fingerprint = observation.fingerprint;
      state.page = observation.page;
      state.pending = false;
      save();
    }
    const submit = (event: SubmitEvent) => {
      const form = event.target;
      if (
        !(form instanceof HTMLFormElement) ||
        !form.querySelector('[name="q"]')
      )
        return;
      try {
        const latest = JSON.parse(
          sessionStorage.getItem(storageKey) || "null",
        ) as Session | null;
        if (latest?.journeyId === state.journeyId) state = latest;
      } catch {
        return;
      }
      state.attemptId = crypto.randomUUID();
      state.pending = true;
      enqueue(state.fingerprint ? "search_refined" : "search_submitted");
      void flush();
    };
    const click = (event: MouseEvent) => {
      if (event.type === "auxclick" && event.button !== 1) return;
      const link = (event.target as Element)?.closest<HTMLAnchorElement>(
        "a[data-search-action]",
      );
      if (!link) return;
      const action = link.dataset.searchAction;
      try {
        const latest = JSON.parse(
          sessionStorage.getItem(storageKey) || "null",
        ) as Session | null;
        if (latest?.journeyId === state.journeyId) state = latest;
      } catch {
        return;
      }
      if (
        action === "profile_opened" ||
        action === "call_clicked" ||
        action === "contact_clicked"
      ) {
        const event = enqueue(action, link.dataset.searchListing);
        // A final contact click must not wait behind an in-flight page-view request.
        if (event) beacon([event]);
        void flush();
      }
    };
    void flush();
    const interval = setInterval(() => {
      void flush();
    }, 15000);
    const online = () => {
      void flush();
    };
    document.addEventListener("submit", submit, true);
    document.addEventListener("click", click, true);
    document.addEventListener("auxclick", click, true);
    const leaving = () => {
      try {
        const latest = JSON.parse(
          sessionStorage.getItem(storageKey) || "null",
        ) as Session | null;
        if (latest?.journeyId === state.journeyId) {
          state = latest;
          beacon(state.queue.slice(-3));
        }
      } catch {
        /* No tracking when tab storage is unavailable. */
      }
    };
    window.addEventListener("pagehide", leaving);
    window.addEventListener("online", online);
    return () => {
      clearInterval(interval);
      document.removeEventListener("submit", submit, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("auxclick", click, true);
      window.removeEventListener("online", online);
      window.removeEventListener("pagehide", leaving);
    };
  }, [token, observation.fingerprint, observation.page, route]);
  return null;
}
