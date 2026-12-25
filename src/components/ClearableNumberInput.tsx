import React, { useEffect, useState } from 'react';

export interface ClearableNumberInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
  value: number;
  onValueChange: (next: number) => void;
  /** Allow negative signed numbers (e.g., round-off -0.45, refunds). Defaults to false. */
  allowNegative?: boolean;
  /** Show empty string instead of "0" when not focused and value is 0. Defaults to true. */
  emptyWhenZero?: boolean;
}

/**
 * Controlled numeric input that lets users cleanly clear "0", avoid "050" prefixes,
 * type decimals like "1.25" or ".5", and optionally type signed negatives like "-0.45".
 */
export const ClearableNumberInput: React.FC<ClearableNumberInputProps> = ({
  value,
  onValueChange,
  allowNegative = false,
  emptyWhenZero = true,
  placeholder = '0',
  onFocus,
  onBlur,
  className = '',
  ...rest
}) => {
  const formatDisplay = (n: number) => {
    if (!Number.isFinite(n)) return '';
    if (n === 0 && emptyWhenZero) return '';
    return String(n);
  };

  const [text, setText] = useState<string>(() => formatDisplay(value));
  const [focused, setFocused] = useState(false);

  // Sync external updates (e.g., OCR extraction, auto-calculated row total, bill switch)
  // without clobbering the user's in-progress typing (like "", "-", or "12.").
  useEffect(() => {
    if (focused) {
      if (text === '' || text === '-' || text === '.' || text === '-.') {
        if (value === 0) return;
      }
      const parsed = Number(text);
      if (Number.isFinite(parsed) && parsed === value) return;
    }
    setText(formatDisplay(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused, emptyWhenZero]);

  const regex = allowNegative ? /^-?\d*(?:\.\d*)?$/ : /^\d*(?:\.\d*)?$/;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw === '') {
      setText('');
      onValueChange(0);
      return;
    }
    // Strip leading zeros like "05" -> "5" while preserving "0." and "-0."
    const cleaned = allowNegative
      ? raw.replace(/^(-?)0+(\d)/, '$1$2')
      : raw.replace(/^0+(\d)/, '$1');

    if (!regex.test(cleaned)) return;
    setText(cleaned);

    if (cleaned === '-' || cleaned === '.' || cleaned === '-.') {
      return;
    }
    const num = Number(cleaned);
    if (Number.isFinite(num)) {
      onValueChange(num);
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(true);
    if (value === 0 && !emptyWhenZero) {
      setText('');
    } else if (e.target.value === '0') {
      e.target.select();
    }
    onFocus?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(false);
    const num = Number(text);
    if (text === '' || text === '-' || text === '.' || text === '-.' || !Number.isFinite(num)) {
      onValueChange(0);
      setText(formatDisplay(0));
    } else {
      onValueChange(num);
      setText(formatDisplay(num));
    }
    onBlur?.(e);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      placeholder={placeholder}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className={className}
    />
  );
};
