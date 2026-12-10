import { CheckboxGroup } from "../../shared/ui/CheckboxGroup";
import { FormField } from "../../shared/ui/FormField";
import { CheckboxField } from "../../shared/ui/ToolbarFields";
import { minorDigits } from "../../shared/lib/money";
import { moneyToText, type FieldContext } from "./format";
import type { CustomField, CustomValues } from "./model";

type CustomFieldInputProps = FieldContext & {
  field: CustomField;
  value: unknown;
  defaultCurrency: string;
  disabled?: boolean;
  onChange: (value: unknown) => void;
};

/** One input for one custom field, typed by the field: the value is `null` when it is empty. */
export function CustomFieldInput({
  field,
  value,
  members,
  defaultCurrency,
  disabled,
  onChange,
}: CustomFieldInputProps) {
  const label = field.required ? `${field.label} (required)` : field.label;
  const hint = field.help ?? undefined;
  const common = { disabled, name: `custom.${field.key}` };
  const text = (type: "text" | "url" | "email" | "tel" | "date") => (
    <FormField label={label} hint={hint}>
      <input
        {...common}
        type={type}
        maxLength={field.type === "text" ? 500 : 2000}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value || null)}
      />
    </FormField>
  );
  const choices = (field.options.choices ?? []).filter(
    (choice) => !choice.archived || choice.id === value,
  );
  switch (field.type) {
    case "longtext":
      return (
        <FormField label={label} hint={hint}>
          <textarea
            {...common}
            rows={3}
            maxLength={5000}
            value={typeof value === "string" ? value : ""}
            onChange={(event) => onChange(event.target.value || null)}
          />
        </FormField>
      );
    case "url":
      return text("url");
    case "email":
      return text("email");
    case "phone":
      return text("tel");
    case "date":
      return text("date");
    case "number":
      return (
        <FormField label={label} hint={hint}>
          <input
            {...common}
            type="number"
            inputMode="decimal"
            step={
              field.options.decimals ? 10 ** -field.options.decimals : "any"
            }
            value={typeof value === "number" ? String(value) : ""}
            onChange={(event) =>
              onChange(
                event.target.value === "" ? null : Number(event.target.value),
              )
            }
          />
        </FormField>
      );
    case "money": {
      const currency = field.options.currency ?? defaultCurrency;
      const digits = minorDigits(currency);
      return (
        <FormField label={`${label} · ${currency}`} hint={hint}>
          <input
            {...common}
            type="number"
            inputMode="decimal"
            min={0}
            step={10 ** -digits}
            value={moneyToText(value)}
            onChange={(event) =>
              onChange(
                event.target.value === ""
                  ? null
                  : {
                      amountMinor: Math.round(
                        Number(event.target.value) * 10 ** digits,
                      ),
                      currency,
                    },
              )
            }
          />
        </FormField>
      );
    }
    case "checkbox":
      return (
        <CheckboxField
          label={label}
          disabled={disabled}
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
        />
      );
    case "choice":
      return (
        <FormField label={label} hint={hint}>
          <select
            {...common}
            value={typeof value === "string" ? value : ""}
            onChange={(event) => onChange(event.target.value || null)}
          >
            <option value="">Not set</option>
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
          </select>
        </FormField>
      );
    case "multichoice": {
      const selected = Array.isArray(value) ? (value as string[]) : [];
      return (
        <CheckboxGroup legend={label} disabled={disabled}>
          {choices.map((choice) => (
            <CheckboxField
              key={choice.id}
              label={choice.label}
              checked={selected.includes(choice.id)}
              onChange={(event) => {
                const next = event.target.checked
                  ? [...selected, choice.id]
                  : selected.filter((id) => id !== choice.id);
                onChange(next.length ? next : null);
              }}
            />
          ))}
        </CheckboxGroup>
      );
    }
    case "user":
      return (
        <FormField label={label} hint={hint}>
          <select
            {...common}
            value={typeof value === "string" ? value : ""}
            onChange={(event) => onChange(event.target.value || null)}
          >
            <option value="">Nobody</option>
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.name}
              </option>
            ))}
          </select>
        </FormField>
      );
    default:
      return text("text");
  }
}

type CustomFieldInputsProps = FieldContext & {
  fields: readonly CustomField[];
  values: CustomValues;
  defaultCurrency: string;
  disabled?: boolean;
  onChange: (values: CustomValues) => void;
};

/** The inputs for every active custom field of a record, in the order admins set. */
export function CustomFieldInputs({
  fields,
  values,
  onChange,
  ...rest
}: CustomFieldInputsProps) {
  return fields
    .filter((field) => !field.archivedAt)
    .map((field) => (
      <CustomFieldInput
        key={field.id}
        field={field}
        value={values[field.key] ?? null}
        onChange={(value) => onChange({ ...values, [field.key]: value })}
        {...rest}
      />
    ));
}

/**
 * What to send for a record's custom fields: active fields only, since archived ones keep their
 * stored value. A field nobody has filled in is left out, so a new record gets its default.
 */
export function activeValues(
  fields: readonly CustomField[],
  values: CustomValues,
  stored: CustomValues = {},
): CustomValues {
  return Object.fromEntries(
    fields
      .filter((field) => !field.archivedAt)
      .filter((field) => values[field.key] != null || field.key in stored)
      .map((field) => [field.key, values[field.key] ?? null]),
  );
}
