import { guardNavigation } from "../lib/navigationGuard";
import {
  useEffect,
  useId,
  useRef,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { IconButton } from "./Button";

export type EditorDialogProps = Omit<
  ComponentPropsWithoutRef<"dialog">,
  "children" | "title" | "open" | "onClose" | "onCancel"
> & {
  title: string;
  description?: string;
  isDirty: boolean;
  onClose: () => void;
  children: ReactNode;
};

export function EditorDialog({
  title,
  description,
  isDirty,
  onClose,
  children,
  className = "",
  ...props
}: EditorDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, []);

  useEffect(() => {
    if (!isDirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    const removeGuard = guardNavigation(() =>
      window.confirm("Discard unsaved changes?"),
    );
    return () => {
      window.removeEventListener("beforeunload", warn);
      removeGuard();
    };
  }, [isDirty]);

  function handleClose() {
    if (!isDirty || window.confirm("Discard unsaved changes?")) onClose();
  }

  return (
    <dialog
      {...props}
      ref={dialog}
      className={`editor-dialog ${className}`.trim()}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
    >
      <header className="editor-header">
        <h2 id={titleId}>{title}</h2>
        <IconButton aria-label="Close editor" onClick={handleClose}>
          <X size={20} aria-hidden="true" />
        </IconButton>
      </header>
      <div className="editor-body">
        {description && <p id={descriptionId}>{description}</p>}
        {children}
      </div>
    </dialog>
  );
}
