import { useState } from "react";
import { Pin, PinOff } from "lucide-react";
import { Button, IconButton } from "../../shared/ui/Button";
import { Chip } from "../../shared/ui/Chip";
import { Notice } from "../../shared/ui/Notice";
import { noteLabel, type NoteKind } from "./model";
import "./timeline.css";

type NoteBodyProps = {
  note: {
    id: string;
    kind: NoteKind;
    body: string;
    pinned: boolean;
    editedAt: string | null;
  };
  canEdit: boolean;
  onChange: (
    id: string,
    input: { body?: string; pinned?: boolean },
  ) => Promise<void>;
};

/** A note with its kind, an edit box for people allowed to change it, and a pin. */
export function NoteBody({ note, canEdit, onChange }: NoteBodyProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function run(input: { body?: string; pinned?: boolean }) {
    setError("");
    try {
      await onChange(note.id, input);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save.");
      return false;
    }
  }
  if (draft !== null)
    return (
      <form
        className="note-edit"
        onSubmit={async (event) => {
          event.preventDefault();
          if (draft.trim() && (await run({ body: draft }))) setDraft(null);
        }}
      >
        <textarea
          aria-label="Edit note"
          rows={4}
          maxLength={5000}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="note-composer-actions">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!draft.trim()}
          >
            Save note
          </Button>
          <Button size="sm" onClick={() => setDraft(null)}>
            Cancel
          </Button>
        </div>
        {error && <Notice variant="error">{error}</Notice>}
      </form>
    );
  return (
    <div className="note-body">
      <p>
        <Chip>{noteLabel[note.kind]}</Chip>{" "}
        {note.editedAt && <span className="note-edited">edited</span>}
      </p>
      <p className="note-text">{note.body}</p>
      <div className="note-actions">
        {canEdit && (
          <Button variant="text" size="sm" onClick={() => setDraft(note.body)}>
            Edit
          </Button>
        )}
        <IconButton
          size="sm"
          aria-label={note.pinned ? "Unpin note" : "Pin note to the top"}
          aria-pressed={note.pinned}
          onClick={() => void run({ pinned: !note.pinned })}
        >
          {note.pinned ? (
            <PinOff size={14} aria-hidden="true" />
          ) : (
            <Pin size={14} aria-hidden="true" />
          )}
        </IconButton>
      </div>
      {error && <Notice variant="error">{error}</Notice>}
    </div>
  );
}
