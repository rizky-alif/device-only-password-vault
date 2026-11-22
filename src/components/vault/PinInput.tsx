import { useId, useRef, useState } from "react";

import { PIN_LENGTH } from "@/lib/vault/quick";
import { cn } from "@/lib/utils";

import { noAutofillProps } from "./shared";

/**
 * 6-digit PIN entry. A plain numeric text field (not a password field) sits
 * invisibly over the dots, so browsers and keyboards don't offer saved
 * passwords and the digits are never shown.
 */
export function PinInput({
  value,
  onChange,
  onComplete,
  label,
  disabled,
  autoFocus,
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  label: string;
  disabled?: boolean;
  autoFocus?: boolean;
  invalid?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  return (
    <div className="relative mx-auto w-fit" onClick={() => ref.current?.focus()}>
      <input
        ref={ref}
        id={`pin-${uid}`}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={PIN_LENGTH}
        autoComplete="off"
        {...noAutofillProps(`mpv-pin-${uid}`)}
        aria-label={label}
        aria-invalid={invalid || undefined}
        autoFocus={autoFocus}
        disabled={disabled}
        value={value}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH);
          onChange(v);
          if (v.length === PIN_LENGTH) onComplete?.(v);
        }}
        className="absolute inset-0 z-10 h-full w-full cursor-pointer bg-transparent text-base text-transparent caret-transparent opacity-0 outline-none selection:bg-transparent"
      />
      <div aria-hidden className="flex gap-2 sm:gap-2.5">
        {Array.from({ length: PIN_LENGTH }, (_, i) => {
          const filled = i < value.length;
          const current = focused && !disabled && i === Math.min(value.length, PIN_LENGTH - 1);
          return (
            <div
              key={i}
              className={cn(
                "grid h-13 w-11 place-items-center rounded-xl border border-border bg-surface transition-colors sm:w-12",
                filled && "border-primary/60",
                current && "border-primary ring-2 ring-ring/40",
                invalid && "border-destructive/70",
                disabled && "opacity-60",
              )}
            >
              {filled && <span className="h-3 w-3 rounded-full bg-foreground" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
