'use client';

import { useMemo, useState } from 'react';
import { CalendarDays, ChevronDown, Filter, Users } from 'lucide-react';
import { lkr } from '@/components/dashboard/shared/UiKit';
import { magnetsOf, salesOf, type CrmUser, type Lead } from '@/lib/crm';
import { commissionFor, type CommissionTier } from '@/lib/commission';

type Period = 'today' | 'week' | 'month' | 'year' | 'custom';
const MAX_CUSTOM_DAYS = 366;
const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'year', label: 'This Year' },
  { key: 'custom', label: 'Custom' },
];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const p2 = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const monthKey = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
const parseDay = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
};

interface Row {
  key: string;
  label: string;
  calls: number;
  leads: number;
  orders: number;
  magnets: number;
  sales: number;
  commission: number | null;
}

/** Calls, new leads, orders, magnets, sales and commission, bucketed by day (today / week / month) or by month (year). */
export default function HistoryPanel({
  isAdmin,
  me,
  users,
  leads,
  tiers,
}: {
  isAdmin: boolean;
  me: string;
  users: CrmUser[];
  leads: Lead[];
  tiers: CommissionTier[];
}) {
  const [period, setPeriod] = useState<Period>('month');
  const [who, setWho] = useState('all');
  const [hideEmpty, setHideEmpty] = useState(false);
  // Custom range (YYYY-MM-DD): starts as 1st of this month to today.
  const [from, setFrom] = useState(() => { const n = new Date(); return dayKey(new Date(n.getFullYear(), n.getMonth(), 1)); });
  const [to, setTo] = useState(() => dayKey(new Date()));
  const sel = isAdmin ? who : me;
  const pick = (u: string) => sel === 'all' || u === sel;

  const { rows, total, capped } = useMemo(() => {
    const now = new Date();
    const sod = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const byMonth = period === 'year';
    let days: Date[] = [];
    let capped = false;
    if (period === 'today') days = [sod];
    else if (period === 'week') {
      const mon = new Date(sod);
      mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
      days = Array.from({ length: 7 }, (_, i) => new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i));
    } else if (period === 'month') {
      const n = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      days = Array.from({ length: n }, (_, i) => new Date(now.getFullYear(), now.getMonth(), i + 1));
    } else if (period === 'custom') {
      let a = parseDay(from) ?? sod;
      let b = parseDay(to) ?? sod;
      if (a.getTime() > b.getTime()) [a, b] = [b, a];
      const span = Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
      capped = span > MAX_CUSTOM_DAYS;
      days = Array.from({ length: Math.min(span, MAX_CUSTOM_DAYS) }, (_, i) => new Date(a.getFullYear(), a.getMonth(), a.getDate() + i));
    } else {
      days = Array.from({ length: 12 }, (_, i) => new Date(now.getFullYear(), i, 1));
    }
    days = days.filter((d) => d.getTime() <= sod.getTime() || (byMonth && d.getMonth() <= now.getMonth()));
    const keyOf = (d: Date) => (byMonth ? monthKey(d) : dayKey(d));
    const map = new Map<string, Row>();
    days.forEach((d) =>
      map.set(keyOf(d), {
        key: keyOf(d),
        label: byMonth
          ? `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
          : `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} (${d.toLocaleDateString('en-GB', { weekday: 'short' })})`,
        calls: 0,
        leads: 0,
        orders: 0,
        magnets: 0,
        sales: 0,
        commission: byMonth || period === 'custom' ? 0 : null,
      })
    );
    const at = (iso: string) => {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? null : map.get(keyOf(d)) ?? null;
    };

    leads.forEach((l) => {
      l.history.forEach((h) => {
        if (h.system || !pick(h.by)) return;
        const r = at(h.at);
        if (r) r.calls += 1;
      });
      if (pick(l.owner)) {
        const r = at(l.dateAdded);
        if (r) r.leads += 1;
      }
    });

    // Sales, plus each user's own monthly sales (commission tiers are per user, per month).
    const perUserMonth = new Map<string, number>();
    // Custom range: sales inside the range, kept so each can get its user's commission rate for that month.
    const inRange: { row: Row; owner: string; mk: string; total: number }[] = [];
    leads
      .filter((l) => l.status === 'Converted' && pick(l.owner))
      .forEach((l) =>
        salesOf(l).forEach((s) => {
          const d = new Date(s.convertedAt);
          if (Number.isNaN(d.getTime())) return;
          const k = `${l.owner}|${monthKey(d)}`;
          perUserMonth.set(k, (perUserMonth.get(k) ?? 0) + (s.total ?? 0));
          const r = at(s.convertedAt);
          if (!r) return;
          r.orders += 1;
          r.magnets += magnetsOf(s);
          r.sales += s.total ?? 0;
          inRange.push({ row: r, owner: l.owner, mk: monthKey(d), total: s.total ?? 0 });
        })
      );
    // The rate depends on the user's sales for the whole month, so a day in a custom range uses that month's rate.
    if (period === 'custom') {
      inRange.forEach(({ row, owner, mk, total }) => {
        const rate = commissionFor(tiers, perUserMonth.get(`${owner}|${mk}`) ?? 0).rate;
        row.commission = (row.commission ?? 0) + (total * rate) / 100;
      });
    }
    const commissionOfMonth = (mk: string) =>
      [...perUserMonth.entries()].filter(([k]) => k.endsWith(`|${mk}`)).reduce((sum, [, v]) => sum + commissionFor(tiers, v).amount, 0);
    if (byMonth) map.forEach((r) => (r.commission = commissionOfMonth(r.key)));

    const list = [...map.values()].reverse();
    const sum = (f: (r: Row) => number) => list.reduce((n, r) => n + f(r), 0);
    const total: Row = {
      key: 'total',
      label: 'Total',
      calls: sum((r) => r.calls),
      leads: sum((r) => r.leads),
      orders: sum((r) => r.orders),
      magnets: sum((r) => r.magnets),
      sales: sum((r) => r.sales),
      commission: byMonth || period === 'custom' ? sum((r) => r.commission ?? 0) : period === 'month' ? commissionOfMonth(monthKey(now)) : null,
    };
    return { rows: list, total, capped };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, tiers, period, sel, from, to]);

  const heads = [period === 'year' ? 'Month' : 'Date', 'Calls made', 'New leads', 'Orders', 'Magnets sold', 'Sales (LKR)', 'Commission'];
  const visibleRows = useMemo(
    () => (hideEmpty ? rows.filter((r) => r.calls || r.leads || r.orders || r.sales) : rows),
    [rows, hideEmpty]
  );

  const selectCls =
    'h-9 appearance-none rounded-lg border border-[#E2E8F0] bg-white pl-3 pr-8 text-xs font-semibold text-[#0F172A] shadow-2xs transition hover:border-[#CBD5E1] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15';
  const dateInputCls =
    'h-9 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs font-medium text-[#0F172A] shadow-2xs transition hover:border-[#CBD5E1] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15';

  const summaryCards = [
    { label: 'Calls Made', value: String(total.calls), accent: 'text-[#0F172A]' },
    { label: 'New Leads', value: String(total.leads), accent: 'text-[#0F172A]' },
    { label: 'Orders', value: String(total.orders), accent: 'text-[#0F172A]' },
    { label: 'Magnets Sold', value: String(total.magnets), accent: 'text-[#0F172A]' },
    { label: 'Total Sales', value: lkr(total.sales), accent: 'text-[#2563EB]' },
    {
      label: 'Commission',
      value: total.commission === null ? '—' : lkr(total.commission),
      accent: 'text-emerald-600',
    },
  ];

  return (
    <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xs">
      {/* Header & Filters */}
      <div className="flex flex-col gap-3 border-b border-[#E2E8F0] bg-white px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB]">
            <CalendarDays size={18} />
          </span>
          <div>
            <h2 className="text-sm font-bold text-[#0F172A]">Activity History</h2>
            <p className="text-xs text-[#64748B]">
              {isAdmin ? 'Calls, leads, sales and commission for the team or an individual.' : 'Your calls, leads, sales and commission.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin && (
            <div className="relative">
              <Users size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
              <select
                value={who}
                onChange={(e) => setWho(e.target.value)}
                className={`${selectCls} w-44 pl-8`}
                aria-label="Filter by user"
              >
                <option value="all">All users</option>
                {users.map((u) => (
                  <option key={u.username} value={u.username}>
                    {u.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B]" />
            </div>
          )}

          <div className="relative">
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as Period)}
              className={`${selectCls} w-36`}
              aria-label="Filter by period"
            >
              {PERIODS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B]" />
          </div>

          {period === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
              <input
                type="date"
                value={from}
                max={dayKey(new Date())}
                onChange={(e) => e.target.value && setFrom(e.target.value)}
                className={`${dateInputCls} w-36`}
                aria-label="From date"
              />
              <span>to</span>
              <input
                type="date"
                value={to}
                max={dayKey(new Date())}
                onChange={(e) => e.target.value && setTo(e.target.value)}
                className={`${dateInputCls} w-36`}
                aria-label="To date"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => setHideEmpty((v) => !v)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition ${
              hideEmpty
                ? 'border-[#2563EB] bg-blue-50 text-[#2563EB]'
                : 'border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
            }`}
          >
            <Filter size={13} />
            <span>{hideEmpty ? 'Active only' : 'All days'}</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC]/70 px-5 py-3.5 sm:grid-cols-3 lg:grid-cols-6">
        {summaryCards.map((c) => (
          <div key={c.label} className="rounded-xl border border-[#E2E8F0]/80 bg-white px-3.5 py-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">{c.label}</p>
            <p className={`mt-1 text-base font-bold tabular-nums ${c.accent}`}>{c.value}</p>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="border-b border-[#E2E8F0] bg-white">
              {heads.map((h) => (
                <th
                  key={h}
                  className="border-r border-[#E2E8F0] px-4 py-3 text-xs font-medium text-[#64748B] last:border-r-0"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-xs font-medium text-[#94A3B8]">
                  No activity recorded in this period.
                </td>
              </tr>
            ) : (
              visibleRows.map((r) => {
                const empty = !r.calls && !r.leads && !r.orders && !r.sales;
                return (
                  <tr
                    key={r.key}
                    className={`transition-colors ${
                      empty
                        ? 'bg-white text-[#94A3B8] hover:bg-[#F8FAFC]'
                        : 'bg-white hover:bg-[#E6F0EE]/60'
                    }`}
                  >
                    <td className={`whitespace-nowrap border-r border-[#E2E8F0] px-4 py-3 text-xs font-medium ${empty ? 'text-[#94A3B8]' : 'text-[#0F172A]'}`}>
                      {r.label}
                    </td>
                    <td className={`border-r border-[#E2E8F0] px-4 py-3 text-xs tabular-nums ${empty ? 'text-[#94A3B8]' : 'text-[#0F172A]'}`}>
                      {r.calls}
                    </td>
                    <td className={`border-r border-[#E2E8F0] px-4 py-3 text-xs tabular-nums ${empty ? 'text-[#94A3B8]' : 'text-[#0F172A]'}`}>
                      {r.leads}
                    </td>
                    <td className={`border-r border-[#E2E8F0] px-4 py-3 text-xs tabular-nums ${empty ? 'text-[#94A3B8]' : 'text-[#0F172A]'}`}>
                      {r.orders}
                    </td>
                    <td className={`border-r border-[#E2E8F0] px-4 py-3 text-xs tabular-nums ${empty ? 'text-[#94A3B8]' : 'text-[#0F172A]'}`}>
                      {r.magnets}
                    </td>
                    <td className={`border-r border-[#E2E8F0] px-4 py-3 text-xs tabular-nums ${empty ? 'text-[#94A3B8]' : 'font-medium text-[#0F172A]'}`}>
                      {lkr(r.sales)}
                    </td>
                    <td className={`px-4 py-3 text-xs tabular-nums ${r.commission === null ? 'text-[#94A3B8]' : 'font-semibold text-emerald-600'}`}>
                      {r.commission === null ? '—' : lkr(r.commission)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {visibleRows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-[#E2E8F0] bg-[#F8FAFC]">
                <td className="border-r border-[#E2E8F0] px-4 py-3 text-xs font-bold text-[#0F172A]">{total.label}</td>
                <td className="border-r border-[#E2E8F0] px-4 py-3 text-xs font-bold tabular-nums text-[#0F172A]">{total.calls}</td>
                <td className="border-r border-[#E2E8F0] px-4 py-3 text-xs font-bold tabular-nums text-[#0F172A]">{total.leads}</td>
                <td className="border-r border-[#E2E8F0] px-4 py-3 text-xs font-bold tabular-nums text-[#0F172A]">{total.orders}</td>
                <td className="border-r border-[#E2E8F0] px-4 py-3 text-xs font-bold tabular-nums text-[#0F172A]">{total.magnets}</td>
                <td className="border-r border-[#E2E8F0] px-4 py-3 text-xs font-bold tabular-nums text-[#2563EB]">{lkr(total.sales)}</td>
                <td className="px-4 py-3 text-xs font-bold tabular-nums text-emerald-600">
                  {total.commission === null ? '—' : lkr(total.commission)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Footer Notes */}
      {(capped || period !== 'year') && (
        <div className="border-t border-[#E2E8F0] bg-[#F8FAFC]/50 px-5 py-2.5 text-[11px] text-[#64748B]">
          {capped && (
            <p className="font-medium text-amber-600">
              Showing the first {MAX_CUSTOM_DAYS} days of the selected range. Pick a shorter range to see the rest.
            </p>
          )}
          {period === 'custom' ? (
            <p>Commission = each sale × the commission rate of that user&apos;s month (set by the user&apos;s total sales for the whole month).</p>
          ) : (
            period !== 'year' && (
              <p>Commission is calculated monthly, so it appears on the Month total and in Year view.</p>
            )
          )}
        </div>
      )}
    </section>
  );
}
