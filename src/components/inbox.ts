export type Source = {
  id: string; title: string; url: string; folder: string | null; site_url: string | null;
  error: string | null; last_checked_at: string | null; last_success_at: string | null; unread_count: number;
};
export type Item = { id: string; source_id: string; title: string; url: string; summary: string | null; published_at: string | null; discovered_at: string };
export type InboxData = { sources: Source[]; items: Item[]; user: { email: string } };
export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers } });
  if (response.status === 401) { window.location.assign("/login"); throw new Error("Your session has ended. Sign in again to continue."); }
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try { const body = await response.json(); if (body.error) message = body.error; } catch { /* response may not contain JSON */ }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export function timeLabel(value: string | null) {
  if (!value) return "Recently";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "Recently";
  const elapsed = Date.now() - date.valueOf();
  if (elapsed < 60_000) return "Just now";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  return shortDate.format(date);
}


export type Snapshot = InboxData & { waiting: Set<string> };

export function reconcile(old: Snapshot | null, incoming: InboxData, ignored: Set<string>, restored: Set<string>) {
  const items = incoming.items.filter(item => !ignored.has(item.id));
  const previous = new Set(old?.items.map(item => item.id));
  const waiting = new Set<string>();
  if (old && old.items.length) {
    for (const item of items) {
      if (!restored.has(item.id) && (!previous.has(item.id) || old.waiting.has(item.id))) waiting.add(item.id);
    }
  }
  return { ...incoming, items, waiting };
}

export function checkedLabel(value: string | null) {
  return value ? new Date(value).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }) : "Never";
}
