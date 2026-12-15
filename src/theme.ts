export type ThemeId = 'fresh' | 'darkPurple' | 'sunset';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  description: string;
  /** 卡片预览里使用的色板（仅用于主题选择页的缩略示意） */
  preview: {
    bg: string;
    surface: string;
    text: string;
    sub: string;
    primary: string;
    accent: string;
    glowA: string;
    glowB: string;
    button: string;
  };
  metaColor: string;
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'fresh',
    name: '清新渐变',
    tagline: '清新自然，简约舒适',
    description: '淡紫蓝渐变底色，白色卡片与紫色主色，默认主题。',
    preview: {
      bg: '#F3F0FF',
      surface: '#FFFFFF',
      text: '#17152B',
      sub: '#A6A1BB',
      primary: '#6D4AFF',
      accent: '#B58AFF',
      glowA: '#CFC0FF',
      glowB: '#BFE4FF',
      button: 'linear-gradient(110deg,#6D4AFF,#B58AFF)',
    },
    metaColor: '#F3F0FF',
  },
  {
    id: 'darkPurple',
    name: '高级黑紫',
    tagline: '深邃沉浸，质感体验',
    description: '深紫黑底与霓虹紫点缀，适合夜间沉浸听歌。',
    preview: {
      bg: '#0F0B18',
      surface: '#1B1830',
      text: '#F7F3FF',
      sub: '#827A9E',
      primary: '#5530D9',
      accent: '#A855F7',
      glowA: '#3B1D7A',
      glowB: '#1E3A52',
      button: 'linear-gradient(110deg,#5530D9,#A855F7)',
    },
    metaColor: '#0F0B18',
  },
  {
    id: 'sunset',
    name: '落日余晖',
    tagline: '温暖治愈，浪漫氛围',
    description: '暖橘色渐变与奶油白卡片，柔和温暖。',
    preview: {
      bg: '#FFF5F0',
      surface: '#FFFFFF',
      text: '#34251F',
      sub: '#B59A8D',
      primary: '#E77D50',
      accent: '#F7B46B',
      glowA: '#FFD2AE',
      glowB: '#FFC1B8',
      button: 'linear-gradient(110deg,#E77D50,#F7B46B)',
    },
    metaColor: '#FFF5F0',
  },
];

const STORAGE_KEY = 'vp-theme';

export function isValidTheme(value: unknown): value is ThemeId {
  return value === 'fresh' || value === 'darkPurple' || value === 'sunset';
}

export function getInitialTheme(): ThemeId {
  if (typeof window === 'undefined') return 'fresh';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isValidTheme(saved)) return saved;
  } catch {
    // localStorage unavailable (private mode etc.)
  }
  return 'fresh';
}

export function applyTheme(theme: ThemeId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  const meta = THEMES.find((t) => t.id === theme);
  const themeColorTag = document.querySelector('meta[name="theme-color"]');
  if (themeColorTag && meta) {
    themeColorTag.setAttribute('content', meta.metaColor);
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // ignore persistence failures
  }
}
