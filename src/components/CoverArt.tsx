import React, {useEffect, useState} from 'react';
import {Music2} from 'lucide-react';

interface CoverArtProps {
  src?: string;
  alt: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export const CoverArt: React.FC<CoverArtProps> = ({src, alt, className = '', size = 'md'}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const iconSizes = {
    sm: 'w-4 h-4',
    md: 'w-6 h-6',
    lg: 'w-9 h-9',
    xl: 'w-14 h-14',
  };

  if (!src || failed) {
    return (
      <div
        className={`relative flex items-center justify-center overflow-hidden select-none ${className}`}
        style={{background: 'var(--vp-surface-3)', color: 'var(--vp-text-3)'}}
        aria-label={alt}
      >
        <Music2 className={`${iconSizes[size]} relative z-10 opacity-80`} strokeWidth={1.75} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
      style={{background: 'var(--vp-surface-3)'}}
      loading="lazy"
    />
  );
};
