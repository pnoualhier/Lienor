import { Copy, KeyRound, RefreshCw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ModuleManagerCard } from '../components/ModuleManagerCard.tsx';
import { getUserFriendlyMessage } from '../lib/errors.ts';
import { lienorApi } from '../services/apiClient.ts';
import { useAuth } from '../store/AuthContext.tsx';
import type {
  AuditLogItem,
  FamilySettings,
  InvitationItem,
  InviteRole,
  MemberSummary,
  PermissionsMatrixResponse,
  Role,
} from '../types/api.ts';

type AdminTab = 'members' | 'invitations' | 'modules' | 'settings' | 'permissions' | 'audit';

const ADMIN_TAB_PERMISSIONS: Record<AdminTab, string> = {
  members: 'members:read',
  invitations: 'invitations:read',
  modules: 'permissions:read',
  settings: 'family_settings:read',
  permissions: 'permissions:read',
  audit: 'audit:read',
};

const ADMIN_TAB_ORDER: AdminTab[] = [
  'members',
  'invitations',
  'modules',
  'settings',
  'permissions',
  'audit',
];

const roleLabels: Record<Role, string> = {
  owner: 'Propriétaire',
  admin: 'Administrateur',
  member: 'Membre',
  guest: 'Invité',
};

const invitationStatusLabels: Record<string, string> = {
  pending: 'En attente',
  consumed: 'Utilisée',
  revoked: 'Révoquée',
  expired: 'Expirée',
};

