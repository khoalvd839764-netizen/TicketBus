import React from "react";

export interface FormFieldProps {
  id: string;
  label: string;
  error?: string | null;
  hint?: string | null;
  children: React.ReactNode;
  className?: string;
}

export function FormField({ id, label, error, hint, children, className = "" }: FormFieldProps) {
  return (
    <div className={`tb-field ${className}`}>
      <label className="tb-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {error ? (
        <span id={`${id}-error`} className="tb-field-error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-hint`} className="tb-field-hint">
          {hint}
        </span>
      ) : null}
    </div>
  );
}
