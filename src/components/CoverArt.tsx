import React, {useState} from 'react';
import {Disc3} from 'lucide-react';

interface CoverArtProps {
  src?: string;
  alt: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export const CoverArt: React.FC<CoverArtProps> = ({src, alt, className = '', size = 'md'}) => {
  const [failed, setFailed] = useState(false);

  const iconSizes = {
    sm: 'w-5 h-5',
    md: 'w-7 h-7',
    lg: 'w-10 h-10',
    xl: 'w-16 h-16',
  };

  if (!src || failed) {
    return (
      <div
        className={`relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-[#1D1D26] via-[#121217] to-[#0A0A0E] text-[#8E8E9E] select-none ${className}`}
        aria-label={alt}
      >
        <div
          className="absolute inset-0 opacity-20"
          style={{
            background:
              'radial-gradient(circle at 30% 30%, rgba(var(--accent-rgb), 0.35), transparent 65%)',
          }}
        />
        <Disc3 className={`${iconSizes[size]} relative z-10 opacity-75`} strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-[#14141A] ${className}`}
      loading="lazy"
    />
  );
};
