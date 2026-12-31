import { Cake, Plus, Trash2, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { moduleFetch } from '../services/modulesApi.ts';
import { useAuth } from '../store/AuthContext.tsx';

interface FamilyMemberCard {
  id: string;
  username: string;
  display_name: string;
  role: string;
  bio: string | null;
  birth_date: string | null;
  has_avatar: boolean;
  matrix_user_id: string | null;
}

interface RelationSummary {
  id: string;
  member_a_id: string;
  member_b_id: string;
  relation_type: string;
}

interface GroupSummary {
  id: string;
  name: string;
  description: string | null;
  member_ids: string[];
}

const RELATION_OPTIONS = [
  'parent',
  'enfant',
  'conjoint',
  'fratrie',
  'grand-parent',
  'petit-enfant',
  'oncle/tante',
  'cousin',
  'proche',
];

export function FamilySpacePage() {
  const { accessToken, hasPermission } = useAuth();
  const canManage = hasPermission('family_space:manage');
  const [members, setMembers] = useState<FamilyMemberCard[]>([]);
  const [relations, setRelations] = useState<RelationSummary[]>([]);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [relA, setRelA] = useState('');
  const [relB, setRelB] = useState('');
  const [relType, setRelType] = useState('parent');
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');

  const loadAll = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const [m, r, g] = await Promise.all([
        moduleFetch<FamilyMemberCard[]>('/family/members', accessToken),
        moduleFetch<RelationSummary[]>('/family/relations', accessToken),
        moduleFetch<GroupSummary[]>('/family/groups', accessToken),
      ]);
      setMembers(m);
      setRelations(r);
      setGroups(g);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger l’espace familial.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const nameOf = (id: string) => members.find((m) => m.id === id)?.display_name ?? 'Membre';

  const handleAddRelation = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !relA || !relB) return;
    setError(null);
    try {
      await moduleFetch('/family/relations', accessToken, {
        method: 'POST',
        body: JSON.stringify({ member_a_id: relA, member_b_id: relB, relation_type: relType }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ajout du lien impossible.');
    }
  };

  const handleDeleteRelation = async (id: string) => {
    if (!accessToken) return;
    await moduleFetch(`/family/relations/${id}`, accessToken, { method: 'DELETE' });
    await loadAll();
  };

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !groupName.trim()) return;
    setError(null);
    try {
      await moduleFetch('/family/groups', accessToken, {
        method: 'POST',
        body: JSON.stringify({ name: groupName.trim(), description: groupDesc.trim() || null }),
      });
      setGroupName('');
      setGroupDesc('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Création du groupe impossible.');
    }
  };

  const handleDeleteGroup = async (id: string) => {
    if (!accessToken) return;
    await moduleFetch(`/family/groups/${id}`, accessToken, { method: 'DELETE' });
    await loadAll();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-10 sm:px-6 sm:py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">Espace familial</p>
          <h1 className="mt-1 font-display text-[clamp(2rem,3.5vw,2.75rem)] font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
            La famille
          </h1>
          <p className="mt-2 max-w-xl text-sm text-[#4F5954] dark:text-[#A8B0AB]">
            Profils filtrés selon les préférences de confidentialité de chaque membre, liens
            familiaux et groupes partagés.
          </p>
        </div>
        <Link
          to="/profil"
          className="inline-flex min-h-[40px] items-center rounded-lg border border-[#D4D9D2] bg-white px-4 text-sm font-medium text-[#1C2420] hover:bg-[#EFEFED] dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#F1F3F0]"
        >
          Modifier mon profil
        </Link>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-[#E0B4B4] bg-[#FDF2F2] p-3 text-sm text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]">
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-[#5A645F]">Chargement de l’espace familial…</p>
      ) : (
        <>
          {/* Members */}
          <section className="space-y-4">
            <h2 className="font-display text-2xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
              Membres ({members.length})
            </h2>
            {members.length === 0 ? (
              <p className="text-sm text-[#5A645F]">Aucun membre visible pour le moment.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {members.map((m) => (
                  <article
                    key={m.id}
                    className="rounded-2xl border border-[#E2E5E0] bg-white p-5 dark:border-[#262A27] dark:bg-[#1A1D1B]"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E8F0EE] font-display text-lg font-medium text-[#1F4E46] dark:bg-[#23322E] dark:text-[#6DB3A5]">
                        {(m.display_name[0] ?? 'L').toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
                          {m.display_name}
                        </h3>
                        <p className="text-xs text-[#5A645F] dark:text-[#9BA39E]">@{m.username}</p>
                      </div>
                    </div>
                    {m.bio && (
                      <p className="mt-3 text-xs leading-relaxed text-[#4F5954] dark:text-[#A8B0AB]">
                        {m.bio}
                      </p>
                    )}
                    {m.birth_date && (
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-[#1F4E46] dark:text-[#6DB3A5]">
                        <Cake className="h-3.5 w-3.5" aria-hidden="true" />
                        {new Date(`${m.birth_date}T00:00:00`).toLocaleDateString('fr-FR', {
                          day: 'numeric',
                          month: 'long',
                        })}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* Relations */}
          <section className="space-y-4 border-t border-[#E2E5E0] pt-8 dark:border-[#262A27]">
            <h2 className="font-display text-2xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
              Liens familiaux
            </h2>
            {relations.length === 0 ? (
              <p className="text-sm text-[#5A645F]">Aucun lien enregistré.</p>
            ) : (
              <ul className="divide-y divide-[#E2E5E0] rounded-xl border border-[#E2E5E0] bg-white dark:divide-[#262A27] dark:border-[#2A2F2C] dark:bg-[#1A1D1B]">
                {relations.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                    <span>
                      <strong>{nameOf(r.member_a_id)}</strong> · {r.relation_type} ·{' '}
                      <strong>{nameOf(r.member_b_id)}</strong>
                    </span>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteRelation(r.id)}
                        aria-label="Supprimer ce lien"
                        className="rounded-lg p-1.5 text-[#9E2A2B] hover:bg-[#FDF2F2] dark:text-[#F29C9C]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {canManage && members.length >= 2 && (
              <form onSubmit={(e) => void handleAddRelation(e)} className="grid gap-3 sm:grid-cols-4">
                <select
                  value={relA}
                  onChange={(e) => setRelA(e.target.value)}
                  required
                  className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
                >
                  <option value="">Membre A</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
                <select
                  value={relType}
                  onChange={(e) => setRelType(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
                >
                  {RELATION_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                <select
                  value={relB}
                  onChange={(e) => setRelB(e.target.value)}
                  required
                  className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
                >
                  <option value="">Membre B</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-white dark:bg-[#5CA495] dark:text-[#121413]"
                >
                  <Plus className="h-4 w-4" />
                  Ajouter
                </button>
              </form>
            )}
          </section>

          {/* Groups */}
          <section className="space-y-4 border-t border-[#E2E5E0] pt-8 dark:border-[#262A27]">
            <h2 className="flex items-center gap-2 font-display text-2xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
              <Users className="h-5 w-5 text-[#1F4E46] dark:text-[#6DB3A5]" aria-hidden="true" />
              Groupes familiaux
            </h2>
            {groups.length === 0 ? (
              <p className="text-sm text-[#5A645F]">Aucun groupe créé.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {groups.map((g) => (
                  <div
                    key={g.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[#E2E5E0] bg-white p-4 dark:border-[#2A2F2C] dark:bg-[#1A1D1B]"
                  >
                    <div>
                      <p className="text-sm font-semibold">{g.name}</p>
                      {g.description && (
                        <p className="mt-1 text-xs text-[#5A645F] dark:text-[#9BA39E]">
                          {g.description}
                        </p>
                      )}
                      <p className="mt-2 text-xs text-[#4F5954] dark:text-[#A8B0AB]">
                        {g.member_ids.length} membre(s)
                      </p>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteGroup(g.id)}
                        aria-label={`Supprimer le groupe ${g.name}`}
                        className="rounded-lg p-1.5 text-[#9E2A2B] hover:bg-[#FDF2F2] dark:text-[#F29C9C]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {canManage && (
              <form onSubmit={(e) => void handleCreateGroup(e)} className="grid gap-3 sm:grid-cols-3">
                <input
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  required
                  placeholder="Nom du groupe (ex. Cousins)"
                  className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
                />
                <input
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Description (facultatif)"
                  className="min-h-[40px] rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#1F4E46] px-4 text-sm font-medium text-white dark:bg-[#5CA495] dark:text-[#121413]"
                >
                  <Plus className="h-4 w-4" />
                  Créer le groupe
                </button>
              </form>
            )}
          </section>
        </>
      )}
    </div>
  );
}
