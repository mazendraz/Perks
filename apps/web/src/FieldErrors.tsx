import { useEffect } from 'react';
import type { ApiError } from './api.js';
import { cleanPath, fieldName, fieldProblem } from './field-names.js';
import type { Language } from '../../../packages/contracts/src/index.js';
export function fieldProps(error: ApiError | null, path: string) {
  const invalid = error?.fields.some((f) => f.path === path || f.path === 'data.' + path);
  return {
    name: path,
    'aria-invalid': invalid || undefined,
    'aria-describedby': invalid ? 'field-error-' + path : undefined,
  };
}
export function FieldErrors({
  error,
  lang,
  onNavigate,
}: {
  error: ApiError | null;
  lang: Language;
  onNavigate?: (path: string) => void;
}) {
  // Write each problem right under its field too, not only in this list.
  useEffect(() => {
    const labels: HTMLElement[] = [];
    for (const field of error?.fields || []) {
      const path = cleanPath(field.path),
        input = document.querySelector(`[name="${CSS.escape(path)}"]`),
        label = input?.closest('label');
      if (!label) continue;
      label.dataset.error = fieldProblem(field.code, lang === 'ar', true);
      labels.push(label);
    }
    return () => labels.forEach((label) => delete label.dataset.error);
  }, [error, lang]);
  if (!error?.fields.length) return null;
  return (
    <ul className="field-errors" role="alert">
      {error.fields.map((field, index) => {
        const path = cleanPath(field.path),
          ar = lang === 'ar',
          array = /^(branches|staff)\.(\d+)(?:\.(\w+))?/.exec(path),
          detail = (
            {
              name: ['الاسم', 'Name'],
              address: ['العنوان', 'Address'],
              email: ['البريد', 'Email'],
              role: ['الدور', 'Role'],
              maxQty: ['حد الأختام', 'Stamp limit'],
              branchIndexes: ['الفروع المسموحة', 'Allowed branches'],
            } as Record<string, string[]>
          )[array?.[3] || '']?.[ar ? 0 : 1],
          label =
            fieldName(path, lang) ||
            (array
              ? `${array[1] === 'branches' ? (ar ? 'الفرع' : 'Branch') : ar ? 'عضو الفريق' : 'Staff member'} ${Number(array[2]) + 1}${detail ? ': ' + detail : ''}`
              : ar
                ? 'البيانات المطلوبة'
                : 'Required details');
        return (
          <li id={'field-error-' + path} key={field.path + index}>
            <button
              type="button"
              className="link-button"
              onClick={(e) => {
                const form = e.currentTarget.closest('form');
                onNavigate?.(path);
                requestAnimationFrame(() => {
                  const input =
                    form?.elements.namedItem(path) ||
                    Array.from(form?.elements || []).find((el) =>
                      el.getAttribute('name')?.startsWith(path + '.'),
                    );
                  if (input instanceof HTMLElement) input.focus();
                });
              }}
            >
              {label}: {fieldProblem(field.code, lang === 'ar')}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
