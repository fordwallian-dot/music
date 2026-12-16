import {getApp, getApps, initializeApp} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const YOUTUBE_SCOPES = ['https://www.googleapis.com/auth/youtube.readonly'];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// In-memory cache ONLY for OAuth access token (never persist access tokens in localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let activeSignInPromise: Promise<GoogleYouTubeSignInResult> | null = null;

export type GoogleYouTubeSignInResult =
  | {status: 'success'; user: User; accessToken: string}
  | {status: 'cancelled'}
  | {status: 'error'; message: string; code?: string};

export function getCachedYouTubeAccessToken(): string | null {
  return cachedAccessToken;
}

export function getCurrentGoogleUser(): User | null {
  return auth.currentUser;
}

export function clearCachedYouTubeAccessToken(): void {
  cachedAccessToken = null;
}

export function subscribeGoogleYouTubeAuth(
  onUpdate: (state: {user: User | null; accessToken: string | null}) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
      onUpdate({user: null, accessToken: null});
      return;
    }
    if (!isSigningIn) {
      onUpdate({user, accessToken: cachedAccessToken});
    }
  });
}

function mapFirebaseAuthError(err: unknown): GoogleYouTubeSignInResult {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as {code?: unknown}).code || '')
      : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {status: 'cancelled'};
  }
  if (code === 'auth/popup-blocked') {
    return {
      status: 'error',
      code,
      message: 'Google 登录弹窗被浏览器拦截，请在浏览器地址栏允许弹出窗口后重试',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return {
      status: 'error',
      code,
      message: `当前访问域名（${host || '未知域名'}）尚未加入 Firebase Auth 授权域名列表，请在 Firebase 控制台 Authentication → Settings → Authorized domains 添加后重试`,
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      status: 'error',
      code,
      message: 'Firebase Authentication 尚未启用 Google 登录方式，请先启用后重试',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      status: 'error',
      code,
      message: '网络连接 Google 登录服务失败，请检查网络或代理后重试',
    };
  }

  return {
    status: 'error',
    code: code || undefined,
    message: err instanceof Error ? err.message : 'Google 登录未完成，请重试',
  };
}

export async function signInWithGoogleForYouTube(
  forceSelectAccount = true
): Promise<GoogleYouTubeSignInResult> {
  if (activeSignInPromise) {
    return activeSignInPromise;
  }

  const provider = new GoogleAuthProvider();
  for (const scope of YOUTUBE_SCOPES) {
    provider.addScope(scope);
  }
  if (forceSelectAccount) {
    provider.setCustomParameters({prompt: 'select_account'});
  }

  activeSignInPromise = (async (): Promise<GoogleYouTubeSignInResult> => {
    try {
      isSigningIn = true;
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        return {
          status: 'error',
          message: '未能获取到 Google 授权令牌，请重新登录并勾选 YouTube 只读权限',
        };
      }
      cachedAccessToken = credential.accessToken;
      return {status: 'success', user: result.user, accessToken: credential.accessToken};
    } catch (err) {
      return mapFirebaseAuthError(err);
    } finally {
      isSigningIn = false;
      activeSignInPromise = null;
    }
  })();

  return activeSignInPromise;
}

export async function signOutGoogleYouTube(): Promise<void> {
  cachedAccessToken = null;
  try {
    await signOut(auth);
  } catch {
    // ignore signOut failure
  }
}
