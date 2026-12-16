import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  CheckCircle2,
  Edit3,
  KeyRound,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
  AlertCircle,
} from 'lucide-react';
import type {PlatformAccountPublic, PlatformAccountType} from '../types/music';

interface PlatformAccountsModalProps {
  open: boolean;
  initialPlatform?: PlatformAccountType;
  onClose: () => void;
  onAccountsChanged?: (accounts: PlatformAccountPublic[]) => void;
  onToast?: (msg: string) => void;
}

export const PlatformAccountsModal: React.FC<PlatformAccountsModalProps> = ({
  open,
  initialPlatform = 'bilibili',
  onClose,
  onAccountsChanged,
  onToast,
}) => {
  const [platform, setPlatform] = useState<PlatformAccountType>(initialPlatform);
  const [accounts, setAccounts] = useState<PlatformAccountPublic[]>([]);
  const [loading, setLoading] = useState(false);

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [cookiesInput, setCookiesInput] = useState('');
  const [setActiveOnSave, setSetActiveOnSave] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Action busy states
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);

  // Bilibili QR login state
  const [qrLoading, setQrLoading] = useState(false);
  const [qrKey, setQrKey] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrStatusText, setQrStatusText] = useState<string>('');
  const [qrState, setQrState] = useState<'idle' | 'waiting' | 'scanned' | 'expired' | 'success'>('idle');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setPlatform(initialPlatform);
    }
  }, [open, initialPlatform]);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/platform-accounts');
      if (!res.ok) return;
      const data = (await res.json()) as {accounts?: PlatformAccountPublic[]};
      const list = Array.isArray(data.accounts) ? data.accounts : [];
      setAccounts(list);
      onAccountsChanged?.(list);
    } finally {
      setLoading(false);
    }
  }, [onAccountsChanged]);

  useEffect(() => {
    if (!open) {
      setQrKey(null);
      setQrDataUrl(null);
      setQrState('idle');
      setQrStatusText('');
      return;
    }
    void loadAccounts();
  }, [open, loadAccounts]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Poll Bilibili QR status
  useEffect(() => {
    if (!open || !qrKey || (qrState !== 'waiting' && qrState !== 'scanned')) return;
    const timer = window.setInterval(async () => {
      try {
        const qs = new URLSearchParams({key: qrKey});
        if (label.trim()) qs.set('label', label.trim());
        const res = await fetch(`/api/platform-accounts/bilibili/qr/poll?${qs.toString()}`);
        const data = (await res.json()) as {
          status?: 'waiting' | 'scanned' | 'expired' | 'success';
          message?: string;
          accounts?: PlatformAccountPublic[];
        };
        if (!res.ok) {
          setQrStatusText(data.message || '扫码轮询失败');
          return;
        }
        if (data.status === 'waiting') {
          setQrState('waiting');
          setQrStatusText(data.message || '请使用哔哩哔哩 App 扫码');
        } else if (data.status === 'scanned') {
          setQrState('scanned');
          setQrStatusText(data.message || '已扫码，请在手机上确认登录');
        } else if (data.status === 'expired') {
          setQrState('expired');
          setQrStatusText(data.message || '二维码已过期，请点击重新获取');
        } else if (data.status === 'success') {
          setQrState('success');
          setQrStatusText(data.message || 'B站扫码登录成功！');
          setQrKey(null);
          if (Array.isArray(data.accounts)) {
            setAccounts(data.accounts);
            onAccountsChanged?.(data.accounts);
          } else {
            await loadAccounts();
          }
          onToast?.(data.message || 'B站账号已登录并启用');
        }
      } catch {
        // ignore transient network glitches during polling
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [open, qrKey, qrState, label, loadAccounts, onAccountsChanged, onToast]);

  const filteredAccounts = useMemo(
    () => accounts.filter((a) => a.platform === platform),
    [accounts, platform]
  );

  const resetForm = () => {
    setEditingId(null);
    setLabel('');
    setUsername('');
    setPassword('');
    setCookiesInput('');
    setSetActiveOnSave(true);
    setFormError(null);
  };

  const handleSwitchPlatform = (next: PlatformAccountType) => {
    setPlatform(next);
    resetForm();
  };

  const handleStartQr = async () => {
    if (qrLoading) return;
    setQrLoading(true);
    setFormError(null);
    try {
      const res = await fetch('/api/platform-accounts/bilibili/qr/start', {method: 'POST'});
      const data = (await res.json()) as {
        qrcodeKey?: string;
        qrDataUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.qrcodeKey || !data.qrDataUrl) {
        setFormError(data.error || '生成 B站二维码失败');
        return;
      }
      setQrKey(data.qrcodeKey);
      setQrDataUrl(data.qrDataUrl);
      setQrState('waiting');
      setQrStatusText('请打开哔哩哔哩 App 扫一扫二维码登录');
    } catch {
      setFormError('请求 B站二维码失败，请检查网络连接');
    } finally {
      setQrLoading(false);
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!editingId && !username.trim() && !cookiesInput.trim()) {
      setFormError('请填写账号名称/邮箱，或粘贴该平台的 Cookie');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/platform-accounts', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          id: editingId || undefined,
          platform,
          label: label.trim() || undefined,
          username: username.trim() || undefined,
          password: password || undefined,
          cookiesInput: cookiesInput.trim() || undefined,
          setActive: setActiveOnSave,
        }),
      });
      const data = (await res.json()) as {
        account?: PlatformAccountPublic;
        accounts?: PlatformAccountPublic[];
        error?: string;
      };
      if (!res.ok || !data.account) {
        setFormError(data.error || '保存账号失败');
        return;
      }
      const nextList = Array.isArray(data.accounts) ? data.accounts : accounts;
      setAccounts(nextList);
      onAccountsChanged?.(nextList);
      onToast?.(
        editingId
          ? `已更新「${data.account.label}」`
          : `已保存「${data.account.label}」${data.account.isActive ? '并切换为当前使用' : ''}`
      );
      resetForm();
    } catch {
      setFormError('保存账号请求失败');
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async (acc: PlatformAccountPublic) => {
    if (busyAccountId) return;
    setBusyAccountId(acc.id);
    try {
      const res = await fetch(`/api/platform-accounts/${encodeURIComponent(acc.id)}/activate`, {
        method: 'POST',
      });
      const data = (await res.json()) as {accounts?: PlatformAccountPublic[]; error?: string};
      if (!res.ok) {
        onToast?.(data.error || '切换账号失败');
        return;
      }
      if (Array.isArray(data.accounts)) {
        setAccounts(data.accounts);
        onAccountsChanged?.(data.accounts);
      }
      onToast?.(`已切换 ${acc.platform === 'bilibili' ? 'B站' : 'YouTube'} 账号：${acc.label}`);
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleVerify = async (acc: PlatformAccountPublic) => {
    if (busyAccountId) return;
    setBusyAccountId(acc.id);
    try {
      const res = await fetch(`/api/platform-accounts/${encodeURIComponent(acc.id)}/verify`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        accounts?: PlatformAccountPublic[];
        error?: string;
      };
      if (Array.isArray(data.accounts)) {
        setAccounts(data.accounts);
        onAccountsChanged?.(data.accounts);
      }
      onToast?.(data.message || data.error || '校验完成');
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleDelete = async (acc: PlatformAccountPublic) => {
    if (busyAccountId) return;
    setBusyAccountId(acc.id);
    try {
      const res = await fetch(`/api/platform-accounts/${encodeURIComponent(acc.id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as {accounts?: PlatformAccountPublic[]; error?: string};
      if (!res.ok) {
        onToast?.(data.error || '删除账号失败');
        return;
      }
      if (Array.isArray(data.accounts)) {
        setAccounts(data.accounts);
        onAccountsChanged?.(data.accounts);
      }
      if (editingId === acc.id) resetForm();
      onToast?.(`已删除账号：${acc.label}`);
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setCookiesInput(text);
    onToast?.(`已读取文件「${file.name}」，请点击保存完成配置`);
  };

  if (!open) return null;

  const activeBili = accounts.find((a) => a.platform === 'bilibili' && a.isActive);
  const activeYt = accounts.find((a) => a.platform === 'youtube' && a.isActive);

  return (
    <div
      className="vp-modal-backdrop"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))',
      }}
      onClick={onClose}
    >
      <div
        className="vp-modal-panel max-w-2xl max-h-[90vh] flex flex-col vp-sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 sm:px-6 py-4"
          style={{borderBottom: '1px solid var(--vp-border)'}}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shrink-0"
              style={{background: 'var(--vp-btn-grad)'}}
            >
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-semibold vp-t1 truncate">
                平台抓歌账号与 Cookie 管理
              </h3>
              <p className="text-xs vp-t2 truncate mt-0.5">
                网页直接绑定并切换 B站 / YouTube 账号，无需再到服务器手动放 cookies.txt
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭账号配置"
            className="vp-icon-btn -mr-1 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Platform Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="inline-flex items-center gap-1 p-1 rounded-2xl"
              style={{background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)'}}
            >
              <button
                type="button"
                onClick={() => handleSwitchPlatform('bilibili')}
                className={`min-h-[38px] inline-flex items-center gap-2 px-4 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  platform === 'bilibili' ? 'text-white shadow-sm' : 'vp-t2 hover:vp-t1'
                }`}
                style={platform === 'bilibili' ? {background: 'var(--vp-btn-grad)'} : undefined}
              >
                <span>哔哩哔哩 (B站)</span>
                {activeBili?.cookieCount ? (
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => handleSwitchPlatform('youtube')}
                className={`min-h-[38px] inline-flex items-center gap-2 px-4 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  platform === 'youtube' ? 'text-white shadow-sm' : 'vp-t2 hover:vp-t1'
                }`}
                style={platform === 'youtube' ? {background: 'var(--vp-btn-grad)'} : undefined}
              >
                <span>YouTube</span>
                {activeYt?.cookieCount ? (
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                ) : null}
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadAccounts()}
              disabled={loading}
              className="vp-btn vp-btn-ghost vp-btn-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新状态</span>
            </button>
          </div>

          {/* Saved Accounts List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold vp-t2">
                已保存的{platform === 'bilibili' ? ' B站 ' : ' YouTube '}账号（{filteredAccounts.length}）
              </h4>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-semibold vp-pt hover:underline cursor-pointer"
                >
                  + 新增其他账号
                </button>
              )}
            </div>

            {filteredAccounts.length === 0 ? (
              <div
                className="rounded-2xl p-4 text-xs vp-t2"
                style={{background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)'}}
              >
                暂未添加{platform === 'bilibili' ? ' B站 ' : ' YouTube '}账号；
                {platform === 'bilibili'
                  ? '推荐使用下方「B站 App 扫码登录」一键获取 Cookie，或粘贴账号 Cookie。'
                  : '请在下方添加账号并导入 YouTube 浏览器 Cookie，即可自动突破风控抓取音乐。'}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredAccounts.map((acc) => {
                  const busy = busyAccountId === acc.id;
                  return (
                    <div
                      key={acc.id}
                      className="rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      style={{
                        background: acc.isActive
                          ? 'color-mix(in srgb, var(--vp-primary) 8%, var(--vp-surface-2))'
                          : 'var(--vp-surface-2)',
                        border: acc.isActive
                          ? '1px solid color-mix(in srgb, var(--vp-primary) 42%, var(--vp-border))'
                          : '1px solid var(--vp-border)',
                      }}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold vp-t1 truncate">{acc.label}</span>
                          {acc.isActive && (
                            <span
                              className="vp-badge-sq text-white"
                              style={{background: 'var(--vp-primary)'}}
                            >
                              当前使用
                            </span>
                          )}
                          <span className="vp-badge-sq">
                            {acc.authMethod === 'qrcode'
                              ? '扫码登录'
                              : acc.cookieCount > 0
                                ? `Cookie (${acc.cookieCount})`
                                : '仅账号密码'}
                          </span>
                          {acc.hasPassword && <span className="vp-badge-sq">已加密存密</span>}
                        </div>
                        <p className="text-[11px] vp-t2 truncate">
                          账号：{acc.username || '-'}
                          {acc.lastVerifiedMessage ? ` · ${acc.lastVerifiedMessage}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!acc.isActive && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleActivate(acc)}
                            className="vp-btn vp-btn-primary vp-btn-sm"
                            style={{minHeight: '30px'}}
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>切换使用</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleVerify(acc)}
                          className="vp-chip min-h-[30px] px-2.5"
                        >
                          {busy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <ShieldCheck className="w-3 h-3 vp-pt" />
                          )}
                          <span>验证</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(acc.id);
                            setLabel(acc.label);
                            setUsername(acc.username);
                            setPassword('');
                            setCookiesInput('');
                            setSetActiveOnSave(acc.isActive);
                            setFormError(null);
                          }}
                          className="vp-chip min-h-[30px] px-2.5"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>更新</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDelete(acc)}
                          aria-label={`删除 ${acc.label}`}
                          className="vp-icon-btn w-8 h-8 hover:text-[var(--vp-danger)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bilibili Quick QR Login Card */}
          {platform === 'bilibili' && (
            <div
              className="rounded-2xl p-4 space-y-3"
              style={{
                background: 'var(--vp-surface-2)',
                border: '1px solid var(--vp-border)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold vp-t1 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 vp-pt" />
                    <span>B站 App 一键扫码登录（自动提取 Cookie）</span>
                  </p>
                  <p className="text-[11px] vp-t2 mt-0.5">
                    扫码后服务端会自动获取并写入 SESSDATA Cookie，无需手动复制或修改服务器配置
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleStartQr()}
                  disabled={qrLoading}
                  className="vp-btn vp-btn-soft vp-btn-sm shrink-0"
                >
                  {qrLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <QrCode className="w-3.5 h-3.5 vp-pt" />
                  )}
                  <span>{qrDataUrl ? '刷新二维码' : '生成登录二维码'}</span>
                </button>
              </div>

              {qrDataUrl && (
                <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
                  <div className="p-2 rounded-2xl bg-white shadow-sm shrink-0">
                    <img src={qrDataUrl} alt="B站登录二维码" className="w-36 h-36 block" />
                  </div>
                  <div className="space-y-1.5 text-xs vp-t2 text-center sm:text-left">
                    <p className="font-semibold vp-t1 flex items-center justify-center sm:justify-start gap-1.5">
                      {qrState === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      ) : qrState === 'expired' ? (
                        <AlertCircle className="w-4 h-4 text-rose-500" />
                      ) : (
                        <Loader2 className="w-4 h-4 animate-spin vp-pt" />
                      )}
                      <span>{qrStatusText}</span>
                    </p>
                    <p>可先在下方「账号备注」填写区分名称，支持扫码绑定多个 B站账号随时切换。</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Add / Update Credentials & Cookies Form */}
          <form
            onSubmit={(e) => void handleSaveAccount(e)}
            className="rounded-2xl p-4 space-y-3.5"
            style={{background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)'}}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold vp-t1">
                {editingId
                  ? `更新${platform === 'bilibili' ? 'B站' : 'YouTube'}账号信息`
                  : `添加${platform === 'bilibili' ? 'B站' : 'YouTube'}账号与 Cookie`}
              </h4>
              {platform === 'youtube' && (
                <span className="text-[11px] vp-t2">
                  YouTube 风控拦截纯密码自动化登录，请同时粘贴浏览器导出的 Cookie
                </span>
              )}
            </div>

            {formError && (
              <div
                className="rounded-xl px-3 py-2 text-xs"
                style={{
                  background: 'color-mix(in srgb, var(--vp-danger) 12%, transparent)',
                  color: 'var(--vp-danger)',
                }}
              >
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold vp-t2 mb-1">
                  账号备注（便于切换识别）
                </label>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={platform === 'bilibili' ? '如：B站主号 / 大会员号' : '如：YouTube 主号'}
                  className="vp-input text-xs"
                  style={{minHeight: '40px'}}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold vp-t2 mb-1">
                  {platform === 'bilibili' ? 'B站账号 / 手机号 / UID' : 'Google 账号 / 邮箱'}
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={
                    platform === 'bilibili' ? '输入手机号、用户名或 UID' : '输入 Google 邮箱或账号名'
                  }
                  className="vp-input text-xs"
                  style={{minHeight: '40px'}}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold vp-t2 mb-1">
                账号密码（可选 · 服务端 AES 加密保存，绝不回传明文）
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editingId ? '留空则保留原保存密码' : '输入账号密码（用于多账号托管记录）'}
                autoComplete="new-password"
                className="vp-input text-xs"
                style={{minHeight: '40px'}}
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[11px] font-semibold vp-t2">
                  {platform === 'bilibili'
                    ? 'B站 Cookie（扫码登录可留空，或粘贴 SESSDATA / cookies.txt / JSON）'
                    : 'YouTube Cookie（支持 Netscape cookies.txt / Cookie 请求头 / Cookie-Editor JSON）'}
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.json"
                  className="hidden"
                  onChange={(e) => {
                    void handleImportFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-[11px] font-semibold vp-pt inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Upload className="w-3 h-3" />
                  <span>上传 cookies.txt</span>
                </button>
              </div>
              <textarea
                rows={4}
                value={cookiesInput}
                onChange={(e) => setCookiesInput(e.target.value)}
                placeholder={
                  platform === 'bilibili'
                    ? '可直接粘贴浏览器 Cookie 字符串（如 SESSDATA=xxx; bili_jct=xxx）或 Netscape cookies.txt 内容'
                    : '在浏览器登录 youtube.com 后，使用 Cookie-Editor / Get cookies.txt LOCALLY 导出并粘贴到这里，服务端会自动转换并生效'
                }
                className="w-full rounded-2xl p-3 text-xs font-mono outline-none focus:border-[var(--vp-primary)]"
                style={{
                  background: 'var(--vp-surface)',
                  border: '1px solid var(--vp-border)',
                  color: 'var(--vp-text)',
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs vp-t2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={setActiveOnSave}
                  onChange={(e) => setSetActiveOnSave(e.target.checked)}
                  className="rounded accent-[var(--vp-primary)]"
                />
                <span>保存后立即切换为当前抓歌账号</span>
              </label>

              <div className="flex items-center gap-2 ml-auto">
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="vp-btn vp-btn-ghost vp-btn-sm"
                  >
                    取消编辑
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="vp-btn vp-btn-primary vp-btn-sm rounded-full px-5"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>{editingId ? '保存更新' : '保存并生效'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
