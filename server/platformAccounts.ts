import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import type {PlatformAccountPublic, PlatformAccountType} from '../src/types/music.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const ACCOUNTS_PATH = path.join(DATA_DIR, 'platform-accounts.json');
const COOKIES_DIR = path.join(DATA_DIR, 'cookies');
const DEPLOY_COOKIES_DIR = path.resolve(process.cwd(), 'deploy', 'cookies');

const EPHEMERAL_ENC_KEY = crypto.randomBytes(32);

function getEncryptionKey(): Buffer {
  const secret = process.env.ACCOUNT_SECRET?.trim();
  if (secret) {
    return crypto.createHash('sha256').update(secret).digest();
  }
  return EPHEMERAL_ENC_KEY;
}

function encryptText(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

interface StoredPlatformAccount {
  id: string;
  platform: PlatformAccountType;
  label: string;
  username: string;
  encryptedPassword?: string;
  hasPassword: boolean;
  authMethod: 'qrcode' | 'cookie' | 'credentials';
  cookieFileName?: string;
  cookieCount: number;
  domains: string[];
  isActive: boolean;
  lastVerifiedOk?: boolean;
  lastVerifiedMessage?: string;
  lastVerifiedAt?: number;
  createdAt: number;
  updatedAt: number;
}

interface AccountsStore {
  accounts: StoredPlatformAccount[];
}

function ensureAccountDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(COOKIES_DIR)) {
    fs.mkdirSync(COOKIES_DIR, {recursive: true, mode: 0o700});
  }
}

function sanitizeId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned || cleaned.length > 64) {
    throw new Error('无效的账号 ID');
  }
  return cleaned;
}

function resolveCookiePath(fileName: string): string {
  const safeName = path.basename(fileName);
  const resolved = path.resolve(COOKIES_DIR, safeName);
  if (!resolved.startsWith(COOKIES_DIR + path.sep)) {
    throw new Error('非法 Cookie 文件路径');
  }
  return resolved;
}

function loadStore(): AccountsStore {
  ensureAccountDirs();
  if (!fs.existsSync(ACCOUNTS_PATH)) {
    return {accounts: []};
  }
  try {
    const raw = fs.readFileSync(ACCOUNTS_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AccountsStore>;
    return {
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
    };
  } catch {
    return {accounts: []};
  }
}

function saveStore(store: AccountsStore): void {
  ensureAccountDirs();
  const tmp = ACCOUNTS_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), {encoding: 'utf-8', mode: 0o600});
  fs.renameSync(tmp, ACCOUNTS_PATH);
}

function toPublicAccount(acc: StoredPlatformAccount): PlatformAccountPublic {
  return {
    id: acc.id,
    platform: acc.platform,
    label: acc.label,
    username: acc.username,
    hasPassword: Boolean(acc.hasPassword),
    authMethod: acc.authMethod,
    cookieCount: acc.cookieCount,
    domains: acc.domains,
    isActive: acc.isActive,
    lastVerifiedOk: acc.lastVerifiedOk,
    lastVerifiedMessage: acc.lastVerifiedMessage,
    lastVerifiedAt: acc.lastVerifiedAt,
    createdAt: acc.createdAt,
    updatedAt: acc.updatedAt,
  };
}

interface ParsedCookieResult {
  netscapeText: string;
  cookieCount: number;
  domains: string[];
}

function defaultDomainsForPlatform(platform: PlatformAccountType): string[] {
  return platform === 'bilibili' ? ['.bilibili.com'] : ['.youtube.com', '.google.com'];
}

