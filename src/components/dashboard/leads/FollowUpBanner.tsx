'use client';

import Link from 'next/link';
import { CalendarClock } from 'lucide-react';
import { countFollowUps, type Lead } from '@/lib/crm';

/** "Follow-ups today: N · Overdue: M" link. Shows nothing when there is nothing due. Pass only the leads the person can see. */
export default function FollowUpBanner({ leads }: { leads: Lead[] }) {
  const { today, overdue } = countFollowUps(leads);
  if (today + overdue === 0) return null;
  const href = today > 0 ? '/dashboard/leads?fu=today' : '/dashboard/leads?fu=overdue';
  return (
    <Link
      href={href}
      className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100"
    >
      <CalendarClock size={15} className="shrink-0" />
      <span>
        Follow-ups today: {today} · Overdue: {overdue}
      </span>
    </Link>
  );
}
