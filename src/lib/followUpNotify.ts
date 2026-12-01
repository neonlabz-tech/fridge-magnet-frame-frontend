import { colomboDay, countFollowUps, type Lead } from '@/lib/crm';
import { hasFollowUpNotifFor, saveFollowUpNotif } from '@/lib/notifications';

/**
 * Creates today's follow-up reminder for the bell (at most one per day per person).
 * Does nothing when there is nothing due or a reminder was already created today (Sri Lanka date).
 * `leads` must already be limited to the leads this person can see.
 */
export function ensureDailyFollowUpNotification(leads: Lead[]): boolean {
  const { today, overdue } = countFollowUps(leads);
  if (today + overdue === 0) return false;
  const day = colomboDay(new Date());
  if (!day || hasFollowUpNotifFor(day)) return false;
  saveFollowUpNotif({ day, today, overdue, createdAt: new Date().toISOString() });
  return true;
}
