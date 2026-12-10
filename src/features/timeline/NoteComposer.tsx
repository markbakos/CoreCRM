import { useState } from "react";
import { Button } from "../../shared/ui/Button";
import { FormField } from "../../shared/ui/FormField";
import { Notice } from "../../shared/ui/Notice";
import { noteKinds, noteLabel, type NoteKind } from "./model";
import "./timeline.css";

type NoteComposerProps = {
  onAdd: (input: { kind: NoteKind; body: string }) => Promise<void>;
};

/** Writes down a note, a call or a meeting on the record. */
export function NoteComposer({ onAdd }: NoteComposerProps) {
  const [kind, setKind] = useState<NoteKind>("note");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [isPending, setIsPending] = useState(false);
  return (
    <form
      className="note-composer"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!body.trim() || isPending) return;
        setIsPending(true);
        setError("");
        try {
          await onAdd({ kind, body });
          setBody("");
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "Could not save.");
        } finally {
          setIsPending(false);
        }
      }}
    >
      <FormField label="Add to the timeline">
        <textarea
          rows={3}
          maxLength={5000}
          name="note"
          placeholder="What happened? Paste notes from a call or a meeting…"
          disabled={isPending}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </FormField>
      <div className="note-composer-actions">
        <select
          aria-label="Kind of entry"
          value={kind}
          disabled={isPending}
          onChange={(event) => setKind(event.target.value as NoteKind)}
        >
          {noteKinds.map((item) => (
            <option key={item} value={item}>
              {noteLabel[item]}
            </option>
          ))}
        </select>
        <Button type="submit" disabled={isPending || !body.trim()}>
          {isPending ? "Saving…" : `Add ${noteLabel[kind].toLowerCase()}`}
        </Button>
      </div>
      {error && <Notice variant="error">{error}</Notice>}
    </form>
  );
}
