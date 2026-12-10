import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { Button, IconButton } from "./Button";
import "./toast.css";

type ToastInput = {
  message: string;
  /** One follow-up choice, for example Undo. The toast closes when it is used. */
  action?: { label: string; onAction: () => void };
  /** How long it stays, in milliseconds. Longer for a message that offers to undo something big. */
  durationMs?: number;
};
type ToastItem = ToastInput & { id: number };

const lifetime = 8000;
const ToastContext = createContext<((toast: ToastInput) => void) | undefined>(
  undefined,
);

export function useToast() {
  const value = useContext(ToastContext);
  if (!value) throw new Error("useToast must be used inside ToastProvider.");
  return value;
}

function ToastView({
  toast,
  onDismiss,
}: {
  toast: ToastItem;
  onDismiss: (id: number) => void;
}) {
  const [isPaused, setIsPaused] = useState(false);
  useEffect(() => {
    if (isPaused) return;
    const timer = window.setTimeout(
      () => onDismiss(toast.id),
      toast.durationMs ?? lifetime,
    );
    return () => window.clearTimeout(timer);
  }, [isPaused, onDismiss, toast.id, toast.durationMs]);
  return (
    <li
      className="ui-toast"
      onPointerEnter={() => setIsPaused(true)}
      onPointerLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
    >
      <span>{toast.message}</span>
      {toast.action && (
        <Button
          variant="text"
          size="sm"
          onClick={() => {
            toast.action?.onAction();
            onDismiss(toast.id);
          }}
        >
          {toast.action.label}
        </Button>
      )}
      <IconButton aria-label="Dismiss" onClick={() => onDismiss(toast.id)}>
        <X size={16} aria-hidden="true" />
      </IconButton>
    </li>
  );
}

/** Short messages that fix themselves to the corner and fade after a few seconds. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const dismiss = useCallback(
    (id: number) => setToasts((all) => all.filter((item) => item.id !== id)),
    [],
  );
  const show = useCallback(
    (toast: ToastInput) =>
      setToasts((all) => [
        ...all.slice(-2),
        { ...toast, id: Date.now() + Math.random() },
      ]),
    [],
  );
  const value = useMemo(() => show, [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <ul
        className="ui-toast-region"
        aria-live="polite"
        aria-label="Notifications"
      >
        {toasts.map((toast) => (
          <ToastView key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </ul>
    </ToastContext.Provider>
  );
}
