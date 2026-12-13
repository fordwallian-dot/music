import React, {useState} from 'react';
import {Download, Smartphone} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium text-[#0A0A0E] transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
        style={{backgroundColor: 'var(--accent-dynamic)'}}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{compact ? '安装应用' : '安装到桌面 (PWA)'}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-[#D6D6DF] hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Smartphone className="w-4 h-4 shrink-0" />
        <span>{compact ? '手机安装' : '安卓 / iOS 安装'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#14141A] p-6 text-left shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold text-white">将律动黑胶安装到手机桌面</h3>
            <p className="mt-2 text-sm text-[#A2A2B2] leading-relaxed">
              {isIOS
                ? '在 Safari 浏览器中点击底部的「分享」按钮，向下滑动并选择「添加到主屏幕」，即可作为全屏独立音乐应用运行并支持离线播放。'
                : '在安卓 Chrome 或 Edge 浏览器中打开本页面，点击右上角菜单「⋮」并选择「安装应用」或「添加到主屏幕」，即可享受全屏独立桌面图标与锁屏控制。'}
            </p>
            <div className="mt-4 rounded-xl bg-[#0A0A0E] border border-white/8 p-3.5 text-xs text-[#8E8E9E] space-y-1.5">
              <p>云服务器部署提示：请确保通过 HTTPS 或 localhost 访问，浏览器将自动激活 Service Worker 离线缓存。</p>
            </div>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-white text-[#0A0A0E] text-sm font-semibold hover:bg-white/90 transition-colors cursor-pointer"
            >
              知道了
            </button>
          </div>
        </div>
      )}
    </>
  );
};
