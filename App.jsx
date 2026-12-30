import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase, supabaseConfigured } from './supabaseClient.js';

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

function normalizeData(parsed = {}) {
  return {
    transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
    categories: Array.isArray(parsed.categories) && parsed.categories.length ? parsed.categories : DEFAULT_CATEGORIES,
    expected: Array.isArray(parsed.expected) ? parsed.expected : [],
    savings: Array.isArray(parsed.savings) ? parsed.savings : [],
  };
}

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeData();
    return normalizeData(JSON.parse(raw));
  } catch {
    return normalizeData();
  }
}

function monthLabel(month) {
  if (!month) return '';
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[(m || 1) - 1]} ${y}`;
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
  const [savingForm, setSavingForm] = useState(null); // {month, amount, note}
  const [savingsYear, setSavingsYear] = useState(String(new Date().getFullYear()));
  const [spendingGraph, setSpendingGraph] = useState('month');
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(supabaseConfigured);
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ email: '', password: '' });
  const [authBusy, setAuthBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState(supabaseConfigured ? 'Sign in to sync' : 'Local only — Supabase not configured');
  const [cloudReady, setCloudReady] = useState(false);
  const [localOnly, setLocalOnly] = useState(false);
  const lastCloudJsonRef = useRef('');
  const dataRef = useRef(data);
  dataRef.current = data;
  const fileRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* storage blocked/full — JSON export still works */
    }
  }, [data]);

  // Supabase Auth session
  useEffect(() => {
    if (!supabaseConfigured) return undefined;
    let mounted = true;
    supabase.auth.getSession().then(({ data: sessionData }) => {
      if (!mounted) return;
      setUser(sessionData.session?.user || null);
      setAuthLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null);
      setAuthLoading(false);
      if (!session?.user) {
        setCloudReady(false);
        setSyncStatus('Sign in to sync');
      }
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // First cloud load for this user. If no row exists, upload this device's
  // existing local data once (useful when first signing in on the laptop).
  useEffect(() => {
    if (!supabaseConfigured || !user) return undefined;
    let cancelled = false;
    setCloudReady(false);
    setSyncStatus('Loading from Supabase…');
    (async () => {
      const { data: row, error } = await supabase
        .from('money_data')
        .select('data, updated_at')
        .eq('id', user.id)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        setSyncStatus(`Sync error: ${error.message}`);
        return;
      }
      if (row?.data) {
        const cloudData = normalizeData(row.data);
        lastCloudJsonRef.current = JSON.stringify(cloudData);
        setData(cloudData);
        setSyncStatus('Synced with Supabase');
      } else {
        const localData = normalizeData(dataRef.current);
        const { error: insertError } = await supabase.from('money_data').upsert({
          id: user.id,
          data: localData,
          updated_at: new Date().toISOString(),
        });
        if (cancelled) return;
        if (insertError) {
          setSyncStatus(`Sync error: ${insertError.message}`);
          return;
        }
        lastCloudJsonRef.current = JSON.stringify(localData);
        setSyncStatus('Local data uploaded to Supabase');
      }
      setCloudReady(true);
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  // Debounced cloud save after every change (last save wins across devices).
  useEffect(() => {
    if (!supabaseConfigured || !user || !cloudReady) return undefined;
    const json = JSON.stringify(data);
    if (json === lastCloudJsonRef.current) return undefined;
    setSyncStatus('Saving to Supabase…');
    const t = setTimeout(async () => {
      const { error } = await supabase.from('money_data').upsert({
        id: user.id,
        data: normalizeData(data),
        updated_at: new Date().toISOString(),
      });
      if (error) {
        setSyncStatus(`Sync error: ${error.message}`);
      } else {
        lastCloudJsonRef.current = json;
        setSyncStatus('Synced with Supabase');
      }
    }, 800);
    return () => clearTimeout(t);
  }, [data, user?.id, cloudReady]);

  // Live updates from another signed-in device (requires Realtime enabled
  // by supabase.sql; the app still syncs on load/save without it).
  useEffect(() => {
    if (!supabaseConfigured || !user || !cloudReady) return undefined;
    const channel = supabase
      .channel(`money-data-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'money_data', filter: `id=eq.${user.id}` },
        (payload) => {
          if (!payload.new?.data) return;
          const cloudData = normalizeData(payload.new.data);
          const json = JSON.stringify(cloudData);
          if (json === lastCloudJsonRef.current || json === JSON.stringify(dataRef.current)) return;
          lastCloudJsonRef.current = json;
          setData(cloudData);
          setSyncStatus('Updated from another device');
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user?.id, cloudReady]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  const { transactions, categories, expected, savings } = data;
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

  // ---- Monthly savings ----
  const savingsYears = useMemo(() => {
    const years = new Set([String(new Date().getFullYear()), '2027', savingsYear]);
    savings.forEach((x) => { if (x.month) years.add(x.month.slice(0, 4)); });
    return [...years].sort();
  }, [savings, savingsYear]);
  const savingsByMonth = useMemo(
    () => MONTHS.map((label, i) => {
      const month = `${savingsYear}-${String(i + 1).padStart(2, '0')}`;
      const row = savings.find((x) => x.month === month);
      return { label, month, amount: Number(row?.amount || 0), note: row?.note || '' };
    }),
    [savings, savingsYear]
  );
  const savingsMax = Math.max(...savingsByMonth.map((x) => x.amount), 1);
  const savingsTotal = savings.reduce((sum, x) => sum + Number(x.amount || 0), 0);
  const savingsThisMonth = savings.find((x) => x.month === todayISO().slice(0, 7))?.amount || 0;
  const savingsAverage = savings.length ? savingsTotal / savings.length : 0;
  let savingsCumulative = 0;
  const savingsCumulativeSeries = savingsByMonth.map((x) => {
    savingsCumulative += x.amount;
    return savingsCumulative;
  });

  // ---- Spending graph ----
  const spendingThisMonth = transactions
    .filter((t) => t.type === 'out' && t.date.slice(0, 7) === todayISO().slice(0, 7))
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const lastMonthDate = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
  const spendingLastMonth = transactions
    .filter((t) => t.type === 'out' && t.date.slice(0, 7) === toISO(lastMonthDate).slice(0, 7))
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const spendingDailyAverage = spendingThisMonth / Math.max(new Date().getDate(), 1);
  const spendingByMonth = useMemo(() => {
    const base = new Date();
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(base.getFullYear(), base.getMonth() - 11 + i, 1);
      const prefix = toISO(d).slice(0, 7);
      const total = transactions
        .filter((t) => t.type === 'out' && t.date.startsWith(prefix))
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);
      return { label: `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, total };
    });
  }, [transactions]);
  const spendingByDay = useMemo(() => {
    const now = new Date();
    const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return Array.from({ length: days }, (_, i) => {
      const date = toISO(new Date(now.getFullYear(), now.getMonth(), i + 1));
      const total = transactions
        .filter((t) => t.type === 'out' && t.date === date)
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);
      return { label: String(i + 1), date, total };
    });
  }, [transactions]);
  const spendingGraphData = spendingGraph === 'month' ? spendingByMonth : spendingByDay;
  const spendingGraphMax = Math.max(...spendingGraphData.map((x) => x.total), 1);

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

  // ---- Auth ----
  async function submitAuth(e) {
    e.preventDefault();
    if (!supabaseConfigured) return;
    setAuthBusy(true);
    try {
      const email = authForm.email.trim();
      const result = authMode === 'signup'
        ? await supabase.auth.signUp({ email, password: authForm.password })
        : await supabase.auth.signInWithPassword({ email, password: authForm.password });
      if (result.error) throw result.error;
      if (authMode === 'signup' && !result.data.session) {
        setNotice('Account created. Confirm your email, then sign in.');
        setAuthMode('login');
      } else {
        setNotice(authMode === 'signup' ? 'Account created and signed in.' : 'Signed in.');
      }
    } catch (err) {
      setNotice(err.message || 'Sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  }
  async function signOut() {
    await supabase.auth.signOut();
    setCloudReady(false);
    setNotice('Signed out.');
  }

  // ---- Monthly savings actions ----
  function openSaving(month = todayISO().slice(0, 7)) {
    const existing = savings.find((x) => x.month === month);
    setSavingForm({ month, amount: existing ? String(existing.amount) : '', note: existing?.note || '' });
  }
  function saveSaving(e) {
    e.preventDefault();
    const amount = Number(savingForm.amount);
    if (!savingForm.month) return setNotice('Pick a month.');
    if (Number.isNaN(amount) || amount < 0) return setNotice('Enter a valid saving amount.');
    const record = {
      id: `saving-${savingForm.month}`,
      month: savingForm.month,
      amount,
      note: savingForm.note.trim(),
      updatedAt: new Date().toISOString(),
    };
    setData((d) => ({
      ...d,
      savings: [...d.savings.filter((x) => x.month !== savingForm.month), record]
        .sort((a, b) => a.month.localeCompare(b.month)),
    }));
    setSavingsYear(savingForm.month.slice(0, 4));
    setSavingForm(null);
    setNotice(`Saving updated for ${monthLabel(record.month)}.`);
  }
  function deleteSaving(month) {
    if (!confirm(`Delete saving for ${monthLabel(month)}?`)) return;
    setData((d) => ({ ...d, savings: d.savings.filter((x) => x.month !== month) }));
  }

  // ---- JSON export / import ----
  function exportJSON() {
    const payload = { app: 'money-tracking', version: 2, exportedAt: new Date().toISOString(), ...normalizeData(data) };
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
        const incomingSavings = Array.isArray(parsed.savings) ? parsed.savings : [];
        if (!incomingTx.length && !incomingCats.length && !incomingExp.length && !incomingSavings.length) {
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
            savings: (() => {
              const months = new Set(d.savings.map((x) => x.month));
              return [...d.savings, ...incomingSavings.filter((x) => x && x.month && !months.has(x.month))]
                .sort((a, b) => a.month.localeCompare(b.month));
            })(),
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
      for (const saving of savings) {
        const row = monthMap.get(saving.month) || { Month: saving.month, 'Money In (₹)': 0, 'Money Out (₹)': 0 };
        row['Saved (₹)'] = Number(saving.amount || 0);
        monthMap.set(saving.month, row);
      }
      const monthlyRows = [...monthMap.values()]
        .sort((a, b) => a.Month.localeCompare(b.Month))
        .map((r) => ({
          ...r,
          'Saved (₹)': r['Saved (₹)'] || 0,
          'Balance (₹)': r['Money In (₹)'] - r['Money Out (₹)'],
        }));
      const savingRows = [...savings]
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((x) => ({ Month: x.month, 'Saved (₹)': Number(x.amount || 0), Note: x.note || '' }));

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
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(savingRows), 'Monthly Savings');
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

  if (supabaseConfigured && authLoading) {
    return <div className="page auth-page"><div className="card auth-card"><h1>Money Tracking</h1><p className="muted">Checking sign-in…</p></div></div>;
  }

  if (supabaseConfigured && !user) {
    return (
      <div className="page auth-page">
        <form className="card auth-card" onSubmit={submitAuth}>
          <p className="eyebrow">Individual dashboard</p>
          <h1>Welcome, Rajarajan</h1>
          <p className="muted">Sign in with the same email on laptop and mobile. Your money data syncs through Supabase.</p>
          {notice && <div className="notice" role="status">{notice}</div>}
          <label>
            Email
            <input className="input" type="email" autoComplete="email" required value={authForm.email}
              onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} />
          </label>
          <label>
            Password
            <input className="input" type="password" autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
              required minLength="6" value={authForm.password}
              onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} />
          </label>
          <button className="btn btn-dark btn-full" type="submit" disabled={authBusy}>
            {authBusy ? 'Please wait…' : authMode === 'signup' ? 'Create account' : 'Sign in'}
          </button>
          <button className="btn btn-light btn-full" type="button"
            onClick={() => setAuthMode(authMode === 'signup' ? 'login' : 'signup')}>
            {authMode === 'signup' ? 'Already have an account? Sign in' : 'First time? Create account'}
          </button>
        </form>
      </div>
    );
  }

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
          {user && <button className="btn btn-light" onClick={signOut}>Sign out</button>}
        </div>
      </header>

      {notice && <div className="notice" role="status">{notice}</div>}
      <div className={`sync-banner ${supabaseConfigured ? '' : 'sync-warning'}`} role="status">
        <span>{syncStatus}{user?.email ? ` · ${user.email}` : ''}</span>
        {!supabaseConfigured && !localOnly && (
          <button className="btn btn-small btn-light" onClick={() => setLocalOnly(true)}>Use local only</button>
        )}
      </div>
      {!supabaseConfigured && (
        <p className="muted setup-note">
          Supabase is not configured in this deployment, so data stays in this browser only. Add
          VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Vercel, then redeploy. See README.md.
        </p>
      )}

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
          <h2 className="teal-title">Monthly Savings</h2>
          <span className="head-actions">
            <select className="select" value={savingsYear} onChange={(e) => setSavingsYear(e.target.value)} aria-label="Savings year">
              {savingsYears.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <button className="btn btn-teal" onClick={() => openSaving()}>Update Saving</button>
          </span>
        </div>
        <div className="card savings-card">
          <div className="stats stats-3">
            <div className="stat"><span>Total saved</span><strong className="teal">{fmtINR(savingsTotal)}</strong></div>
            <div className="stat"><span>This month</span><strong className="teal">{fmtINR(savingsThisMonth)}</strong></div>
            <div className="stat"><span>Average / month</span><strong className="teal">{fmtINR(savingsAverage)}</strong></div>
          </div>
          <div className="graph-head"><span>Saved per month in {savingsYear}</span><span className="legend"><i className="legend-dot dot-teal" /> Monthly saving</span></div>
          <div className="monthly savings-monthly">
            {savingsByMonth.map((m) => (
              <button type="button" className="month-col month-button" key={m.month}
                title={`${monthLabel(m.month)}: ${fmtINR(m.amount)}`} onClick={() => openSaving(m.month)}>
                <span className="month-bars single">
                  <span className="month-bar month-teal" style={{ height: `${(m.amount / savingsMax) * 100}%` }} />
                </span>
                <span>{m.label}</span>
              </button>
            ))}
          </div>
          <p className="muted small">Tap a month to add or update that month's saving. Total-saved line reaches {fmtINR(savingsCumulativeSeries[savingsCumulativeSeries.length - 1] || 0)} in {savingsYear}.</p>
          {savings.length === 0 ? (
            <p className="muted">No monthly savings yet. Tap Update Saving each month.</p>
          ) : (
            <ul className="list">
              {[...savings].sort((a, b) => b.month.localeCompare(a.month)).map((x) => (
                <li key={x.id || x.month} className="list-row">
                  <div className="list-main"><strong>{monthLabel(x.month)}</strong>{x.note ? <span className="muted">{x.note}</span> : null}</div>
                  <strong className="amount teal">{fmtINR(x.amount)}</strong>
                  <span className="row-actions">
                    <button className="btn btn-small btn-light" onClick={() => openSaving(x.month)}>Edit</button>
                    <button className="btn btn-small btn-light danger" onClick={() => deleteSaving(x.month)}>Delete</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="red-title">Spending</h2>
          <span className="toggle">
            <button className={spendingGraph === 'month' ? 'toggle-on toggle-red' : ''} onClick={() => setSpendingGraph('month')}>By month</button>
            <button className={spendingGraph === 'day' ? 'toggle-on toggle-red' : ''} onClick={() => setSpendingGraph('day')}>By day</button>
          </span>
        </div>
        <div className="card spending-card">
          <div className="stats stats-3">
            <div className="stat"><span>This month</span><strong className="red">{fmtINR(spendingThisMonth)}</strong></div>
            <div className="stat"><span>Last month</span><strong className="red">{fmtINR(spendingLastMonth)}</strong></div>
            <div className="stat"><span>Daily average</span><strong className="red">{fmtINR(spendingDailyAverage)}</strong></div>
          </div>
          <div className="graph-head">
            <span>{spendingGraph === 'month' ? 'Spending in the last 12 months' : 'Spending by day this month'}</span>
            <span className="legend"><i className="legend-dot dot-red" /> Money Out</span>
          </div>
          <div className={`monthly spending-monthly ${spendingGraph === 'day' ? 'spending-daily' : ''}`}>
            {spendingGraphData.map((m, i) => (
              <div className="month-col" key={`${m.label}-${i}`} title={`${m.date ? fmtDate(m.date) : m.label}: ${fmtINR(m.total)}`}>
                <div className="month-bars single">
                  <div className="month-bar month-red" style={{ height: `${(m.total / spendingGraphMax) * 100}%` }} />
                </div>
                <span>{m.label}</span>
              </div>
            ))}
          </div>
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
            {supabaseConfigured
              ? 'Data syncs to Supabase for your signed-in account, with a local browser copy as backup. Download JSON regularly too.'
              : 'Data is stored as JSON in this browser (localStorage) until Supabase env vars are added in Vercel. Download a JSON backup regularly.'}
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

      {savingForm && (
        <div className="modal-backdrop" onClick={() => setSavingForm(null)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={saveSaving}>
            <div className="modal-head">
              <h3>Update monthly saving</h3>
              <button type="button" className="icon-btn" onClick={() => setSavingForm(null)} aria-label="Close">×</button>
            </div>
            <label>
              Month
              <input className="input" type="month" required value={savingForm.month}
                onChange={(e) => {
                  const month = e.target.value;
                  const existing = savings.find((x) => x.month === month);
                  setSavingForm({ month, amount: existing ? String(existing.amount) : '', note: existing?.note || '' });
                }} />
            </label>
            <label>
              Saved amount (₹)
              <input className="input" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00"
                value={savingForm.amount} onChange={(e) => setSavingForm({ ...savingForm, amount: e.target.value })} autoFocus />
            </label>
            <label>
              Note
              <input className="input" placeholder="e.g. Saved in bank / car fund" value={savingForm.note}
                onChange={(e) => setSavingForm({ ...savingForm, note: e.target.value })} />
            </label>
            <p className="muted small">Updating the same month replaces its saved amount.</p>
            <button className="btn btn-teal btn-full" type="submit">Save monthly saving</button>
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
