import { apiRequest } from "../../shared/lib/apiRequest";
import {
  noteSchema,
  timelineSchema,
  type Note,
  type NoteKind,
  type RecordType,
  type TimelineFilter,
} from "./model";

export interface TimelineApi {
  getTimeline(
    record: { type: RecordType; id: string },
    filter: TimelineFilter,
    after: number | null,
    signal?: AbortSignal,
  ): ReturnType<typeof loadTimeline>;
  addNote(
    record: { type: RecordType; id: string },
    input: { kind: NoteKind; body: string; mentions: string[] },
  ): Promise<Note>;
  updateNote(
    id: string,
    input: { body?: string; pinned?: boolean },
  ): Promise<Note>;
}

function loadTimeline(path: string, signal?: AbortSignal) {
  return apiRequest(path, timelineSchema, { signal });
}

export function createServerTimelineApi(workspaceId: string): TimelineApi {
  const base = `/api/workspaces/${workspaceId}`;
  return {
    getTimeline: (record, filter, after, signal) => {
      const query = new URLSearchParams({ filter });
      if (after !== null) query.set("after", String(after));
      return loadTimeline(
        `${base}/records/${record.type}/${record.id}/timeline?${query}`,
        signal,
      );
    },
    addNote: (record, body) =>
      apiRequest(
        `${base}/records/${record.type}/${record.id}/notes`,
        noteSchema,
        {
          method: "POST",
          trustServerMessage: true,
          body,
        },
      ),
    updateNote: (id, body) =>
      apiRequest(`${base}/notes/${id}`, noteSchema, {
        method: "PATCH",
        trustServerMessage: true,
        body,
      }),
  };
}
