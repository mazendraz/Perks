import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Language } from '../../../../../packages/contracts/src/index.js';

/** At once, so a sheet of codes stays printable. */
const most = 60;

/**
 * A QR per table: the order arrives with its table's number, and the customer types nothing.
 * Shown here, printed as cards to cut out.
 */
export function TableCodes({
  lang,
  qrPath,
  shop,
  branches,
}: {
  lang: Language;
  qrPath: string;
  shop: string;
  branches: { id: string; name: string }[];
}) {
  const ar = lang === 'ar';
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState('10');
  const [branch, setBranch] = useState(branches[0]?.id ?? '');
  const [made, setMade] = useState<{ tables: number[]; branch: string }>();
  const [first, last] = [Number(from), Number(to)];
  const wrong =
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 1 ||
    last < first ||
    last > 9999 ||
    last - first >= most;
  const source = (table: number) =>
    `${qrPath}?${made!.branch ? 'branch=' + made!.branch + '&' : ''}table=${table}`;
  const branchName =
    branches.length > 1 && branches.find((entry) => entry.id === made?.branch)?.name;
  const digits = (value: string) =>
    value
      .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
      .replace(/\D/g, '')
      .slice(0, 4);
  return (
    <section className="me-tables" aria-labelledby="me-tables-title">
      <h3 id="me-tables-title">{ar ? 'QR لكل ترابيزة' : 'A QR for each table'}</h3>
      <p className="muted">
        {ar
          ? 'الطلب بيوصل للكاشير برقم الترابيزة لوحده، والزبون مش بيكتب حاجة.'
          : 'Orders reach the cashier with the table number, and the customer types nothing.'}
      </p>
      <div className="me-tables-form">
        {branches.length > 1 && (
          <label className="me-field">
            <span>{ar ? 'الفرع' : 'Branch'}</span>
            <select value={branch} onChange={(event) => setBranch(event.target.value)}>
              {branches.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="me-field">
          <span>{ar ? 'من ترابيزة' : 'From table'}</span>
          <input
            inputMode="numeric"
            dir="ltr"
            value={from}
            onChange={(event) => setFrom(digits(event.target.value))}
          />
        </label>
        <label className="me-field">
          <span>{ar ? 'لحد ترابيزة' : 'To table'}</span>
          <input
            inputMode="numeric"
            dir="ltr"
            value={to}
            onChange={(event) => setTo(digits(event.target.value))}
          />
        </label>
        <button
          type="button"
          className="secondary small"
          disabled={wrong}
          onClick={() =>
            setMade({
              tables: Array.from({ length: last - first + 1 }, (_, at) => first + at),
              branch,
            })
          }
        >
          {ar ? 'جهّز الأكواد' : 'Make the codes'}
        </button>
      </div>
      {wrong && (
        <small className="me-error" role="status">
          {ar
            ? `اكتب أرقام صح، ولحد ${most} ترابيزة في المرة.`
            : `Enter a valid range, up to ${most} tables at a time.`}
        </small>
      )}
      {made && (
        <>
          <ul className="me-table-codes">
            {made.tables.map((table) => (
              <li key={table}>
                <a href={source(table)} download={`perks-table-${table}.png`}>
                  <img src={source(table)} alt="" width={96} height={96} loading="lazy" />
                  <span>{(ar ? 'ترابيزة ' : 'Table ') + table}</span>
                </a>
              </li>
            ))}
          </ul>
          <button type="button" className="secondary small" onClick={() => window.print()}>
            {ar ? 'اطبع الكروت' : 'Print the cards'}
          </button>
          {createPortal(
            <div className="me-print" dir={ar ? 'rtl' : 'ltr'} aria-hidden="true">
              {made.tables.map((table) => (
                <div key={table}>
                  <strong>{shop}</strong>
                  {branchName && <small>{branchName}</small>}
                  <img src={source(table)} alt="" />
                  <b>{(ar ? 'ترابيزة ' : 'Table ') + table}</b>
                  <span>
                    {ar ? 'صوّر الكود، شوف المنيو واطلب' : 'Scan to see the menu and order'}
                  </span>
                </div>
              ))}
            </div>,
            document.body,
          )}
        </>
      )}
    </section>
  );
}
