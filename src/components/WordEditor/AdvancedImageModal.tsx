import React, { useState, useEffect } from 'react';
import { X, Lock, Unlock, Sliders, Sun, Contrast, Eye, Square, Layers, WrapText, Box, ShieldCheck, Sparkles } from 'lucide-react';

interface AdvancedImageModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeImageNode: HTMLImageElement | null;
  onUpdate: () => void;
}

export const AdvancedImageModal: React.FC<AdvancedImageModalProps> = ({
  isOpen,
  onClose,
  activeImageNode,
  onUpdate,
}) => {
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(100);
  const [opacity, setOpacity] = useState<number>(100);
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [wrapMode, setWrapMode] = useState<string>('inline');
  const [shadowType, setShadowType] = useState<string>('none');
  const [shadowSize, setShadowSize] = useState<number>(10);
  const [shadowBlur, setShadowBlur] = useState<number>(15);
  const [borderStyle, setBorderStyle] = useState<string>('none');

  useEffect(() => {
    if (!activeImageNode) return;
    const filter = activeImageNode.style.filter || '';
    const brightMatch = filter.match(/brightness\((\d+)%\)/);
    const contrastMatch = filter.match(/contrast\((\d+)%\)/);
    if (brightMatch) setBrightness(parseInt(brightMatch[1], 10));
    if (contrastMatch) setContrast(parseInt(contrastMatch[1], 10));

    const op = activeImageNode.style.opacity;
    if (op) setOpacity(Math.round(parseFloat(op) * 100));

    setIsLocked(activeImageNode.dataset.locked === 'true');
    setWrapMode(activeImageNode.dataset.wrap || 'inline');
  }, [activeImageNode, isOpen]);

  if (!isOpen || !activeImageNode) return null;

  const applyChanges = (
    newBright = brightness,
    newCont = contrast,
    newOp = opacity,
    newShadow = shadowType,
    newSize = shadowSize,
    newBlur = shadowBlur,
    newBorder = borderStyle
  ) => {
    activeImageNode.style.filter = `brightness(${newBright}%) contrast(${newCont}%)`;
    activeImageNode.style.opacity = `${newOp / 100}`;

    let shadowCss = 'none';
    if (newShadow === 'outer') {
      shadowCss = `0 10px 25px -5px rgba(0, 0, 0, 0.3), 0 8px 10px -6px rgba(0, 0, 0, 0.3)`;
    } else if (newShadow === 'inner') {
      shadowCss = `inset 0 2px 4px 0 rgba(0, 0, 0, 0.25)`;
    } else if (newShadow === 'bottom') {
      shadowCss = `0 ${newSize}px ${newBlur}px rgba(0, 0, 0, 0.35)`;
    } else if (newShadow === 'frame') {
      shadowCss = `0 4px 12px rgba(0,0,0,0.2), 0 0 0 4px rgba(255,255,255,0.8)`;
    }
    activeImageNode.style.boxShadow = shadowCss;

    if (newBorder === 'solid') {
      activeImageNode.style.border = '3px solid #1e293b';
      activeImageNode.style.borderRadius = '4px';
    } else if (newBorder === 'gold') {
      activeImageNode.style.border = '4px solid #d97706';
      activeImageNode.style.borderRadius = '6px';
    } else if (newBorder === 'rounded') {
      activeImageNode.style.borderRadius = '16px';
      activeImageNode.style.border = '1px solid #cbd5e1';
    } else {
      activeImageNode.style.border = 'none';
      activeImageNode.style.borderRadius = '0';
    }

    onUpdate();
  };

  const handleToggleLock = () => {
    const nextLocked = !isLocked;
    setIsLocked(nextLocked);
    activeImageNode.dataset.locked = nextLocked ? 'true' : 'false';
    if (nextLocked) {
      activeImageNode.style.pointerEvents = 'none';
      activeImageNode.title = 'صورة مقفلة للأمان';
    } else {
      activeImageNode.style.pointerEvents = 'auto';
      activeImageNode.title = '';
    }
    onUpdate();
  };

  const handleSetWrap = (mode: string) => {
    setWrapMode(mode);
    activeImageNode.dataset.wrap = mode;
    if (mode === 'float-right') {
      activeImageNode.style.float = 'right';
      activeImageNode.style.margin = '0 0 12px 16px';
    } else if (mode === 'float-left') {
      activeImageNode.style.float = 'left';
      activeImageNode.style.margin = '0 16px 12px 0';
    } else if (mode === 'behind') {
      activeImageNode.style.position = 'absolute';
      activeImageNode.style.zIndex = '1';
      activeImageNode.style.opacity = '0.5';
    } else if (mode === 'in-front') {
      activeImageNode.style.position = 'absolute';
      activeImageNode.style.zIndex = '20';
    } else {
      activeImageNode.style.float = 'none';
      activeImageNode.style.position = 'static';
      activeImageNode.style.margin = '10px auto';
    }
    onUpdate();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200" dir="rtl">
      <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-zinc-800 w-full max-w-lg overflow-hidden flex flex-col">
        <div className="px-5 py-3.5 bg-gradient-to-r from-slate-900 to-slate-800 text-white flex items-center justify-between border-b border-slate-700">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-amber-400" />
            <h3 className="font-bold text-sm tracking-wide">أدوات الصورة المتقدمة</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleLock}
              className={`p-1.5 rounded-lg flex items-center gap-1 text-xs font-bold transition cursor-pointer ${
                isLocked ? 'bg-amber-500 text-white' : 'bg-slate-700 hover:bg-slate-600 text-slate-200'
              }`}
              title={isLocked ? 'إلغاء قفل الصورة' : 'قفل الصورة لمنع التحريك العرضي'}
            >
              {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{isLocked ? 'مقفلة' : 'قفل'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 hover:bg-slate-700 rounded-lg text-slate-300 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 flex flex-col gap-5 max-h-[80vh] overflow-y-auto text-xs text-slate-800 dark:text-slate-200">
          <div className="bg-slate-50 dark:bg-zinc-800/60 p-4 rounded-xl border border-slate-200 dark:border-zinc-700 flex flex-col gap-3.5">
            <h4 className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 text-xs">
              <Sun className="w-4 h-4 text-amber-500" />
              <span>الضبط البصري والشفافية</span>
            </h4>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between font-semibold">
                <span>السطوع (Brightness)</span>
                <span className="font-mono text-blue-600">{brightness}%</span>
              </div>
              <input
                type="range"
                min="50"
                max="150"
                value={brightness}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setBrightness(val);
                  applyChanges(val, contrast, opacity, shadowType, shadowSize, shadowBlur, borderStyle);
                }}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between font-semibold">
                <span>التباين (Contrast)</span>
                <span className="font-mono text-blue-600">{contrast}%</span>
              </div>
              <input
                type="range"
                min="50"
                max="150"
                value={contrast}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setContrast(val);
                  applyChanges(brightness, val, opacity, shadowType, shadowSize, shadowBlur, borderStyle);
                }}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between font-semibold">
                <span>الشفافية (Opacity)</span>
                <span className="font-mono text-blue-600">{opacity}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="100"
                value={opacity}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setOpacity(val);
                  applyChanges(brightness, contrast, val, shadowType, shadowSize, shadowBlur, borderStyle);
                }}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-zinc-800/60 p-4 rounded-xl border border-slate-200 dark:border-zinc-700 flex flex-col gap-2.5">
            <h4 className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 text-xs">
              <WrapText className="w-4 h-4 text-blue-600" />
              <span>التفاف النص (Text Wrapping)</span>
            </h4>
            <div className="grid grid-cols-4 gap-2">
              {[
                { id: 'inline', label: 'مضمن', icon: Box },
                { id: 'float-right', label: 'مربع (يمين)', icon: Square },
                { id: 'behind', label: 'خلف النص', icon: Layers },
                { id: 'in-front', label: 'أمام النص', icon: Eye },
              ].map((item) => {
                const IconComponent = item.icon;
                const isSelected = wrapMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSetWrap(item.id)}
                    className={`flex flex-col items-center justify-center p-2 rounded-xl border transition cursor-pointer gap-1 ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                        : 'bg-white dark:bg-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-600 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-zinc-600'
                    }`}
                  >
                    <IconComponent className="w-4 h-4" />
                    <span className="text-[10px] font-bold text-center">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-zinc-800/60 p-4 rounded-xl border border-slate-200 dark:border-zinc-700 flex flex-col gap-3">
            <h4 className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 text-xs">
              <Sparkles className="w-4 h-4 text-purple-600" />
              <span>تأثيرات الحدود والظلال الاحترافية</span>
            </h4>

            <div className="grid grid-cols-4 gap-2">
              {[
                { id: 'none', label: 'بلا ظل' },
                { id: 'outer', label: 'ظل خارجي' },
                { id: 'bottom', label: 'ظل سفلي' },
                { id: 'frame', label: 'إطار بارز' },
              ].map((sh) => (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => {
                    setShadowType(sh.id);
                    applyChanges(brightness, contrast, opacity, sh.id, shadowSize, shadowBlur, borderStyle);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-center font-bold text-[11px] transition cursor-pointer border ${
                    shadowType === sh.id
                      ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                      : 'bg-white dark:bg-zinc-700 text-slate-700 dark:text-zinc-200 border-slate-200 dark:border-zinc-600 hover:bg-slate-100'
                  }`}
                >
                  {sh.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <span className="font-semibold shrink-0">نمط الحدود:</span>
              <select
                value={borderStyle}
                onChange={(e) => {
                  const val = e.target.value;
                  setBorderStyle(val);
                  applyChanges(brightness, contrast, opacity, shadowType, shadowSize, shadowBlur, val);
                }}
                className="w-full bg-white dark:bg-zinc-700 border border-slate-300 dark:border-zinc-600 rounded-lg px-2 py-1 text-xs font-bold"
              >
                <option value="none">بدون حدود</option>
                <option value="solid">إطار أسود داكن</option>
                <option value="gold">إطار ذهبي فاخر</option>
                <option value="rounded">حواف دائرية أنيقة</option>
              </select>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-slate-100 dark:bg-zinc-800 border-t border-slate-200 dark:border-zinc-700 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-md transition cursor-pointer"
          >
            تم وحفظ التعديلات
          </button>
        </div>
      </div>
    </div>
  );
};