export function normalizeCookiesToNetscape(
  rawInput: string,
  platform: PlatformAccountType
): ParsedCookieResult {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    throw new Error('Cookie 内容不能为空');
  }

  const lines: string[] = [];
  const domains = new Set<string>();
  const defaultExpiry = String(Math.floor(Date.now() / 1000) + 180 * 86400);

  // 1. JSON cookie array (e.g. Cookie-Editor export)
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as {cookies?: unknown[]}).cookies)
          ? (parsed as {cookies: unknown[]}).cookies
          : null;
      if (arr) {
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const name = String(rec.name || '').trim();
          const value = String(rec.value ?? '');
          if (!name) continue;
          const rawDomain = String(rec.domain || defaultDomainsForPlatform(platform)[0]).trim();
          const domain = rawDomain.startsWith('.') ? rawDomain : `.${rawDomain}`;
          const pathVal = String(rec.path || '/');
          const secure = rec.secure ? 'TRUE' : 'FALSE';
          const expiry = rec.expirationDate
            ? String(Math.floor(Number(rec.expirationDate)))
            : defaultExpiry;
          const prefix = rec.httpOnly ? '#HttpOnly_' : '';
          lines.push(`${prefix}${domain}\tTRUE\t${pathVal}\t${secure}\t${expiry}\t${name}\t${value}`);
          domains.add(domain);
        }
      }
    } catch {
      // Fall through to other formats
    }
  }

  // 2. Netscape cookies.txt format (tab-separated)
  if (lines.length === 0 && trimmed.includes('\t')) {
    for (const rawLine of trimmed.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('#') && !line.startsWith('#HttpOnly_')) continue;
      const cleanLine = line.startsWith('#HttpOnly_') ? line.slice(10) : line;
      const cols = cleanLine.split('\t');
      if (cols.length >= 7) {
        const domain = cols[0].trim();
        const name = cols[5].trim();
        if (!domain || !name) continue;
        const expiry = /^\d+$/.test(cols[4].trim()) ? cols[4].trim() : defaultExpiry;
        const normalized = [
          (line.startsWith('#HttpOnly_') ? '#HttpOnly_' : '') + domain,
          cols[1].trim() || 'TRUE',
          cols[2].trim() || '/',
          cols[3].trim() || 'FALSE',
          expiry,
          name,
          cols.slice(6).join('\t'),
        ].join('\t');
        lines.push(normalized);
        domains.add(domain);
      }
    }
  }

  // 3. HTTP Cookie header / document.cookie string: "SESSDATA=xxx; bili_jct=yyy;"
  if (lines.length === 0) {
    const cleanedHeader = trimmed
      .replace(/^cookie:\s*/i, '')
      .replace(/\r?\n/g, '; ');
    const pairs = cleanedHeader
      .split(';')
      .map((p) => p.trim())
      .filter(Boolean);
    const targetDomains = defaultDomainsForPlatform(platform);

    for (const pair of pairs) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      if (!name || !value) continue;
      if (/^(path|domain|expires|max-age|samesite|secure|httponly)$/i.test(name)) continue;

      const isSecure = name.startsWith('__Secure-') || name.startsWith('__Host-') ? 'TRUE' : 'FALSE';
      for (const d of targetDomains) {
        lines.push(`${d}\tTRUE\t/\t${isSecure}\t${defaultExpiry}\t${name}\t${value}`);
        domains.add(d);
      }
    }
  }

  if (lines.length === 0) {
    throw new Error('未能识别有效的 Cookie 格式，请粘贴浏览器 Cookie 字符串、JSON 或 Netscape cookies.txt');
  }

  const netscapeText = ['# Netscape HTTP Cookie File', '# Managed by VinyPulse', ...lines, ''].join('\n');
  return {
    netscapeText,
    cookieCount: lines.length,
    domains: Array.from(domains),
  };
}

function syncActiveCookieFile(platform: PlatformAccountType): void {
  ensureAccountDirs();
  const store = loadStore();
  const active = store.accounts.find((a) => a.platform === platform && a.isActive);
  const activeDest = resolveCookiePath(`${platform}.txt`);
  const deployDest = path.join(DEPLOY_COOKIES_DIR, `${platform}.txt`);

  if (!active || !active.cookieFileName) {
    if (fs.existsSync(activeDest)) fs.unlinkSync(activeDest);
    if (fs.existsSync(deployDest)) {
      try {
        fs.unlinkSync(deployDest);
      } catch {
        // Ignore if deploy/cookies is read-only
      }
    }
    return;
  }

  const srcPath = resolveCookiePath(active.cookieFileName);
  if (!fs.existsSync(srcPath)) return;
  const content = fs.readFileSync(srcPath, 'utf-8');
  fs.writeFileSync(activeDest, content, {encoding: 'utf-8', mode: 0o600});

  if (fs.existsSync(DEPLOY_COOKIES_DIR)) {
    try {
      fs.writeFileSync(deployDest, content, {encoding: 'utf-8', mode: 0o600});
    } catch {
      // Ignore if deploy/cookies is not writable
    }
  }
}

