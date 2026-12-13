// Arabic phone keyboards type ٠١٢٣ (and some Persian ۰۱۲۳). Every number field (inputmode numeric,
// decimal or tel) turns them into 0123 as they are typed or pasted, before React reads the value,
// so validation, amounts and codes never reject what the keyboard produced.
const EASTERN = /[٠-٩۰-۹٫]/;
export const latinDigits = (value: string) =>
  value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, '.');

let installed = false;
export function installDigitInput() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  document.addEventListener(
    'input',
    (event) => {
      const field = event.target;
      if (!(field instanceof HTMLInputElement)) return;
      const mode = field.inputMode || field.getAttribute('inputmode') || '';
      if (!/^(numeric|decimal|tel)$/.test(mode) && field.type !== 'number') return;
      if (!EASTERN.test(field.value)) return;
      let start: number | null = null,
        end: number | null = null;
      try {
        start = field.selectionStart;
        end = field.selectionEnd;
      } catch {
        /* type=number has no selection */
      }
      // Write through the prototype setter: assigning field.value would update React's value
      // tracker too, so React would see no change and drop the keystroke from its state.
      nativeValue?.call(field, latinDigits(field.value));
      try {
        // One character in, one character out: the caret stays where it was.
        if (start !== null && end !== null) field.setSelectionRange(start, end);
      } catch {
        /* type=number */
      }
    },
    true,
  );
}
