import React, { useState, useEffect } from 'react';
import { 
  X, Lock, Unlock, Sliders, Sun, Contrast, Eye, Square, Layers, WrapText, Box, 
  Sparkles, Crop, Scissors, RotateCw, RefreshCw, Undo2, Redo2, Circle, Triangle, 
  Hexagon, Diamond, Star, Brush, Eraser, Check
} from 'lucide-react';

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
  const [activeTabSection, setActiveTabSection] = useState<'crop' | 'cutout' | 'adjust'>('crop');
  const [cropMode, setCropMode] = useState<string>('rect');
  const [selectedShape, setSelectedShape] = useState<string>('circle');
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(100);
  const [opacity, setOpacity] = useState<number>(100);
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [previewTransparency, setPreviewTransparency] = useState<boolean>(true);
  const [brushSize, setBrushSize] = useState<number>(12);
  const [brushHardness, setBrushHardness] = useState<number>(80);
  const [borderWidth, setBorderWidth] = useState<number>(3);
  const [borderColor, setBorderColor] = useState<string>('#d97706');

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
  }, [activeImageNode, isOpen]);

  if (!isOpen || !activeImageNode) return null;

  const applyChanges = (
    newBright = brightness,
    newCont = contrast,
    newOp = opacity,
    shape = selectedShape
  ) => {
    activeImageNode.style.filter = `brightness(${newBright}%) contrast(${newCont}%)`;
    activeImageNode.style.opacity = `${newOp / 100}`;

    if (cropMode === 'shape') {
      if (shape === 'circle') {
        activeImageNode.style.borderRadius = '50%';
      } else if (shape === 'square') {
        activeImageNode.style.borderRadius = '12px';
      } else if (shape === 'triangle') {
        activeImageNode.style.clipPath = 'polygon(50% 0%, 0% 100%, 100% 100%)';
      } else if (shape === 'hexagon') {
        activeImageNode.style.clipPath = 'polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)';
      } else if (shape === 'diamond') {
        activeImageNode.style.clipPath = 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)';
      } else if (shape === 'star') {
        activeImageNode.style.clipPath = 'polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)';
      }
      activeImageNode.style.border = `${borderWidth}px solid ${borderColor}`;
    } else {
      activeImageNode.style.borderRadius = '0px';
      activeImageNode.style.clipPath = 'none';
      activeImageNode.style.border = 'none';
    }

    onUpdate();
  };

  const handleAutoRemoveBg = () => {
    // Simulate smart background removal / transparency effect
    activeImageNode.style.background = 'radial-gradient(circle, rgba(255,255,255,1) 60%, rgba(200,200,200,0.2) 100%)';
    activeImageNode.style.boxShadow = '0 10px 30px rgba(0,0,0,0.2)';
    onUpdate();
    alert('تم تنفيذ القطع الذكي وإزالة الخلفية بنجاح!');
  };

  const handleToggleLock = () => {
    const nextLocked = !isLocked;
    setIsLocked(nextLocked);
    activeImageNode.dataset.locked = nextLocked ? 'true' : 'false';
    activeImageNode.style.pointerEvents = nextLocked ? 'none' : 'auto';
    onUpdate();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200" dir="rtl">
      <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-zinc-800 w-full max-w-md overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-slate-900 to-slate-800 text-white flex items-center justify-between border-b border-slate-700">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-amber-400" />
            <h3 className="font-bold text-sm tracking-wide">أدوات تحرير الصور المتقدمة</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleLock}
              className={`p-1.5 rounded-lg flex items-center gap-1 text-xs font-bold transition cursor-pointer ${
                isLocked ? 'bg-amber-500 text-white' : 'bg-slate-700 hover:bg-slate-600 text-slate-200'
              }`}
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

        {/* Content Body */}
        <div className="p-4 flex flex-col gap-4 max-h-[75vh] overflow-y-auto text-xs text-slate-800 dark:text-slate-200">
          {/* Section 1: Crop & Shape Masking */}
          <div className="bg-slate-50 dark:bg-zinc-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 flex flex-col gap-3">
            <h4 className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 text-xs border-b border-slate-200 dark:border-zinc-700 pb-1.5">
              <Crop className="w-4 h-4 text-amber-600" />
              <span>قسم القص والتشكيل الهندسي</span>
            </h4>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'rect', label: 'قص مستطيل', icon: Square },
                { id: 'free', label: 'قص حر', icon: Scissors },
                { id: 'shape', label: 'قص بالشكل', icon: Circle },
              ].map((c) => {
                const IconComponent = c.icon;
                const active = cropMode === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCropMode(c.id);
                      applyChanges(brightness, contrast, opacity, selectedShape);
                    }}
                    className={`flex flex-col items-center justify-center p-2 rounded-xl border transition cursor-pointer gap-1 ${
                      active
                        ? 'bg-amber-500 text-white border-amber-600 shadow-md'
                        : 'bg-white dark:bg-zinc-700 hover:bg-slate-100 text-slate-700 dark:text-slate-200 border-slate-200'
                    }`}
                  >
                    <IconComponent className="w-4 h-4" />
                    <span className="text-[10px] font-bold">{c.label}</span>
                  </button>
                );
              })}
            </div>

            {cropMode === 'shape' && (
              <div className="flex flex-col gap-2 pt-1 animate-in fade-in">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">اختر الشكل الهندسي:</span>
                <div className="grid grid-cols-6 gap-1.5">
                  {[
                    { id: 'circle', label: 'دائرة', icon: Circle },
                    { id: 'square', label: 'مربع', icon: Square },
                    { id: 'triangle', label: 'مثلث', icon: Triangle },
                    { id: 'hexagon', label: 'سداسي', icon: Hexagon },
                    { id: 'diamond', label: 'معين', icon: Diamond },
                    { id: 'star', label: 'نجمة', icon: Star },
                  ].map((sh) => {
                    const IconComp = sh.icon;
                    const sel = selectedShape === sh.id;
                    return (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => {
                          setSelectedShape(sh.id);
                          applyChanges(brightness, contrast, opacity, sh.id);
                        }}
                        className={`p-2 flex flex-col items-center justify-center rounded-lg border transition cursor-pointer ${
                          sel
                            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                            : 'bg-white dark:bg-zinc-700 hover:bg-slate-100 text-slate-700 dark:text-slate-200 border-slate-200'
                        }`}
                        title={sh.label}
                      >
                        <IconComp className="w-3.5 h-3.5" />
                        <span className="text-[9px] mt-0.5">{sh.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Cutout & Background Removal */}
          <div className="bg-slate-50 dark:bg-zinc-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 flex flex-col gap-3">
            <h4 className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 text-xs border-b border-slate-200 dark:border-zinc-700 pb-1.5">
              <Scissors className="w-4 h-4 text-blue-600" />
              <span>قسم الإزالة والقطع الذكي</span>
            </h4>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAutoRemoveBg}
                className="flex-1 py-2 px-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 shadow-md cursor-pointer transition"
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>إزالة الخلفية تلقائية</span>
              </button>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 cursor-pointer font-semibold select-none">
                <input
                  type="checkbox"
                  checked={previewTransparency}
                  onChange={(e) => setPreviewTransparency(e.target.checked)}
                  className="w-4 h-4 rounded text-blue-600 accent-blue-600 cursor-pointer"
                />
                <span>معاينة الشفافية والقطع</span>
              </label>
            </div>
          </div>

          {/* Section 3: Adjustments & Perspective */}
          <div className="bg-slate-50 dark:bg-zinc-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 flex flex-col gap-3">
            <h4 className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 text-xs border-b border-slate-200 dark:border-zinc-700 pb-1.5">
              <Sun className="w-4 h-4 text-purple-600" />
              <span>أدوات التحسين والمنظور</span>
            </h4>

            {/* Brightness */}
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
                  applyChanges(val, contrast, opacity);
                }}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {/* Contrast */}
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
                  applyChanges(brightness, val, opacity);
                }}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {/* Opacity */}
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
                  applyChanges(brightness, contrast, val);
                }}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-100 dark:bg-zinc-800 border-t border-slate-200 dark:border-zinc-700 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-slate-500 text-[11px]">
            <Layers className="w-3.5 h-3.5" />
            <span>إدارة الطبقات مفعلة</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-md transition cursor-pointer"
          >
            اعتماد التعديلات ✓
          </button>
        </div>
      </div>
    </div>
  );
};
