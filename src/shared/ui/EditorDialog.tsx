import { guardNavigation } from "../lib/navigationGuard";
import {
  useEffect,
  useId,
  useRef,
  type ComponentPropsWithoutRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { IconButton } from "./Button";

export type EditorDialogProps = Omit<
  ComponentPropsWithoutRef<"dialog">,
  "children" | "title" | "open" | "onClose" | "onCancel"
> & {
  title: string;
  context?: string;
  description?: string;
  isDirty: boolean;
  isBusy?: boolean;
  onClose: () => void;
  children: ReactNode;
};

export function EditorDialog({
  title,
  context,
  description,
  isDirty,
  isBusy = false,
  onClose,
  children,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  className = "",
  ...props
}: EditorDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const backdropPointer = useRef<number | null>(null);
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
    if (!isDirty && !isBusy) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    const removeGuard = guardNavigation(
      () => !isBusy && window.confirm("Discard unsaved changes?"),
    );
    return () => {
      window.removeEventListener("beforeunload", warn);
      removeGuard();
    };
  }, [isDirty, isBusy]);

  function handleClose() {
    if (isBusy) return;
    if (!isDirty || window.confirm("Discard unsaved changes?")) onClose();
  }

  function isOutsideDialog(event: ReactPointerEvent<HTMLDialogElement>) {
    const { left, right, top, bottom } =
      event.currentTarget.getBoundingClientRect();
    return (
      event.target === event.currentTarget &&
      (event.clientX < left ||
        event.clientX > right ||
        event.clientY < top ||
        event.clientY > bottom)
    );
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDialogElement>) {
    onPointerDown?.(event);
    backdropPointer.current =
      !event.defaultPrevented &&
      event.isPrimary &&
      event.button === 0 &&
      isOutsideDialog(event)
        ? event.pointerId
        : null;
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDialogElement>) {
    onPointerUp?.(event);
    const shouldClose =
      !event.defaultPrevented &&
      backdropPointer.current === event.pointerId &&
      event.isPrimary &&
      event.button === 0 &&
      isOutsideDialog(event);
    backdropPointer.current = null;
    if (shouldClose) handleClose();
  }

  return (
    <dialog
      {...props}
      ref={dialog}
      className={`editor-dialog ${className}`.trim()}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      aria-busy={isBusy}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={(event) => {
        onPointerCancel?.(event);
        backdropPointer.current = null;
      }}
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
    >
      <header className="editor-header">
        <div className="editor-heading">
          <h2 id={titleId}>{title}</h2>
          {context && <p className="editor-context">{context}</p>}
        </div>
        <IconButton
          aria-label="Close editor"
          onClick={handleClose}
          disabled={isBusy}
        >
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

export type EditorFooterProps = ComponentPropsWithoutRef<"footer"> & {
  error?: string | null;
};

export function EditorFooter({
  error,
  children,
  className = "",
  ...props
}: EditorFooterProps) {
  return (
    <footer {...props} className={`editor-footer ${className}`.trim()}>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {children}
    </footer>
  );
}

export type EditorContentProps = ComponentPropsWithoutRef<"div">;

export function EditorContent({
  className = "",
  ...props
}: EditorContentProps) {
  return <div {...props} className={`editor-content ${className}`.trim()} />;
}
