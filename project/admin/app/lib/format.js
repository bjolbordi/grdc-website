// Dates, times and sizes as people read them, in the language of the interface.

import { t, lang } from './i18n.js';

// Browsers differ in whether they know Georgian month names (Chrome prints English ones), so the
// Georgian forms are written out here and do not depend on the browser.
const KA_MONTHS = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];
const KA_MONTHS_SHORT = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ'];

export function fmtDate(value, withTime = false) {
  if (!value) return '';
  const d = new Date(String(value).length === 10 ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  const timeZone = String(value).length === 10 ? 'UTC' : 'Asia/Tbilisi';
  if (lang() === 'ka') {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone })
      .formatToParts(d).map((x) => [x.type, x.value]));
    const m = Number(p.month) - 1;
    return withTime ? `${p.day} ${KA_MONTHS_SHORT[m]}. ${p.year}, ${p.hour}:${p.minute}` : `${p.day} ${KA_MONTHS[m]}, ${p.year}`;
  }
  const opts = withTime ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'long', year: 'numeric' };
  return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone }).format(d);
}

export function relTime(iso) {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return t('justNow');
  if (lang() === 'ka') {
    if (diff < 3600) return `${Math.round(diff / 60)} წუთის წინ`;
    if (diff < 86400) return `${Math.round(diff / 3600)} საათის წინ`;
    const days = Math.round(diff / 86400);
    if (days < 14) return days === 1 ? 'გუშინ' : `${days} დღის წინ`;
    return fmtDate(iso);
  }
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (diff < 86400 * 14) return rtf.format(-Math.round(diff / 86400), 'day');
  return fmtDate(iso);
}

export function fmtBytes(n) {
  if (n == null) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// Today's date in a time zone, as YYYY-MM-DD.
export const todayIn = (timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// An ISO time as the value of a <input type="datetime-local">.
export function toLocalInput(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
