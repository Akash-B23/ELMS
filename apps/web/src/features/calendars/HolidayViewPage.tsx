import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays } from 'lucide-react';
import { apiFetch } from '../../lib/api-client';
import { Badge, Card, EmptyState, ErrorState, LoadingSkeleton, Select } from '../../components/ui/primitives';

interface PublicHolidaysPayload {
  calendar: { id: string; name: string; year: number } | null;
  holidays: Array<{
    id: string;
    name: string;
    date: string;
    holidayType: string;
    isHalfDay: boolean;
    description: string | null;
  }>;
}

export function HolidayViewPage() {
  const [year, setYear] = useState(String(new Date().getFullYear()));

  const query = useQuery({
    queryKey: ['public-holidays', year],
    queryFn: async () => (await apiFetch<PublicHolidaysPayload>(`/calendars/holidays?year=${year}`)).data,
  });

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <CalendarDays className="h-5 w-5 text-indigo-600" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {query.data?.calendar?.name ?? 'Holiday Calendar'}
            </h2>
            <p className="text-xs text-slate-500">Official holidays applicable to your location and assignment.</p>
          </div>
        </div>
        <Select className="w-32" value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="2025">2025</option>
          <option value="2026">2026</option>
          <option value="2027">2027</option>
        </Select>
      </Card>

      <Card className="overflow-hidden">
        {query.isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : query.isError ? (
          <div className="p-4">
            <ErrorState message="Failed to load holiday calendar" onRetry={() => void query.refetch()} />
          </div>
        ) : !query.data?.holidays.length ? (
          <EmptyState title="No holidays found" description={`No holidays configured for ${year}.`} />
        ) : (
          <div className="divide-y divide-slate-200">
            {query.data.holidays.map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm">
                <div>
                  <div className="font-medium text-slate-900">{h.name}</div>
                  {h.description && <div className="text-xs text-slate-500">{h.description}</div>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="slate">{h.holidayType}</Badge>
                  {h.isHalfDay && <Badge tone="amber">Half-Day</Badge>}
                  <span className="font-mono text-xs font-medium text-slate-700">{h.date.slice(0, 10)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