export function getActiveCookieDir(): string {
  ensureAccountDirs();
  return COOKIES_DIR;
}

export function getActiveCookieFile(platform: PlatformAccountType): string | null {
  ensureAccountDirs();
  const filePath = resolveCookiePath(`${platform}.txt`);
  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
    return filePath;
  }
  const deployPath = path.join(DEPLOY_COOKIES_DIR, `${platform}.txt`);
  if (fs.existsSync(deployPath) && fs.statSync(deployPath).size > 0) {
    return deployPath;
  }
  return null;
}

export function getCookieHeaderForPlatform(platform: PlatformAccountType): string {
  const filePath = getActiveCookieFile(platform);
  if (!filePath) return '';
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const kvMap = new Map<string, string>();
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('#') && !line.startsWith('#HttpOnly_')) continue;
      const clean = line.startsWith('#HttpOnly_') ? line.slice(10) : line;
      const cols = clean.split('\t');
      if (cols.length >= 7) {
        const name = cols[5].trim();
        const value = cols.slice(6).join('\t').trim();
        if (name && value) kvMap.set(name, value);
      }
    }
    return Array.from(kvMap.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  } catch {
    return '';
  }
}

export function listPlatformAccounts(): {
  accounts: PlatformAccountPublic[];
  activeByPlatform: Record<PlatformAccountType, PlatformAccountPublic | null>;
} {
  const store = loadStore();
  const publicList = store.accounts
    .slice()
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || b.updatedAt - a.updatedAt)
    .map(toPublicAccount);

  return {
    accounts: publicList,
    activeByPlatform: {
      bilibili: publicList.find((a) => a.platform === 'bilibili' && a.isActive) || null,
      youtube: publicList.find((a) => a.platform === 'youtube' && a.isActive) || null,
    },
  };
}

