// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, test, vi } from "vitest";
import Reader from "../src/components/Reader";

let root: Root;
let unread: string[];
const api = vi.fn(async (url: string, init?: RequestInit) => {
  if (url === "/api/refresh") return Response.json({ refreshed: 0, failed: 0, skipped: 1 });
  if (url === "/api/inbox") return inbox();
  const { ids } = JSON.parse(String(init?.body));
  if (url.endsWith("/undo")) unread = [...ids, ...unread];
  else unread = unread.filter(id => !ids.includes(id));
  return Response.json({ updated: ids.length });
});
function inbox() {
  return Response.json({
    sources: [{ id: "feed", title: "News", unread_count: unread.length }],
    items: unread.map(id => ({ id, source_id: "feed", title: id, url: "https://example.org/" + id,
      summary: "Text " + id, discovered_at: "2026-10-01" })),
    user: { email: "reader@example.org" },
  });
}
const titles = () => Array.from(document.querySelectorAll("article h2"), node => node.textContent);
const click = (selector: string) => act(async () => { document.querySelector<HTMLElement>(selector)!.click(); });
const key = (value: string) => act(async () => {
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true }));
});

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", api);
  vi.stubGlobal("scrollTo", vi.fn());
  localStorage.clear();
  unread = ["C", "B", "A"];
  api.mockClear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(Reader)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test("skips redundant downloads and rapid return checks", async () => {
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(api.mock.calls.map(([url]) => url)).toEqual(["/api/inbox", "/api/refresh"]);
});

test("advances keyboard focus and restores the dismissed item", async () => {
  await key("j");
  expect(document.activeElement?.textContent).toContain("B");
  await key("d");
  expect(titles()).toEqual(["C", "A"]);
  expect(document.activeElement?.textContent).toContain("A");
  await key("z");
  expect(titles()).toEqual(["B", "C", "A"]);
});

test("buffers arrivals and limits bulk actions to displayed items", async () => {
  unread.unshift("D");
  await click('[aria-label="Refresh feeds"]');
  expect(titles()).toEqual(["C", "B", "A"]);
  await click(".mark-all");
  expect(unread).toEqual(["D"]);
  await click(".toolbar .new");
  expect(titles()).toEqual(["D"]);
  await key("z");
  expect(titles()).toHaveLength(4);
});

test("failed writes roll back even when the next reload also fails", async () => {
  api.mockRejectedValueOnce(new Error("Offline")).mockRejectedValueOnce(new Error("Offline"));
  await click(".dismiss-button");
  expect(titles()).toEqual(["C","B","A"]);
  expect(document.querySelector(".feedback [role=alert]")?.textContent).toContain("Offline");
});

test("a stale refresh cannot resurrect a saved dismissal, but another tab can undo it", async () => {
  const stale = inbox();
  const read = Promise.withResolvers<Response>();
  api.mockResolvedValueOnce(Response.json({ refreshed: 1 })).mockReturnValueOnce(read.promise);
  await click('[aria-label="Refresh feeds"]');
  await click(".dismiss-button");
  await act(async () => read.resolve(stale));
  expect(titles()).toEqual(["B","A"]);
  unread.unshift("C");
  await click('[aria-label="Refresh feeds"]');
  await click(".new");
  expect(titles()).toEqual(["C","B","A"]);
});

test("rapid dismissals stay hidden while a save is delayed", async () => {
  const write = Promise.withResolvers<Response>();
  api.mockReturnValueOnce(write.promise);
  await click(".dismiss-button");
  await click(".dismiss-button");
  await click('[aria-label="Refresh feeds"]');
  expect(titles()).toEqual(["A"]);
  expect(unread).toEqual(["C","A"]);
  unread = ["A"];
  await act(async () => write.resolve(Response.json({ updated: 1 })));
  expect(titles()).toEqual(["A"]);
  await key("z");
  expect(titles()).toEqual(["B", "A"]);
});

test("native middle-click records position and persisted excerpt preference", async () => {
  expect(document.querySelector("article p")).toBeNull();
  await click('[aria-label="Show excerpts"]');
  expect(localStorage.getItem("porto.excerpts.v1")).toBe("true");
  const arrow = document.querySelectorAll("a.row-action")[1];
  expect(arrow.getAttribute("target")).toBe("_blank");
  await act(async () => { arrow.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, button: 1 })); });
  expect(JSON.parse(String(api.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
    ids: ["B"], open: { position: 2, excerptsShown: true, eventId: expect.any(String) },
  });
  expect(titles()).toEqual(["C","A"]);
});
