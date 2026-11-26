'use client';

import { funeralIcs, googleCalendarUrl, mainStop } from '@/lib/calendar';
import type { Stop } from '@/lib/memorial';
import { useOrigin } from '@/lib/hooks';

/** "Add to calendar": every stop in one file (iPhone, Outlook, Android), or the main service in Google Calendar. */
export function AddToCalendar({ journey, name, path }: { journey: Stop[]; name: string; path: string }) {
  const origin = useOrigin();
  const main = mainStop(journey);
  if (!main || !origin) return null;
  const url = `${origin}${path}`;
  const download = () => {
    const blob = new Blob([funeralIcs(journey, name, url, new Date())], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${path.split('/').pop() || 'funeral'}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <div className="cal-add no-print" role="group" aria-label="Add the funeral to your calendar">
      <span>Add to your calendar:</span>
      <button className="btn sm" type="button" onClick={download}>
        iPhone or Outlook
      </button>
      <a className="btn sm" href={googleCalendarUrl(journey, main, name, url)} target="_blank" rel="noopener noreferrer">
        Google Calendar
      </a>
    </div>
  );
}
