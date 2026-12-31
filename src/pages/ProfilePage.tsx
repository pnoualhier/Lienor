import { Trash2, Upload } from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { env } from '../config/env.ts';
import { getUserFriendlyMessage } from '../lib/errors.ts';
import { lienorApi } from '../services/apiClient.ts';
import { useAuth } from '../store/AuthContext.tsx';
import type { MfaSetupResponse } from '../types/api.ts';

const roleLabels: Record<string, string> = {
  owner: 'Propriétaire',
  admin: 'Administrateur',
  member: 'Membre',
  guest: 'Invité',
};

export function ProfilePage() {
  const { accessToken, member, setMember } = useAuth();

  const [firstName, setFirstName] = useState(member?.first_name ?? '');
  const [lastName, setLastName] = useState(member?.last_name ?? '');
  const [displayName, setDisplayName] = useState(member?.display_name ?? '');
  const [bio, setBio] = useState(member?.bio ?? '');
  const [birthDate, setBirthDate] = useState(member?.birth_date ?? '');
  const [showBirthDate, setShowBirthDate] = useState(
    member?.privacy_preferences.show_birth_date ?? true,
  );
  const [showBio, setShowBio] = useState(member?.privacy_preferences.show_bio ?? true);
  const [visibleToGuests, setVisibleToGuests] = useState(
    member?.privacy_preferences.visible_to_guests ?? false,
  );

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Avatar authenticated blob preview
  const [avatarBlobUrl, setAvatarBlobUrl] = useState<string | null>(null);

  // Optional TOTP MFA state
  const [mfaSetup, setMfaSetup] = useState<MfaSetupResponse | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePassword, setDisablePassword] = useState('');

  useEffect(() => {
    if (!member) return;
    setFirstName(member.first_name);
    setLastName(member.last_name);
    setDisplayName(member.display_name);
    setBio(member.bio ?? '');
    setBirthDate(member.birth_date ?? '');
    setShowBirthDate(member.privacy_preferences.show_birth_date);
    setShowBio(member.privacy_preferences.show_bio);
    setVisibleToGuests(member.privacy_preferences.visible_to_guests);
  }, [member]);

  useEffect(() => {
    let revoked = false;
    let currentUrl: string | null = null;
    if (!member?.avatar_url || !accessToken) {
      setAvatarBlobUrl(null);
      return;
    }
    const avatarUrl = /^https?:\/\//i.test(member.avatar_url)
      ? member.avatar_url
      : `${env.apiBaseUrl}${member.avatar_url}`;
    fetch(avatarUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob || revoked) return;
        currentUrl = URL.createObjectURL(blob);
        setAvatarBlobUrl(currentUrl);
      })
      .catch(() => {
        if (!revoked) setAvatarBlobUrl(null);
      });
    return () => {
      revoked = true;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [member?.avatar_url, accessToken]);

  if (!member || !accessToken) {
    return null;
  }

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    setIsSaving(true);
    try {
      const updated = await lienorApi.updateProfile(accessToken, {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        display_name: displayName.trim(),
        bio: bio.trim(),
        birth_date: birthDate || null,
        privacy_preferences: {
          show_birth_date: showBirthDate,
          show_bio: showBio,
          visible_to_guests: visibleToGuests,
        },
      });
      setMember(updated);
      setFeedback({ type: 'ok', text: 'Profil enregistré.' });
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    try {
      const updated = await lienorApi.uploadAvatar(accessToken, file);
      setMember(updated);
      setFeedback({ type: 'ok', text: 'Photo de profil mise à jour.' });
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    } finally {
      event.target.value = '';
    }
  };

  const handleAvatarDelete = async () => {
    setFeedback(null);
    try {
      await lienorApi.deleteAvatar(accessToken);
      setMember({ ...member, avatar_url: null });
      setFeedback({ type: 'ok', text: 'Photo de profil supprimée.' });
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  const handleMfaSetup = async () => {
    setFeedback(null);
    try {
      const setup = await lienorApi.setupMfa(accessToken);
      setMfaSetup(setup);
      setRecoveryCodes(null);
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  const handleMfaEnable = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    try {
      const res = await lienorApi.enableMfa(accessToken, mfaCode);
      setRecoveryCodes(res.recovery_codes);
      setMfaSetup(null);
      setMfaCode('');
      setMember({ ...member, mfa_enabled: true });
      setFeedback({
        type: 'ok',
        text: 'Double authentification activée. Conservez vos codes de secours.',
      });
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  const handleMfaDisable = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    try {
      await lienorApi.disableMfa(accessToken, disablePassword);
      setDisablePassword('');
      setMember({ ...member, mfa_enabled: false });
      setRecoveryCodes(null);
      setFeedback({ type: 'ok', text: 'Double authentification désactivée.' });
    } catch (error) {
      setFeedback({ type: 'error', text: getUserFriendlyMessage(error) });
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">Mon compte</p>
          <h1 className="mt-1 font-display text-[clamp(2rem,3.5vw,2.75rem)] font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
            {member.display_name}
          </h1>
          <p className="mt-2 text-sm text-[#5A645F] dark:text-[#9BA39E]">
            {roleLabels[member.role] ?? member.role} · Identifiant :{' '}
            <span className="font-mono text-xs">{member.username}</span>
            {member.matrix_user_id ? (
              <>
                {' '}
                · Matrix : <span className="font-mono text-xs">{member.matrix_user_id}</span>
              </>
            ) : (
              <> · Matrix : {member.matrix_provision_status}</>
            )}
          </p>
        </div>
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

      {/* Avatar */}
      <section className="mt-10 flex flex-wrap items-center gap-6 border-t border-[#E2E5E0] pt-8 dark:border-[#262A27]">
        <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border border-[#D4D9D2] bg-[#E8F0EE] font-display text-2xl text-[#1F4E46] dark:border-[#303532] dark:bg-[#1B2623] dark:text-[#6DB3A5]">
          {avatarBlobUrl ? (
            <img src={avatarBlobUrl} alt="Photo de profil" className="h-full w-full object-cover" />
          ) : (
            <span>{(member.first_name[0] ?? member.username[0] ?? 'L').toUpperCase()}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border border-[#D4D9D2] bg-white px-4 py-2 text-sm font-medium text-[#1C2420] hover:bg-[#EFEFED] dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#F1F3F0]">
            <Upload className="h-4 w-4" aria-hidden="true" />
            Changer la photo
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleAvatarChange(e)}
              className="sr-only"
            />
          </label>
          {member.avatar_url && (
            <button
              type="button"
              onClick={() => void handleAvatarDelete()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#9E2A2B] hover:bg-[#FDF2F2] dark:text-[#F29C9C] dark:hover:bg-[#2A1819]"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Supprimer
            </button>
          )}
        </div>
      </section>

      {/* Profile form */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="mt-8 space-y-6 border-t border-[#E2E5E0] pt-8 dark:border-[#262A27]"
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="prof-first"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Prénom
            </label>
            <input
              id="prof-first"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
          <div>
            <label
              htmlFor="prof-last"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Nom
            </label>
            <input
              id="prof-last"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="prof-display"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Nom affiché
            </label>
            <input
              id="prof-display"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
          <div>
            <label
              htmlFor="prof-birth"
              className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
            >
              Date d’anniversaire (facultative)
            </label>
            <input
              id="prof-birth"
              type="date"
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="prof-bio"
            className="block text-sm font-medium text-[#1C2420] dark:text-[#F1F3F0]"
          >
            Description (facultative)
          </label>
          <textarea
            id="prof-bio"
            rows={3}
            maxLength={500}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className="mt-1.5 block w-full rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2.5 text-sm dark:border-[#343A36] dark:bg-[#141715]"
          />
        </div>

        <fieldset className="space-y-3 border-t border-[#E2E5E0] pt-6 dark:border-[#262A27]">
          <legend className="text-sm font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
            Préférences de confidentialité
          </legend>
          <label className="flex min-h-[40px] cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={showBirthDate}
              onChange={(e) => setShowBirthDate(e.target.checked)}
              className="h-4 w-4 accent-[#1F4E46]"
            />
            Afficher ma date d’anniversaire aux membres de la famille
          </label>
          <label className="flex min-h-[40px] cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={showBio}
              onChange={(e) => setShowBio(e.target.checked)}
              className="h-4 w-4 accent-[#1F4E46]"
            />
            Afficher ma description sur mon profil
          </label>
          <label className="flex min-h-[40px] cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={visibleToGuests}
              onChange={(e) => setVisibleToGuests(e.target.checked)}
              className="h-4 w-4 accent-[#1F4E46]"
            />
            Rendre mon profil visible aux comptes Invités
          </label>
        </fieldset>

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#1F4E46] px-6 py-2.5 text-sm font-medium text-[#F7F7F5] hover:bg-[#183D37] disabled:opacity-60 dark:bg-[#5CA495] dark:text-[#121413]"
        >
          {isSaving ? 'Enregistrement…' : 'Enregistrer le profil'}
        </button>
      </form>

      {/* Optional TOTP MFA */}
      <section className="mt-12 border-t border-[#E2E5E0] pt-8 dark:border-[#262A27]">
        <h2 className="font-display text-2xl font-medium text-[#1C2420] dark:text-[#F1F3F0]">
          Authentification multifacteur (optionnelle)
        </h2>
        <p className="mt-2 text-sm text-[#5A645F] dark:text-[#9BA39E]">
          État actuel : {member.mfa_enabled ? 'Activée (TOTP)' : 'Désactivée'}
        </p>

        {!member.mfa_enabled && !mfaSetup && (
          <button
            type="button"
            onClick={() => void handleMfaSetup()}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#D4D9D2] bg-white px-5 py-2.5 text-sm font-medium hover:bg-[#EFEFED] dark:border-[#303532] dark:bg-[#1A1D1B]"
          >
            Configurer un code TOTP
          </button>
        )}

        {mfaSetup && (
          <form onSubmit={(e) => void handleMfaEnable(e)} className="mt-5 space-y-4">
            <p className="text-sm text-[#4F5954] dark:text-[#A8B0AB]">
              Ajoutez cette clé secrète dans votre application d’authentification (Aegis, Bitwarden,
              Google/Apple Authenticator), puis saisissez le code affiché :
            </p>
            <p className="rounded-lg border border-[#E2E5E0] bg-[#EFEFED] p-3 font-mono text-sm break-all dark:border-[#303532] dark:bg-[#141715]">
              {mfaSetup.secret}
            </p>
            <div className="flex flex-wrap gap-3">
              <input
                type="text"
                inputMode="numeric"
                placeholder="Code à 6 chiffres"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                className="min-h-[44px] w-48 rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 font-mono text-sm dark:border-[#343A36] dark:bg-[#141715]"
              />
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#1F4E46] px-5 py-2.5 text-sm font-medium text-[#F7F7F5] dark:bg-[#5CA495] dark:text-[#121413]"
              >
                Activer la MFA
              </button>
            </div>
          </form>
        )}

        {recoveryCodes && (
          <div className="mt-6 rounded-xl border border-[#D4B483] bg-[#FFF8EB] p-5 text-sm text-[#5C3D0E] dark:border-[#6B532B] dark:bg-[#2B2214] dark:text-[#F4D9A6]">
            <p className="font-semibold">
              Codes de secours à usage unique (enregistrez-les maintenant, ils ne seront plus
              affichés) :
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-xs sm:grid-cols-4">
              {recoveryCodes.map((code) => (
                <span key={code}>{code}</span>
              ))}
            </div>
          </div>
        )}

        {member.mfa_enabled && (
          <form onSubmit={(e) => void handleMfaDisable(e)} className="mt-5 flex flex-wrap gap-3">
            <input
              type="password"
              placeholder="Mot de passe actuel"
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
              className="min-h-[44px] w-64 rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 text-sm dark:border-[#343A36] dark:bg-[#141715]"
            />
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#E0B4B4] bg-white px-4 py-2 text-sm font-medium text-[#9E2A2B] hover:bg-[#FDF2F2] dark:border-[#5C2B2C] dark:bg-[#1A1D1B] dark:text-[#F29C9C]"
            >
              Désactiver la MFA
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
