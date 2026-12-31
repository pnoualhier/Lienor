import { CheckSquare, ClipboardList, FileText, Plus, ShoppingCart, Trash2, Vote } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { moduleFetch } from '../services/modulesApi.ts';
import { useAuth } from '../store/AuthContext.tsx';
import { useModules } from '../store/ModulesContext.tsx';

interface ShoppingList {
  id: string;
  title: string;
  items: Array<{ id: string; label: string; quantity: string | null; is_checked: boolean }>;
}

interface SharedTask {
  id: string;
  title: string;
  description: string | null;
  status: 'todo' | 'doing' | 'done';
  due_date: string | null;
  assignee_id: string | null;
}

interface FamilyNote {
  id: string;
  title: string;
  content: string;
  is_pinned: boolean;
  updated_at: string;
}

interface FamilyPoll {
  id: string;
  question: string;
  multiple_choice: boolean;
  is_closed: boolean;
  decision_summary: string | null;
  options: Array<{ id: string; label: string; votes: number; voted_by_me: boolean }>;
}

export function ServicesPage() {
  const { accessToken, hasPermission } = useAuth();
  const { modules } = useModules();
  const canWrite = hasPermission('organization:write');
  const [tab, setTab] = useState<'shopping' | 'tasks' | 'notes' | 'polls'>('shopping');
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [tasks, setTasks] = useState<SharedTask[]>([]);
  const [notes, setNotes] = useState<FamilyNote[]>([]);
  const [polls, setPolls] = useState<FamilyPoll[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [newListTitle, setNewListTitle] = useState('');
  const [newItemLabel, setNewItemLabel] = useState<Record<string, string>>({});
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteBody, setNewNoteBody] = useState('');
  const [newPollQ, setNewPollQ] = useState('');
  const [newPollOpts, setNewPollOpts] = useState('');

  const plannedModules = modules.filter((m) => m.status === 'planned');

  const loadAll = useCallback(async () => {
    if (!accessToken) return;
    setError(null);
    try {
      const [s, t, n, p] = await Promise.all([
        moduleFetch<ShoppingList[]>('/organization/shopping-lists', accessToken),
        moduleFetch<SharedTask[]>('/organization/tasks', accessToken),
        moduleFetch<FamilyNote[]>('/organization/notes', accessToken),
        moduleFetch<FamilyPoll[]>('/organization/polls', accessToken),
      ]);
      setLists(s);
      setTasks(t);
      setNotes(n);
      setPolls(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chargement des services impossible.');
    }
  }, [accessToken]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateList = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newListTitle.trim()) return;
    await moduleFetch('/organization/shopping-lists', accessToken, {
      method: 'POST',
      body: JSON.stringify({ title: newListTitle.trim() }),
    });
    setNewListTitle('');
    await loadAll();
  };

  const handleAddItem = async (listId: string) => {
    const label = newItemLabel[listId]?.trim();
    if (!accessToken || !label) return;
    await moduleFetch(`/organization/shopping-lists/${listId}/items`, accessToken, {
      method: 'POST',
      body: JSON.stringify({ label }),
    });
    setNewItemLabel((prev) => ({ ...prev, [listId]: '' }));
    await loadAll();
  };

  const handleCreateTask = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newTaskTitle.trim()) return;
    await moduleFetch('/organization/tasks', accessToken, {
      method: 'POST',
      body: JSON.stringify({ title: newTaskTitle.trim(), due_date: newTaskDue || null }),
    });
    setNewTaskTitle('');
    setNewTaskDue('');
    await loadAll();
  };

  const handleCreateNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newNoteTitle.trim() || !newNoteBody.trim()) return;
    await moduleFetch('/organization/notes', accessToken, {
      method: 'POST',
      body: JSON.stringify({ title: newNoteTitle.trim(), content: newNoteBody.trim() }),
    });
    setNewNoteTitle('');
    setNewNoteBody('');
    await loadAll();
  };

  const handleCreatePoll = async (e: FormEvent) => {
    e.preventDefault();
    const opts = newPollOpts
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!accessToken || !newPollQ.trim() || opts.length < 2) {
      setError('Saisissez une question et au moins 2 choix (un par ligne).');
      return;
    }
    await moduleFetch('/organization/polls', accessToken, {
      method: 'POST',
      body: JSON.stringify({ question: newPollQ.trim(), options: opts }),
    });
    setNewPollQ('');
    setNewPollOpts('');
    await loadAll();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-10 sm:px-6 sm:py-14">
      <div>
        <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">
          Organisation quotidienne
        </p>
        <h1 className="mt-1 font-display text-[clamp(2rem,3.5vw,2.75rem)] font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
          Services familiaux
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[#4F5954] dark:text-[#A8B0AB]">
          Listes de courses, tâches partagées, notes et sondages collectifs (données applicatives
          stockées en base privée, distinctes de la messagerie E2EE Matrix).
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3 text-sm text-[#7E2324]">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2 border-b border-[#E2E5E0] pb-3 dark:border-[#262A27]">
        {[
          { id: 'shopping' as const, label: 'Courses', icon: ShoppingCart },
          { id: 'tasks' as const, label: 'Tâches', icon: CheckSquare },
          { id: 'notes' as const, label: 'Notes', icon: FileText },
          { id: 'polls' as const, label: 'Sondages', icon: Vote },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-4 text-sm font-medium ${
                tab === item.id
                  ? 'bg-[#1F4E46] text-white dark:bg-[#5CA495] dark:text-[#121413]'
                  : 'text-[#4F5954] hover:bg-[#EFEFED] dark:text-[#A8B0AB] dark:hover:bg-[#1E2220]'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'shopping' && (
        <section className="space-y-4">
          {canWrite && (
            <form onSubmit={(e) => void handleCreateList(e)} className="flex gap-2">
              <input
                value={newListTitle}
                onChange={(e) => setNewListTitle(e.target.value)}
                required
                placeholder="Nouvelle liste (ex. Marché samedi)"
                className="min-h-[40px] flex-1 rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-white dark:bg-[#5CA495] dark:text-[#121413]"
              >
                <Plus className="h-4 w-4" />
                Créer
              </button>
            </form>
          )}
          {lists.length === 0 ? (
            <p className="text-sm text-[#5A645F]">Aucune liste de courses.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {lists.map((lst) => (
                <div
                  key={lst.id}
                  className="space-y-3 rounded-2xl border border-[#E2E5E0] bg-white p-4 dark:border-[#262A27] dark:bg-[#1A1D1B]"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold">{lst.title}</h2>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() =>
                          void moduleFetch(`/organization/shopping-lists/${lst.id}`, accessToken!, {
                            method: 'DELETE',
                          }).then(loadAll)
                        }
                        aria-label="Supprimer la liste"
                        className="p-1 text-[#9E2A2B]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <ul className="space-y-1.5 text-sm">
                    {lst.items.map((it) => (
                      <li key={it.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={it.is_checked}
                          disabled={!canWrite}
                          onChange={() =>
                            void moduleFetch(
                              `/organization/shopping-items/${it.id}/toggle`,
                              accessToken!,
                              { method: 'PATCH' },
                            ).then(loadAll)
                          }
                          className="h-4 w-4 accent-[#1F4E46]"
                        />
                        <span className={it.is_checked ? 'line-through opacity-55' : ''}>
                          {it.label}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {canWrite && (
                    <div className="flex gap-2">
                      <input
                        value={newItemLabel[lst.id] ?? ''}
                        onChange={(e) =>
                          setNewItemLabel((prev) => ({ ...prev, [lst.id]: e.target.value }))
                        }
                        placeholder="Ajouter un article…"
                        className="min-h-[34px] flex-1 rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-2.5 text-xs dark:border-[#343A36] dark:bg-[#141715]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAddItem(lst.id)}
                        className="min-h-[34px] rounded-lg border border-[#D4D9D2] px-3 text-xs font-medium dark:border-[#303532]"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'tasks' && (
        <section className="space-y-4">
          {canWrite && (
            <form onSubmit={(e) => void handleCreateTask(e)} className="grid gap-2 sm:grid-cols-3">
              <input
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                required
                placeholder="Nouvelle tâche…"
                className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <input
                type="date"
                value={newTaskDue}
                onChange={(e) => setNewTaskDue(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-white dark:bg-[#5CA495] dark:text-[#121413]"
              >
                Ajouter
              </button>
            </form>
          )}
          {tasks.length === 0 ? (
            <p className="text-sm text-[#5A645F]">Aucune tâche partagée.</p>
          ) : (
            <ul className="divide-y divide-[#E2E5E0] rounded-2xl border border-[#E2E5E0] bg-white dark:divide-[#262A27] dark:border-[#262A27] dark:bg-[#1A1D1B]">
              {tasks.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div>
                    <p className={t.status === 'done' ? 'line-through opacity-60' : 'font-medium'}>
                      {t.title}
                    </p>
                    {t.due_date && (
                      <p className="text-xs text-[#5A645F]">Échéance : {t.due_date}</p>
                    )}
                  </div>
                  {canWrite && (
                    <div className="flex items-center gap-2">
                      <select
                        value={t.status}
                        onChange={(e) =>
                          void moduleFetch(`/organization/tasks/${t.id}`, accessToken!, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: e.target.value }),
                          }).then(loadAll)
                        }
                        className="min-h-[32px] rounded-lg border border-[#D4D9D2] px-2 text-xs dark:border-[#303532] dark:bg-[#141715]"
                      >
                        <option value="todo">À faire</option>
                        <option value="doing">En cours</option>
                        <option value="done">Terminée</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          void moduleFetch(`/organization/tasks/${t.id}`, accessToken!, {
                            method: 'DELETE',
                          }).then(loadAll)
                        }
                        aria-label="Supprimer la tâche"
                        className="p-1 text-[#9E2A2B]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'notes' && (
        <section className="space-y-4">
          {canWrite && (
            <form onSubmit={(e) => void handleCreateNote(e)} className="space-y-2 rounded-2xl border border-[#E2E5E0] bg-white p-4 dark:border-[#262A27] dark:bg-[#1A1D1B]">
              <input
                value={newNoteTitle}
                onChange={(e) => setNewNoteTitle(e.target.value)}
                required
                placeholder="Titre de la note"
                className="min-h-[38px] w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <textarea
                rows={3}
                value={newNoteBody}
                onChange={(e) => setNewNoteBody(e.target.value)}
                required
                placeholder="Contenu de la note familiale…"
                className="w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <button
                type="submit"
                className="min-h-[38px] rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-white dark:bg-[#5CA495] dark:text-[#121413]"
              >
                Enregistrer la note
              </button>
            </form>
          )}
          {notes.length === 0 ? (
            <p className="text-sm text-[#5A645F]">Aucune note partagée.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {notes.map((n) => (
                <article key={n.id} className="rounded-2xl border border-[#E2E5E0] bg-white p-4 dark:border-[#262A27] dark:bg-[#1A1D1B]">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-semibold">{n.title}</h2>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() =>
                          void moduleFetch(`/organization/notes/${n.id}`, accessToken!, {
                            method: 'DELETE',
                          }).then(loadAll)
                        }
                        aria-label="Supprimer la note"
                        className="p-1 text-[#9E2A2B]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[#4F5954] dark:text-[#A8B0AB]">
                    {n.content}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'polls' && (
        <section className="space-y-4">
          {canWrite && (
            <form onSubmit={(e) => void handleCreatePoll(e)} className="space-y-2 rounded-2xl border border-[#E2E5E0] bg-white p-4 dark:border-[#262A27] dark:bg-[#1A1D1B]">
              <input
                value={newPollQ}
                onChange={(e) => setNewPollQ(e.target.value)}
                required
                placeholder="Question collective (ex. Destination vacances ?)"
                className="min-h-[38px] w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <textarea
                rows={3}
                value={newPollOpts}
                onChange={(e) => setNewPollOpts(e.target.value)}
                required
                placeholder={'Une option par ligne\nEx. Bretagne\nAlpes'}
                className="w-full rounded-lg border border-[#D4D9D2] bg-[#F7F7F5] px-3 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <button
                type="submit"
                className="min-h-[38px] rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-white dark:bg-[#5CA495] dark:text-[#121413]"
              >
                Lancer le sondage
              </button>
            </form>
          )}
          {polls.length === 0 ? (
            <p className="text-sm text-[#5A645F]">Aucun sondage en cours.</p>
          ) : (
            <div className="space-y-3">
              {polls.map((p) => (
                <article key={p.id} className="space-y-3 rounded-2xl border border-[#E2E5E0] bg-white p-5 dark:border-[#262A27] dark:bg-[#1A1D1B]">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-semibold">{p.question}</h2>
                    {p.is_closed && (
                      <span className="text-xs font-medium text-[#5A645F]">Clôturé</span>
                    )}
                  </div>
                  <div className="space-y-2">
                    {p.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!canWrite || p.is_closed}
                        onClick={() =>
                          void moduleFetch(
                            `/organization/polls/${p.id}/vote/${opt.id}`,
                            accessToken!,
                            { method: 'POST' },
                          ).then(loadAll)
                        }
                        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                          opt.voted_by_me
                            ? 'border-[#1F4E46] bg-[#EFF6F4] font-medium dark:border-[#5CA495] dark:bg-[#1B2623]'
                            : 'border-[#E2E5E0] dark:border-[#303532]'
                        }`}
                      >
                        <span>{opt.label}</span>
                        <span className="font-mono tabular-nums">{opt.votes} vote(s)</span>
                      </button>
                    ))}
                  </div>
                  {p.decision_summary && (
                    <p className="text-xs text-[#1F4E46] dark:text-[#6DB3A5]">
                      Décision retenue : {p.decision_summary}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Read-only roadmap of unimplemented future modules */}
      {plannedModules.length > 0 && (
        <section className="space-y-4 border-t border-[#E2E5E0] pt-8 dark:border-[#262A27]">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-[#5A645F]" aria-hidden="true" />
            <h2 className="font-display text-xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
              Futurs modules (architecture préparée)
            </h2>
          </div>
          <p className="text-xs text-[#5A645F] dark:text-[#9BA39E]">
            Ces modules sont uniquement prévus dans le registre et ne seront développés qu’après
            validation de leur conception.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {plannedModules.map((mod) => (
              <div
                key={mod.id}
                className="rounded-xl border border-dashed border-[#D4D9D2] bg-[#F7F7F5] p-4 dark:border-[#303532] dark:bg-[#141715]"
              >
                <p className="text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]">{mod.name}</p>
                <p className="mt-1 text-xs text-[#5A645F] dark:text-[#9BA39E]">{mod.description}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
