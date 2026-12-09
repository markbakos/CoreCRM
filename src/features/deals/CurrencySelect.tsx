import type { ComponentPropsWithoutRef } from "react";

const common = [
  "USD",
  "EUR",
  "GBP",
  "CAD",
  "AUD",
  "JPY",
  "CHF",
  "INR",
  "CNY",
  "BRL",
  "MXN",
  "SEK",
  "NOK",
  "DKK",
  "NZD",
  "SGD",
  "ZAR",
  "PLN",
];
const all = Intl.supportedValuesOf("currency");
const names = new Intl.DisplayNames(undefined, { type: "currency" });

function label(code: string) {
  return `${code} · ${names.of(code) ?? code}`;
}

export type CurrencySelectProps = Omit<
  ComponentPropsWithoutRef<"select">,
  "value" | "onChange" | "children"
> & {
  value: string;
  onValueChange: (currency: string) => void;
};

export function CurrencySelect({
  value,
  onValueChange,
  ...props
}: CurrencySelectProps) {
  const others = all.filter((code) => !common.includes(code));
  return (
    <select
      {...props}
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
    >
      <optgroup label="Common">
        {common.map((code) => (
          <option key={code} value={code}>
            {label(code)}
          </option>
        ))}
      </optgroup>
      <optgroup label="All currencies">
        {others.map((code) => (
          <option key={code} value={code}>
            {label(code)}
          </option>
        ))}
      </optgroup>
    </select>
  );
}
