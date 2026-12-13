// Shared behaviour for every modal (".modal-backdrop" holding a role="dialog" aria-modal="true"),
// so the 40-odd dialogs in the app act the same without each one re-implementing it:
// - closing plays a short exit instead of vanishing (a passive copy fades out where it stood);
// - the phone's Back button/gesture closes the open dialog instead of leaving the page;
// - a tap on the dimmed area closes it, unless something was typed in it;
// - a bottom sheet with a grabber can be dragged down to close.
// Each dialog still closes through its own button marked data-dialog-close; this file only
// clicks that button, so every close path runs the dialog's own logic.
// Focus, Escape and scroll locking stay in dialog-accessibility.ts.

const BACKDROP = '.modal-backdrop';
const OPEN = '[role="dialog"][aria-modal="true"]';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const closeButton = (scope: Element) =>
  scope.querySelector<HTMLButtonElement>('button[data-dialog-close]:not(:disabled)');
const topDialog = () => {
  const all = document.querySelectorAll<HTMLElement>(OPEN);
  return all[all.length - 1] ?? null;
};

/** Exit: re-insert an inert copy of the removed backdrop and let it fade/slide away. */
function playExit(node: HTMLElement, parent: Node, next: Node | null) {
  if (!(parent instanceof Element) || !parent.isConnected || node.dataset.leaving) return;
  const ghost = node.cloneNode(true) as HTMLElement;
  ghost.dataset.leaving = 'true';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  // A copy must never look like an open dialog to assistive tech or to the focus trap.
  for (const el of [ghost, ...ghost.querySelectorAll<HTMLElement>('*')]) {
    el.removeAttribute('id');
    el.removeAttribute('aria-modal');
    if (el.getAttribute('role') === 'dialog') el.removeAttribute('role');
  }
  try {
    parent.insertBefore(ghost, next && next.parentNode === parent ? next : null);
  } catch {
    return;
  }
  const done = () => ghost.remove();
  ghost.addEventListener('animationend', (e) => e.target === ghost && done());
  window.setTimeout(done, reduced() ? 200 : 320);
}

/** Back closes the top dialog. One history entry per open dialog, removed when it closes. */
let pushed: HTMLElement | null = null;
let swallowPop = false;
function onDialogOpened(dialog: HTMLElement) {
  if (pushed || !closeButton(dialog)) return;
  pushed = dialog;
  const state = (history.state ?? {}) as Record<string, unknown>;
  history.pushState({ ...state, nqDialog: true }, '');
}
function onDialogClosed() {
  if (!pushed || pushed.isConnected) return;
  // One dialog replaced by the next (e.g. a confirm step): the entry now belongs to the new one.
  const next = topDialog();
  if (next && closeButton(next)) {
    pushed = next;
    return;
  }
  pushed = null;
  // Closed by its own button: drop the extra entry, without the app seeing a navigation.
  if ((history.state as { nqDialog?: boolean } | null)?.nqDialog) {
    swallowPop = true;
    history.back();
  }
}

/** Unsaved typing blocks the tap-outside close; the dialog's own buttons still work. */
const dirty = new WeakSet<Element>();

/** Drag a sheet down by its grabber to close it. */
function startDrag(event: PointerEvent, handle: HTMLElement) {
  const sheet = handle.closest<HTMLElement>(OPEN);
  if (!sheet || getComputedStyle(handle).display === 'none') return;
  const close = closeButton(sheet);
  if (!close) return;
  const startY = event.clientY;
  let lastY = startY,
    lastT = event.timeStamp,
    velocity = 0,
    offset = 0,
    frame = 0;
  handle.setPointerCapture(event.pointerId);
  sheet.style.transition = 'none';
  sheet.style.animation = 'none';
  const paint = () => {
    frame = 0;
    sheet.style.transform = `translateY(${offset}px)`;
  };
  const move = (e: PointerEvent) => {
    const dy = e.clientY - startY;
    // Upward drags resist; downward drags follow the finger.
    offset = dy >= 0 ? dy : -Math.pow(-dy, 0.7);
    if (e.timeStamp > lastT) velocity = (e.clientY - lastY) / (e.timeStamp - lastT);
    lastY = e.clientY;
    lastT = e.timeStamp;
    if (!frame) frame = requestAnimationFrame(paint);
  };
  const end = () => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', end);
    handle.removeEventListener('pointercancel', end);
    if (frame) cancelAnimationFrame(frame);
    const dismiss = offset > sheet.offsetHeight * 0.35 || (offset > 24 && velocity > 0.5);
    if (dismiss && close.isConnected && !close.disabled) {
      // The exit copy continues from where the finger let go.
      sheet.dataset.dragClosed = 'true';
      sheet.style.setProperty('--drag', offset + 'px');
      close.click();
      return;
    }
    sheet.style.transition = reduced() ? 'none' : 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)';
    sheet.style.transform = '';
    window.setTimeout(() => {
      sheet.style.transition = '';
      sheet.style.animation = '';
    }, 280);
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

let installed = false;
export function installDialogBehavior() {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (node instanceof HTMLElement && node.matches(BACKDROP) && !node.dataset.leaving)
          playExit(node, record.target, record.nextSibling);
      }
    }
    onDialogClosed();
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement) || node.dataset.leaving) continue;
        const dialog = node.matches(OPEN) ? node : node.querySelector<HTMLElement>(OPEN);
        if (dialog) onDialogOpened(dialog);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });

  // Registered before the app's listeners, so a Back that closes a dialog never reaches the router.
  window.addEventListener('popstate', (event) => {
    if (swallowPop) {
      swallowPop = false;
      event.stopImmediatePropagation();
      return;
    }
    if (!pushed?.isConnected) {
      pushed = null;
      return;
    }
    const close = closeButton(pushed);
    event.stopImmediatePropagation();
    pushed = null;
    if (close) close.click();
  });

  document.addEventListener('input', (event) => {
    const dialog = (event.target as Element | null)?.closest?.(OPEN);
    if (dialog) dirty.add(dialog);
  });

  let downOnBackdrop: EventTarget | null = null;
  document.addEventListener('pointerdown', (event) => {
    const target = event.target as HTMLElement;
    downOnBackdrop = target.matches?.(BACKDROP) ? target : null;
    const handle = target.closest?.<HTMLElement>('.sheet-handle');
    if (handle && event.isPrimary) startDrag(event, handle);
  });
  document.addEventListener('click', (event) => {
    const backdrop = event.target as HTMLElement;
    if (!backdrop.matches?.(BACKDROP) || downOnBackdrop !== backdrop || !backdrop.isConnected)
      return;
    const dialog = backdrop.querySelector<HTMLElement>(OPEN);
    if (!dialog || dialog !== topDialog() || dirty.has(dialog)) return;
    closeButton(dialog)?.click();
  });
}
