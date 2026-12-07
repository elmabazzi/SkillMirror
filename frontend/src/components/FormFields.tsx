import { type ReactNode, type Ref, useState } from "react";
import { Icon } from "./Icon";
import "./FormFields.css";

// Labelled form controls. Hints and errors are linked to the control with
// aria-describedby, and an error is marked with an icon and text, not only colour.

function describedBy(...ids: (string | false | undefined)[]): string | undefined {
  const value = ids.filter(Boolean).join(" ");
  return value || undefined;
}

function FieldError({ id, message }: { id: string; message: string }) {
  return (
    <p id={id} className="field__error">
      <Icon name="alert" size={16} />
      <span>
        <span className="visually-hidden">Error: </span>
        {message}
      </span>
    </p>
  );
}

type TextFieldProps = {
  id: string;
  label: string;
  type: "email" | "password" | "text" | "url";
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  hint?: ReactNode;
  /** The hint changes while typing (e.g. a password length check): announce it politely. */
  hintLive?: boolean;
  error?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** Defaults to true. */
  required?: boolean;
};

export function TextField({ id, label, type, value, onChange, autoComplete, hint, hintLive, error, inputRef, required = true }: TextFieldProps) {
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;

  return (
    <div className={error ? "field field--invalid" : "field"}>
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {hint && (
        <p id={hintId} className="field__hint" aria-live={hintLive ? "polite" : undefined}>
          {hint}
        </p>
      )}
      {error && errorId && <FieldError id={errorId} message={error} />}
      <div className="field__control">
        <input
          ref={inputRef}
          id={id}
          name={id}
          className="field__input"
          type={isPassword && revealed ? "text" : type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(hintId, errorId)}
          spellCheck={isPassword || type === "email" || type === "url" ? false : undefined}
          autoCapitalize={isPassword || type === "email" || type === "url" ? "none" : undefined}
        />
        {isPassword && (
          <button
            type="button"
            className="field__reveal"
            aria-controls={id}
            aria-pressed={revealed}
            aria-label={revealed ? "Hide password" : "Show password"}
            onClick={() => setRevealed((shown) => !shown)}
          >
            {revealed ? "Hide" : "Show"}
          </button>
        )}
      </div>
    </div>
  );
}

type CheckboxFieldProps = {
  id: string;
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
  /** Id of text that explains the checkbox (e.g. the terms summary). */
  describedBy?: string;
  inputRef?: Ref<HTMLInputElement>;
};

export function CheckboxField({ id, label, checked, onChange, error, describedBy: extra, inputRef }: CheckboxFieldProps) {
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className={error ? "field field--checkbox field--invalid" : "field field--checkbox"}>
      {error && errorId && <FieldError id={errorId} message={error} />}
      <div className="field__check">
        <input
          ref={inputRef}
          id={id}
          name={id}
          type="checkbox"
          className="field__checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(errorId, extra)}
        />
        <label className="field__check-label" htmlFor={id}>
          {label}
        </label>
      </div>
    </div>
  );
}

/** A field's label or legend, optionally as a section heading (h2) for page navigation. */
function LabelText({ heading, children }: { heading?: boolean; children: ReactNode }) {
  return heading ? <h2 className="field__heading">{children}</h2> : <>{children}</>;
}

const numberFormat = new Intl.NumberFormat("en");

type TextAreaFieldProps = {
  id: string;
  label: ReactNode;
  /** Show the label as a section heading (h2). */
  heading?: boolean;
  value: string;
  onChange: (value: string) => void;
  /** The API's limit: shown as a live count. Not enforced by the browser, so the limit message can show. */
  maxLength: number;
  hint?: ReactNode;
  error?: string;
  rows?: number;
  inputRef?: Ref<HTMLTextAreaElement>;
};

