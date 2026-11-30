'use client';

import { Suspense } from 'react';
import LeadsView from '@/components/dashboard/leads/LeadsView';

export default function LeadsPage() {
  // useSearchParams (the ?fu= follow-up filter) needs a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <LeadsView />
    </Suspense>
  );
}
