import { ApiError, withUser, json, readJson, validateIds } from "@/lib/data/http";

export async function POST(request: Request): Promise<Response> {
  return withUser(request, async ({ supabase }) => {
    const body = await readJson(request);
    const ids = validateIds(body.ids);

    if (body.open !== undefined) {
      const open = body.open;
      if (ids.length !== 1 || !open || typeof open !== "object" || !("eventId" in open)
        || !("position" in open) || !("excerptsShown" in open)) {
        throw new ApiError("An open event requires one story and its inbox context");
      }
      const [eventId] = validateIds([open.eventId]);
      const { position, excerptsShown } = open;
      if (typeof position !== "number" || !Number.isInteger(position) || position < 1 || position > 2_147_483_647
        || typeof excerptsShown !== "boolean") {
        throw new ApiError("Invalid open event context");
      }
      const { data, error } = await supabase.rpc("open_inbox_item", {
        p_item_id: ids[0], p_event_id: eventId, p_inbox_position: position, p_excerpts_shown: excerptsShown,
      });
      if (error) throw new Error(error.message);
      return json({ updated: Number(data ?? 0) });
    }

    if (ids.length === 0) return json({ updated: 0 });
    const { data, error } = await supabase.rpc("mark_items_seen", { p_ids: ids });
    if (error) throw new Error(error.message);
    return json({ updated: Number(data ?? 0) });
  });
}
