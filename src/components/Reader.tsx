"use client";

import { useEffect, useRef, useState } from "react";
import { AlignLeft, CheckCheck, ChevronDown, RefreshCw, X } from "lucide-react";
import { FeedSettings } from "./FeedSettings";
import { StoryList, useKeyboardShortcuts } from "./StoryList";
import { checkedLabel } from "./inbox";
import { useInbox } from "./useInbox";
import { useReadingActions } from "./useReadingActions";

const preference = "porto.excerpts.v1";
const keys = [["Next / previous", "J / K"], ["Open in new tab", "O / Enter"], ["Dismiss", "D / E"], ["Undo", "Z"], ["Shortcuts", "?"], ["Close", "Esc"]];

export default function Reader() {
  const inbox = useInbox();
  const { data, items, sources, loading, refreshing, sync, syncError, setSyncError } = inbox;
  const { mark, undo, canUndo, undoing, notice, setNotice, error, setError } = useReadingActions(inbox);
  const [expanded, setExpanded] = useState(false);
  const [panel, setPanel] = useState<"feeds" | "help" | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useKeyboardShortcuts(undo, () => setPanel("help"));

  useEffect(() => {
    try { setExpanded(localStorage.getItem(preference) === "true"); } catch { /* Storage disabled */ }
  }, []);
  useEffect(() => {
    if (panel) dialog.current?.showModal();
  }, [panel]);

  const waiting = data?.waiting.size ?? 0;
  const failures = sources.filter(source => source.error).length;
  const checked = sources.map(source => source.last_checked_at).filter(Boolean).sort().at(-1);
  const status = refreshing ? "Checking feeds…" : checked ? `Last checked ${checkedLabel(checked)}` : "No checks yet";
  const newLabel = `${waiting} new ${waiting === 1 ? "story" : "stories"}`;
  return <main className="reader">
    <a className="skip-link" href="#stories">Skip to stories</a>
    <header className="toolbar">
      <h1>porto</h1>
      <span className="count">{loading ? "Loading…" : data ? `${items.length + waiting} unread` : "Offline"}</span>
      {waiting > 0 && <button className="new" onClick={inbox.reveal}>{newLabel}</button>}
      <div className="tools">
        <button aria-label="Show excerpts" aria-pressed={expanded} title={expanded ? "Hide excerpts" : "Show excerpts"} onClick={() => {
          setExpanded(!expanded);
          try { localStorage.setItem(preference, String(!expanded)); } catch { /* Session only */ }
        }}><AlignLeft size={17}/></button>
        <button aria-label="Refresh feeds" title={`Refresh feeds · ${status}`} onClick={() => void sync(true)} disabled={refreshing}>
          <RefreshCw size={15} className={refreshing ? "spin" : ""}/>
        </button>
        <button className="mark-all" aria-label="Mark all read" title="Mark all displayed stories read" disabled={!items.length}
          onClick={() => mark(items, `Marked ${items.length} read`)}><CheckCheck size={17}/><span>Mark all read</span></button>
        <button className="feeds" aria-haspopup="dialog" onClick={() => setPanel("feeds")}>Feeds
          {failures > 0 && <span className="failures" title="Feeds with errors" aria-label={`${failures} feeds with errors`}>{failures}</span>}
          <ChevronDown size={14}/>
        </button>
      </div>
    </header>
    <section id="stories" aria-label="Unread stories" aria-busy={loading} tabIndex={-1}>
      {loading ? null : items.length ? <StoryList {...{ items, sources, expanded, mark }}/> :
        <div className="empty">
          <h2>{!data ? "Couldn’t load stories." : waiting ? "New stories available" : sources.length ? "All caught up." : "No feeds yet."}</h2>
          {!data ? <button onClick={() => void sync(true)}>Try again</button> :
            waiting ? null :
            sources.length ? <p>{status}</p> : <button onClick={() => setPanel("feeds")}>Add a feed</button>}
        </div>}
    </section>
    <div className="feedback">
      {(error || syncError) && <div role="alert">{error || syncError}
        <button aria-label="Dismiss error" onClick={() => error ? setError("") : setSyncError("")}><X size={15}/></button></div>}
      {notice && <div role="status">{notice.text}
        {notice.action && <button disabled={!canUndo} onClick={undo}>{undoing ? "Undoing…" : canUndo ? "Undo" : "Saving…"}</button>}
        <button aria-label="Dismiss message" onClick={() => setNotice(null)}><X size={14}/></button>
      </div>}
    </div>
    <dialog ref={dialog} aria-labelledby="panel-title" onClose={() => setPanel(null)}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="panel">
        <div className="panel-heading"><h2 id="panel-title">{panel === "feeds" ? `Feeds (${sources.length})` : "Keyboard shortcuts"}</h2>
          <button aria-label="Close" onClick={() => dialog.current?.close()}><X size={18}/></button>
        </div>
        {panel === "feeds" ? <>
          <p>{status}</p><FeedSettings inbox={inbox} help={() => setPanel("help")}/>
        </> : keys.map(([label, key]) => <div className="shortcut" key={label}>{label}<kbd>{key}</kbd></div>)}
      </div>
    </dialog>
  </main>;
}
