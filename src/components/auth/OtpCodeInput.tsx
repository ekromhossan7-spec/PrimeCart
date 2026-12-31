import React, { useRef } from "react";
import { cn } from "@/lib/utils";

interface OtpCodeInputProps {
  value: string;
  onChange: (value: string) => void;
  length?: number;
  disabled?: boolean;
  className?: string;
}

const OtpCodeInput: React.FC<OtpCodeInputProps> = ({
  value,
  onChange,
  length = 6,
  disabled = false,
  className,
}) => {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, idx) => value[idx] || "");

  const updateDigit = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) {
      const next = digits.slice();
      next[index] = "";
      onChange(next.join(""));
      return;
    }

    // Handle multi-digit paste or mobile autofill
    if (clean.length > 1) {
      const next = digits.slice();
      for (let i = 0; i < clean.length && index + i < length; i++) {
        next[index + i] = clean[i];
      }
      onChange(next.join("").slice(0, length));
      const focusIdx = Math.min(length - 1, index + clean.length);
      inputsRef.current[focusIdx]?.focus();
      return;
    }

    const next = digits.slice();
    next[index] = clean[0];
    onChange(next.join(""));
    if (index < length - 1) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      e.preventDefault();
      const next = digits.slice();
      next[index - 1] = "";
      onChange(next.join(""));
      inputsRef.current[index - 1]?.focus();
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      inputsRef.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < length - 1) {
      e.preventDefault();
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handlePaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    e.preventDefault();
    const startIdx = pasted.length >= length ? 0 : index;
    const next = digits.slice();
    for (let i = 0; i < pasted.length && startIdx + i < length; i++) {
      next[startIdx + i] = pasted[i];
    }
    onChange(next.join("").slice(0, length));
    const focusIdx = Math.min(length - 1, startIdx + pasted.length - 1);
    inputsRef.current[focusIdx]?.focus();
  };

  return (
    <div className={cn("flex items-center justify-center gap-2 sm:gap-2.5", className)} role="group" aria-label="One-time verification code">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            inputsRef.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={length}
          value={digit}
          disabled={disabled}
          aria-label={`Digit ${index + 1}`}
          onChange={(e) => updateDigit(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={(e) => handlePaste(index, e)}
          onFocus={(e) => e.currentTarget.select()}
          className={cn(
            "h-12 w-10 sm:h-13 sm:w-12 rounded-xl border bg-background text-center text-lg sm:text-xl font-bold tabular-nums text-foreground transition-all",
            "border-input focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20",
            digit && "border-primary/60 bg-primary/5",
            disabled && "opacity-60 cursor-not-allowed"
          )}
        />
      ))}
    </div>
  );
};

export default OtpCodeInput;
