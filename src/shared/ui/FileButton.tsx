import type { ChangeEvent } from "react";

type FileButtonProps = {
  label: string;
  accept: string;
  isDisabled?: boolean;
  onFile: (file: File) => void;
};

/** A button that opens the file picker. The native input stays for keyboard and screen reader users. */
export function FileButton({
  label,
  accept,
  isDisabled,
  onFile,
}: FileButtonProps) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file) onFile(file);
  }
  return (
    <label className="ui-button-link" aria-disabled={isDisabled || undefined}>
      {label}
      <input
        type="file"
        accept={accept}
        disabled={isDisabled}
        className="ui-visually-hidden"
        onChange={handleChange}
      />
    </label>
  );
}
