import { useRef } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, IconButton } from "../../shared/ui/Button";
import { FormRow } from "../../shared/ui/FormField";
import { Actions } from "../../shared/ui/Stack";
import { Hint } from "../../shared/ui/Notice";
import { maxMethods, type ContactMethod } from "./model";

type MethodsFieldProps = {
  value: readonly ContactMethod[];
  disabled?: boolean;
  onChange: (methods: ContactMethod[]) => void;
};

const labels: ContactMethod["label"][] = ["work", "home", "mobile", "other"];

/** More emails and phone numbers for one contact, beyond the main ones. */
export function MethodsField({ value, disabled, onChange }: MethodsFieldProps) {
  // Rows have no id of their own; these keep a row's inputs with it when another is removed.
  const keys = useRef<string[]>([]);
  while (keys.current.length < value.length)
    keys.current.push(crypto.randomUUID());
  keys.current.length = value.length;
  const replace = (index: number, next: ContactMethod) =>
    onChange(value.map((item, at) => (at === index ? next : item)));
  return (
    <>
      {value.length === 0 && <Hint>No other emails or phone numbers.</Hint>}
      {value.map((method, index) => (
        <FormRow
          key={keys.current[index]}
          role="group"
          aria-label={`Contact detail ${index + 1}`}
        >
          <select
            aria-label="Kind"
            disabled={disabled}
            value={method.kind}
            onChange={(event) =>
              replace(index, {
                ...method,
                kind: event.target.value as ContactMethod["kind"],
              })
            }
          >
            <option value="email">Email</option>
            <option value="phone">Phone</option>
          </select>
          <select
            aria-label="Label"
            disabled={disabled}
            value={method.label}
            onChange={(event) =>
              replace(index, {
                ...method,
                label: event.target.value as ContactMethod["label"],
              })
            }
          >
            {labels.map((label) => (
              <option key={label} value={label}>
                {label[0]!.toUpperCase() + label.slice(1)}
              </option>
            ))}
          </select>
          <input
            aria-label={
              method.kind === "email" ? "Email address" : "Phone number"
            }
            type={method.kind === "email" ? "email" : "tel"}
            maxLength={254}
            disabled={disabled}
            value={method.value}
            onChange={(event) =>
              replace(index, { ...method, value: event.target.value })
            }
          />
          <IconButton
            aria-label={`Remove ${method.kind} ${method.value}`.trim()}
            disabled={disabled}
            onClick={() => {
              keys.current.splice(index, 1);
              onChange(value.filter((_, at) => at !== index));
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
          </IconButton>
        </FormRow>
      ))}
      <Actions>
        <Button
          disabled={disabled || value.length >= maxMethods}
          onClick={() =>
            onChange([...value, { kind: "email", label: "work", value: "" }])
          }
        >
          <Plus size={16} aria-hidden="true" />
          Add email or phone
        </Button>
      </Actions>
    </>
  );
}
