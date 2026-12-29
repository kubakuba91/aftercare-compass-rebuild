"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";

type MapListing = {
  slug: string; name: string; number: number; selectionHref: string;
  mapLocation: { latitude: number; longitude: number; approximate: true } | null;
  virtualOnly: boolean;
};

export function ConnectedResultsMap({ listings, selected, organization = false }: { listings: MapListing[]; selected: string; organization?: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const points = useMemo(() => listings.filter(listing => listing.mapLocation && !listing.virtualOnly), [listings]);

  useEffect(() => {
    let canceled = false;
    let map: LeafletMap | undefined;
    let resize: ResizeObserver | undefined;
    async function initialize() {
      try {
        const L = await import("leaflet");
        if (canceled || !container.current) return;
        map = L.map(container.current, { scrollWheelZoom: false }).setView([39.8, -98.5], 4);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 18,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).addTo(map);
        const bounds = L.latLngBounds([]);
        for (const point of points) {
          const position = point.mapLocation!;
          const latLng: [number, number] = [position.latitude, position.longitude];
          const icon = L.divIcon({
            className: `ac-review-map-pin${point.slug === selected ? " is-selected" : ""}`,
            html: `<span>${point.number}</span>`, iconSize: [32, 32], iconAnchor: [16, 16]
          });
          const marker = L.marker(latLng, { icon, title: `${point.number}. ${point.name}`, alt: `${point.number}. ${point.name}`, keyboard: true }).addTo(map);
          marker.getElement()?.setAttribute("aria-label", `${point.number}. ${point.name}`);
          const tooltip = document.createElement("span");
          tooltip.textContent = point.name;
          marker.bindTooltip(tooltip);
          marker.on("click", () => {
            if (organization) {
              window.location.hash = point.selectionHref;
              document.getElementById("listing-" + point.slug)?.focus({preventScroll:true});
            } else router.push(point.selectionHref, { scroll: false });
          });
          bounds.extend(latLng);
        }
        if (points.length) map.fitBounds(bounds, { padding: [32, 32], maxZoom: 13 });
        const active = points.find(point => point.slug === selected)?.mapLocation;
        if (active) map.setView([active.latitude, active.longitude], 13);
        resize = new ResizeObserver(() => map?.invalidateSize());
        resize.observe(container.current);
        setStatus("ready");
      } catch {
        if (!canceled) setStatus("error");
      }
    }
    void initialize();
    return () => { canceled = true; resize?.disconnect(); map?.remove(); };
  }, [points, router, selected, organization]);

  useEffect(() => {
    if (!selected) return;
    document.getElementById(`listing-${selected}`)?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [selected]);

  return <aside aria-label="Listing map" className={`h-fit rounded-lg border border-border bg-white p-3 shadow-sm lg:sticky lg:top-24 ${organization ? "row-start-1 lg:col-start-2" : ""}`}>
    <div className="relative isolate overflow-hidden rounded-md border border-border bg-[#eef0ed]">
      <div ref={container} role="region" aria-label="Map of approximate listing locations" className={organization ? "h-64 lg:h-[min(68vh,640px)]" : "h-[360px] lg:h-[520px]"} />
      {status !== "ready" ? <p role="status" className="absolute inset-0 z-[1000] grid place-items-center bg-white/90 p-6 text-center text-sm text-muted-foreground">{status === "error" ? "The map could not load. You can still browse the listings." : "Loading map…"}</p> : null}
    </div>
    <p className="mt-2 text-xs leading-5 text-muted-foreground">{"Approximate locations. "}{organization && "Some pins show city centers. "}Select a numbered pin to highlight its listing.</p>
    {!points.length ? <p className="text-xs leading-5 text-muted-foreground">No map locations are available for these results.</p> : points.length < listings.filter(listing => !listing.virtualOnly).length ? <p className="text-xs leading-5 text-muted-foreground">Some listings do not have a public map location.</p> : null}
  </aside>;
}
