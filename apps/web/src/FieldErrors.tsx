import { useEffect, useState } from 'react';
import type { ApiError } from './api.js';
import type { Language } from '../../../packages/contracts/src/index.js';
import {
  fieldLabel,
  fieldPath,
  problemText,
  showProblems,
  type FieldProblem,
} from './field-problems.js';

export function fieldProps(error: ApiError | null, path: string) {
  const invalid = error?.fields.some((f) => f.path === path || f.path === 'data.' + path);
  return { name: path, 'aria-invalid': invalid || undefined };
}
/**
 * Writes each problem under its field and goes to the first one, on its own step if the form has
 * steps. Only a problem with no field on the page is listed here.
 */
export function FieldErrors({
  error,
  lang,
  onNavigate,
}: {
  error: ApiError | null;
  lang: Language;
  onNavigate?: (path: string) => void;
}) {
  const [left, setLeft] = useState<FieldProblem[]>([]);
  useEffect(() => {
    setLeft([]);
    if (!error?.fields.length) return;
    // Status 0: found on this page, which moves to the field itself and updates while typing.
    const go = error.status !== 0;
    if (go) onNavigate?.(fieldPath(error.fields[0]!));
    // After the step with the field is drawn.
    const timer = setTimeout(() => setLeft(showProblems(error.fields, { go })), 50);
    return () => clearTimeout(timer);
  }, [error, lang]);
  if (!left.length) return null;
  const ar = lang === 'ar';
  return (
    <ul className="field-errors" role="alert">
      {left.map((field, index) => (
        <li key={field.path + index}>
          {fieldLabel(field, ar) ?? (ar ? 'البيانات المطلوبة' : 'Required details')}:{' '}
          {problemText(field, ar)}
        </li>
      ))}
    </ul>
  );
}
