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
        className="min-h-[40px] inline-flex items-center justify-center gap-2 rounded-full bg-white text-black px-4 py-2 text-xs sm:text-sm font-bold hover:scale-[1.03] transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{compact ? '安装应用' : '安装桌面应用'}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="min-h-[40px] inline-flex items-center justify-center gap-2 rounded-full bg-[#1F1F1F] hover:bg-[#2A2A2A] px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Smartphone className="w-4 h-4 shrink-0" />
        <span>{compact ? '安装 App' : '安装手机应用'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-[#282828] p-6 text-left shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-white">安装「律动黑胶」到手机桌面</h3>
            <p className="mt-2 text-sm text-[#B3B3B3] leading-relaxed">
              {isIOS
                ? '在 Safari 浏览器中点击底部的「分享」按钮，向下滑动并选择「添加到主屏幕」，即可作为全屏独立音乐应用运行并支持离线播放。'
                : '在安卓 Chrome 或 Edge 浏览器中打开本页面，点击右上角菜单「⋮」并选择「安装应用」或「添加到主屏幕」，即可享受全屏独立桌面图标与锁屏控制。'}
            </p>
            <div className="mt-4 rounded-lg bg-[#181818] p-3.5 text-xs text-[#B3B3B3]">
              <p>云服务器部署提示：请确保通过 HTTPS 或 localhost 访问，浏览器将自动激活 Service Worker 离线缓存。</p>
            </div>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-full bg-[#1ED760] text-black text-sm font-bold hover:bg-[#1FDF64] transition-colors cursor-pointer"
            >
              知道了
            </button>
          </div>
        </div>
      )}
    </>
  );
};
