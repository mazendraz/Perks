import { useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

const HOLD_MS = 1200;

/**
 * A destructive button that runs only after it is held for 1.2 s. A fill grows across it while
 * held; letting go early cancels. Keyboard and screen-reader activation (a click with no pointer
 * press) confirm at once, since those users already moved focus to this one button on purpose.
 * A submit button submits its form; otherwise `onConfirm` runs.
 */
export function HoldButton({
  children,
  holdLabel,
  onConfirm,
  className = 'danger',
  type = 'button',
  disabled,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  children: ReactNode;
  /** Shown while held, e.g. "استمر في الضغط…". */
  holdLabel: string;
  onConfirm?: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null),
    fill = useRef<HTMLSpanElement>(null),
    timer = useRef(0),
    frame = useRef(0),
    pressed = useRef(false),
    [holding, setHolding] = useState(false);
  const confirm = () => {
    if (type === 'submit') button.current?.form?.requestSubmit(button.current);
    else onConfirm?.();
  };
  const stop = () => {
    window.clearTimeout(timer.current);
    cancelAnimationFrame(frame.current);
    if (fill.current) fill.current.style.transform = 'scaleX(0)';
    setHolding(false);
  };
  const start = () => {
    if (disabled) return;
    pressed.current = true;
    setHolding(true);
    const began = performance.now();
    const tick = (now: number) => {
      if (fill.current)
        fill.current.style.transform = `scaleX(${Math.min(1, (now - began) / HOLD_MS)})`;
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    timer.current = window.setTimeout(() => {
      stop();
      navigator.vibrate?.(20);
      confirm();
    }, HOLD_MS);
  };
  return (
    <button
      {...rest}
      ref={button}
      type={type}
      disabled={disabled}
      className={className + ' hold-button'}
      data-holding={holding || undefined}
      onPointerDown={(e) => {
        if (e.button === 0) {
          e.currentTarget.setPointerCapture(e.pointerId);
          start();
        }
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        // A press by pointer is handled by the hold; a submit must wait for it too.
        if (pressed.current) {
          pressed.current = false;
          e.preventDefault();
          return;
        }
        if (e.detail === 0) {
          e.preventDefault();
          confirm();
        }
      }}
    >
      <span className="hold-button-fill" ref={fill} aria-hidden="true" />
      <span className="hold-button-label">{holding ? holdLabel : children}</span>
    </button>
  );
}