export async function upsertPlatformAccount(params: {
  id?: string;
  platform: PlatformAccountType;
  label?: string;
  username?: string;
  password?: string;
  cookiesInput?: string;
  authMethod?: 'qrcode' | 'cookie' | 'credentials';
  setActive?: boolean;
}): Promise<{account: PlatformAccountPublic; accounts: PlatformAccountPublic[]}> {
  const platform = params.platform;
  if (platform !== 'bilibili' && platform !== 'youtube') {
    throw new Error('仅支持 bilibili 或 youtube 平台');
  }

  const store = loadStore();
  const now = Date.now();
  const existing = params.id ? store.accounts.find((a) => a.id === sanitizeId(params.id!)) : undefined;

  const username = (params.username ?? existing?.username ?? '').trim();
  const label =
    (params.label ?? existing?.label ?? '').trim() ||
    username ||
    `${platform === 'bilibili' ? 'B站' : 'YouTube'} 账号`;

  const hasNewPassword = typeof params.password === 'string' && params.password.length > 0;
  const hasNewCookies = typeof params.cookiesInput === 'string' && params.cookiesInput.trim().length > 0;

  if (!existing && !hasNewCookies && !username) {
    throw new Error('请填写账号名称/邮箱，并粘贴 Cookie 或使用扫码登录');
  }

  const id = existing?.id || `${platform}_${now}_${crypto.randomBytes(3).toString('hex')}`;
  let cookieFileName = existing?.cookieFileName;
  let cookieCount = existing?.cookieCount || 0;
  let domains = existing?.domains || [];

  if (hasNewCookies) {
    const parsed = normalizeCookiesToNetscape(params.cookiesInput!, platform);
    cookieFileName = `${id}.txt`;
    const filePath = resolveCookiePath(cookieFileName);
    fs.writeFileSync(filePath, parsed.netscapeText, {encoding: 'utf-8', mode: 0o600});
    cookieCount = parsed.cookieCount;
    domains = parsed.domains;
  }

  const shouldActivate =
    params.setActive !== false &&
    (params.setActive === true ||
      existing?.isActive ||
      !store.accounts.some((a) => a.platform === platform && a.isActive));

  if (shouldActivate) {
    for (const acc of store.accounts) {
      if (acc.platform === platform) acc.isActive = false;
    }
  }

  const record: StoredPlatformAccount = {
    id,
    platform,
    label,
    username: username || label,
    encryptedPassword: hasNewPassword ? encryptText(params.password!) : existing?.encryptedPassword,
    hasPassword: hasNewPassword || Boolean(existing?.hasPassword),
    authMethod: params.authMethod || (hasNewCookies ? 'cookie' : existing?.authMethod || 'credentials'),
    cookieFileName,
    cookieCount,
    domains,
    isActive: Boolean(shouldActivate),
    lastVerifiedOk: hasNewCookies ? undefined : existing?.lastVerifiedOk,
    lastVerifiedMessage: hasNewCookies ? undefined : existing?.lastVerifiedMessage,
    lastVerifiedAt: hasNewCookies ? undefined : existing?.lastVerifiedAt,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (existing) {
    const idx = store.accounts.findIndex((a) => a.id === existing.id);
    store.accounts[idx] = record;
  } else {
    store.accounts.push(record);
  }

  saveStore(store);
  syncActiveCookieFile(platform);

  const verified = hasNewCookies ? await verifyPlatformAccount(id).catch(() => null) : null;
  const finalList = listPlatformAccounts().accounts;
  const finalAccount = finalList.find((a) => a.id === id) || verified?.account || toPublicAccount(record);
  return {account: finalAccount, accounts: finalList};
}

export function activatePlatformAccount(rawId: string): {
  account: PlatformAccountPublic;
  accounts: PlatformAccountPublic[];
} {
  const id = sanitizeId(rawId);
  const store = loadStore();
  const target = store.accounts.find((a) => a.id === id);
  if (!target) {
    throw new Error('账号不存在');
  }
  for (const acc of store.accounts) {
    if (acc.platform === target.platform) {
      acc.isActive = acc.id === id;
    }
  }
  target.updatedAt = Date.now();
  saveStore(store);
  syncActiveCookieFile(target.platform);
  return {
    account: toPublicAccount(target),
    accounts: listPlatformAccounts().accounts,
  };
}

export function deletePlatformAccount(rawId: string): {accounts: PlatformAccountPublic[]} {
  const id = sanitizeId(rawId);
  const store = loadStore();
  const target = store.accounts.find((a) => a.id === id);
  if (!target) {
    throw new Error('账号不存在');
  }
  if (target.cookieFileName) {
    const filePath = resolveCookiePath(target.cookieFileName);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
  store.accounts = store.accounts.filter((a) => a.id !== id);
  if (target.isActive) {
    const nextSamePlatform = store.accounts.find((a) => a.platform === target.platform);
    if (nextSamePlatform) nextSamePlatform.isActive = true;
  }
  saveStore(store);
  syncActiveCookieFile(target.platform);
  return {accounts: listPlatformAccounts().accounts};
}

function readCookieHeaderFromFile(filePath: string): string {
  const raw = fs.readFileSync(filePath, 'utf-8');
  const kvMap = new Map<string, string>();
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#') && !line.startsWith('#HttpOnly_')) continue;
    const clean = line.startsWith('#HttpOnly_') ? line.slice(10) : line;
    const cols = clean.split('\t');
    if (cols.length >= 7) {
      const name = cols[5].trim();
      const value = cols.slice(6).join('\t').trim();
      if (name && value) kvMap.set(name, value);
    }
  }
  return Array.from(kvMap.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

export async function verifyPlatformAccount(rawId: string): Promise<{
  ok: boolean;
  message: string;
  account: PlatformAccountPublic;
  accounts: PlatformAccountPublic[];
}> {
  const id = sanitizeId(rawId);
  const store = loadStore();
  const target = store.accounts.find((a) => a.id === id);
  if (!target) {
    throw new Error('账号不存在');
  }

  let ok = false;
  let message = '';

  if (!target.cookieFileName) {
    ok = false;
    message =
      target.platform === 'bilibili'
        ? '尚未绑定 Cookie，请点击「B站扫码登录」或粘贴 Cookie'
        : '尚未导入 Cookie，请粘贴 YouTube 浏览器 Cookie';
  } else {
    const filePath = resolveCookiePath(target.cookieFileName);
    const cookieHeader = fs.existsSync(filePath) ? readCookieHeaderFromFile(filePath) : '';
    if (!cookieHeader) {
      ok = false;
      message = 'Cookie 文件为空，请重新导入';
    } else if (target.platform === 'bilibili') {
      try {
        const res = await fetch('https://api.bilibili.com/x/web-interface/nav', {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Referer: 'https://www.bilibili.com/',
            Cookie: cookieHeader,
          },
          signal: AbortSignal.timeout(8000),
        });
        const data = (await res.json()) as {
          code?: number;
          data?: {isLogin?: boolean; uname?: string; mid?: number; vipStatus?: number};
        };
        if (data?.data?.isLogin) {
          ok = true;
          const uname = data.data.uname || target.label;
          if (!target.username || target.username === target.label) {
            target.username = uname;
          }
          if (target.label === 'B站 账号' && uname) {
            target.label = uname;
          }
          message = `B站已登录：${uname}${data.data.vipStatus ? '（大会员）' : ''}`;
        } else {
          ok = false;
          message = 'B站 Cookie 已失效或未登录（缺少有效 SESSDATA），请重新扫码或导入';
        }
      } catch (err) {
        ok = false;
        message = `校验失败：${err instanceof Error ? err.message : '网络异常'}`;
      }
    } else {
      // YouTube verification
      const hasSessionKey = /(?:^|;\s*)(?:SAPISID|__Secure-3PSID|__Secure-1PSID|SID)=/i.test(
        cookieHeader
      );
      if (!hasSessionKey) {
        ok = false;
        message = 'Cookie 缺少关键登录字段（SID / SAPISID），请确认已在 youtube.com 登录后导出';
      } else {
        try {
          const res = await fetch('https://www.youtube.com/feed/library', {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
              Cookie: cookieHeader,
            },
            redirect: 'manual',
            signal: AbortSignal.timeout(8000),
          });
          if (res.status === 200) {
            ok = true;
            message = 'YouTube 登录态有效，可用于防风控抓取';
          } else if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get('location') || '';
            if (/accounts\.google\.com|ServiceLogin/i.test(loc)) {
              ok = false;
              message = 'YouTube Cookie 已过期（跳转到登录页），请重新导入';
            } else {
              ok = true;
              message = 'YouTube Cookie 已就绪';
            }
          } else {
            ok = false;
            message = `YouTube 返回 HTTP ${res.status}，请检查 Cookie`;
          }
        } catch (err) {
          ok = false;
          message = `连接 YouTube 校验超时：${err instanceof Error ? err.message : '网络异常'}`;
        }
      }
    }
  }

  target.lastVerifiedOk = ok;
  target.lastVerifiedMessage = message;
  target.lastVerifiedAt = Date.now();
  target.updatedAt = Date.now();
  saveStore(store);

  return {
    ok,
    message,
    account: toPublicAccount(target),
    accounts: listPlatformAccounts().accounts,
  };
}

