import React from 'react';

interface LyricsIconProps {
  className?: string;
}

export const LyricsIcon: React.FC<LyricsIconProps> = ({className = 'w-4 h-4'}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={className}
  >
    <rect
      x="2.5"
      y="2.5"
      width="19"
      height="19"
      rx="4.5"
      stroke="currentColor"
      strokeWidth="1.9"
    />
    <text
      x="12"
      y="16.6"
      textAnchor="middle"
      fill="currentColor"
      fontSize="12.5"
      fontWeight="700"
      fontFamily="system-ui, -apple-system, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
    >
      词
    </text>
  </svg>
);
