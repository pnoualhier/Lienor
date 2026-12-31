import { Home } from 'lucide-react';
import { useState } from 'react';

interface ResilientImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function ResilientImage({
  src,
  alt,
  className = '',
  fallbackLabel = 'Lienor',
}: ResilientImageProps) {
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#E8F0EE] via-[#EFF1EE] to-[#DFE5E1] text-[#1F4E46] dark:from-[#1A2623] dark:via-[#1A1D1B] dark:to-[#16201D] dark:text-[#6DB3A5] ${className}`}
      >
        <Home className="h-8 w-8 opacity-75" aria-hidden="true" />
        <span className="font-display text-sm opacity-80">{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
}
