import { Bell, Cake, Calendar, MapPin, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { moduleFetch } from '../services/modulesApi.ts';
import { useAuth } from '../store/AuthContext.tsx';

interface CalendarEventItem {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  reminder_minutes: number | null;
  is_birthday: boolean;
  created_by_id: string | null;
  rsvps: Array<{ member_id: string; status: string }>;
}

export function CalendarPage() {
  const { accessToken, member, hasPermission } = useAuth();
  const canWrite = hasPermission('calendar:write');
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [location, setLocation] = useState('');
  const [reminder, setReminder] = useState('60');

  const loadEvents = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const list = await moduleFetch<CalendarEventItem[]>('/calendar/events', accessToken);
      setEvents(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chargement du calendrier impossible.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !title.trim() || !startsAt) return;
    setError(null);
    try {
      await moduleFetch('/calendar/events', accessToken, {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          starts_at: new Date(startsAt).toISOString(),
          location: location.trim() || null,
          reminder_minutes: Number(reminder) || 0,
        }),
      });
      setTitle('');
      setStartsAt('');
      setLocation('');
      await loadEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Création de l’événement impossible.');
    }
  };

  const handleRsvp = async (eventId: string, status: 'accepted' | 'declined' | 'maybe') => {
    if (!accessToken) return;
    await moduleFetch(`/calendar/events/${eventId}/rsvp`, accessToken, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
    await loadEvents();
  };

  const handleDelete = async (eventId: string) => {
    if (!accessToken) return;
    await moduleFetch(`/calendar/events/${eventId}`, accessToken, { method: 'DELETE' });
    await loadEvents();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-10 sm:px-6 sm:py-14">
      <div>
        <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">Agenda partagé</p>
        <h1 className="mt-1 font-display text-[clamp(2rem,3.5vw,2.75rem)] font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
          Calendrier familial
        </h1>
        <p className="mt-2 max-w-xl text-sm text-[#4F5954] dark:text-[#A8B0AB]">
          Événements communs, anniversaires respectant la confidentialité individuelle,
          confirmations de présence et rappels.
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3 text-sm text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]">
          {error}
        </p>
      )}

      {canWrite && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="grid gap-3 rounded-2xl border border-[#E2E5E0] bg-white p-5 sm:grid-cols-2 lg:grid-cols-4 dark:border-[#262A27] dark:bg-[#1A1D1B]"
        >
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder="Titre (ex. Déjeuner dimanche)"
            className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
          />
          <input
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            required
            className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
          />
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Lieu (facultatif)"
            className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
          />
          <div className="flex gap-2">
            <select
              value={reminder}
              onChange={(e) => setReminder(e.target.value)}
              aria-label="Rappel"
              className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-2 text-xs dark:border-[#343A36] dark:bg-[#141715]"
            >
              <option value="0">Sans rappel</option>
              <option value="30">30 min</option>
              <option value="60">1 h</option>
              <option value="1440">1 jour</option>
            </select>
            <button
              type="submit"
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#1F4E46] px-3 text-sm font-medium text-white dark:bg-[#5CA495] dark:text-[#121413]"
            >
              <Plus className="h-4 w-4" />
              Ajouter
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-[#5A645F]">Chargement des événements…</p>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-[#E2E5E0] bg-white p-10 text-center text-sm text-[#5A645F] dark:border-[#262A27] dark:bg-[#1A1D1B]">
          Aucun événement ni anniversaire à afficher.
        </div>
      ) : (
        <ul className="space-y-3">
          {events.map((ev) => {
            const myRsvp = ev.rsvps.find((r) => r.member_id === member?.id)?.status;
            const dateLabel = new Date(ev.starts_at).toLocaleString('fr-FR', {
              dateStyle: 'long',
              timeStyle: ev.all_day ? undefined : 'short',
            });
            return (
              <li
                key={ev.id}
                className="flex flex-col gap-3 rounded-2xl border border-[#E2E5E0] bg-white p-5 sm:flex-row sm:items-center sm:justify-between dark:border-[#262A27] dark:bg-[#1A1D1B]"
              >
                <div className="space-y-1">
                  <p className="flex items-center gap-2 text-base font-semibold">
                    {ev.is_birthday ? (
                      <Cake className="h-4 w-4 text-[#1F4E46] dark:text-[#6DB3A5]" />
                    ) : (
                      <Calendar className="h-4 w-4 text-[#1F4E46] dark:text-[#6DB3A5]" />
                    )}
                    {ev.title}
                  </p>
                  <p className="text-xs text-[#5A645F] dark:text-[#9BA39E]">{dateLabel}</p>
                  <div className="flex flex-wrap gap-3 text-xs text-[#4F5954] dark:text-[#A8B0AB]">
                    {ev.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {ev.location}
                      </span>
                    )}
                    {ev.reminder_minutes ? (
                      <span className="inline-flex items-center gap-1">
                        <Bell className="h-3.5 w-3.5" />
                        Rappel : {ev.reminder_minutes >= 1440 ? '1 jour avant' : `${ev.reminder_minutes} min avant`}
                      </span>
                    ) : null}
                  </div>
                </div>

                {!ev.is_birthday && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['accepted', 'maybe', 'declined'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => void handleRsvp(ev.id, st)}
                        className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium ${
                          myRsvp === st
                            ? 'bg-[#1F4E46] text-white dark:bg-[#5CA495] dark:text-[#121413]'
                            : 'border border-[#D4D9D2] dark:border-[#303532]'
                        }`}
                      >
                        {st === 'accepted' ? 'Présent' : st === 'maybe' ? 'Peut-être' : 'Absent'}
                      </button>
                    ))}
                    {(ev.created_by_id === member?.id || member?.role === 'owner' || member?.role === 'admin') && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(ev.id)}
                        aria-label="Supprimer"
                        className="rounded-lg p-1.5 text-[#9E2A2B] hover:bg-[#FDF2F2]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
