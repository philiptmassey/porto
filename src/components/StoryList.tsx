import { ArrowUpRight, Check } from "lucide-react";
import { useEffect, useRef } from "react";
import { timeLabel, type Item, type Source } from "./inbox";
import type { useReadingActions } from "./useReadingActions";

type Props = {
  items: Item[];
  sources: Source[];
  expanded: boolean;
  mark: ReturnType<typeof useReadingActions>["mark"];
};

export function StoryList({ items, sources, expanded, mark }: Props) {
  const feeds = new Map(sources.map(source => [source.id, source.title]));
  const list = useRef<HTMLDivElement>(null);
  const nextFocus = useRef<number | null>(null);
  useEffect(() => {
    if (nextFocus.current === null) return;
    const index = Math.min(nextFocus.current, items.length - 1);
    list.current?.querySelectorAll<HTMLElement>(".article-open")[index]?.focus({ preventScroll: true });
    nextFocus.current = null;
  }, [items]);

  return <div ref={list} role="list" className="article-list">
    {items.map((item, index) => {
      const title = item.title || "Untitled story";
      const date = item.published_at ?? item.discovered_at;
      function act(open: boolean) {
        if (list.current?.contains(document.activeElement)) nextFocus.current = index;
        mark([item], open ? "Opened" : "Dismissed", open ? {
          eventId: crypto.randomUUID(), position: index + 1, excerptsShown: expanded,
        } : undefined);
      }
      const link = {
        href: item.url, target: "_blank", rel: "noopener noreferrer",
        onClick: () => act(true),
        onAuxClick: (event: React.MouseEvent) => { if (event.button === 1) act(true); },
      };
      return <article role="listitem" key={item.id} className="article-row">
        <a {...link} className="article-open">
          <span className="source-line"><span>{feeds.get(item.source_id) ?? "Unknown feed"}</span>
            <time dateTime={date}>{timeLabel(date)}</time></span>
          <h2>{title}</h2>
          {expanded && item.summary && <p>{item.summary}</p>}
        </a>
        <a {...link} className="row-action" title="Open in new tab" aria-label={`Open ${title} in new tab`}><ArrowUpRight size={18}/></a>
        <button className="row-action dismiss-button" onClick={() => act(false)} aria-label={`Dismiss ${title}`} title="Dismiss story"><Check size={19}/></button>
      </article>;
    })}
  </div>;
}

export function useKeyboardShortcuts(undo: () => void, help: () => void) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement;
      if (target.closest?.("input, textarea, select, [contenteditable=true]")) return;
      if (event.key === "?") { event.preventDefault(); help(); return; }
      if (event.key === "z") { event.preventDefault(); undo(); return; }
      if (target.closest?.("a, button") && !target.closest(".article-open")) return;
      const links = [...document.querySelectorAll<HTMLAnchorElement>(".article-open")];
      if (!links.length) return;
      const current = Math.max(0, links.findIndex(link => link === document.activeElement));
      switch (event.key) {
        case "ArrowDown": case "j": links[Math.min(current + 1, links.length - 1)].focus(); break;
        case "ArrowUp": case "k": links[Math.max(current - 1, 0)].focus(); break;
        case "Enter": case "o": links[current].click(); break;
        case "d": case "e": links[current].parentElement?.querySelector<HTMLButtonElement>(".dismiss-button")?.click(); break;
        default: return;
      }
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, help]);
}
