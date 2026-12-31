import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { ResilientImage } from '../components/ResilientImage.tsx';

const principles = [
  {
    index: '01.',
    title: 'Accès strictement privé',
    description:
      'Aucune inscription ouverte ni annuaire public. Chaque membre rejoint le cercle familial uniquement sur invitation personnelle à usage unique.',
  },
  {
    index: '02.',
    title: 'Souvenirs protégés de bout en bout',
    description:
      'Conçue autour de Matrix et du chiffrement Rust Crypto côté appareil, l’architecture garantit que le serveur ne détient jamais vos clés privées.',
  },
  {
    index: '03.',
    title: 'Hébergement familial maîtrisé',
    description:
      'Déployée sur votre propre serveur Debian avec Docker Compose, PostgreSQL isolé et sauvegarde régulière, sans dépendance publicitaire.',
  },
] as const;

export function HomePage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
      {/* Asymmetric editorial hero split */}
      <section className="grid items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="flex flex-col justify-center lg:col-span-5">
          <p className="text-sm font-medium text-[#1F4E46] dark:text-[#6DB3A5]">
            Espace familial privé sur invitation
          </p>
          <h1 className="mt-4 font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-[1.1] font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
            Un lieu calme et privé pour rester proches.
          </h1>
          <p className="mt-6 max-w-md text-base leading-relaxed text-[#4F5954] dark:text-[#B4BCB7]">
            Lienor rassemble votre famille sur une application web installable, auto-hébergée sur
            votre serveur Debian et pensée pour préserver la confidentialité de chaque échange.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link
              to="/connexion"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[#1F4E46] px-6 py-3 text-sm font-medium text-[#F7F7F5] transition-colors hover:bg-[#183D37] whitespace-nowrap shrink-0 dark:bg-[#5CA495] dark:text-[#121413] dark:hover:bg-[#72B7A8]"
            >
              Se connecter
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to="/a-propos"
              className="inline-flex min-h-[46px] items-center justify-center px-2 py-2 text-sm font-medium text-[#1C2420] underline decoration-[#C5CBC4] underline-offset-8 transition-colors hover:decoration-[#1F4E46] whitespace-nowrap shrink-0 dark:text-[#F1F3F0] dark:decoration-[#3A403C] dark:hover:decoration-[#5CA495]"
            >
              Découvrir le projet
            </Link>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="h-full overflow-hidden rounded-2xl border border-[#E2E5E0] bg-white dark:border-[#262A27] dark:bg-[#1A1D1B]">
            <ResilientImage
              src="/src/assets/images/hero_family_home_1798732071853.jpg"
              alt="Table de séjour en bois baignée de lumière naturelle avec deux tasses en céramique et un vase vert forêt"
              className="aspect-[16/10] w-full object-cover lg:aspect-auto lg:h-full"
              fallbackLabel="Lienor — Espace privé"
            />
          </div>
        </div>
      </section>

      {/* Hairline divider + three unboxed editorial principles */}
      <section className="mt-20 border-t border-[#E2E5E0] pt-14 dark:border-[#262A27]">
        <div className="grid gap-10 md:grid-cols-3 md:gap-12">
          {principles.map((item) => (
            <div key={item.index} className="space-y-3">
              <span className="font-mono text-sm tabular-nums text-[#5A645F] dark:text-[#9BA39E]">
                {item.index}
              </span>
              <h2 className="font-display text-2xl font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
                {item.title}
              </h2>
              <p className="text-sm leading-relaxed text-[#4F5954] dark:text-[#A8B0AB]">
                {item.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Quiet PWA installation invitation */}
      <section className="mt-20 rounded-2xl border border-[#E2E5E0] bg-white p-6 sm:p-8 lg:flex lg:items-center lg:justify-between lg:gap-8 dark:border-[#262A27] dark:bg-[#1A1D1B]">
        <div className="max-w-xl">
          <h2 className="font-display text-2xl font-medium tracking-tight text-[#1C2420] dark:text-[#F1F3F0]">
            Installable sur téléphone et ordinateur
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#4F5954] dark:text-[#A8B0AB]">
            Ajoutez Lienor à votre écran d’accueil pour y accéder comme une application dédiée,
            sur Android, iOS ou ordinateur.
          </p>
        </div>
        <div className="mt-6 shrink-0 lg:mt-0">
          <PWAInstallButton variant="subtle" />
        </div>
      </section>
    </div>
  );
}
