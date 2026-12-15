import type {
  ExternalPlaylistSearchPlatform,
  PlayMode,
  Track,
} from '../types/music';

export const DEFAULT_TRACK_CATEGORIES = [
  '8090经典歌曲',
  '网络流行',
  '摇滚',
  '经典英文歌曲',
  '流行榜单',
];

export const SPECIAL_DISCOVER_FILTERS = ['推荐电台', '红心收藏', '无损 FLAC'];

export const PLATFORM_LABELS: Record<string, string> = {
  netease: '网易云',
  qq: 'QQ音乐',
  kugou: '酷狗',
  kuwo: '酷我',
  spotify: 'Spotify',
  apple: 'Apple Music',
  deezer: 'Deezer',
  audius: 'Audius',
  youtube: 'YouTube',
  bilibili: 'B站',
  text: '清单导入',
  manual: '自建',
};

export const DISCOVER_PLATFORMS: Array<{
  id: ExternalPlaylistSearchPlatform;
  label: string;
  short: string;
}> = [
  {id: 'all', label: '全部平台', short: '全部'},
  {id: 'netease', label: '网易云音乐', short: '网易云'},
  {id: 'qq', label: 'QQ 音乐', short: 'QQ'},
  {id: 'kugou', label: '酷狗音乐', short: '酷狗'},
  {id: 'kuwo', label: '酷我音乐', short: '酷我'},
];

export const PLAY_MODE_LABELS: Record<PlayMode, string> = {
  'repeat-all': '列表循环',
  'repeat-one': '单曲循环',
  shuffle: '随机播放',
  sequence: '顺序播放',
};

const ROCK_RE =
  /rock|punk|metal|beyond|许巍|汪峰|朴树|痛仰|黑豹|唐朝|窦唯|伍佰|谢天笑|新裤子|逃跑计划|草东|万能青年旅店|摇滚/i;
const WEB_POP_RE =
  /许嵩|汪苏泷|徐良|本兮|单色凌|阿悄|庄心妍|陈雪凝|海来阿木|大欢|小阿枫|任然|王贰浪|网络|抖音|热歌/i;
const CLASSIC_8090_RE =
  /周杰伦|林俊杰|陈奕迅|王菲|张学友|刘德华|五月天|孙燕姿|蔡依林|梁静茹|陶喆|王力宏|张韶涵|莫文蔚|张宇|任贤齐|刀郎|李宗盛|罗大佑|谭咏麟|张国荣|梅艳芳|齐秦|经典|怀旧/i;

export function classifyTrack(track: Track): string {
  if (track.category) return track.category;
  const text = `${track.genre || ''} ${track.artist || ''} ${track.title || ''} ${track.album || ''}`;
  if (ROCK_RE.test(text)) return '摇滚';
  if (!/[\u4e00-\u9fa5]/.test(track.title || '') && /[a-zA-Z]{2,}/.test(track.title || '')) {
    return '经典英文歌曲';
  }
  if (WEB_POP_RE.test(text)) return '网络流行';
  if (CLASSIC_8090_RE.test(text)) return '8090经典歌曲';
  return '流行榜单';
}

export function normMatchText(s: string): string {
  return (s || '').toLowerCase().replace(/[\s\-_·・,，.。()（）[\]【】'"!！?？&/+、]/g, '');
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
}

export function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return '夜深了';
  if (hour < 12) return '早上好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function getTrackSourceLabel(track: Track): string {
  switch (track.source) {
    case 'server':
      return '已入库 · 云曲库';
    case 'local':
      return '已入库 · 本机扫描';
    case 'audius':
      return '公开源 · Audius';
    case 'archive':
      return '公开源 · Internet Archive';
    default:
      return '曲库';
  }
}

export function getNativeBridge(): {checkForUpdate?: () => void} | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as {VinyPulseNative?: {checkForUpdate?: () => void}}).VinyPulseNative;
}
