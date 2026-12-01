"use client";

import { useState } from "react";

/** Editable BRL amount with pt-BR grouping. The stored value stays a plain number. */
export function BrlInput({
  value,
  onChange,
  ariaLabel,
  min = 0,
  id,
  className,
}: {
  value: number;
  onChange: (value: number) => void;
  ariaLabel?: string;
  min?: number;
  id?: string;
  className?: string;
}) {
  const format = (amount: number) =>
    Number.isFinite(amount) ? Math.round(amount).toLocaleString("pt-BR") : "";
  const [text, setText] = useState(() => String(Math.round(value)));
  const [editing, setEditing] = useState(false);
  const formatted = format(value);

  return (
    <input
      id={id}
      className={className}
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      value={editing ? text : `R$ ${formatted}`}
      onFocus={() => {
        setEditing(true);
        setText(Number.isFinite(value) ? String(Math.round(value)) : "");
      }}
      onBlur={() => {
        setEditing(false);
        setText(format(value));
      }}
      onChange={(event) => {
        const digits = event.target.value.replace(/[^\d]/g, "").slice(0, 15);
        const amount = digits ? Math.max(min, Number(digits)) : min;
        setText(digits ? Number(digits).toLocaleString("pt-BR") : "");
        onChange(amount);
      }}
    />
  );
}
