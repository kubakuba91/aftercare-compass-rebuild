"use client";

import { Fragment, useCallback, useEffect, useRef, useState, useTransition, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ApproximateLocationMap } from "./approximate-location-map";
import { mergePageBatches, type PageBatch } from "@/lib/search-pagination";

function usePageBatches<T>(searchKey: string, page: number, data: T) {
  const [saved, setSaved] = useState<{searchKey:string; batches:PageBatch<T>[]}>(() => ({searchKey,batches:[{page,data}]}));
  const batches = saved.searchKey === searchKey ? mergePageBatches(saved.batches,{page,data}) : [{page,data}];
  if (saved.searchKey !== searchKey || saved.batches.at(-1)?.page !== page) setSaved({searchKey,batches});
  return batches;
}

export function LoadMoreListings({ children, searchKey, page, hasMore, loadedCount, nextHref, previousHref, totalCount }: {
  children: ReactNode; searchKey: string; page: number; hasMore: boolean; loadedCount: number;
  nextHref: string; previousHref?: string; totalCount: number;
}) {
  const router = useRouter();
  const batches = usePageBatches(searchKey, page, {children, count:loadedCount});
  const sentinelRef = useRef<HTMLDivElement>(null);
  const navigationStartedRef = useRef(false);
  const [isPending, startTransition] = useTransition();
  useEffect(() => { navigationStartedRef.current = false; }, [nextHref]);
  const loadMore = useCallback(() => {
    if (!hasMore || isPending || navigationStartedRef.current) return;
    navigationStartedRef.current = true;
    startTransition(() => router.replace(nextHref, {scroll:false}));
  }, [hasMore, isPending, nextHref, router]);
  useEffect(() => {
    if (!hasMore || !sentinelRef.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) loadMore(); }, {rootMargin:"600px 0px"});
    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);
  const onNext = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); loadMore();
  };
  const count = batches.reduce((sum,batch) => sum + batch.data.count,0);
  return <div className="contents">
    {batches.map(batch => <Fragment key={batch.page}>{batch.data.children}</Fragment>)}
    <div ref={sentinelRef} data-search-page={page} data-loaded-pages={batches.map(batch=>batch.page).join(",")} className="flex flex-col items-center gap-2 py-4" aria-busy={isPending}>
      <nav aria-label="Search result pages" className="flex flex-wrap items-center justify-center gap-4">
        {previousHref ? <a className="focus-ring text-sm font-semibold text-primary underline" href={previousHref}>Previous page</a> : null}
        {hasMore ? <a className="focus-ring rounded-full border border-border bg-white px-5 py-2 text-sm font-semibold hover:bg-muted" href={nextHref} onClick={onNext} aria-disabled={isPending || undefined}>
          {isPending ? "Loading more listings…" : "Load more listings"}
        </a> : null}
      </nav>
      {totalCount > 0 ? <p aria-live="polite" className="text-xs text-muted-foreground">{hasMore ? `Showing ${count} of ${totalCount}` : `Showing ${count} of ${totalCount} · End of results`}</p> : null}
    </div>
  </div>;
}

export function PaginatedLocationMap({searchKey, page, listings, ...props}: ComponentProps<typeof ApproximateLocationMap> & {searchKey:string; page:number}) {
  const batches = usePageBatches(searchKey,page,listings);
  const merged = Array.from(new Map(batches.flatMap(batch => batch.data).map(listing => [listing.id,listing])).values());
  return <ApproximateLocationMap {...props} listings={merged} />;
}
