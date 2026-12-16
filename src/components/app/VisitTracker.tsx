'use client';

import { useEffect } from 'react';
import { trackVisit } from '@/lib/analytics/track';

/** Counts the visit once per page load. Renders nothing. */
export function VisitTracker() {
  useEffect(() => {
    trackVisit();
  }, []);
  return null;
}
