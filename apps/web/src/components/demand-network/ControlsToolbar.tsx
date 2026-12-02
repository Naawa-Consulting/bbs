"use client";

import { type ReactNode } from "react";

type Option<T extends string | number> = {
  label: string;
  value: T;
  disabled?: boolean;
  tooltip?: string;
};

type ToolbarProps = {
  children: ReactNode;
  className?: string;
};

type ToolbarGroupProps = {
  label: string;
  tooltip?: string;
  children: ReactNode;
};

type ChipToggleProps = {
  label: string;
  active?: boolean;
  disabled?: boolean;
  tooltip?: string;
  onClick?: () => void;
};

type ChipToggleGroupProps<T extends string | number> = {
  label: string;
  value: T;
  options: Array<Option<T>>;
  tooltip?: string;
  disabled?: boolean;
  onChange: (value: T) => void;
};

type ChipSelectProps<T extends string | number> = {
  label: string;
  value: T;
  options: Array<Option<T>>;
  tooltip?: string;
  disabled?: boolean;
  onChange: (value: T) => void;
};

// Estilo del sistema naawa: segmentos con filete, activo en Verde Marca, sin radios ni sombras.
const groupLabelClass = "etiqueta";
const groupBoxClass = "flex items-center divide-x divide-filete border border-borde bg-white";
// 44 px, como el resto de controles del sistema.
const chipBaseClass = "min-h-[44px] px-4 text-sm font-medium transition-colors";

export function Toolbar({ children, className }: ToolbarProps) {
  return (
    <div
      className={`border border-filete bg-white p-3 ${className || ""}`.trim()}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">{children}</div>
    </div>
  );
}

export function ToolbarGroup({ label, tooltip, children }: ToolbarGroupProps) {
  return (
    <div className="inline-flex items-center gap-2">
      <div
        className="flex items-center gap-2"
        title={tooltip}
        aria-label={tooltip || label}
      >
        <span className={groupLabelClass}>{label}</span>
        <div className={groupBoxClass}>{children}</div>
      </div>
    </div>
  );
}

export function ChipToggle({ label, active, disabled, tooltip, onClick }: ChipToggleProps) {
  return (
    <button
      type="button"
      title={tooltip}
      aria-label={tooltip || label}
      disabled={disabled}
      onClick={onClick}
      className={`${chipBaseClass} ${
        active
          ? "bg-marca text-white"
          : "bg-white text-tinta hover:bg-niebla"
      } ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
    >
      {label}
    </button>
  );
}

export function ChipToggleGroup<T extends string | number>({
  label,
  value,
  options,
  tooltip,
  disabled,
  onChange,
}: ChipToggleGroupProps<T>) {
  return (
    <ToolbarGroup label={label} tooltip={tooltip}>
      {options.map((option) => (
        <ChipToggle
          key={String(option.value)}
          label={option.label}
          active={option.value === value}
          disabled={disabled || option.disabled}
          tooltip={option.tooltip || tooltip}
          onClick={() => {
            if (option.disabled || disabled) return;
            onChange(option.value);
          }}
        />
      ))}
    </ToolbarGroup>
  );
}

export function ChipSelect<T extends string | number>({
  label,
  value,
  options,
  tooltip,
  disabled,
  onChange,
}: ChipSelectProps<T>) {
  return (
    <ToolbarGroup label={label} tooltip={tooltip}>
      <label className="sr-only" htmlFor={`chip-select-${label}`}>
        {label}
      </label>
      <select
        id={`chip-select-${label}`}
        className="h-11 border border-borde bg-white px-3 text-sm text-tinta"
        value={String(value)}
        title={tooltip}
        aria-label={tooltip || label}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={String(option.value)} value={String(option.value)}>
            {option.label}
          </option>
        ))}
      </select>
    </ToolbarGroup>
  );
}
