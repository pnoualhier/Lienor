import { Link } from 'react-router-dom';
import { ResilientImage } from '../components/ResilientImage.tsx';

const architectureBlocks = [
  {
    title: 'Application web installable',
    detail:
      'Interface React et TypeScript conçue pour être ajoutée à l’écran d’accueil sur iOS, Android et ordinateur, avec gestion claire du mode hors ligne.',
  },
  {
    title: 'Backend applicatif FastAPI',
    detail:
      'Orchestration sobre des invitations familiales, des paramètres globaux et de la santé du système, adossée à une base PostgreSQL dédiée.',
  },
  {
    title: 'Messagerie Matrix Synapse privée',
    detail:
      'Serveur Matrix fermé (sans fédération ni inscription publique), isolé sur sa propre base PostgreSQL et prêt pour le chiffrement de bout en bout.',
  },
  {
    title: 'Déploiement souverain sur Debian',
    detail:
      'Services conteneurisés avec Docker Compose, reverse proxy HTTPS automatique et blocage strict des interfaces d’administration Matrix depuis Internet.',
  },
] as const;

export function AboutPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <div className="grid items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="flex flex-col justify-center lg:col-span-6">
          <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">Présentation</p>
          <h1 className="mt-3 font-display text-[clamp(2rem,3.5vw,3rem)] leading-[1.12] font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
            Une messagerie pensée pour durer dans le temps.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-[#4F5954] dark:text-[#B4BCB7]">
            Lienor remplace les groupes éparpillés sur des plateformes publicitaires par un espace
            sobre, dédié exclusivement à votre famille et hébergé sur votre propre matériel.
          </p>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-[#4F5954] dark:text-[#B4BCB7]">
            Cette version correspond au socle technique : interface responsive PWA, API backend
            versionnée, bases PostgreSQL séparées, serveur Matrix privé et déploiement HTTPS sur
            Debian.
          </p>
        </div>

        <div className="lg:col-span-6">
          <div className="h-full overflow-hidden rounded-2xl border border-[#E2E5E0] bg-white dark:border-[#262A27] dark:bg-[#1A1D1B]">
            <ResilientImage
              src="/src/assets/images/about_editorial_desk_1798732072897.jpg"
              alt="Carnet en papier coton et album relié en lin vert sauge posés sur une table en chêne"
              className="aspect-[4/3] w-full object-cover lg:h-full"
              fallbackLabel="Mémoire et confidentialité"
            />
          </div>
        </div>
      </div>

      <section className="mt-16 border-t border-[#E2E5E0] pt-12 dark:border-[#262A27]">
        <h2 className="font-display text-2xl font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
          Fondations techniques retenues
        </h2>
        <div className="mt-8 grid gap-8 md:grid-cols-2">
          {architectureBlocks.map((block) => (
            <div
              key={block.title}
              className="border-t border-[#E2E5E0] pt-6 dark:border-[#262A27]"
            >
              <h3 className="text-base font-semibold text-[#1C2420] dark:text-[#F1F3F0]">
                {block.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4F5954] dark:text-[#A8B0AB]">
                {block.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-[#E2E5E0] pt-10 dark:border-[#262A27]">
        <p className="text-sm text-[#5A645F] dark:text-[#9BA39E]">
          Les invitations et la messagerie chiffrée seront activées dans les prochaines phases.
        </p>
        <Link
          to="/parametres"
          className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#D4D9D2] bg-white px-5 py-2.5 text-sm font-medium text-[#1C2420] transition-colors hover:bg-[#EFEFED] whitespace-nowrap shrink-0 dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#F1F3F0] dark:hover:bg-[#242825]"
        >
          Ouvrir les paramètres
        </Link>
      </section>
    </div>
  );
}
