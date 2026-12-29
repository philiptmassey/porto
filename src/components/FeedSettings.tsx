import { useState } from "react";
import { Trash2 } from "lucide-react";
import { checkedLabel, request } from "./inbox";
import type { useInbox } from "./useInbox";

export function FeedSettings({ inbox, help }: { inbox: ReturnType<typeof useInbox>; help: () => void }) {
  const { sources, reload, data } = inbox;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function change(action: () => Promise<string>) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      setMessage(await action());
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t update feeds");
    } finally { setBusy(false); }
  }
  return <>
    <form className="add-feed" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      void change(async () => {
        await request("/api/sources", { method: "POST", body: JSON.stringify(Object.fromEntries(fields)) });
        form.reset();
        return "Feed added";
      });
    }}>
      <input name="url" type="url" required aria-label="Feed URL" placeholder="Feed URL" disabled={busy}/>
      <input name="title" aria-label="Feed name" placeholder="Name (optional)" disabled={busy}/>
      <button disabled={busy} className="primary">Add</button>
    </form>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="feed-list">
      {sources.map(source => <div className="feed" key={source.id}>
        <div><strong title={source.url}>{source.title}</strong>
          <div>{source.unread_count} unread · Last success {checkedLabel(source.last_success_at)}</div>
          {source.error && <div role="alert">{source.error}</div>}
        </div>
        <button disabled={busy} aria-label={`Remove ${source.title}`} title="Remove feed" onClick={() => {
          if (!window.confirm(`Remove ${source.title} and its ${source.unread_count} unread stories? This can’t be undone.`)) return;
          void change(async () => {
            await request(`/api/sources/${encodeURIComponent(source.id)}`, { method: "DELETE" });
            return "Feed removed";
          });
        }}><Trash2 size={16}/></button>
      </div>)}
    </div>
    <div className="settings-tools">
      <label className="file">{busy ? "Updating…" : "Import OPML"}
        <input type="file" accept=".opml,.xml,text/xml,application/xml" disabled={busy} onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          void change(async () => {
            const result = await request<{ imported: number }>("/api/sources/import", {
              method: "POST", body: JSON.stringify({ opml: await file.text() }),
            });
            if (result.imported) await request("/api/refresh", { method: "POST" });
            return `${result.imported} imported`;
          });
        }}/>
      </label>
      <a href="/api/sources/export">Export OPML</a>
      <button onClick={help}>Shortcuts</button>
    </div>
    <div className="account"><span>{data?.user.email}</span><form action="/auth/signout" method="post"><button>Sign out</button></form></div>
  </>;
}
