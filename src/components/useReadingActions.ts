import { useEffect, useState } from "react";
import { request, type Item } from "./inbox";
import type { useInbox } from "./useInbox";

type Operation = { ids: string[]; savedAt: number | null; label: string };
type Open = { eventId: string; position: number; excerptsShown: boolean };
const day = 86_400_000;

export function useReadingActions({ hide, finish, reload }: ReturnType<typeof useInbox>) {
  const [history, setHistory] = useState<Operation[]>([]);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ text: string; action?: Operation } | null>(null);
  const [now, setNow] = useState(Date.now);
  const latest = history.at(-1);
  useEffect(() => {
    if (!notice || notice.action?.savedAt === null) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!latest?.savedAt) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, latest.savedAt + day - Date.now()));
    return () => clearTimeout(timer);
  }, [latest]);

  async function mark(items: Item[], label: string, open?: Open) {
    if (!items.length) return;
    hide(items);
    const operation: Operation = { ids: items.map(item => item.id), label, savedAt: null };
    setHistory(old => [...old, operation].slice(-10));
    setNotice({ text: label, action: operation });
    let committed = 0;
    try {
      for (let i = 0; i < items.length; i += 5000) {
        const ids = operation.ids.slice(i, i + 5000);
        await request("/api/items/seen", {
          method: "POST", body: JSON.stringify({ ids, open }), keepalive: ids.length <= 1000,
        });
        committed += ids.length;
      }
    } catch (cause) {
      setError(`Couldn’t save ${items.length - committed === 1 ? 'this change' : 'all changes'}. ${cause instanceof Error ? cause.message : ""}`);
    } finally {
      finish(items, committed);
      const saved = { ...operation, ids: operation.ids.slice(0, committed), savedAt: Date.now() };
      setHistory(old => old.flatMap(entry => entry !== operation ? [entry] : committed ? [saved] : []));
      setNotice(old => old?.action !== operation ? old : committed ? { text: label, action: saved } : null);
    }
  }

  async function undo() {
    if (!latest?.savedAt || Date.now() - latest.savedAt >= day || undoing) return;
    setUndoing(true);
    setError("");
    let processed = 0;
    let restored = 0;
    try {
      for (let i = 0; i < latest.ids.length; i += 5000) {
        const ids = latest.ids.slice(i, i + 5000);
        const result = await request<{ updated: number }>("/api/items/undo", {
          method: "POST", body: JSON.stringify({ ids }),
        });
        processed += ids.length;
        restored += result.updated;
      }
      setNotice(old => old?.action && old.action !== latest ? old : { text: restored === 1 && processed === 1 ? "Story restored" : restored ? `Restored ${restored} of ${processed}` : "Undo expired" });
    } catch {
      setError("Couldn’t finish undoing. Try again.");
    } finally {
      if (processed) {
        const rest = latest.ids.slice(processed);
        setHistory(old => old.flatMap(entry => entry !== latest ? [entry] : rest.length ? [{ ...latest, ids: rest }] : []));
        try { await reload(latest.ids.slice(0, processed)); }
        catch { setError("Undo saved. Refresh to reload your stories."); }
      }
      setUndoing(false);
    }
  }

  return { mark, undo, undoing, canUndo: !!latest?.savedAt && now - latest.savedAt < day && !undoing,
    notice, setNotice, error, setError };
}
