import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-[#D4B483] bg-[#FFF8EB] px-4 py-2.5 text-sm font-medium text-[#5C3D0E] shadow-sm md:bottom-6 dark:border-[#6B532B] dark:bg-[#2B2214] dark:text-[#F4D9A6]"
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="whitespace-nowrap">Mode hors ligne — interface locale active</span>
    </div>
  );
}
