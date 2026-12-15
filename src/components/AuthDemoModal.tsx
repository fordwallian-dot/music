import React, {useEffect, useState} from 'react';
import {Eye, EyeOff, Info, Lock, Music2, User, X} from 'lucide-react';

export type AuthDemoMode = 'login' | 'register';

interface AuthDemoModalProps {
  open: boolean;
  mode: AuthDemoMode;
  onSwitchMode: (mode: AuthDemoMode) => void;
  onClose: () => void;
}

export const AuthDemoModal: React.FC<AuthDemoModalProps> = ({open, mode, onSwitchMode, onClose}) => {
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmitted(false);
  }, [open, mode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isLogin = mode === 'login';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitted(false);
    const acc = account.trim();
    if (!acc) {
      setError('请输入账号');
      return;
    }
    if (isLogin && acc.includes('@') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(acc)) {
      setError('邮箱格式不正确');
      return;
    }
    if (!isLogin && acc.length < 3) {
      setError('账号至少 3 个字符');
      return;
    }
    if (password.length < 6) {
      setError('密码至少 6 位');
      return;
    }
    if (!isLogin && !agree) {
      setError('请先阅读并同意用户协议与隐私政策');
      return;
    }
    setSubmitted(true);
  };

  return (
    <div className="vp-modal-backdrop" onClick={onClose}>
      <div
        className="vp-modal-panel max-w-md max-h-[90vh] overflow-y-auto vp-sheet-enter"
        onClick={(e) => e.stopPropagation()}
        style={{paddingBottom: 'env(safe-area-inset-bottom, 0px)'}}
      >
        {/* 顶部渐变头 */}
        <div
          className="relative px-6 pt-6 pb-5 text-center"
          style={{
            background:
              'radial-gradient(120% 100% at 50% 0%, color-mix(in srgb, var(--vp-primary) 26%, transparent) 0%, transparent 70%), var(--vp-surface-2)',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="absolute right-3 top-3 vp-icon-btn"
          >
            <X className="w-5 h-5" />
          </button>
          <div
            className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center text-white shadow-lg"
            style={{background: 'var(--vp-btn-grad)'}}
          >
            <Music2 className="w-7 h-7" />
          </div>
          <h3 className="mt-3 text-xl font-semibold vp-t1">VinyPulse</h3>
          <p className="text-xs vp-t2 mt-1">
            {isLogin ? '登录你的个人音乐中心' : '开启你的音乐之旅'}
          </p>
        </div>

        <div className="px-5 sm:px-6 py-5 space-y-4">
          {/* 演示提示 */}
          <div
            className="flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-[11px] leading-relaxed vp-t2"
            style={{background: 'var(--vp-soft)', color: 'var(--vp-text-2)'}}
          >
            <Info className="w-4 h-4 vp-pt shrink-0 mt-[1px]" />
            <span>
              当前为 UI 演示页：项目尚未接入账号鉴权接口，提交只会做前端校验，不会发送任何认证请求，也不会影响播放与曲库功能。
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            <div>
              <label className="block text-xs font-semibold vp-t2 mb-1.5">
                {isLogin ? '账号 / 邮箱' : '账号 / 邮箱 / 手机号'}
              </label>
              <div className="relative">
                <User className="w-4 h-4 vp-t3 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  placeholder={isLogin ? '请输入手机号 / 邮箱' : '设置你的登录账号'}
                  autoComplete="username"
                  className="vp-input"
                  style={{paddingLeft: '44px'}}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold vp-t2 mb-1.5">密码</label>
              <div className="relative">
                <Lock className="w-4 h-4 vp-t3 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isLogin ? '请输入密码' : '至少 6 位密码'}
                  autoComplete={isLogin ? 'current-password' : 'new-password'}
                  className="vp-input"
                  style={{paddingLeft: '44px', paddingRight: '44px'}}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-full vp-t3 hover:text-[var(--vp-primary)] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isLogin ? (
              <div className="flex items-center justify-between gap-3 text-xs">
                <label className="inline-flex items-center gap-2 vp-t2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="w-4 h-4 rounded accent-[var(--vp-primary)]"
                  />
                  记住账号
                </label>
                <button
                  type="button"
                  onClick={() => setError('演示模式：找回密码流程待后端接入后开放')}
                  className="font-medium vp-pt cursor-pointer"
                >
                  忘记密码？
                </button>
              </div>
            ) : (
              <label className="flex items-start gap-2 text-[11px] leading-relaxed vp-t2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={agree}
                  onChange={(e) => setAgree(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-[var(--vp-primary)] shrink-0"
                />
                <span>
                  我已阅读并同意 <span className="vp-pt font-medium">《用户协议》</span> 与{' '}
                  <span className="vp-pt font-medium">《隐私政策》</span>
                </span>
              </label>
            )}

            {error && (
              <p
                className="rounded-xl px-3.5 py-2.5 text-xs"
                style={{
                  background: 'color-mix(in srgb, var(--vp-danger) 10%, transparent)',
                  color: 'var(--vp-danger)',
                }}
              >
                {error}
              </p>
            )}

            {submitted && (
              <p
                className="rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
                style={{background: 'var(--vp-soft)', color: 'var(--vp-primary)'}}
              >
                前端校验通过。这是演示页，账号系统接入后端前不会真正{isLogin ? '登录' : '注册'}。
              </p>
            )}

            <button type="submit" className="vp-btn vp-btn-primary w-full min-h-[50px] text-[15px]">
              {isLogin ? '登录' : '注册'}
            </button>
          </form>

          <p className="text-center text-xs vp-t2">
            {isLogin ? '还没有账号？' : '已有账号？'}
            <button
              type="button"
              onClick={() => onSwitchMode(isLogin ? 'register' : 'login')}
              className="ml-1 font-semibold vp-pt cursor-pointer"
            >
              {isLogin ? '立即注册' : '立即登录'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
};
