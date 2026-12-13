import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Icon } from '../../../../packages/ui/src/Icon.js';

/**
 * A labelled password input with a show/hide (eye) button. Every secret field in the app uses
 * this so people can always check what they typed. The eye sits in its own grid column
 * (see `.password-control` in design.css) so it never covers text in RTL or LTR.
 */
export function PasswordField({
  label,
  lang,
  hint,
  rule,
  className,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: string;
  lang: 'ar' | 'en';
  /** Helper text shown under the field, inside the label. */
  hint?: ReactNode;
  /**
   * Live checks under the field while typing: 'new' for a new password (the server's length rule),
   * or the password a confirmation must match.
   */
  rule?: 'new' | { matches: string };
}) {
  const ar = lang === 'ar',
    [visible, setVisible] = useState(false),
    name = ar ? label : label.toLowerCase(),
    value = String(input.value ?? ''),
    checks =
      rule === 'new'
        ? [
            {
              ok: value.trim().length >= 10,
              text: ar ? '10 حروف على الأقل' : 'At least 10 characters',
            },
          ]
        : rule && value
          ? [
              {
                ok: value === rule.matches,
                text: ar ? 'مطابقة لكلمة المرور' : 'Matches the password',
              },
            ]
          : [];
  return (
    <label className={className}>
      {label}
      <span className="password-control">
        <input
          aria-label={label}
          dir="ltr"
          maxLength={128}
          {...input}
          type={visible ? 'text' : 'password'}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <button
          type="button"
          className="password-reveal"
          aria-label={(ar ? (visible ? 'إخفاء ' : 'إظهار ') : visible ? 'Hide ' : 'Show ') + name}
          onClick={() => setVisible(!visible)}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} size={19} />
        </button>
      </span>
      {checks.length > 0 ? (
        <ul className="password-checks">
          {checks.map((check) => (
            <li key={check.text} data-ok={check.ok}>
              <span className="password-check-mark" aria-hidden="true">
                {check.ok && <Icon name="check" size={12} />}
              </span>
              {check.text}
              <span className="sr-only">
                {check.ok ? (ar ? ' (تمام)' : ' (done)') : ar ? ' (لسه)' : ' (not yet)'}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        hint
      )}
    </label>
  );
}