export function AdminPage() {
  const { accessToken, member: currentMember, hasPermission } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>(
    () => ADMIN_TAB_ORDER.find((tab) => hasPermission(ADMIN_TAB_PERMISSIONS[tab])) ?? 'members',
  );
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [members, setMembers] = useState<MemberSummary[]>([]);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [familySettings, setFamilySettings] = useState<FamilySettings | null>(null);
  const [permsData, setPermsData] = useState<PermissionsMatrixResponse | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  // Invite creation form
  const [inviteLabel, setInviteLabel] = useState('');
  const [inviteRole, setInviteRole] = useState<InviteRole>('member');
  const [inviteTtlHours, setInviteTtlHours] = useState(72);
  const [createdLink, setCreatedLink] = useState<string | null>(null);

  // Issued reset link display
  const [issuedResetLink, setIssuedResetLink] = useState<string | null>(null);

  const loadTabData = useCallback(
    async (tab: AdminTab) => {
      if (!accessToken) return;
      try {
        if (tab === 'members' && hasPermission('members:read')) {
          setMembers(await lienorApi.adminListMembers(accessToken));
        } else if (tab === 'invitations' && hasPermission('invitations:read')) {
          setInvitations(await lienorApi.listInvitations(accessToken));
        } else if (tab === 'settings' && hasPermission('family_settings:read')) {
          setFamilySettings(await lienorApi.adminGetSettings(accessToken));
        } else if (tab === 'permissions' && hasPermission('permissions:read')) {
          setPermsData(await lienorApi.adminGetPermissions(accessToken));
        } else if (tab === 'audit' && hasPermission('audit:read')) {
          setAuditLogs(await lienorApi.adminListAudit(accessToken));
        }
      } catch (error) {
        setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
      }
    },
    [accessToken, hasPermission],
  );

  useEffect(() => {
    if (familySettings?.default_invitation_ttl_hours) {
      setInviteTtlHours(familySettings.default_invitation_ttl_hours);
    }
  }, [familySettings]);

  useEffect(() => {
    void loadTabData(activeTab);
  }, [activeTab, loadTabData]);

  useEffect(() => {
    if (!hasPermission(ADMIN_TAB_PERMISSIONS[activeTab])) {
      const next = ADMIN_TAB_ORDER.find((tab) => hasPermission(ADMIN_TAB_PERMISSIONS[tab]));
      if (next) setActiveTab(next);
    }
  }, [activeTab, hasPermission]);

  if (!accessToken) return null;

  const copyText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback({ type: 'ok', text: 'Lien copié dans le presse-papiers.' });
    } catch {
      setFeedback({ type: 'error', text: 'Copie automatique impossible. Copiez le lien manuellement.' });
    }
  };

  const handleCreateInvitation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    setCreatedLink(null);
    if (!inviteLabel.trim()) {
      setFeedback({ type: 'error', text: 'Veuillez indiquer un nom ou repère pour le destinataire.' });
      return;
    }
    try {
      const res = await lienorApi.createInvitation(accessToken, {
        recipient_label: inviteLabel.trim(),
        intended_role: inviteRole,
        ttl_hours: inviteTtlHours,
      });
      setCreatedLink(res.invitation_url);
      setInviteLabel('');
      setFeedback({
        type: 'ok',
        text: 'Invitation créée. Ce lien unique ne sera affiché qu’une seule fois.',
      });
      await loadTabData('invitations');
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  const handleRevokeInvitation = async (id: string) => {
    setFeedback(null);
    try {
      const res = await lienorApi.revokeInvitation(accessToken, id);
      setFeedback({ type: 'ok', text: res.message });
      await loadTabData('invitations');
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  const handleSaveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!familySettings) return;
    setFeedback(null);
    try {
      const res = await lienorApi.adminUpdateSettings(accessToken, familySettings);
      setFeedback({ type: 'ok', text: res.message });
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  const tabs: { id: AdminTab; label: string; visible: boolean }[] = [
    { id: 'members', label: 'Membres', visible: hasPermission(ADMIN_TAB_PERMISSIONS.members) },
    { id: 'invitations', label: 'Invitations', visible: hasPermission(ADMIN_TAB_PERMISSIONS.invitations) },
    { id: 'modules', label: 'Modules', visible: hasPermission(ADMIN_TAB_PERMISSIONS.modules) },
    { id: 'settings', label: 'Paramètres', visible: hasPermission(ADMIN_TAB_PERMISSIONS.settings) },
    { id: 'permissions', label: 'Permissions', visible: hasPermission(ADMIN_TAB_PERMISSIONS.permissions) },
    { id: 'audit', label: 'Journal', visible: hasPermission(ADMIN_TAB_PERMISSIONS.audit) },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">Administration</p>
          <h1 className="mt-1 font-display text-[clamp(2rem,3.5vw,2.75rem)] font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
            Gestion de l’espace familial
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadTabData(activeTab)}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#D4D9D2] bg-white px-4 py-2 text-sm font-medium hover:bg-[#EFEFED] whitespace-nowrap shrink-0 dark:border-[#303532] dark:bg-[#1A1D1B]"
        >
          <RefreshCw className="h-4 w-4" />
          Actualiser
        </button>
      </div>

      {/* Interactive segmented tab selector */}
      <div
        role="tablist"
        aria-label="Sections d’administration"
        className="mt-8 flex flex-wrap gap-1 rounded-xl bg-[#EFEFED] p-1 dark:bg-[#1E2220]"
      >
        {tabs
          .filter((t) => t.visible)
          .map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                setFeedback(null);
              }}
              className={`min-h-[40px] rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-white text-[#1C2420] shadow-xs dark:bg-[#2C322F] dark:text-[#F1F3F0]'
                  : 'text-[#5A645F] hover:text-[#1C2420] dark:text-[#9BA39E] dark:hover:text-[#F1F3F0]'
              }`}
            >
              {tab.label}
            </button>
          ))}
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`mt-6 rounded-xl border p-3.5 text-sm ${
            feedback.type === 'error'
              ? 'border-[#E0B4B4] bg-[#FDF2F2] text-[#7E2324] dark:border-[#5C2B2C] dark:bg-[#2A1819] dark:text-[#F4B4B5]'
              : 'border-[#C6DDD7] bg-[#EFF6F4] text-[#1F4E46] dark:border-[#2C4740] dark:bg-[#162320] dark:text-[#A9D1C7]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {issuedResetLink && (
        <div className="mt-6 rounded-xl border border-[#D4B483] bg-[#FFF8EB] p-4 text-sm text-[#5C3D0E] dark:border-[#6B532B] dark:bg-[#2B2214] dark:text-[#F4D9A6]">
          <p className="font-medium">Lien de réinitialisation (usage unique) :</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <code className="flex-1 break-all font-mono text-xs">{issuedResetLink}</code>
            <button
              type="button"
              onClick={() => void copyText(issuedResetLink)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D4B483] px-3 py-1.5 text-xs font-medium"
            >
              <Copy className="h-3.5 w-3.5" />
              Copier
            </button>
          </div>
        </div>
      )}

      {/* TAB: MEMBERS */}
      {activeTab === 'members' && (
        <section className="mt-8 overflow-x-auto">
          {members.length === 0 ? (
            <p className="text-sm text-[#5A645F]">Aucun membre chargé.</p>
          ) : (
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E5E0] text-xs font-medium text-[#5A645F] dark:border-[#262A27] dark:text-[#9BA39E]">
                  <th className="py-3 pr-4">Membre</th>
                  <th className="py-3 pr-4">Rôle</th>
                  <th className="py-3 pr-4">Matrix</th>
                  <th className="py-3 pr-4">État</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5E0] dark:divide-[#262A27]">
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="py-4 pr-4">
                      <p className="font-medium text-[#1C2420] dark:text-[#F1F3F0]">
                        {m.display_name}
                      </p>
                      <p className="font-mono text-xs text-[#5A645F] dark:text-[#9BA39E]">
                        {m.username}
                      </p>
                    </td>
                    <td className="py-4 pr-4">
                      {hasPermission('roles:assign_member_guest') && m.id !== currentMember?.id ? (
                        <select
                          aria-label={`Rôle de ${m.display_name}`}
                          value={m.role}
                          onChange={(e) => {
                            const nextRole = e.target.value as Role;
                            void lienorApi
                              .adminUpdateRole(accessToken, m.id, nextRole)
                              .then(() => loadTabData('members'))
                              .catch((err) =>
                                setFeedback({ type: 'error', text: getUserFriendlyMessage(err) }),
                              );
                          }}
                          className="min-h-[36px] rounded-lg border border-[#D4D9D2] bg-white px-2.5 text-sm dark:border-[#343A36] dark:bg-[#141715]"
                        >
                          {(['owner', 'admin', 'member', 'guest'] as Role[]).map((r) => (
                            <option key={r} value={r}>
                              {roleLabels[r]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span>{roleLabels[m.role]}</span>
                      )}
                    </td>
                    <td className="py-4 pr-4 font-mono text-xs text-[#5A645F] dark:text-[#9BA39E]">
                      {m.matrix_user_id ?? m.matrix_provision_status}
                    </td>
                    <td className="py-4 pr-4">
                      {m.status === 'active'
                        ? 'Actif'
                        : m.status === 'suspended'
                          ? 'Suspendu'
                          : 'Retiré'}
                    </td>
                    <td className="py-4 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        {m.matrix_provision_status === 'failed' &&
                          hasPermission('members:retry_matrix') && (
                            <button
                              type="button"
                              onClick={() =>
                                void lienorApi
                                  .adminRetryMatrix(accessToken, m.id)
                                  .then(() => loadTabData('members'))
                                  .catch((err) =>
                                    setFeedback({
                                      type: 'error',
                                      text: getUserFriendlyMessage(err),
                                    }),
                                  )
                              }
                              className="rounded-lg border border-[#D4D9D2] px-2.5 py-1 text-xs font-medium hover:bg-[#EFEFED] dark:border-[#303532]"
                            >
                              Relancer Matrix
                            </button>
                          )}
                        {hasPermission('members:reset_password') && (
                          <button
                            type="button"
                            onClick={() =>
                              void lienorApi
                                .adminIssuePasswordReset(accessToken, m.id)
                                .then((res) => setIssuedResetLink(res.reset_url))
                                .catch((err) =>
                                  setFeedback({
                                    type: 'error',
                                    text: getUserFriendlyMessage(err),
                                  }),
                                )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D4D9D2] px-2.5 py-1 text-xs font-medium hover:bg-[#EFEFED] dark:border-[#303532]"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            Reset MDP
                          </button>
                        )}
                        {hasPermission('devices:manage_any') && (
                          <button
                            type="button"
                            onClick={() =>
                              void lienorApi
                                .adminRevokeMemberDevices(accessToken, m.id)
                                .then((res) =>
                                  setFeedback({ type: 'ok', text: res.message }),
                                )
                                .catch((err) =>
                                  setFeedback({
                                    type: 'error',
                                    text: getUserFriendlyMessage(err),
                                  }),
                                )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D4D9D2] px-2.5 py-1 text-xs font-medium hover:bg-[#EFEFED] dark:border-[#303532]"
                          >
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Révoquer appareils
                          </button>
                        )}
                        {m.status === 'active' &&
                          m.id !== currentMember?.id &&
                          hasPermission('members:suspend') && (
                            <button
                              type="button"
                              onClick={() =>
                                void lienorApi
                                  .adminSuspendMember(accessToken, m.id)
                                  .then(() => loadTabData('members'))
                                  .catch((err) =>
                                    setFeedback({
                                      type: 'error',
                                      text: getUserFriendlyMessage(err),
                                    }),
                                  )
                              }
                              className="rounded-lg px-2.5 py-1 text-xs font-medium text-[#9E2A2B] hover:bg-[#FDF2F2] dark:text-[#F29C9C] dark:hover:bg-[#2A1819]"
                            >
                              Suspendre
                            </button>
                          )}
                        {m.status === 'suspended' && hasPermission('members:reactivate') && (
                          <button
                            type="button"
                            onClick={() =>
                              void lienorApi
                                .adminReactivateMember(accessToken, m.id)
                                .then(() => loadTabData('members'))
                                .catch((err) =>
                                  setFeedback({
                                    type: 'error',
                                    text: getUserFriendlyMessage(err),
                                  }),
                                )
                            }
                            className="rounded-lg px-2.5 py-1 text-xs font-medium text-[#1F4E46] hover:bg-[#EFF6F4] dark:text-[#6DB3A5]"
                          >
                            Réactiver
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {/* TAB: INVITATIONS */}
      {activeTab === 'invitations' && (
        <section className="mt-8 space-y-8">
          <form
            onSubmit={(e) => void handleCreateInvitation(e)}
            className="rounded-2xl border border-[#E2E5E0] bg-white p-6 dark:border-[#262A27] dark:bg-[#1A1D1B]"
          >
            <h2 className="font-display text-xl font-medium">Créer une invitation unique</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#5A645F]">
                  Destinataire (note interne)
                </label>
                <input
                  value={inviteLabel}
                  onChange={(e) => setInviteLabel(e.target.value)}
                  placeholder="ex. Tante Claire"
                  className="mt-1 block min-h-[42px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A645F]">Rôle</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as InviteRole)}
                  className="mt-1 block min-h-[42px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm dark:border-[#343A36] dark:bg-[#141715]"
                >
                  <option value="member">Membre</option>
                  <option value="guest">Invité</option>
                  {hasPermission('invitations:create_admin') && (
                    <option value="admin">Administrateur</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A645F]">Durée (heures)</label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={inviteTtlHours}
                  onChange={(e) => setInviteTtlHours(Number(e.target.value) || 72)}
                  className="mt-1 block min-h-[42px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3 text-sm tabular-nums dark:border-[#343A36] dark:bg-[#141715]"
                />
              </div>
            </div>
            <button
              type="submit"
              className="mt-5 inline-flex min-h-[42px] items-center rounded-lg bg-[#1F4E46] px-5 py-2 text-sm font-medium text-[#F7F7F5] hover:bg-[#183D37] dark:bg-[#5CA495] dark:text-[#121413]"
            >
              Générer le lien
            </button>

            {createdLink && (
              <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-[#C6DDD7] bg-[#EFF6F4] p-3.5 text-sm text-[#1F4E46] dark:border-[#2C4740] dark:bg-[#162320] dark:text-[#A9D1C7]">
                <code className="flex-1 break-all font-mono text-xs">{createdLink}</code>
                <button
                  type="button"
                  onClick={() => void copyText(createdLink)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#1F4E46]/30 px-3 text-xs font-medium"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copier
                </button>
              </div>
            )}
          </form>

          <div className="overflow-x-auto">
            {invitations.length === 0 ? (
              <p className="text-sm text-[#5A645F]">Aucune invitation enregistrée.</p>
            ) : (
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E5E0] text-xs font-medium text-[#5A645F] dark:border-[#262A27]">
                    <th className="py-3 pr-4">Destinataire</th>
                    <th className="py-3 pr-4">Rôle</th>
                    <th className="py-3 pr-4">État</th>
                    <th className="py-3 pr-4">Expiration</th>
                    <th className="py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E5E0] dark:divide-[#262A27]">
                  {invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-3.5 pr-4 font-medium">{inv.recipient_label}</td>
                      <td className="py-3.5 pr-4">{roleLabels[inv.intended_role]}</td>
                      <td className="py-3.5 pr-4">
                        {invitationStatusLabels[inv.status] ?? inv.status}
                      </td>
                      <td className="py-3.5 pr-4 text-xs tabular-nums text-[#5A645F]">
                        {new Date(inv.expires_at).toLocaleString('fr-FR')}
                      </td>
                      <td className="py-3.5 text-right">
                        {inv.status === 'pending' && hasPermission('invitations:revoke') && (
                          <button
                            type="button"
                            onClick={() => void handleRevokeInvitation(inv.id)}
                            className="rounded-lg px-2.5 py-1 text-xs font-medium text-[#9E2A2B] hover:bg-[#FDF2F2] dark:text-[#F29C9C]"
                          >
                            Révoquer
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* TAB: MODULES */}
      {activeTab === 'modules' && (
        <section className="mt-8">
          <ModuleManagerCard />
        </section>
      )}

      {/* TAB: FAMILY SETTINGS */}
      {activeTab === 'settings' && familySettings && (
        <form
          onSubmit={(e) => void handleSaveSettings(e)}
          className="mt-8 max-w-xl space-y-5 rounded-2xl border border-[#E2E5E0] bg-white p-6 dark:border-[#262A27] dark:bg-[#1A1D1B]"
        >
          <div>
            <label className="block text-sm font-medium">Nom du foyer</label>
            <input
              value={familySettings.family_name}
              onChange={(e) =>
                setFamilySettings({ ...familySettings, family_name: e.target.value })
              }
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium">
              Durée par défaut d’une invitation (heures)
            </label>
            <input
              type="number"
              min={1}
              max={720}
              value={familySettings.default_invitation_ttl_hours}
              onChange={(e) =>
                setFamilySettings({
                  ...familySettings,
                  default_invitation_ttl_hours: Number(e.target.value) || 72,
                })
              }
              className="mt-1.5 block min-h-[44px] w-36 rounded-lg border border-[#D4D9D2] bg-white px-3.5 text-sm tabular-nums dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
          <label className="flex min-h-[40px] cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={familySettings.allow_guest_directory}
              onChange={(e) =>
                setFamilySettings({ ...familySettings, allow_guest_directory: e.target.checked })
              }
              className="h-4 w-4 accent-[#1F4E46]"
            />
            Autoriser les invités à consulter l’annuaire réduit
          </label>
          {hasPermission('family_settings:update') && (
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center rounded-lg bg-[#1F4E46] px-5 py-2.5 text-sm font-medium text-[#F7F7F5] dark:bg-[#5CA495] dark:text-[#121413]"
            >
              Enregistrer
            </button>
          )}
        </form>
      )}

      {/* TAB: PERMISSIONS */}
      {activeTab === 'permissions' && permsData && (
        <section className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E5E0] text-xs font-medium text-[#5A645F] dark:border-[#262A27]">
                <th className="py-3 pr-4">Module / Action</th>
                {permsData.roles.map((r) => (
                  <th key={r} className="py-3 px-3 text-center">
                    {roleLabels[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E5E0] dark:divide-[#262A27]">
              {Object.entries(permsData.catalog).flatMap(([module, actions]) =>
                actions.map((action) => {
                  const key = `${module}:${action}`;
                  return (
                    <tr key={key}>
                      <td className="py-3 pr-4 font-mono text-xs">{key}</td>
                      {permsData.roles.map((role) => {
                        const checked = Boolean(permsData.matrix[role]?.[key]);
                        const locked =
                          !hasPermission('permissions:update') ||
                          (role === 'owner' && (module === 'permissions' || module === 'roles'));
                        return (
                          <td key={role} className="py-3 px-3 text-center">
                            <input
                              type="checkbox"
                              aria-label={`${role} ${key}`}
                              checked={checked}
                              disabled={locked}
                              onChange={(e) => {
                                const allowed = e.target.checked;
                                void lienorApi
                                  .adminUpdatePermission(accessToken, {
                                    role,
                                    module,
                                    action,
                                    allowed,
                                  })
                                  .then(() => loadTabData('permissions'))
                                  .catch((err) =>
                                    setFeedback({
                                      type: 'error',
                                      text: getUserFriendlyMessage(err),
                                    }),
                                  );
                              }}
                              className="h-4 w-4 accent-[#1F4E46] disabled:opacity-50"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </section>
      )}

      {/* TAB: AUDIT */}
      {activeTab === 'audit' && (
        <section className="mt-8 overflow-x-auto">
          {auditLogs.length === 0 ? (
            <p className="text-sm text-[#5A645F]">Aucun événement enregistré.</p>
          ) : (
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E5E0] text-xs font-medium text-[#5A645F] dark:border-[#262A27]">
                  <th className="py-3 pr-4">Date</th>
                  <th className="py-3 pr-4">Événement</th>
                  <th className="py-3">Détails</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5E0] dark:divide-[#262A27]">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 pr-4 text-xs tabular-nums text-[#5A645F]">
                      {new Date(log.created_at).toLocaleString('fr-FR')}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs">{log.event_type}</td>
                    <td className="py-3 font-mono text-xs text-[#5A645F]">
                      {JSON.stringify(log.metadata)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
