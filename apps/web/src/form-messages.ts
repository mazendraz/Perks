// The browser's own "Please fill out this field" bubbles follow the phone's language, not the
// page's. This replaces them with short messages in the language the page is shown in.
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const isField = (t: EventTarget | null): t is Field =>
  t instanceof HTMLInputElement ||
  t instanceof HTMLTextAreaElement ||
  t instanceof HTMLSelectElement;

export const lettersNeeded = (n: number) =>
  `محتاج ${n === 2 ? 'حرفين' : n > 10 ? n + ' حرف' : n + ' حروف'} على الأقل.`;

export function fieldMessage(field: Field, ar: boolean): string {
  const v = field.validity;
  if (v.valueMissing)
    return field instanceof HTMLInputElement && field.type === 'checkbox'
      ? ar
        ? 'لازم توافق على ده عشان تكمل.'
        : 'Tick this box to continue.'
      : ar
        ? 'الخانة دي مطلوبة.'
        : 'This field is required.';
  if (v.typeMismatch && field.type === 'email')
    return ar ? 'اكتب إيميل صحيح، زي name@gmail.com' : 'Enter a valid email, like name@gmail.com';
  if (v.tooShort && 'minLength' in field)
    return ar ? lettersNeeded(field.minLength) : `Use at least ${field.minLength} characters.`;
  if (v.rangeUnderflow && 'min' in field)
    return ar ? `أقل رقم مسموح ${field.min}.` : `The smallest allowed number is ${field.min}.`;
  if (v.rangeOverflow && 'max' in field)
    return ar ? `أكبر رقم مسموح ${field.max}.` : `The largest allowed number is ${field.max}.`;
  if (v.patternMismatch || v.badInput)
    return ar ? 'الصيغة مش مظبوطة، راجعها.' : 'Check the format and try again.';
  return '';
}

/** The box people see for a field: the wrapper for fields drawn inside one (password, color). */
const boxOf = (field: Element) =>
  field.closest<HTMLElement>('.password-control') || (field as HTMLElement);

/**
 * Marks a field that needs fixing: a red box that shakes once, and the reason written right
 * under it, so the problem is found where it is instead of after the whole form.
 */
export function markInvalid(field: Element, message: string) {
  const box = boxOf(field);
  box.classList.add('field-invalid');
  // Restart the shake when the same field is rejected again.
  box.classList.remove('field-shake');
  void box.offsetWidth;
  box.classList.add('field-shake');
  if (!message) return;
  field.setAttribute('aria-description', message);
  const label = field.closest('label');
  if (label) {
    label.dataset.error = message;
    return;
  }
  // A box with no label around it: the reason goes under it, at the end of its row.
  notes.get(field)?.remove();
  const note = field.ownerDocument.createElement('small');
  note.className = 'field-problem';
  note.textContent = message;
  notes.set(field, note);
  const row = box.parentElement;
  if (!row) return;
  row.append(note);
  const [outer, inner] = [row.getBoundingClientRect(), box.getBoundingClientRect()];
  note.style.marginInlineStart =
    Math.max(
      0,
      getComputedStyle(row).direction === 'rtl'
        ? outer.right - inner.right
        : inner.left - outer.left,
    ) + 'px';
}
const notes = new WeakMap<Element, HTMLElement>();
export function clearInvalid(field: Element) {
  boxOf(field).classList.remove('field-invalid', 'field-shake');
  field.removeAttribute('aria-description');
  notes.get(field)?.remove();
  notes.delete(field);
  const label = field.closest('label');
  if (label) delete label.dataset.error;
}

/** Takes the person to a field: opens what hides it, scrolls to it and puts the cursor in it. */
export function revealField(field: HTMLElement, tries = 10) {
  for (let up = field.parentElement; up; up = up.parentElement)
    if (up instanceof HTMLDetailsElement) up.open = true;
  // The form is locked while it is being sent: wait for it to open again.
  setTimeout(() => {
    if (!field.isConnected) return;
    if (field.matches(':disabled') && tries > 0) return revealField(field, tries - 1);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    field.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    field.focus({ preventScroll: true });
  }, 60);
}

let lastTouched: Element | null = null;
/** The form (or dialog) the person last used: where a refused value was typed. */
export const usedForm = (): ParentNode =>
  (lastTouched?.isConnected && lastTouched.closest('form, [role="dialog"], section, main')) ||
  document;

export function installFormMessages(doc: Document = document) {
  // Only messages set here are replaced; a screen's own custom message is left alone.
  const ours = new WeakSet<Field>();
  for (const type of ['submit', 'click', 'focusin'])
    doc.addEventListener(
      type,
      (event) => {
        if (event.target instanceof Element) lastTouched = event.target;
      },
      true,
    );
  // A form sent again starts clean: only what is still wrong is marked.
  doc.addEventListener(
    'submit',
    (event) => {
      if (event.target instanceof HTMLFormElement)
        for (const field of event.target.querySelectorAll('[aria-description]'))
          if (isField(field)) clearInvalid(field);
    },
    true,
  );
  // One refused form reports every field at once, in order: go to the first.
  let going = false;
  doc.addEventListener(
    'invalid',
    (event) => {
      if (!isField(event.target)) return;
      const field = event.target;
      if (field.validity.customError && !ours.has(field)) return;
      field.setCustomValidity('');
      ours.delete(field);
      if (field.validity.valid) return;
      const message = fieldMessage(
        field,
        doc.documentElement.lang === 'ar' || doc.documentElement.dir === 'rtl',
      );
      if (message) {
        field.setCustomValidity(message);
        ours.add(field);
      }
      markInvalid(field, field.validationMessage);
      // The reason is under the field, so the browser's own bubble is not needed.
      event.preventDefault();
      if (going) return;
      going = true;
      setTimeout(() => (going = false));
      revealField(field);
    },
    true,
  );
  // Clear the custom message as soon as the person edits, so the field can become valid.
  const reset = (event: Event) => {
    if (!isField(event.target)) return;
    if (ours.has(event.target)) {
      event.target.setCustomValidity('');
      ours.delete(event.target);
    }
    const field = event.target;
    if (field.validity.valid) clearInvalid(field);
    else if (field.closest('label')?.dataset.error) {
      // Still wrong while typing: keep the reason current (e.g. from "required" to "too short").
      const message = fieldMessage(field, doc.documentElement.lang === 'ar');
      if (message) {
        field.closest('label')!.dataset.error = message;
        field.setAttribute('aria-description', message);
      }
    }
  };
  doc.addEventListener('input', reset, true);
  doc.addEventListener('change', reset, true);
}
