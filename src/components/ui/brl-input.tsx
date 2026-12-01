"use client";

import { useEffect, useState } from "react";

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
  const [text, setText] = useState(() => format(value));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setText(format(value));
  }, [value, editing]);

  return (
    <input
      id={id}
      className={className}
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      value={editing ? text : `R$ ${text}`}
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
