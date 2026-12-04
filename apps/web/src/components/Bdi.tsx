import type { ReactNode } from 'react';
import { formatPaisaAsPkr, toAsciiDigits } from '@haqguard/core';

export function BdiNum({
  children,
  className = ''
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <bdi dir="ltr" className={`num-ltr inline-block ${className}`.trim()}>
      {children}
    </bdi>
  );
}

export function PkrAmount({
  paisa,
  showDecimals = false,
  className = ''
}: {
  paisa: number;
  showDecimals?: boolean;
  className?: string;
}) {
  return (
    <BdiNum className={className}>{formatPaisaAsPkr(paisa, showDecimals)}</BdiNum>
  );
}

export interface NumericInputProps {
  id: string;
  value: string;
  onChangeValue: (normalizedAscii: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  allowSigned?: boolean;
  integerOnly?: boolean;
}

export function NumericInput({
  id,
  value,
  onChangeValue,
  placeholder,
  className = '',
  ariaLabel,
  allowSigned = false,
  integerOnly = false
}: NumericInputProps) {
  function handleChange(raw: string) {
    let normalized = toAsciiDigits(raw);
    if (integerOnly) {
      normalized = normalized.replace(/[^0-9]/g, '');
    } else if (allowSigned) {
      normalized = normalized.replace(/[^0-9.-]/g, '');
    } else {
      normalized = normalized.replace(/[^0-9.]/g, '');
    }
    onChangeValue(normalized);
  }

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      dir="ltr"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={value}
      onChange={(e) => handleChange(e.target.value)}
      className={`num-ltr hg-surface w-full rounded-xl border-2 px-3 py-2.5 text-base font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-700 ${className}`.trim()}
    />
  );
}
