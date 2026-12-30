import { useEffect, useMemo, useRef, useState } from 'react';

const STORAGE_KEY = 'money-tracking-v1';

const DEFAULT_CATEGORIES = [
  { id: 'cat-business', name: 'Business', type: 'in' },
  { id: 'cat-freelance', name: 'Freelance', type: 'in' },
  { id: 'cat-salary', name: 'Salary', type: 'in' },
  { id: 'cat-other-in', name: 'Other Income', type: 'in' },
  { id: 'cat-food', name: 'Food', type: 'out' },
  { id: 'cat-travel', name: 'Travel', type: 'out' },
  { id: 'cat-petrol', name: 'Petrol', type: 'out' },
  { id: 'cat-shopping', name: 'Shopping', type: 'out' },
  { id: 'cat-rent', name: 'Rent', type: 'out' },
  { id: 'cat-bills', name: 'Bills', type: 'out' },
  { id: 'cat-family', name: 'Family / Parents', type: 'out' },
  { id: 'cat-subscriptions', name: 'Subscriptions', type: 'out' },
  { id: 'cat-education', name: 'Education', type: 'out' },
  { id: 'cat-health', name: 'Health', type: 'out' },
  { id: 'cat-other-out', name: 'Other Spending', type: 'out' },
];

const PAYMENT_METHODS = ['UPI', 'Bank Transfer', 'Cash', 'Card', 'Other'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const uid = () =>
  (crypto?.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);

function todayISO() {
  const d = new Date();
  return toISO(d);
}
function toISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function parseISO(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
function fmtINR(n) {
  const v = Number(n) || 0;
  return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(iso) {
  if (!iso) return '';
  const d = parseISO(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { transactions: [], categories: DEFAULT_CATEGORIES, expected: [] };
    const parsed = JSON.parse(raw);
    return {
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      categories: Array.isArray(parsed.categories) && parsed.categories.length ? parsed.categories : DEFAULT_CATEGORIES,
      expected: Array.isArray(parsed.expected) ? parsed.expected : [],
    };
  } catch {
    return { transactions: [], categories: DEFAULT_CATEGORIES, expected: [] };
  }
}

// Period ranges: returns {start, end, prevStart, prevEnd, label} ISO dates, null = unbounded
function periodRange(period) {
  const today = todayISO();
  if (period === '30d') {
    return { start: addDays(today, -29), end: today, prevStart: addDays(today, -59), prevEnd: addDays(today, -30), label: 'last 30 days' };
  }
  if (period === 'month') {
    const d = parseISO(today);
    const start = toISO(new Date(d.getFullYear(), d.getMonth(), 1));
    const prevEnd = addDays(start, -1);
    const pd = parseISO(prevEnd);
    const prevStart = toISO(new Date(pd.getFullYear(), pd.getMonth(), 1));
    return { start, end: today, prevStart, prevEnd, label: 'this month' };
  }
  if (period === '2027') {
    return { start: '2027-01-01', end: '2027-12-31', prevStart: '2026-01-01', prevEnd: '2026-12-31', label: '2027' };
  }
  return { start: null, end: null, prevStart: null, prevEnd: null, label: 'all time' };
}
function inRange(iso, start, end) {
  if (start && iso < start) return false;
  if (end && iso > end) return false;
  return true;
}

// Cumulative earned line points for a range, bucketed by day (or month if long)
function cumulativeSeries(transactions, start, end) {
  const earned = transactions.filter((t) => t.type === 'in' && inRange(t.date, start, end));
  if (!start || !end) {
    if (!earned.length) return [];
    const sorted = [...earned].sort((a, b) => a.date.localeCompare(b.date));
    start = sorted[0].date;
    end = todayISO() > sorted[sorted.length - 1].date ? todayISO() : sorted[sorted.length - 1].date;
  }
  const days = Math.round((parseISO(end) - parseISO(start)) / 86400000) + 1;
  const byMonth = days > 92;
  const buckets = new Map();
  for (const t of earned) {
    const key = byMonth ? t.date.slice(0, 7) : t.date;
    buckets.set(key, (buckets.get(key) || 0) + Number(t.amount || 0));
  }
  const keys = [];
  if (byMonth) {
    const d = parseISO(start);
    d.setDate(1);
    const endD = parseISO(end);
    while (d <= endD) {
      keys.push(toISO(d).slice(0, 7));
      d.setMonth(d.getMonth() + 1);
    }
  } else {
    for (let i = 0; i < days; i++) keys.push(addDays(start, i));
  }
  let running = 0;
  return keys.map((k) => {
    running += buckets.get(k) || 0;
    return running;
  });
}

function LineGraph({ series, prevSeries, color = '#2563eb', height = 180 }) {
  const W = 720;
  const H = height;
  const pad = 8;
  const all = [...series, ...prevSeries];
  const max = Math.max(...all, 1);
  const toPoints = (s) => {
    if (!s.length) return '';
    if (s.length === 1) return `${pad},${H - pad - (s[0] / max) * (H - pad * 2)} ${W - pad},${H - pad - (s[0] / max) * (H - pad * 2)}`;
    return s
      .map((v, i) => `${pad + (i / (s.length - 1)) * (W - pad * 2)},${H - pad - (v / max) * (H - pad * 2)}`)
      .join(' ');
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="graph" role="img" aria-label="Graph">
      <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="#e5e7eb" strokeWidth="1" />
      {prevSeries.length > 0 && (
        <polyline points={toPoints(prevSeries)} fill="none" stroke="#d1d5db" strokeWidth="2" strokeLinejoin="round" />
      )}
      {series.length > 0 && (
        <polyline points={toPoints(series)} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      )}
    </svg>
  );
}

export default function App() {
  const [data, setData] = useState(loadData);
  const [period, setPeriod] = useState('30d');
  const [tab, setTab] = useState('in');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [entryForm, setEntryForm] = useState(null); // {id?, type, amount, categoryId, date, paymentMethod, note}
  const [expectedForm, setExpectedForm] = useState(null); // {id?, amount, client, date, note}
  const [receiveForm, setReceiveForm] = useState(null); // expected item + amount/date/categoryId
  const [expectedGraph, setExpectedGraph] = useState('month');
  const [newCategory, setNewCategory] = useState({ name: '', type: 'out' });
  const fileRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* storage blocked/full — JSON export still works */
    }
  }, [data]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  const { transactions, categories, expected } = data;
  const range = periodRange(period);

  const periodTx = useMemo(
    () => transactions.filter((t) => inRange(t.date, range.start, range.end)),
    [transactions, range.start, range.end]
  );
  const earned = periodTx.filter((t) => t.type === 'in').reduce((s, t) => s + Number(t.amount || 0), 0);
  const spent = periodTx.filter((t) => t.type === 'out').reduce((s, t) => s + Number(t.amount || 0), 0);
  const balance = earned - spent;

  const series = useMemo(
    () => cumulativeSeries(transactions, range.start, range.end),
    [transactions, range.start, range.end]
  );
  const prevSeries = useMemo(
    () => (range.prevStart ? cumulativeSeries(transactions, range.prevStart, range.prevEnd) : []),
    [transactions, range.prevStart, range.prevEnd]
  );

  const categoryName = (id) => categories.find((c) => c.id === id)?.name || 'Uncategorised';

  const categoryBreakdown = useMemo(() => {
    const map = new Map();
    for (const t of periodTx.filter((x) => x.type === 'out')) {
      map.set(t.categoryId, (map.get(t.categoryId) || 0) + Number(t.amount || 0));
    }
    return [...map.entries()]
      .map(([id, total]) => ({ id, name: categoryName(id), total, pct: spent ? Math.round((total / spent) * 100) : 0 }))
      .sort((a, b) => b.total - a.total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodTx, categories, spent]);

  const monthly2027 = useMemo(() => {
    return MONTHS.map((label, i) => {
      const prefix = `2027-${String(i + 1).padStart(2, '0')}`;
      const inSum = transactions.filter((t) => t.type === 'in' && t.date.startsWith(prefix)).reduce((s, t) => s + Number(t.amount || 0), 0);
      const outSum = transactions.filter((t) => t.type === 'out' && t.date.startsWith(prefix)).reduce((s, t) => s + Number(t.amount || 0), 0);
      return { label, inSum, outSum };
    });
  }, [transactions]);
  const monthlyMax = Math.max(...monthly2027.flatMap((m) => [m.inSum, m.outSum]), 1);

  const activity = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions
      .filter((t) => t.type === tab)
      .filter(
        (t) =>
          !q ||
          categoryName(t.categoryId).toLowerCase().includes(q) ||
          (t.note || '').toLowerCase().includes(q) ||
          (t.paymentMethod || '').toLowerCase().includes(q) ||
          String(t.amount).includes(q)
      )
      .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions, tab, search, categories]);

  // ---- Expected money ----
  const today = todayISO();
  const pendingExpected = expected.filter((e) => e.status === 'pending');
  const expectedPendingTotal = pendingExpected.reduce((s, e) => s + Number(e.amount || 0), 0);
  const expectedThisMonth = pendingExpected
    .filter((e) => e.date.slice(0, 7) === today.slice(0, 7))
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  const expectedOverdue = pendingExpected.filter((e) => e.date < today);
  const expectedOverdueTotal = expectedOverdue.reduce((s, e) => s + Number(e.amount || 0), 0);

  const expectedByMonth = useMemo(() => {
    const buckets = [{ label: 'Overdue', total: expectedOverdueTotal }];
    const base = parseISO(today);
    for (let i = 0; i < 6; i++) {
      const d = new Date(base.getFullYear(), base.getMonth() + i, 1);
      const prefix = toISO(d).slice(0, 7);
      const total = pendingExpected
        .filter((e) => e.date >= today && e.date.slice(0, 7) === prefix)
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      buckets.push({ label: `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, total });
    }
    const laterStart = toISO(new Date(base.getFullYear(), base.getMonth() + 6, 1));
    const later = pendingExpected.filter((e) => e.date >= laterStart).reduce((s, e) => s + Number(e.amount || 0), 0);
    buckets.push({ label: 'Later', total: later });
    return buckets;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expected, today]);
  const expectedMonthMax = Math.max(...expectedByMonth.map((b) => b.total), 1);

  const expectedByDateSeries = useMemo(() => {
    const sorted = [...pendingExpected].sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    return sorted.map((e) => {
      running += Number(e.amount || 0);
      return running;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expected]);

  // ---- Actions ----
  function openEntry(type, existing = null) {
    const cats = categories.filter((c) => c.type === type);
    setEntryForm(
      existing
        ? { ...existing, amount: String(existing.amount) }
        : { id: null, type, amount: '', categoryId: cats[0]?.id || '', date: todayISO(), paymentMethod: 'UPI', note: '' }
    );
  }
  function saveEntry(e) {
    e.preventDefault();
    const amount = Number(entryForm.amount);
    if (!amount || amount <= 0) return setNotice('Enter a valid amount.');
    if (!entryForm.date) return setNotice('Pick a date.');
    const record = {
      id: entryForm.id || uid(),
      type: entryForm.type,
      amount,
      categoryId: entryForm.categoryId,
      date: entryForm.date,
      paymentMethod: entryForm.paymentMethod,
      note: entryForm.note.trim(),
      createdAt: entryForm.createdAt || new Date().toISOString(),
    };
    setData((d) => ({
      ...d,
      transactions: entryForm.id
        ? d.transactions.map((t) => (t.id === entryForm.id ? record : t))
        : [...d.transactions, record],
    }));
    setTab(entryForm.type);
    setEntryForm(null);
    setNotice(entryForm.id ? 'Entry updated.' : entryForm.type === 'in' ? 'Money In added.' : 'Spending added.');
  }
  function deleteEntry(id) {
    if (!confirm('Delete this entry?')) return;
    setData((d) => ({ ...d, transactions: d.transactions.filter((t) => t.id !== id) }));
    setNotice('Entry deleted.');
  }

  function addCategory(e) {
    e.preventDefault();
    const name = newCategory.name.trim();
    if (!name) return;
    if (categories.some((c) => c.type === newCategory.type && c.name.toLowerCase() === name.toLowerCase())) {
      return setNotice('Category already exists.');
    }
    setData((d) => ({ ...d, categories: [...d.categories, { id: uid(), name, type: newCategory.type }] }));
    setNewCategory({ name: '', type: newCategory.type });
    setNotice('Category added.');
  }
  function renameCategory(id) {
    const current = categories.find((c) => c.id === id);
    const name = prompt('Rename category', current?.name || '');
    if (!name?.trim()) return;
    setData((d) => ({ ...d, categories: d.categories.map((c) => (c.id === id ? { ...c, name: name.trim() } : c)) }));
  }
  function deleteCategory(id) {
    if (!confirm('Delete this category? Entries keep their amounts.')) return;
    setData((d) => ({ ...d, categories: d.categories.filter((c) => c.id !== id) }));
  }

  function openExpected(existing = null) {
    setExpectedForm(
      existing
        ? { ...existing, amount: String(existing.amount) }
        : { id: null, amount: '', client: '', date: todayISO(), note: '' }
    );
  }
  function saveExpected(e) {
    e.preventDefault();
    const amount = Number(expectedForm.amount);
    if (!amount || amount <= 0) return setNotice('Enter a valid expected amount.');
    if (!expectedForm.date) return setNotice('Pick the expected date.');
    const record = {
      id: expectedForm.id || uid(),
      amount,
      client: expectedForm.client.trim(),
      date: expectedForm.date,
      note: expectedForm.note.trim(),
      status: expectedForm.status || 'pending',
      receivedTransactionId: expectedForm.receivedTransactionId || null,
      createdAt: expectedForm.createdAt || new Date().toISOString(),
    };
    setData((d) => ({
      ...d,
      expected: expectedForm.id ? d.expected.map((x) => (x.id === expectedForm.id ? record : x)) : [...d.expected, record],
    }));
    setExpectedForm(null);
    setNotice('Expected money saved.');
  }
  function deleteExpected(id) {
    if (!confirm('Delete this expected payment?')) return;
    setData((d) => ({ ...d, expected: d.expected.filter((x) => x.id !== id) }));
  }
  function openReceive(item) {
    const cats = categories.filter((c) => c.type === 'in');
    setReceiveForm({ item, amount: String(item.amount), date: todayISO(), categoryId: cats[0]?.id || '', paymentMethod: 'UPI' });
  }
  function confirmReceive(e) {
    e.preventDefault();
    const amount = Number(receiveForm.amount);
    if (!amount || amount <= 0) return setNotice('Enter the received amount.');
    const txId = uid();
    setData((d) => ({
      ...d,
      transactions: [
        ...d.transactions,
        {
          id: txId,
          type: 'in',
          amount,
          categoryId: receiveForm.categoryId,
          date: receiveForm.date,
          paymentMethod: receiveForm.paymentMethod,
          note: receiveForm.item.client ? `Received from ${receiveForm.item.client}` : 'Expected money received',
          createdAt: new Date().toISOString(),
        },
      ],
      expected: d.expected.map((x) =>
        x.id === receiveForm.item.id ? { ...x, status: 'received', receivedTransactionId: txId } : x
      ),
    }));
    setReceiveForm(null);
    setNotice('Marked received — added to Money In.');
  }
  function undoReceive(item) {
    setData((d) => ({
      ...d,
      transactions: d.transactions.filter((t) => t.id !== item.receivedTransactionId),
      expected: d.expected.map((x) =>
        x.id === item.id ? { ...x, status: 'pending', receivedTransactionId: null } : x
      ),
    }));
    setNotice('Moved back to pending.');
  }

  // ---- JSON export / import ----
  function exportJSON() {
    const payload = { app: 'money-tracking', version: 1, exportedAt: new Date().toISOString(), ...data };
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `money-tracking-${todayISO()}.json`);
    setNotice('JSON backup downloaded.');
  }
  function importJSON(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const incomingTx = Array.isArray(parsed.transactions) ? parsed.transactions : [];
        const incomingCats = Array.isArray(parsed.categories) ? parsed.categories : [];
        const incomingExp = Array.isArray(parsed.expected) ? parsed.expected : [];
        if (!incomingTx.length && !incomingCats.length && !incomingExp.length) {
          return setNotice('No money data found in that file.');
        }
        setData((d) => {
          const merge = (existing, incoming) => {
            const ids = new Set(existing.map((x) => x.id));
            return [...existing, ...incoming.filter((x) => x && x.id && !ids.has(x.id))];
          };
          return {
            transactions: merge(d.transactions, incomingTx),
            categories: merge(d.categories, incomingCats),
            expected: merge(d.expected, incomingExp),
          };
        });
        setNotice('JSON imported (merged, duplicates skipped).');
      } catch {
        setNotice('That file is not valid JSON.');
      }
    };
    reader.readAsText(file);
  }

  // ---- Excel export ----
  async function exportExcel() {
    try {
      const XLSX = await import('xlsx');
      const sorted = [...transactions].sort((a, b) => a.date.localeCompare(b.date));
      let running = 0;
      const txRows = sorted.map((t) => {
        running += t.type === 'in' ? Number(t.amount || 0) : -Number(t.amount || 0);
        return {
          Date: t.date,
          Type: t.type === 'in' ? 'Money In' : 'Money Out',
          Category: categoryName(t.categoryId),
          Note: t.note || '',
          'Payment Method': t.paymentMethod || '',
          'Money In (₹)': t.type === 'in' ? Number(t.amount) : '',
          'Money Out (₹)': t.type === 'out' ? Number(t.amount) : '',
          'Running Balance (₹)': running,
        };
      });
      txRows.push({
        Date: 'TOTAL',
        Type: '',
        Category: '',
        Note: '',
        'Payment Method': '',
        'Money In (₹)': transactions.filter((t) => t.type === 'in').reduce((s, t) => s + Number(t.amount || 0), 0),
        'Money Out (₹)': transactions.filter((t) => t.type === 'out').reduce((s, t) => s + Number(t.amount || 0), 0),
        'Running Balance (₹)': running,
      });

      const monthMap = new Map();
      for (const t of transactions) {
        const key = t.date.slice(0, 7);
        const row = monthMap.get(key) || { Month: key, 'Money In (₹)': 0, 'Money Out (₹)': 0 };
        row[t.type === 'in' ? 'Money In (₹)' : 'Money Out (₹)'] += Number(t.amount || 0);
        monthMap.set(key, row);
      }
      const monthlyRows = [...monthMap.values()]
        .sort((a, b) => a.Month.localeCompare(b.Month))
        .map((r) => ({ ...r, 'Balance (₹)': r['Money In (₹)'] - r['Money Out (₹)'] }));

      const catMap = new Map();
      for (const t of transactions) {
        const key = `${t.type}:${categoryName(t.categoryId)}`;
        const row = catMap.get(key) || { Category: categoryName(t.categoryId), Type: t.type === 'in' ? 'Money In' : 'Money Out', 'Total (₹)': 0, Entries: 0 };
        row['Total (₹)'] += Number(t.amount || 0);
        row.Entries += 1;
        catMap.set(key, row);
      }

      const expectedRows = [...expected]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((e) => ({
          'Expected Date': e.date,
          'Client / Source': e.client || '',
          'Amount (₹)': Number(e.amount),
          Status: e.status === 'received' ? 'Received' : e.date < today ? 'Overdue' : 'Pending',
          Note: e.note || '',
        }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txRows), 'Transactions');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(monthlyRows), 'Monthly Summary');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([...catMap.values()]), 'Category Summary');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expectedRows), 'Expected Money');
      XLSX.writeFile(wb, `money-tracking-${todayISO()}.xlsx`);
      setNotice('Excel file downloaded.');
    } catch {
      setNotice('Excel download failed in this browser.');
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const entryCats = entryForm ? categories.filter((c) => c.type === entryForm.type) : [];
  const receiveCats = categories.filter((c) => c.type === 'in');

  return (
    <div className="page">
      <header className="header">
        <div>
          <p className="eyebrow">Individual dashboard</p>
          <h1>Welcome, Rajarajan</h1>
        </div>
        <div className="header-actions">
          <button className="btn btn-dark" onClick={() => openEntry('in')}>+ Add Money In</button>
          <button className="btn btn-light" onClick={() => openEntry('out')}>+ Add Spending</button>
        </div>
      </header>

      {notice && <div className="notice" role="status">{notice}</div>}

      <section className="section">
        <div className="section-head">
          <h2>Overview</h2>
          <select className="select" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period">
            <option value="30d">Last 30 days</option>
            <option value="month">This month</option>
            <option value="2027">Year 2027</option>
            <option value="all">All time</option>
          </select>
        </div>

        <div className="card overview-card">
          <div className="stats">
            <div className="stat stat-active">
              <span>Earned</span>
              <strong>{fmtINR(earned)}</strong>
            </div>
            <div className="stat">
              <span>Spent</span>
              <strong>{fmtINR(spent)}</strong>
            </div>
            <div className="stat">
              <span>Balance</span>
              <strong className={balance < 0 ? 'negative' : ''}>{fmtINR(balance)}</strong>
            </div>
          </div>
          <div className="graph-head">
            <span>Earned over {range.label === 'all time' ? 'all time' : `the ${range.label}`}</span>
            <span className="legend">
              <i className="legend-line legend-blue" /> This period
              <i className="legend-line legend-grey" /> Previous period
            </span>
          </div>
          <LineGraph series={series} prevSeries={prevSeries} />
          <div className="graph-foot">
            <span>{range.start ? fmtDate(range.start) : 'Start'}</span>
            <span>{range.end ? fmtDate(range.end) : 'Today'}</span>
          </div>
        </div>
      </section>

      <section className="section grid-2">
        <div className="card">
          <h3>Spending by category</h3>
          {categoryBreakdown.length === 0 ? (
            <p className="muted">No spending in this period yet.</p>
          ) : (
            categoryBreakdown.map((c) => (
              <div className="bar-row" key={c.id}>
                <div className="bar-label">
                  <span>{c.name}</span>
                  <span>{fmtINR(c.total)} · {c.pct}%</span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${Math.max(c.pct, 2)}%` }} />
                </div>
              </div>
            ))
          )}
        </div>

        <div className="card">
          <h3>Monthly 2027</h3>
          <div className="monthly">
            {monthly2027.map((m) => (
              <div className="month-col" key={m.label} title={`${m.label}: In ${fmtINR(m.inSum)} · Out ${fmtINR(m.outSum)}`}>
                <div className="month-bars">
                  <div className="month-bar month-in" style={{ height: `${(m.inSum / monthlyMax) * 100}%` }} />
                  <div className="month-bar month-out" style={{ height: `${(m.outSum / monthlyMax) * 100}%` }} />
                </div>
                <span>{m.label}</span>
              </div>
            ))}
          </div>
          <p className="legend">
            <i className="legend-dot dot-in" /> Money In <i className="legend-dot dot-out" /> Money Out
          </p>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="purple-title">Expected Money</h2>
          <button className="btn btn-purple" onClick={() => openExpected()}>+ Add Expected</button>
        </div>
        <div className="card expected-card">
          <div className="stats stats-3">
            <div className="stat">
              <span>Pending</span>
              <strong className="purple">{fmtINR(expectedPendingTotal)}</strong>
            </div>
            <div className="stat">
              <span>This month</span>
              <strong className="purple">{fmtINR(expectedThisMonth)}</strong>
            </div>
            <div className="stat">
              <span>Overdue</span>
              <strong className={expectedOverdueTotal ? 'negative' : 'purple'}>{fmtINR(expectedOverdueTotal)}</strong>
            </div>
          </div>

          <div className="graph-head">
            <span>Expected money coming in</span>
            <span className="toggle">
              <button className={expectedGraph === 'month' ? 'toggle-on toggle-purple' : ''} onClick={() => setExpectedGraph('month')}>By month</button>
              <button className={expectedGraph === 'date' ? 'toggle-on toggle-purple' : ''} onClick={() => setExpectedGraph('date')}>By date</button>
            </span>
          </div>

          {expectedGraph === 'month' ? (
            <div className="monthly expected-monthly">
              {expectedByMonth.map((b) => (
                <div className="month-col" key={b.label} title={`${b.label}: ${fmtINR(b.total)}`}>
                  <div className="month-bars single">
                    <div
                      className={`month-bar ${b.label === 'Overdue' ? 'month-overdue' : 'month-purple'}`}
                      style={{ height: `${(b.total / expectedMonthMax) * 100}%` }}
                    />
                  </div>
                  <span>{b.label}</span>
                </div>
              ))}
            </div>
          ) : (
            <LineGraph series={expectedByDateSeries} prevSeries={[]} color="#7c3aed" />
          )}

          {expected.length === 0 ? (
            <p className="muted">No expected payments yet. Add the amount and date you will get from a client.</p>
          ) : (
            <ul className="list">
              {[...expected]
                .sort((a, b) => a.date.localeCompare(b.date))
                .map((e) => {
                  const overdue = e.status === 'pending' && e.date < today;
                  return (
                    <li key={e.id} className="list-row">
                      <div className="list-main">
                        <strong>{e.client || 'Expected payment'}</strong>
                        <span className="muted">
                          {fmtDate(e.date)}
                          {e.note ? ` · ${e.note}` : ''}
                        </span>
                      </div>
                      <span className={`badge ${e.status === 'received' ? 'badge-green' : overdue ? 'badge-red' : 'badge-purple'}`}>
                        {e.status === 'received' ? 'Received' : overdue ? 'Overdue' : 'Pending'}
                      </span>
                      <strong className="amount purple">{fmtINR(e.amount)}</strong>
                      <span className="row-actions">
                        {e.status === 'pending' ? (
                          <button className="btn btn-small btn-purple" onClick={() => openReceive(e)}>Mark received</button>
                        ) : (
                          <button className="btn btn-small btn-light" onClick={() => undoReceive(e)}>Undo</button>
                        )}
                        <button className="btn btn-small btn-light" onClick={() => openExpected(e)}>Edit</button>
                        <button className="btn btn-small btn-light danger" onClick={() => deleteExpected(e.id)}>Delete</button>
                      </span>
                    </li>
                  );
                })}
            </ul>
          )}
        </div>
      </section>

      <section className="section">
        <h2>Money</h2>
        <div className="card">
          <div className="section-head">
            <h3>Activity</h3>
            <span className="toggle">
              <button className={tab === 'in' ? 'toggle-on' : ''} onClick={() => setTab('in')}>Money In</button>
              <button className={tab === 'out' ? 'toggle-on' : ''} onClick={() => setTab('out')}>Money Out</button>
            </span>
          </div>
          <input
            className="input search"
            placeholder="Search category, note, amount…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {activity.length === 0 ? (
            <p className="muted">No {tab === 'in' ? 'Money In' : 'Money Out'} entries yet.</p>
          ) : (
            <ul className="list">
              {activity.map((t) => (
                <li key={t.id} className="list-row">
                  <div className="list-main">
                    <strong>{categoryName(t.categoryId)}</strong>
                    <span className="muted">
                      {fmtDate(t.date)} · {t.paymentMethod}
                      {t.note ? ` · ${t.note}` : ''}
                    </span>
                  </div>
                  <strong className={`amount ${t.type === 'in' ? 'positive' : ''}`}>
                    {t.type === 'in' ? '+' : '−'}{fmtINR(t.amount)}
                  </strong>
                  <span className="row-actions">
                    <button className="btn btn-small btn-light" onClick={() => openEntry(t.type, t)}>Edit</button>
                    <button className="btn btn-small btn-light danger" onClick={() => deleteEntry(t.id)}>Delete</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="section grid-2">
        <div className="card">
          <h3>Categories</h3>
          <form className="inline-form" onSubmit={addCategory}>
            <input
              className="input"
              placeholder="New category name"
              value={newCategory.name}
              onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })}
            />
            <select
              className="select"
              value={newCategory.type}
              onChange={(e) => setNewCategory({ ...newCategory, type: e.target.value })}
              aria-label="Category type"
            >
              <option value="in">Money In</option>
              <option value="out">Money Out</option>
            </select>
            <button className="btn btn-dark" type="submit">Add</button>
          </form>
          {['in', 'out'].map((type) => (
            <div key={type}>
              <p className="muted small">{type === 'in' ? 'Money In categories' : 'Money Out categories'}</p>
              <div className="chips">
                {categories
                  .filter((c) => c.type === type)
                  .map((c) => (
                    <span className="chip" key={c.id}>
                      {c.name}
                      <button type="button" title="Rename" onClick={() => renameCategory(c.id)}>✎</button>
                      <button type="button" title="Delete" onClick={() => deleteCategory(c.id)}>×</button>
                    </span>
                  ))}
              </div>
            </div>
          ))}
        </div>

        <div className="card">
          <h3>Download &amp; backup</h3>
          <p className="muted">
            Data is stored as JSON in this browser (localStorage). Download a JSON backup regularly, and import it on
            another device to restore or merge.
          </p>
          <div className="backup-actions">
            <button className="btn btn-dark" onClick={exportExcel}>Download Excel</button>
            <button className="btn btn-light" onClick={exportJSON}>Download JSON</button>
            <button className="btn btn-light" onClick={() => fileRef.current?.click()}>Import JSON</button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                if (e.target.files?.[0]) importJSON(e.target.files[0]);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      </section>

      {entryForm && (
        <div className="modal-backdrop" onClick={() => setEntryForm(null)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={saveEntry}>
            <div className="modal-head">
              <h3>{entryForm.id ? 'Edit entry' : 'Add entry'}</h3>
              <button type="button" className="icon-btn" onClick={() => setEntryForm(null)} aria-label="Close">×</button>
            </div>
            <span className="toggle toggle-full">
              <button
                type="button"
                className={entryForm.type === 'in' ? 'toggle-on' : ''}
                onClick={() => {
                  const cats = categories.filter((c) => c.type === 'in');
                  setEntryForm({ ...entryForm, type: 'in', categoryId: cats[0]?.id || '' });
                }}
              >
                Money In
              </button>
              <button
                type="button"
                className={entryForm.type === 'out' ? 'toggle-on' : ''}
                onClick={() => {
                  const cats = categories.filter((c) => c.type === 'out');
                  setEntryForm({ ...entryForm, type: 'out', categoryId: cats[0]?.id || '' });
                }}
              >
                Money Out
              </button>
            </span>
            <label>
              Amount (₹)
              <input
                className="input"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={entryForm.amount}
                onChange={(e) => setEntryForm({ ...entryForm, amount: e.target.value })}
                autoFocus
              />
            </label>
            <label>
              Category
              <select
                className="input"
                value={entryForm.categoryId}
                onChange={(e) => setEntryForm({ ...entryForm, categoryId: e.target.value })}
              >
                {entryCats.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <div className="form-2col">
              <label>
                Date
                <input
                  className="input"
                  type="date"
                  value={entryForm.date}
                  onChange={(e) => setEntryForm({ ...entryForm, date: e.target.value })}
                />
              </label>
              <label>
                Payment method
                <select
                  className="input"
                  value={entryForm.paymentMethod}
                  onChange={(e) => setEntryForm({ ...entryForm, paymentMethod: e.target.value })}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Note
              <input
                className="input"
                placeholder={entryForm.type === 'in' ? 'e.g. Client website payment' : 'e.g. Lunch, petrol, parents'}
                value={entryForm.note}
                onChange={(e) => setEntryForm({ ...entryForm, note: e.target.value })}
              />
            </label>
            <button className="btn btn-dark btn-full" type="submit">
              {entryForm.id ? 'Save changes' : entryForm.type === 'in' ? 'Add Money In' : 'Add Spending'}
            </button>
          </form>
        </div>
      )}

      {expectedForm && (
        <div className="modal-backdrop" onClick={() => setExpectedForm(null)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={saveExpected}>
            <div className="modal-head">
              <h3>{expectedForm.id ? 'Edit expected money' : 'Add expected money'}</h3>
              <button type="button" className="icon-btn" onClick={() => setExpectedForm(null)} aria-label="Close">×</button>
            </div>
            <label>
              Amount (₹)
              <input
                className="input"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={expectedForm.amount}
                onChange={(e) => setExpectedForm({ ...expectedForm, amount: e.target.value })}
                autoFocus
              />
            </label>
            <label>
              Client / source
              <input
                className="input"
                placeholder="e.g. Client name"
                value={expectedForm.client}
                onChange={(e) => setExpectedForm({ ...expectedForm, client: e.target.value })}
              />
            </label>
            <label>
              Expected date
              <input
                className="input"
                type="date"
                value={expectedForm.date}
                onChange={(e) => setExpectedForm({ ...expectedForm, date: e.target.value })}
              />
            </label>
            <label>
              Note
              <input
                className="input"
                placeholder="e.g. Final payment for website"
                value={expectedForm.note}
                onChange={(e) => setExpectedForm({ ...expectedForm, note: e.target.value })}
              />
            </label>
            <button className="btn btn-purple btn-full" type="submit">Save expected money</button>
          </form>
        </div>
      )}

      {receiveForm && (
        <div className="modal-backdrop" onClick={() => setReceiveForm(null)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={confirmReceive}>
            <div className="modal-head">
              <h3>Mark received</h3>
              <button type="button" className="icon-btn" onClick={() => setReceiveForm(null)} aria-label="Close">×</button>
            </div>
            <p className="muted">
              {receiveForm.item.client || 'Expected payment'} · expected {fmtINR(receiveForm.item.amount)} on{' '}
              {fmtDate(receiveForm.item.date)}. This adds it to Money In once.
            </p>
            <label>
              Received amount (₹)
              <input
                className="input"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={receiveForm.amount}
                onChange={(e) => setReceiveForm({ ...receiveForm, amount: e.target.value })}
                autoFocus
              />
            </label>
            <div className="form-2col">
              <label>
                Received date
                <input
                  className="input"
                  type="date"
                  value={receiveForm.date}
                  onChange={(e) => setReceiveForm({ ...receiveForm, date: e.target.value })}
                />
              </label>
              <label>
                Payment method
                <select
                  className="input"
                  value={receiveForm.paymentMethod}
                  onChange={(e) => setReceiveForm({ ...receiveForm, paymentMethod: e.target.value })}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Category
              <select
                className="input"
                value={receiveForm.categoryId}
                onChange={(e) => setReceiveForm({ ...receiveForm, categoryId: e.target.value })}
              >
                {receiveCats.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <button className="btn btn-purple btn-full" type="submit">Received — add to Money In</button>
          </form>
        </div>
      )}
    </div>
  );
}
