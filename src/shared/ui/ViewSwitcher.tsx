import type { ReactNode } from "react";
import { Button } from "./Button";
export type ViewSwitcherProps<T extends string> = {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
};
export function ViewSwitcher<T extends string>({
  label,
  value,
  options,
  onChange,
}: ViewSwitcherProps<T>) {
  return (
    <div className="view-switch" role="group" aria-label={label}>
      {options.map((option) => (
        <Button
          key={option.value}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          {option.label}
        </Button>
      ))}
    </div>
  );
}