export function TextAreaField({ id, label, heading, value, onChange, maxLength, hint, error, rows = 5, inputRef }: TextAreaFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const countId = `${id}-count`;
  const length = value.length;
  const near = length >= maxLength * 0.9;
  const over = length > maxLength;

  return (
    <div className={error ? "field field--invalid" : "field"}>
      <label className={heading ? "field__label field__label--heading" : "field__label"} htmlFor={id}>
        <LabelText heading={heading}>{label}</LabelText>
      </label>
      {hint && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      {error && errorId && <FieldError id={errorId} message={error} />}
      <div className="field__control">
        <textarea
          ref={inputRef}
          id={id}
          name={id}
          className="field__input field__textarea"
          rows={rows}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(hintId, errorId, countId)}
        />
      </div>
      {/* Read out only near the limit, so typing isn't interrupted on every key. */}
      <p id={countId} className={near ? "field__count field__count--near" : "field__count"} aria-live={near ? "polite" : "off"}>
        {near && <Icon name="alert" size={16} />}
        <span>
          {numberFormat.format(length)} / {numberFormat.format(maxLength)} characters
          {over && ` (${numberFormat.format(length - maxLength)} over the limit)`}
        </span>
      </p>
    </div>
  );
}

type NumberFieldProps = {
  id: string;
  label: ReactNode;
  heading?: boolean;
  /** Kept as typed; checked by the form (no browser number parsing, no scroll changes). */
  value: string;
  onChange: (value: string) => void;
  /** Unit shown after the input, e.g. "hours a week". */
  suffix: string;
  hint?: ReactNode;
  error?: string;
  inputRef?: Ref<HTMLInputElement>;
};

export function NumberField({ id, label, heading, value, onChange, suffix, hint, error, inputRef }: NumberFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const suffixId = `${id}-suffix`;
  return (
    <div className={error ? "field field--invalid" : "field"}>
      <label className={heading ? "field__label field__label--heading" : "field__label"} htmlFor={id}>
        <LabelText heading={heading}>{label}</LabelText>
      </label>
      {hint && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      {error && errorId && <FieldError id={errorId} message={error} />}
      <div className="field__control field__control--suffix">
        <input
          ref={inputRef}
          id={id}
          name={id}
          className="field__input field__input--number"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(hintId, errorId, suffixId)}
        />
        <span id={suffixId} className="field__suffix">
          {suffix}
        </span>
      </div>
    </div>
  );
}

export type ChoiceOption<V extends string> = { value: V; title: string; description: string };

type RadioGroupFieldProps<V extends string> = {
  /** Base id: each radio is `${id}-${value}`; the first one is the target of error links. */
  id: string;
  legend: ReactNode;
  heading?: boolean;
  options: readonly ChoiceOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  hint?: ReactNode;
  error?: string;
};

/** Choice cards: native radios in a fieldset, each with a title and one line of description. */
export function RadioGroupField<V extends string>({ id, legend, heading, options, value, onChange, hint, error }: RadioGroupFieldProps<V>) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <fieldset className={error ? "field field--group field--invalid" : "field field--group"} aria-describedby={describedBy(hintId, errorId)}>
      <legend className={heading ? "field__label field__label--heading" : "field__label"}>
        <LabelText heading={heading}>{legend}</LabelText>
      </legend>
      {hint && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      {error && errorId && <FieldError id={errorId} message={error} />}
      <div className="choice-cards">
        {options.map((option) => {
          const optionId = `${id}-${option.value}`;
          const checked = value === option.value;
          return (
            <label key={option.value} className={checked ? "choice-card choice-card--checked" : "choice-card"} htmlFor={optionId}>
              <input
                id={optionId}
                className="choice-card__input"
                type="radio"
                name={id}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
                aria-describedby={`${optionId}-description`}
                aria-invalid={error ? true : undefined}
              />
              <span className="choice-card__mark" aria-hidden="true">
                {checked && <Icon name="check" size={16} />}
              </span>
              <span className="choice-card__text">
                <span className="choice-card__title">{option.title}</span>
                <span id={`${optionId}-description`} className="choice-card__description">
                  {option.description}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
