import { useEffect, useRef, useState } from "react";
import { X, Building2 } from "lucide-react";
import { dealSchema, stages, type Deal } from "./model";
type Props = {
  deal: Deal;
  onSave: (deal: Deal) => boolean;
  onClose: () => void;
  error: string | null;
};
export function DealEditor({ deal, onSave, onClose, error }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(deal);
  const [validation, setValidation] = useState("");
  const isDirty = JSON.stringify(deal) !== JSON.stringify(draft);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);
  function handleClose() {
    if (!isDirty || window.confirm("Discard unsaved changes?")) onClose();
  }
  return (
    <dialog
      ref={dialog}
      className="deal-dialog"
      aria-labelledby="editor-title"
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = dealSchema.safeParse(draft);
          if (!parsed.success) {
            setValidation(
              parsed.error.issues[0]?.message ?? "Check your fields.",
            );
            return;
          }
          if (onSave(parsed.data)) onClose();
        }}
      >
        <header className="editor-header">
          <span>
            <Building2 size={18} /> Deal details
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label="Close deal details"
            onClick={handleClose}
          >
            <X size={20} />
          </button>
        </header>
        <div className="editor-body">
          <h2 id="editor-title">{deal.title || "New deal"}</h2>
          <p>Keep the relationship moving forward.</p>
          <label>
            Deal name
            <input
              required
              maxLength={120}
              name="title"
              value={draft.title}
              onChange={(event) =>
                setDraft({ ...draft, title: event.target.value })
              }
            />
          </label>
          <label>
            Company
            <input
              required
              maxLength={100}
              name="company"
              value={draft.company}
              onChange={(event) =>
                setDraft({ ...draft, company: event.target.value })
              }
            />
          </label>
          <label>
            Contact
            <input
              maxLength={100}
              name="contact"
              value={draft.contact}
              onChange={(event) =>
                setDraft({ ...draft, contact: event.target.value })
              }
            />
          </label>
          <div className="form-pair">
            <label>
              Deal value · USD
              <input
                type="number"
                min="0"
                max="100000000"
                step="1"
                required
                name="amount"
                value={draft.amount}
                onChange={(event) =>
                  setDraft({ ...draft, amount: event.target.valueAsNumber })
                }
              />
            </label>
            <label>
              Stage
              <select
                value={draft.stage}
                onChange={(event) => {
                  const stage = dealSchema.shape.stage.parse(
                    event.target.value,
                  );
                  setDraft({ ...draft, stage });
                }}
              >
                {stages.map((stage) => (
                  <option key={stage}>{stage}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Deal owner
            <select
              value={draft.owner}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  owner: dealSchema.shape.owner.parse(event.target.value),
                })
              }
            >
              <option>Alex Morgan</option>
              <option>Jamie Chen</option>
            </select>
          </label>
          <label>
            Next action
            <input
              maxLength={160}
              name="nextAction"
              placeholder="e.g. Follow up on proposal…"
              value={draft.nextAction}
              onChange={(event) =>
                setDraft({ ...draft, nextAction: event.target.value })
              }
            />
          </label>
          <label>
            Notes
            <textarea
              rows={4}
              maxLength={5000}
              name="notes"
              placeholder="Add useful context…"
              value={draft.notes}
              onChange={(event) =>
                setDraft({ ...draft, notes: event.target.value })
              }
            />
          </label>
          {(validation || error) && (
            <p role="alert" className="error">
              {validation || error}
            </p>
          )}
        </div>
        <footer className="editor-footer">
          <button type="button" onClick={handleClose}>
            Cancel
          </button>
          <button className="primary" type="submit">
            Save deal
          </button>
        </footer>
      </form>
    </dialog>
  );
}