// Bilibili Official Web QR Login
const qrSessions = new Map<string, {url: string; createdAt: number}>();

export async function startBilibiliQrLogin(): Promise<{
  qrcodeKey: string;
  qrDataUrl: string;
  url: string;
}> {
  const res = await fetch('https://passport.bilibili.com/x/passport-login/web/qrcode/generate', {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Referer: 'https://www.bilibili.com/',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`无法获取 B站登录二维码 (HTTP ${res.status})`);
  }
  const json = (await res.json()) as {
    code?: number;
    message?: string;
    data?: {url?: string; qrcode_key?: string};
  };
  const qrUrl = json.data?.url;
  const qrcodeKey = json.data?.qrcode_key;
  if (json.code !== 0 || !qrUrl || !qrcodeKey) {
    throw new Error(json.message || 'B站二维码接口返回异常');
  }

  // Cleanup expired sessions (> 5 min)
  const now = Date.now();
  for (const [k, v] of qrSessions.entries()) {
    if (now - v.createdAt > 5 * 60_000) qrSessions.delete(k);
  }
  qrSessions.set(qrcodeKey, {url: qrUrl, createdAt: now});

  const qrDataUrl = await QRCode.toDataURL(qrUrl, {
    width: 240,
    margin: 2,
    color: {dark: '#111827', light: '#FFFFFF'},
  });

  return {qrcodeKey, qrDataUrl, url: qrUrl};
}

