import { useState } from 'react';
import type { StaffShift } from '../../../../packages/contracts/src/commands.js';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { Select } from '../controls/Select.js';
import { api, errorText } from '../api.js';

/** Saturday first, as the week runs in Egypt. The numbers are the server's: 0 = Sunday. */
const DAYS = [
  { day: 6, ar: 'السبت', en: 'Sat' },
  { day: 0, ar: 'الأحد', en: 'Sun' },
  { day: 1, ar: 'الاتنين', en: 'Mon' },
  { day: 2, ar: 'التلات', en: 'Tue' },
  { day: 3, ar: 'الأربع', en: 'Wed' },
  { day: 4, ar: 'الخميس', en: 'Thu' },
  { day: 5, ar: 'الجمعة', en: 'Fri' },
];

const clock = (time: string, ar: boolean) => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return (
    (hour % 12 || 12) +
    (minute ? ':' + String(minute).padStart(2, '0') : '') +
    (hour < 12 ? (ar ? ' ص' : ' AM') : ar ? ' م' : ' PM')
  );
};
/** "الزمالك: كل يوم، 9 ص - 5 م" */
export function shiftText(
  shift: StaffShift,
  branches: { id: string; name: string }[],
  ar: boolean,
) {
  const days = DAYS.filter(({ day }) => shift.days.includes(day)),
    name = branches.find((branch) => branch.id === shift.branchId)?.name;
  return (
    (name ? name + ': ' : '') +
    (days.length === 7
      ? ar
        ? 'كل يوم'
        : 'Every day'
      : days.map((day) => (ar ? day.ar : day.en)).join(ar ? '، ' : ', ')) +
    (ar ? '، ' : ', ') +
    clock(shift.startsAt, ar) +
    ' - ' +
    clock(shift.endsAt, ar)
  );
}

/** One cashier's week. No lines: the cashier works any time. */
export function StaffShifts({
  merchantId,
  staff,
  branches,
  shifts,
  lang,
  onClose,
  onSaved,
}: {
  merchantId: string;
  staff: { id: string; name: string };
  /** The branches this cashier may work in. */
  branches: { id: string; name: string }[];
  shifts: StaffShift[];
  lang: Language;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const ar = lang === 'ar',
    blank = (): StaffShift => ({
      branchId: branches[0]?.id ?? '',
      days: DAYS.map(({ day }) => day),
      startsAt: '09:00',
      endsAt: '17:00',
    }),
    [rows, setRows] = useState<StaffShift[]>(shifts.length ? shifts : [blank()]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const change = (index: number, changes: Partial<StaffShift>) =>
    setRows((all) => all.map((row, i) => (i === index ? { ...row, ...changes } : row)));
  const ready = rows.every((row) => row.days.length && row.startsAt !== row.endsAt);
  return (
    <div className="modal-backdrop">
      <form
        className="dialog staff-shifts"
        role="dialog"
        aria-modal="true"
        aria-labelledby="staff-shifts-title"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await api('/merchants/' + merchantId + '/staff/' + staff.id + '/shifts', {
              method: 'PUT',
              body: { shifts: rows },
            });
            await onSaved();
            onClose();
          } catch (e) {
            setError(errorText(e, lang));
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2 id="staff-shifts-title">
          {ar ? 'شفتات ' : 'Shifts of '}
          <bdi>{staff.name}</bdi>
        </h2>
        <p className="muted">
          {ar
            ? 'الطلبات والتنبيهات هتوصل للكاشير في شفته بس، ومن الفرع اللي شغال فيه. من غير شفتات يبقى شغال في أي وقت.'
            : 'Requests and alerts reach this cashier only during a shift, from its branch. With no shifts they work any time.'}
        </p>
        {rows.map((row, index) => (
          <fieldset key={index} className="staff-shift">
            <legend>{(ar ? 'شفت ' : 'Shift ') + (index + 1)}</legend>
            {branches.length > 1 && (
              <label>
                {ar ? 'الفرع' : 'Branch'}
                <Select
                  value={row.branchId}
                  onChange={(e) => change(index, { branchId: e.target.value })}
                >
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            <div className="shift-days" role="group" aria-label={ar ? 'الأيام' : 'Days'}>
              {DAYS.map((item) => {
                const on = row.days.includes(item.day);
                return (
                  <button
                    type="button"
                    key={item.day}
                    aria-pressed={on}
                    onClick={() =>
                      change(index, {
                        days: on
                          ? row.days.filter((day) => day !== item.day)
                          : [...row.days, item.day],
                      })
                    }
                  >
                    {ar ? item.ar : item.en}
                  </button>
                );
              })}
            </div>
            <div className="form-grid">
              <label>
                {ar ? 'من' : 'From'}
                <input
                  type="time"
                  required
                  value={row.startsAt}
                  onChange={(e) => change(index, { startsAt: e.target.value })}
                />
              </label>
              <label>
                {ar ? 'لحد' : 'To'}
                <input
                  type="time"
                  required
                  value={row.endsAt}
                  onChange={(e) => change(index, { endsAt: e.target.value })}
                />
              </label>
            </div>
            {row.endsAt < row.startsAt && (
              <small className="muted">
                {ar ? 'بيخلص تاني يوم بعد نص الليل.' : 'Ends the next day, after midnight.'}
              </small>
            )}
            <button
              type="button"
              className="text-button"
              onClick={() => setRows((all) => all.filter((_, i) => i !== index))}
            >
              {ar ? 'شيل الشفت ده' : 'Remove this shift'}
            </button>
          </fieldset>
        ))}
        <button
          type="button"
          className="secondary full"
          disabled={rows.length >= 20}
          onClick={() => setRows((all) => [...all, blank()])}
        >
          {ar ? 'زوّد شفت' : 'Add a shift'}
        </button>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="secondary" data-dialog-close onClick={onClose}>
            {ar ? 'إلغاء' : 'Cancel'}
          </button>
          <button className="primary" disabled={busy || !ready}>
            {ar ? 'احفظ الشفتات' : 'Save shifts'}
          </button>
        </div>
      </form>
    </div>
  );
}
