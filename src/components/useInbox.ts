import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { reconcile, request, type InboxData, type Snapshot, type Item } from "./inbox";

export function useInbox() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncError, setSyncError] = useState("");
  const active = useRef(false);
  const pending = useRef(new Set<string>());
  const reading = useRef<Set<string> | null>(null);

  const reload = useCallback(async (restored: string[] = []) => {
    // A response can predate a write even when the write finishes first.
    const ignored = new Set(pending.current);
    reading.current = ignored;
    try {
      const result = await request<InboxData>("/api/inbox", { cache: "no-store" });
      if (reading.current !== ignored) return;
      const include = new Set(restored);
      setData(old => reconcile(old, result, ignored, include));
    } finally {
      if (reading.current === ignored) reading.current = null;
    }
  }, []);

  const hide = useCallback((items: Item[]) => {
    const ids = new Set(items.map(item => item.id));
    for (const id of ids) {
      pending.current.add(id);
      reading.current?.add(id);
    }
    setData(old => old && { ...old, items: old.items.filter(item => !ids.has(item.id)) });
  }, []);

  const finish = useCallback((items: Item[], committed: number) => {
    for (const item of items) pending.current.delete(item.id);
    if (committed === items.length) return;
    // Roll back locally even if the network is still unavailable.
    const failed = items.slice(committed);
    setData(old => {
      if (!old) return old;
      const feeds = new Set(old.sources.map(source => source.id));
      const next = old.items.concat(failed.filter(item => feeds.has(item.source_id)));
      next.sort((a,b) => Date.parse(b.published_at ?? b.discovered_at) -
        Date.parse(a.published_at ?? a.discovered_at) || b.id.localeCompare(a.id));
      return { ...old, items: next };
    });
    void reload(failed.map(item => item.id)).catch(() => {});
  }, [reload]);

  const sync = useCallback(async (manual = false) => {
    if (active.current) return;
    active.current = true;
    setRefreshing(true);
    setSyncError("");
    try {
      let loaded = false;
      if (!manual) {
        try { await reload(); loaded = true; }
        catch { /* Retry the inbox after checking feeds. */ }
        if (loaded) setLoading(false);
      }
      const counts = await request<{ refreshed: number; failed: number }>("/api/refresh", { method: "POST" });
      if (!loaded || counts.refreshed || counts.failed) await reload();
    } catch (cause) {
      setSyncError(cause instanceof Error ? cause.message : "Sync failed");
    } finally {
      setLoading(false);
      setRefreshing(false);
      active.current = false;
    }
  }, [reload]);

  useEffect(() => {
    let last = Date.now();
    void sync();
    function onReturn() {
      if (document.visibilityState !== "visible" || Date.now() - last < 30_000 || active.current) return;
      last = Date.now();
      void sync();
    }
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [sync]);

  const items = useMemo(() => data?.items.filter(item => !data.waiting.has(item.id)) ?? [], [data]);
  const sources = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of data?.items ?? []) counts.set(item.source_id, (counts.get(item.source_id) ?? 0) + 1);
    return data?.sources.map(source => ({ ...source, unread_count: counts.get(source.id) ?? 0 })) ?? [];
  }, [data]);
  function reveal() {
    setData(old => old && { ...old, waiting: new Set() });
    window.scrollTo(0, 0);
  }
  return { data, items, sources, hide, finish, reload, sync, reveal, loading, refreshing, syncError, setSyncError };
}