export async function pollBilibiliQrLogin(
  qrcodeKey: string,
  customLabel?: string
): Promise<{
  status: 'waiting' | 'scanned' | 'expired' | 'success';
  message: string;
  account?: PlatformAccountPublic;
  accounts?: PlatformAccountPublic[];
}> {
  if (!qrcodeKey || !/^[a-zA-Z0-9_-]{8,128}$/.test(qrcodeKey)) {
    throw new Error('无效的二维码 Key');
  }
  const pollUrl = `https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(
    qrcodeKey
  )}`;
  const res = await fetch(pollUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Referer: 'https://www.bilibili.com/',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`轮询 B站登录状态失败 (HTTP ${res.status})`);
  }

  const json = (await res.json()) as {
    code?: number;
    data?: {
      code?: number;
      message?: string;
      url?: string;
      refresh_token?: string;
    };
  };

  const innerCode = json.data?.code;
  if (innerCode === 86101) {
    return {status: 'waiting', message: '等待使用哔哩哔哩 App 扫码'};
  }
  if (innerCode === 86090) {
    return {status: 'scanned', message: '已扫码，请在手机上确认登录'};
  }
  if (innerCode === 86038) {
    qrSessions.delete(qrcodeKey);
    return {status: 'expired', message: '二维码已过期，请刷新重试'};
  }
  if (innerCode !== 0) {
    return {status: 'waiting', message: json.data?.message || '等待确认...'};
  }

  // Extract cookies from Set-Cookie headers AND callback URL query params
  const cookiePairs = new Map<string, string>();
  const rawSetCookies =
    typeof (res.headers as unknown as {getSetCookie?: () => string[]}).getSetCookie === 'function'
      ? (res.headers as unknown as {getSetCookie: () => string[]}).getSetCookie()
      : [];
  for (const sc of rawSetCookies) {
    const firstPart = sc.split(';')[0]?.trim() || '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      cookiePairs.set(firstPart.slice(0, eqIdx).trim(), firstPart.slice(eqIdx + 1).trim());
    }
  }
  if (json.data?.url) {
    try {
      const parsedCb = new URL(json.data.url);
      for (const [k, v] of parsedCb.searchParams.entries()) {
        if (['DedeUserID', 'DedeUserID__ckMd5', 'SESSDATA', 'bili_jct', 'sid'].includes(k) && v) {
          cookiePairs.set(k, v);
        }
      }
    } catch {
      // ignore invalid callback URL
    }
  }

  const cookieHeader = Array.from(cookiePairs.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  if (!cookiePairs.has('SESSDATA')) {
    throw new Error('扫码成功但未获取到 SESSDATA Cookie，请重试');
  }

  // Fetch Bilibili user profile to label the account nicely
  let uname = '';
  let uid = cookiePairs.get('DedeUserID') || '';
  try {
    const navRes = await fetch('https://api.bilibili.com/x/web-interface/nav', {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Referer: 'https://www.bilibili.com/',
        Cookie: cookieHeader,
      },
      signal: AbortSignal.timeout(6000),
    });
    const navJson = (await navRes.json()) as {data?: {uname?: string; mid?: number}};
    uname = navJson.data?.uname || '';
    if (navJson.data?.mid) uid = String(navJson.data.mid);
  } catch {
    // fallback to UID label
  }

  const label = (customLabel || '').trim() || uname || (uid ? `B站用户 ${uid}` : 'B站账号');
  const username = uname ? `${uname}${uid ? ` (${uid})` : ''}` : uid || label;

  // Reuse existing account with same username if present, else create new
  const existing = loadStore().accounts.find(
    (a) => a.platform === 'bilibili' && (a.username === username || (uid && a.username.includes(uid)))
  );

  const saved = await upsertPlatformAccount({
    id: existing?.id,
    platform: 'bilibili',
    label,
    username,
    cookiesInput: cookieHeader,
    authMethod: 'qrcode',
    setActive: true,
  });

  qrSessions.delete(qrcodeKey);
  return {
    status: 'success',
    message: `B站账号「${saved.account.label}」登录成功并已设为当前使用`,
    account: saved.account,
    accounts: saved.accounts,
  };
}
