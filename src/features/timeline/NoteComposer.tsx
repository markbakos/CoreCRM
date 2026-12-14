import { useState } from "react";
import { Button } from "../../shared/ui/Button";
import { FormField } from "../../shared/ui/FormField";
import { Notice } from "../../shared/ui/Notice";
import { noteKinds, noteLabel, type NoteKind } from "./model";
import "./timeline.css";

type NoteComposerProps = {
  onAdd: (input: {
    kind: NoteKind;
    body: string;
    mentions: string[];
  }) => Promise<void>;
  /** The people who can be mentioned; the picker is hidden without any. */
  people?: readonly { userId: string; name: string }[];
};

/** A mention counts only while its `@Name` is still in the text. */
export function mentionedIn(
  body: string,
  people: readonly { userId: string; name: string }[],
) {
  return people
    .filter((person) => body.includes(`@${person.name}`))
    .map((person) => person.userId);
}

/** Writes down a note, a call or a meeting on the record. */
export function NoteComposer({ onAdd, people = [] }: NoteComposerProps) {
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
          await onAdd({ kind, body, mentions: mentionedIn(body, people) });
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
        {people.length > 0 && (
          <select
            aria-label="Mention someone"
            value=""
            disabled={isPending}
            onChange={(event) => {
              const person = people.find(
                (p) => p.userId === event.target.value,
              );
              if (person)
                setBody(
                  (text) =>
                    `${text}${text && !/\s$/.test(text) ? " " : ""}@${person.name} `,
                );
            }}
          >
            <option value="">Mention…</option>
            {people.map((person) => (
              <option key={person.userId} value={person.userId}>
                {person.name}
              </option>
            ))}
          </select>
        )}
        <Button type="submit" disabled={isPending || !body.trim()}>
          {isPending ? "Saving…" : `Add ${noteLabel[kind].toLowerCase()}`}
        </Button>
      </div>
      {error && <Notice variant="error">{error}</Notice>}
    </form>
  );
}
