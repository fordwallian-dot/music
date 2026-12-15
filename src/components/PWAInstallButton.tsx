import React, {useState} from 'react';
import {Download, Smartphone, X} from 'lucide-react';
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
        className="vp-btn vp-btn-primary vp-btn-sm"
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
        className="vp-btn vp-btn-soft vp-btn-sm"
      >
        <Smartphone className="w-4 h-4 shrink-0" />
        <span>{compact ? '安装 App' : '安装手机应用'}</span>
      </button>

      {showGuide && (
        <div className="vp-modal-backdrop" onClick={() => setShowGuide(false)}>
          <div
            className="vp-modal-panel max-w-md p-6 vp-sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-semibold vp-t1">安装「律动黑胶」到手机桌面</h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="关闭安装说明"
                className="vp-icon-btn w-9 h-9 -mr-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-2 text-sm vp-t2 leading-relaxed">
              {isIOS
                ? '在 Safari 浏览器中点击底部的「分享」按钮，向下滑动并选择「添加到主屏幕」，即可作为全屏独立音乐应用运行并支持离线播放。'
                : '在安卓 Chrome 或 Edge 浏览器中打开本页面，点击右上角菜单「⋮」并选择「安装应用」或「添加到主屏幕」，即可享受全屏独立桌面图标与锁屏控制。'}
            </p>
            <div className="mt-4 rounded-2xl p-3.5 text-xs vp-t2" style={{background: 'var(--vp-surface-2)'}}>
              云服务器部署提示：请确保通过 HTTPS 或 localhost 访问，浏览器将自动激活 Service Worker 离线缓存。
            </div>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="vp-btn vp-btn-primary w-full mt-5"
            >
              知道了
            </button>
          </div>
        </div>
      )}
    </>
  );
};
