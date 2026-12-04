import React, { useState, useEffect, useRef } from 'react';
import {
  Keyboard,
  Smartphone,
  Check,
  ZoomIn,
  ZoomOut,
  FileText,
  Table,
  Globe,
  BookOpen,
  Folder,
  ChevronUp,
  ChevronDown,
  Plus,
  Sheet as SheetIcon,
  Zap,
  Pin,
  X,
  HelpCircle,
  Undo,
  Redo,
  Save,
  Copy,
  Clipboard,
  Scissors,
  Maximize2,
  Bold,
  Italic,
  Underline,
  Printer,
  Search,
  Sigma,
  Trash2,
  CornerDownLeft,
  Sparkles,
  ClipboardList,
  RefreshCw,
  Delete,
} from 'lucide-react';
import { AppMode, ExcelSheet } from '../types';
import { AndroidShortcutEngine } from '../utils/androidShortcutEngine';
import type { InputSurfaceMode } from '../hooks/useSmartInputSurfaceSwitcher';
import {
  getContextualKeyboardSuggestions,
  extractTypingContext,
  extractDocumentContext,
  recordLearnedWord,
  TextSuggestion,
  DocumentContextCache,
} from '../utils/predictiveTextEngine';
import {
  ClipboardHistoryItem,
  CLIPBOARD_HISTORY_EVENT,
  getClipboardHistory,
  addClipboardHistoryItem,
  togglePinClipboardItem,
  removeClipboardHistoryItem,
  clearUnpinnedClipboardHistory,
  formatClipboardTimeAgo,
} from '../utils/clipboardHistory';

export interface BottomStatusBarProps {
  mode: AppMode;
  zoom: number;
  onZoomChange: (newZoom: number) => void;
  onExecuteShortcut: (action: string) => void;
  statusText?: string;
  wordCount?: number;
  charCount?: number;
  pageCount?: number;
  selectedCell?: string;
  sheets?: ExcelSheet[];
  activeSheetId?: string;
  onSelectSheet?: (id: string) => void;
  onAddSheet?: () => void;
  onRenameSheet?: (id: string, newName: string) => void;
  isKeyboardOpen?: boolean;
  onToggleKeyboard?: () => void;
  viewMode?: 'page' | 'web' | 'reading';
  onViewModeChange?: (newViewMode: 'page' | 'web' | 'reading') => void;
  isReadingMode?: boolean;
  onToggleReadingMode?: () => void;
  onOpenStorageManager?: () => void;
  isBarsHidden?: boolean;
  onToggleBarsHidden?: () => void;
  isCustomKeyboardOpen?: boolean;
  onToggleCustomKeyboard?: () => void;
  onActivateSystemKeyboard?: () => void;
  activeInputSurface?: InputSurfaceMode;
  keyboardHeight?: number;
  isDarkMode?: boolean;
}

type KeyboardLayerId = 'letters' | 'arabic' | 'numbers' | 'math' | 'shapes' | 'punctuation';

const KEYBOARD_LAYER_ORDER: KeyboardLayerId[] = ['letters', 'arabic', 'numbers', 'math', 'shapes', 'punctuation'];

type ThreeRowLayerId = 'letters' | 'arabic' | 'numbers' | 'math' | 'shapes' | 'punctuation';

interface LayerRowSpec {
  dir: 'ltr' | 'rtl';
  keys: string[];
}

const THREE_ROW_LAYERS: Record<ThreeRowLayerId, { rows: LayerRowSpec[] }> = {
  arabic: {
    rows: [
      { dir: 'rtl', keys: ['د', 'ج', 'ح', 'خ', 'ه', 'ع', 'غ', 'ف', 'ق', 'ث', 'ص', 'ض', 'ذ'] },
      { dir: 'rtl', keys: ['ط', 'ك', 'م', 'ن', 'ت', 'ا', 'ل', 'ب', 'ي', 'س', 'ش'] },
      { dir: 'rtl', keys: ['ظ', 'ز', 'و', 'ة', 'ى', 'لا', 'ر', 'ؤ', 'ذ', 'ئ', 'ء'] },
    ],
  },
  letters: {
    rows: [
      { dir: 'ltr', keys: ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'] },
      { dir: 'ltr', keys: ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'] },
      { dir: 'ltr', keys: ['z', 'x', 'c', 'v', 'b', 'n', 'm'] },
    ],
  },
  numbers: {
    rows: [
      { dir: 'ltr', keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] },
      { dir: 'rtl', keys: ['١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '٠'] },
      { dir: 'ltr', keys: ['+', '-', '×', '÷', '=', '%', '.', '،', '/', '(', ')', ':', '$', '€', '£', '﷼', '½', '¼'] },
    ],
  },
  math: {
    rows: [
      { dir: 'ltr', keys: ['÷', '=', '≠', '≈', '±', '<', '>', '≤', '≥', '√'] },
      { dir: 'ltr', keys: ['π', '∞', '%', '‰', '∑', '∫', '¬', '∆', 'µ', '½'] },
      { dir: 'ltr', keys: ['+', '-', '×', '°', '∈', '∉', '⊂', '⊃', '∀', '∃', '²', '³', '−'] },
    ],
  },
  shapes: {
    rows: [
      { dir: 'ltr', keys: ['□', '▢', '§', '¶', '•', '·', '×', '✓', '☆', '★', '✗', '☐', '☑', '☒'] },
      { dir: 'ltr', keys: ['◇', '○', '▼', '▲', '◀', '▶', '←', '→', '↑', '↓', '➔', '⬅', '➡', '⬆', '⬇'] },
      { dir: 'ltr', keys: ['─', '│', '┌', '┐', '└', '┘', '■', '◆', '●', '◈', 'ــــــ', '◦', '▪', '▫'] },
    ],
  },
  punctuation: {
    rows: [
      { dir: 'ltr', keys: ['"', "'", '(', ')', '[', ']', '{', '}', '-', '_'] },
      { dir: 'ltr', keys: [':', ';', '!', '?', '@', '#', '&', '\\', '|', '/'] },
      { dir: 'rtl', keys: ['«', '»', '“', '”', '؟', '،', '؛', '.', '...', '~', 'ـ', 'ــــــــــــ', '—', '‘', '’', '…'] },
    ],
  },
};

const KEYBOARD_LAYER_CONFIG: Record<
  KeyboardLayerId,
  {
    label: string;
    badgeClassDark: string;
    badgeClassLight: string;
    keys: string[];
  }
> = {
  letters: {
    label: 'ط: حروف EN ⇄',
    badgeClassDark: 'bg-indigo-900 hover:bg-indigo-800 text-indigo-100 border-indigo-600',
    badgeClassLight: 'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-700',
    keys: THREE_ROW_LAYERS.letters.rows.flatMap((r) => r.keys),
  },
  arabic: {
    label: 'ط: حروف AR ⇄',
    badgeClassDark: 'bg-teal-900 hover:bg-teal-800 text-teal-100 border-teal-600',
    badgeClassLight: 'bg-teal-600 hover:bg-teal-700 text-white border-teal-700',
    keys: THREE_ROW_LAYERS.arabic.rows.flatMap((r) => r.keys),
  },
  numbers: {
    label: 'ط: أرقام ⇄',
    badgeClassDark: 'bg-blue-900 hover:bg-blue-800 text-blue-100 border-blue-600',
    badgeClassLight: 'bg-blue-600 hover:bg-blue-700 text-white border-blue-700',
    keys: THREE_ROW_LAYERS.numbers.rows.flatMap((r) => r.keys),
  },
  math: {
    label: 'ط: رياضيات ⇄',
    badgeClassDark: 'bg-emerald-900 hover:bg-emerald-800 text-emerald-100 border-emerald-600',
    badgeClassLight: 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700',
    keys: THREE_ROW_LAYERS.math.rows.flatMap((r) => r.keys),
  },
  shapes: {
    label: 'ط: أشكال ⇄',
    badgeClassDark: 'bg-purple-900 hover:bg-purple-800 text-purple-100 border-purple-600',
    badgeClassLight: 'bg-purple-600 hover:bg-purple-700 text-white border-purple-700',
    keys: THREE_ROW_LAYERS.shapes.rows.flatMap((r) => r.keys),
  },
  punctuation: {
    label: 'ط: علامات ⇄',
    badgeClassDark: 'bg-amber-900 hover:bg-amber-800 text-amber-100 border-amber-600',
    badgeClassLight: 'bg-amber-600 hover:bg-amber-700 text-white border-amber-700',
    keys: THREE_ROW_LAYERS.punctuation.rows.flatMap((r) => r.keys),
  },
};

export const BottomStatusBarWithModifiers: React.FC<BottomStatusBarProps> = ({
  mode,
  zoom,
  onZoomChange,
  onExecuteShortcut,
  statusText = 'محفوظ ✓',
  wordCount,
  charCount,
  pageCount,
  selectedCell,
  sheets = [],
  activeSheetId,
  onSelectSheet,
  onAddSheet,
  onRenameSheet,
  isKeyboardOpen = false,
  onToggleKeyboard,
  viewMode = 'page',
  onViewModeChange,
  isReadingMode = false,
  onToggleReadingMode,
  onOpenStorageManager,
  isBarsHidden = false,
  onToggleBarsHidden,
  isCustomKeyboardOpen,
  onToggleCustomKeyboard,
  onActivateSystemKeyboard,
  activeInputSurface,
  keyboardHeight: propKeyboardHeight,
  isDarkMode: propIsDarkMode,
}) => {
  // حالات تفعيل أزرار الاختصار الافتراضية على شاشة اللمس
  const [ctrlActive, setCtrlActive] = useState(false);
  const [altActive, setAltActive] = useState(false);
  const [shiftActive, setShiftActive] = useState(false);
  const [internalKeyboardHeight, setInternalKeyboardHeight] = useState(0);

  // وضع تثبيت الاختصارات (Sticky Mode) لتنفيذ عدة اختصارات متتالية
  const [isStickyMode, setIsStickyMode] = useState(false);
  // إشعار HUD فوري عند تنفيذ الاختصار
  const [executedShortcutToast, setExecutedShortcutToast] = useState<{ label: string; key: number } | null>(null);
  // كشف مفاتيح التعديل النشطة على لوحة المفاتيح الفيزيائية (Hardware Keyboard)
  const [isPhysicalModifierActive, setIsPhysicalModifierActive] = useState({ ctrl: false, alt: false, shift: false });
  // إمكانية توسيع لوحة الاختصارات السريعة يدوياً
  const [isShortcutsDeckExpanded, setIsShortcutsDeckExpanded] = useState(false);

  const showToastForAction = (action: string) => {
    const label = AndroidShortcutEngine.getActionLabel(action);
    setExecutedShortcutToast({ label, key: Date.now() });
    setTimeout(() => {
      setExecutedShortcutToast((prev) => (prev && Date.now() - prev.key >= 1700 ? null : prev));
    }, 1800);
  };

  const triggerShortcutAction = (action: string) => {
    onExecuteShortcut(action);
    showToastForAction(action);
    if (!isStickyMode) {
      setCtrlActive(false);
      setAltActive(false);
      setShiftActive(false);
      setIsShortcutsDeckExpanded(false);
    }
  };

  // استشعار مفاتيح لوحة المفاتيح الفيزيائية (Control / Alt / Shift)
  useEffect(() => {
    const handlePhysicalModifiers = (e: KeyboardEvent) => {
      setIsPhysicalModifierActive({
        ctrl: Boolean(e.ctrlKey || e.metaKey),
        alt: Boolean(e.altKey),
        shift: Boolean(e.shiftKey),
      });
    };
    window.addEventListener('keydown', handlePhysicalModifiers, true);
    window.addEventListener('keyup', handlePhysicalModifiers, true);
    return () => {
      window.removeEventListener('keydown', handlePhysicalModifiers, true);
      window.removeEventListener('keyup', handlePhysicalModifiers, true);
    };
  }, []);

  // حالات لوحة المفاتيح المدمجة التفاعلية (Keyboard Strip + 4 Layers)
  const [internalShowKeyboardTab, setInternalShowKeyboardTab] = useState(false);
  const showKeyboardTab =
    isCustomKeyboardOpen !== undefined ? isCustomKeyboardOpen : internalShowKeyboardTab;

  const handleToggleCustomKeyboard = () => {
    if (onToggleCustomKeyboard) {
      onToggleCustomKeyboard();
    } else {
      setInternalShowKeyboardTab((prev) => !prev);
    }
  };

  const [isCapsLock, setIsCapsLock] = useState(false);
  const [keyboardLayer, setKeyboardLayer] = useState<KeyboardLayerId>('letters');

  const [hasActiveSelection, setHasActiveSelection] = useState(false);

  // تتبع آخر موضع مؤشر صالح داخل المحرر أو خلايا إكسل لضمان الإدراج الدقيق دون فقدان المؤشر
  const lastEditorRangeRef = useRef<Range | null>(null);
  const lastEditableElRef = useRef<HTMLElement | null>(null);

  // حالة شريط التنبؤ بالكلمات أثناء الكتابة (يظهر أثناء الكتابة ويختفي تلقائياً عند الانتهاء)
  const [isPredictionBarEnabled, setIsPredictionBarEnabled] = useState(true);
  const [isActivelyTyping, setIsActivelyTyping] = useState(false);
  const typingIdleTimerRef = useRef<number | null>(null);
  const [activeTypingPrefix, setActiveTypingPrefix] = useState('');
  const [typingSuggestions, setTypingSuggestions] = useState<TextSuggestion[]>([]);
  const [predictionDir, setPredictionDir] = useState<'rtl' | 'ltr'>('rtl');
  const docContextCacheRef = useRef<{ textLen: number; updatedAt: number; cache: DocumentContextCache }>({
    textLen: -1,
    updatedAt: 0,
    cache: { words: [], bigrams: new Map() },
  });

  // حالة حافظة النصوص المنسوخة داخل لوحة المفاتيح
  const [isClipboardPanelOpen, setIsClipboardPanelOpen] = useState(false);
  const [clipboardItems, setClipboardItems] = useState<ClipboardHistoryItem[]>(() => getClipboardHistory());

  // مراجع الضغط الفردي الفوري (Single-Action) لزر الحذف وزر الإدخال بدون أي تكرار تلقائي
  const deleteActivePointerIdRef = useRef<number | null>(null);
  const deleteSuppressClickRef = useRef(false);
  const deleteSuppressTimerRef = useRef<number | null>(null);
  const enterActivePointerIdRef = useRef<number | null>(null);
  const enterSuppressClickRef = useRef(false);
  const enterSuppressTimerRef = useRef<number | null>(null);

  const hidePredictionBarNow = () => {
    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    setIsActivelyTyping(false);
  };

  const markUserTypingActivity = (hideAfterMs = 2600) => {
    if (!isPredictionBarEnabled) return;
    setIsActivelyTyping(true);
    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
    }
    typingIdleTimerRef.current = window.setTimeout(() => {
      setIsActivelyTyping(false);
      typingIdleTimerRef.current = null;
    }, hideAfterMs);
  };

  useEffect(() => {
    const resetPointerGuards = () => {
      deleteActivePointerIdRef.current = null;
      enterActivePointerIdRef.current = null;
    };
    window.addEventListener('pointerup', resetPointerGuards);
    window.addEventListener('pointercancel', resetPointerGuards);
    window.addEventListener('blur', resetPointerGuards);
    return () => {
      window.removeEventListener('pointerup', resetPointerGuards);
      window.removeEventListener('pointercancel', resetPointerGuards);
      window.removeEventListener('blur', resetPointerGuards);
      if (deleteSuppressTimerRef.current !== null) {
        window.clearTimeout(deleteSuppressTimerRef.current);
      }
      if (enterSuppressTimerRef.current !== null) {
        window.clearTimeout(enterSuppressTimerRef.current);
      }
      if (typingIdleTimerRef.current !== null) {
        window.clearTimeout(typingIdleTimerRef.current);
      }
    };
  }, []);

  // الاستماع لأحداث النسخ والقص وتحديثات الحافظة لضمان تسجيل كل نص منسوخ تلقائياً
  useEffect(() => {
    const syncClipboardList = () => {
      setClipboardItems(getClipboardHistory());
    };

    const handleNativeCopyOrCut = (e: ClipboardEvent) => {
      let copiedText = '';
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        const inputEl = activeEl as HTMLInputElement | HTMLTextAreaElement;
        const start = inputEl.selectionStart ?? 0;
        const end = inputEl.selectionEnd ?? 0;
        if (end > start) {
          copiedText = inputEl.value.slice(start, end);
        }
      }
      if (!copiedText) {
        copiedText = window.getSelection()?.toString() || '';
      }
      if (!copiedText && e.clipboardData) {
        try {
          copiedText = e.clipboardData.getData('text/plain') || '';
        } catch {}
      }
      if (copiedText && copiedText.trim()) {
        const next = addClipboardHistoryItem(copiedText, mode === 'excel' ? 'excel' : 'word');
        setClipboardItems(next);
      }
    };

    window.addEventListener(CLIPBOARD_HISTORY_EVENT, syncClipboardList);
    document.addEventListener('copy', handleNativeCopyOrCut, true);
    document.addEventListener('cut', handleNativeCopyOrCut, true);
    return () => {
      window.removeEventListener(CLIPBOARD_HISTORY_EVENT, syncClipboardList);
      document.removeEventListener('copy', handleNativeCopyOrCut, true);
      document.removeEventListener('cut', handleNativeCopyOrCut, true);
    };
  }, [mode]);

  const syncFromSystemClipboard = async () => {
    setClipboardItems(getClipboardHistory());
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        const clipText = await navigator.clipboard.readText();
        if (clipText && clipText.trim()) {
          const next = addClipboardHistoryItem(clipText, 'system');
          setClipboardItems(next);
        }
      }
    } catch {
      // ignore browser permission denials silently
    }
  };

  useEffect(() => {
    if (showKeyboardTab && isClipboardPanelOpen) {
      void syncFromSystemClipboard();
    }
  }, [showKeyboardTab, isClipboardPanelOpen]);

  useEffect(() => {
    if (!showKeyboardTab) {
      hidePredictionBarNow();
      setIsClipboardPanelOpen(false);
    }
  }, [showKeyboardTab]);

  const isDark =
    propIsDarkMode !== undefined
      ? propIsDarkMode
      : typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  const cycleKeyboardLayer = () => {
    setKeyboardLayer((prev) => {
      const idx = KEYBOARD_LAYER_ORDER.indexOf(prev);
      return KEYBOARD_LAYER_ORDER[(idx + 1) % KEYBOARD_LAYER_ORDER.length];
    });
  };

  useEffect(() => {
    const captureActiveSelection = () => {
      const allSelected = Boolean(document.querySelector('[data-word-target="body"][data-all-selected="true"]'));
      if (allSelected) {
        setHasActiveSelection(true);
      }

      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
        !activeEl.closest('#unified-status-bar') &&
        !activeEl.closest('[data-virtual-keyboard-strip="true"]') &&
        !activeEl.closest('[role="dialog"], .modal-overlay, [data-modal="true"]')
      ) {
        lastEditableElRef.current = activeEl;
        const inputEl = activeEl as HTMLInputElement | HTMLTextAreaElement;
        const start = inputEl.selectionStart ?? 0;
        const end = inputEl.selectionEnd ?? 0;
        if (!allSelected) {
          setHasActiveSelection(start !== end);
        }
      } else {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          const anchorNode = range.commonAncestorContainer;
          const anchorEl =
            anchorNode.nodeType === Node.ELEMENT_NODE
              ? (anchorNode as HTMLElement)
              : anchorNode.parentElement;
          const editableHost = anchorEl?.closest('[contenteditable="true"]') as HTMLElement | null;
          if (
            editableHost &&
            !editableHost.closest('#unified-status-bar') &&
            !editableHost.closest('[data-virtual-keyboard-strip="true"]') &&
            !editableHost.closest('[role="dialog"], .modal-overlay, [data-modal="true"]')
          ) {
            lastEditableElRef.current = editableHost;
            try {
              lastEditorRangeRef.current = range.cloneRange();
            } catch {
              // ignore clone errors
            }
            if (!allSelected) {
              setHasActiveSelection(!sel.isCollapsed && sel.toString().length > 0);
            }
          } else if (!allSelected) {
            setHasActiveSelection(false);
          }
        } else if (!allSelected) {
          setHasActiveSelection(false);
        }
      }
    };

    document.addEventListener('selectionchange', captureActiveSelection);
    document.addEventListener('focusin', captureActiveSelection, true);
    document.addEventListener('keyup', captureActiveSelection);
    document.addEventListener('input', captureActiveSelection, true);
    document.addEventListener('pointerup', captureActiveSelection);
    document.addEventListener('touchend', captureActiveSelection, true);
    return () => {
      document.removeEventListener('selectionchange', captureActiveSelection);
      document.removeEventListener('focusin', captureActiveSelection, true);
      document.removeEventListener('keyup', captureActiveSelection);
      document.removeEventListener('input', captureActiveSelection, true);
      document.removeEventListener('pointerup', captureActiveSelection);
      document.removeEventListener('touchend', captureActiveSelection, true);
    };
  }, []);

  const BLOCK_TAG_SET = new Set(['P', 'DIV', 'LI', 'TD', 'TH', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE']);

  const extractFragmentTextWithLineBreaks = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
      return '';
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tag = (node as HTMLElement).tagName;
      if (tag === 'BR') return '\n';
    }
    let out = '';
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = (child as HTMLElement).tagName;
        if (tag === 'BR') {
          out += '\n';
          continue;
        }
        const childText = extractFragmentTextWithLineBreaks(child);
        if (BLOCK_TAG_SET.has(tag)) {
          if (out.length > 0 && !out.endsWith('\n')) {
            out += '\n';
          }
          out += childText;
          if (!out.endsWith('\n')) {
            out += '\n';
          }
        } else {
          out += childText;
        }
      } else {
        out += extractFragmentTextWithLineBreaks(child);
      }
    }
    return out;
  };

  const getNearestEditableBlock = (startNode: Node, hostEl: HTMLElement): HTMLElement => {
    let curr: Node | null = startNode.nodeType === Node.ELEMENT_NODE ? startNode : startNode.parentElement;
    while (curr && curr !== hostEl) {
      if (curr.nodeType === Node.ELEMENT_NODE && BLOCK_TAG_SET.has((curr as HTMLElement).tagName)) {
        return curr as HTMLElement;
      }
      curr = curr.parentElement;
    }
    return hostEl;
  };

  const resolveActiveEditableAndRange = (): {
    targetEl: HTMLElement | null;
    range: Range | null;
  } => {
    const activeEl = document.activeElement as HTMLElement | null;
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
      !activeEl.closest('#unified-status-bar') &&
      !activeEl.closest('[data-virtual-keyboard-strip="true"]') &&
      !activeEl.closest('[role="dialog"], .modal-overlay, [data-modal="true"]')
    ) {
      return { targetEl: activeEl, range: null };
    }

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0);
      const anchorEl =
        r.startContainer.nodeType === Node.ELEMENT_NODE
          ? (r.startContainer as HTMLElement)
          : r.startContainer.parentElement;
      const host = anchorEl?.closest('[contenteditable="true"]') as HTMLElement | null;
      if (
        host &&
        !host.closest('#unified-status-bar') &&
        !host.closest('[data-virtual-keyboard-strip="true"]') &&
        !host.closest('[role="dialog"], .modal-overlay, [data-modal="true"]')
      ) {
        return { targetEl: host, range: r };
      }
    }

    const savedEl = lastEditableElRef.current;
    if (savedEl && savedEl.isConnected) {
      if (savedEl.tagName === 'INPUT' || savedEl.tagName === 'TEXTAREA') {
        return { targetEl: savedEl, range: null };
      }
      const savedRange = lastEditorRangeRef.current;
      if (savedRange && savedEl.contains(savedRange.startContainer)) {
        return { targetEl: savedEl, range: savedRange };
      }
      return { targetEl: savedEl, range: null };
    }

    const bodyEl = (document.getElementById('word-body-editable') ||
      document.querySelector('[data-word-target="body"]')) as HTMLElement | null;
    return { targetEl: bodyEl, range: null };
  };

  const getCaretTextSnapshot = (): {
    targetEl: HTMLElement | null;
    range: Range | null;
    textBeforeCaret: string;
    charAfterCaret: string;
    fullText: string;
  } => {
    const { targetEl, range } = resolveActiveEditableAndRange();
    if (!targetEl) {
      return { targetEl: null, range: null, textBeforeCaret: '', charAfterCaret: '', fullText: '' };
    }

    if (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA') {
      const inputEl = targetEl as HTMLInputElement | HTMLTextAreaElement;
      const pos = inputEl.selectionStart ?? inputEl.value.length;
      const end = inputEl.selectionEnd ?? pos;
      return {
        targetEl,
        range: null,
        textBeforeCaret: inputEl.value.slice(0, pos),
        charAfterCaret: inputEl.value.slice(end, end + 1),
        fullText: inputEl.value,
      };
    }

    const fullText = targetEl.innerText || targetEl.textContent || '';
    if (!range || !targetEl.contains(range.startContainer)) {
      return {
        targetEl,
        range: null,
        textBeforeCaret: '',
        charAfterCaret: '',
        fullText,
      };
    }

    let textBeforeCaret = '';
    try {
      const blockEl = getNearestEditableBlock(range.startContainer, targetEl);
      const preRange = document.createRange();
      preRange.setStart(blockEl, 0);
      preRange.setEnd(range.startContainer, range.startOffset);
      const frag = preRange.cloneContents();
      textBeforeCaret = extractFragmentTextWithLineBreaks(frag);
      // Use only the current line after any internal line breaks if it ended cleanly on a newline
      const lastNewlineIdx = textBeforeCaret.lastIndexOf('\n');
      if (lastNewlineIdx !== -1 && lastNewlineIdx === textBeforeCaret.length - 1) {
        textBeforeCaret = '';
      } else if (lastNewlineIdx !== -1) {
        textBeforeCaret = textBeforeCaret.slice(lastNewlineIdx + 1);
      }
    } catch {
      if (range.startContainer.nodeType === Node.TEXT_NODE) {
        textBeforeCaret = (range.startContainer.textContent || '').slice(0, range.startOffset);
      }
    }

    let charAfterCaret = '';
    if (range.endContainer.nodeType === Node.TEXT_NODE) {
      charAfterCaret = (range.endContainer.textContent || '').slice(range.endOffset, range.endOffset + 1);
    }

    return {
      targetEl,
      range,
      textBeforeCaret,
      charAfterCaret,
      fullText,
    };
  };

  const refreshPredictions = (forceDocRefresh = false) => {
    if (!showKeyboardTab || !isPredictionBarEnabled) return;
    const { textBeforeCaret, fullText } = getCaretTextSnapshot();
    const now = Date.now();
    const cacheMeta = docContextCacheRef.current;
    if (
      forceDocRefresh ||
      Math.abs(fullText.length - cacheMeta.textLen) > 18 ||
      now - cacheMeta.updatedAt > 1500
    ) {
      docContextCacheRef.current = {
        textLen: fullText.length,
        updatedAt: now,
        cache: extractDocumentContext(fullText.slice(0, 7000)),
      };
    }

    const preferredLang: 'ar' | 'en' = keyboardLayer === 'letters' ? 'en' : 'ar';
    const ctx = extractTypingContext(textBeforeCaret, preferredLang);
    setActiveTypingPrefix(ctx.prefix);
    setPredictionDir(ctx.detectedLang === 'en' || ctx.prefix.startsWith('=') ? 'ltr' : 'rtl');

    const nextSuggestions = getContextualKeyboardSuggestions({
      textBeforeCaret,
      preferredLang,
      mode,
      docContext: docContextCacheRef.current.cache,
      limit: 8,
    });
    setTypingSuggestions(nextSuggestions);
  };

  const refreshPredictionsRef = useRef(refreshPredictions);
  refreshPredictionsRef.current = refreshPredictions;

  useEffect(() => {
    if (!showKeyboardTab || !isPredictionBarEnabled) return;
    refreshPredictionsRef.current(true);

    const syncHandler = () => {
      requestAnimationFrame(() => refreshPredictionsRef.current(false));
    };

    const handleEditableInput = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        target.closest('#unified-status-bar') ||
        target.closest('[data-virtual-keyboard-strip="true"]') ||
        target.closest('[role="dialog"], .modal-overlay, [data-modal="true"]')
      ) {
        return;
      }
      if (e.isTrusted) {
        const inputEv = e as InputEvent;
        if (inputEv.inputType === 'insertParagraph' || inputEv.inputType === 'insertLineBreak') {
          hidePredictionBarNow();
        } else {
          markUserTypingActivity(2600);
        }
      }
      requestAnimationFrame(() => refreshPredictionsRef.current(false));
    };

    const handleEditableKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        target.closest('#unified-status-bar') ||
        target.closest('[data-virtual-keyboard-strip="true"]') ||
        target.closest('[role="dialog"], .modal-overlay, [data-modal="true"]')
      ) {
        return;
      }
      if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') {
        hidePredictionBarNow();
      } else if (e.key === 'Backspace' || e.key === ' ' || e.key.length === 1) {
        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          markUserTypingActivity(2600);
        }
      }
    };

    const handlePointerOutsideTyping = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-virtual-keyboard-strip="true"]')) return;
      if (
        !target.closest('[contenteditable="true"]') &&
        target.tagName !== 'INPUT' &&
        target.tagName !== 'TEXTAREA'
      ) {
        hidePredictionBarNow();
      }
    };

    document.addEventListener('selectionchange', syncHandler);
    document.addEventListener('keyup', syncHandler);
    document.addEventListener('input', handleEditableInput, true);
    document.addEventListener('keydown', handleEditableKeyDown, true);
    document.addEventListener('pointerup', syncHandler);
    document.addEventListener('pointerdown', handlePointerOutsideTyping, true);
    return () => {
      document.removeEventListener('selectionchange', syncHandler);
      document.removeEventListener('keyup', syncHandler);
      document.removeEventListener('input', handleEditableInput, true);
      document.removeEventListener('keydown', handleEditableKeyDown, true);
      document.removeEventListener('pointerup', syncHandler);
      document.removeEventListener('pointerdown', handlePointerOutsideTyping, true);
    };
  }, [showKeyboardTab, isPredictionBarEnabled, keyboardLayer, mode]);

  const applyPredictedSuggestion = (suggestion: TextSuggestion) => {
    const targetEl = ensureEditableFocus();
    if (!targetEl) return;

    const snapshot = getCaretTextSnapshot();
    const preferredLang: 'ar' | 'en' = keyboardLayer === 'letters' ? 'en' : 'ar';
    const ctx = extractTypingContext(snapshot.textBeforeCaret, preferredLang);
    const prefix = suggestion.actionType === 'insert-next' ? '' : ctx.prefix;
    const needsSpace =
      !suggestion.text.endsWith('(') &&
      !suggestion.text.endsWith('ـ') &&
      !/^\s/.test(snapshot.charAfterCaret);
    const textToInsert = suggestion.text + (needsSpace ? ' ' : '');

    if (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA') {
      const inputEl = targetEl as HTMLInputElement | HTMLTextAreaElement;
      const start = inputEl.selectionStart ?? inputEl.value.length;
      const end = inputEl.selectionEnd ?? start;
      let replaceStart = start;
      if (prefix.length > 0 && start >= prefix.length && inputEl.value.slice(start - prefix.length, start) === prefix) {
        replaceStart = start - prefix.length;
      }
      const nextVal = inputEl.value.slice(0, replaceStart) + textToInsert + inputEl.value.slice(end);
      const nativeSetter = Object.getOwnPropertyDescriptor(
        targetEl.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
        'value'
      )?.set;
      if (nativeSetter) {
        nativeSetter.call(inputEl, nextVal);
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        inputEl.value = nextVal;
      }
      const nextPos = replaceStart + textToInsert.length;
      inputEl.selectionStart = inputEl.selectionEnd = nextPos;
      lastEditableElRef.current = inputEl;
    } else {
      const sel = window.getSelection();
      if (!sel) return;
      let activeRange: Range;
      if (sel.rangeCount > 0 && targetEl.contains(sel.getRangeAt(0).startContainer)) {
        activeRange = sel.getRangeAt(0);
      } else if (lastEditorRangeRef.current && targetEl.contains(lastEditorRangeRef.current.startContainer)) {
        activeRange = lastEditorRangeRef.current.cloneRange();
        sel.removeAllRanges();
        sel.addRange(activeRange);
      } else {
        activeRange = document.createRange();
        activeRange.selectNodeContents(targetEl);
        activeRange.collapse(false);
        sel.removeAllRanges();
        sel.addRange(activeRange);
      }

      if (prefix.length > 0) {
        let rangePositioned = false;
        const sc = activeRange.startContainer;
        const so = activeRange.startOffset;

        if (sc.nodeType === Node.TEXT_NODE && so >= prefix.length) {
          const textSlice = (sc.textContent || '').slice(so - prefix.length, so);
          if (textSlice === prefix) {
            const replaceRange = document.createRange();
            replaceRange.setStart(sc, so - prefix.length);
            replaceRange.setEnd(activeRange.endContainer, activeRange.endOffset);
            sel.removeAllRanges();
            sel.addRange(replaceRange);
            activeRange = replaceRange;
            rangePositioned = true;
          }
        }

        if (!rangePositioned) {
          // Walk backwards through text nodes in current block to span split inline elements
          const blockEl = getNearestEditableBlock(sc, targetEl);
          const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
          const textNodes: Text[] = [];
          let cur: Node | null = walker.nextNode();
          while (cur) {
            textNodes.push(cur as Text);
            cur = walker.nextNode();
          }

          let caretNodeIdx = -1;
          let caretLocalOffset = 0;
          if (sc.nodeType === Node.TEXT_NODE) {
            caretNodeIdx = textNodes.indexOf(sc as Text);
            caretLocalOffset = so;
          } else {
            // Find last text node located before (sc, so)
            for (let i = textNodes.length - 1; i >= 0; i--) {
              const cmpRange = document.createRange();
              cmpRange.setStart(textNodes[i], textNodes[i].length);
              cmpRange.collapse(true);
              if (cmpRange.compareBoundaryPoints(Range.START_TO_START, activeRange) <= 0) {
                caretNodeIdx = i;
                caretLocalOffset = textNodes[i].length;
                break;
              }
            }
          }

          if (caretNodeIdx >= 0) {
            let remaining = prefix.length;
            let collected = '';
            let startNodeFound: Text | null = null;
            let startOffsetFound = 0;

            for (let i = caretNodeIdx; i >= 0 && remaining > 0; i--) {
              const tn = textNodes[i];
              const avail = i === caretNodeIdx ? caretLocalOffset : tn.length;
              if (avail <= 0) continue;
              const take = Math.min(avail, remaining);
              const slice = (tn.textContent || '').slice(avail - take, avail);
              collected = slice + collected;
              remaining -= take;
              startNodeFound = tn;
              startOffsetFound = avail - take;
            }

            if (remaining === 0 && collected === prefix && startNodeFound) {
              const replaceRange = document.createRange();
              replaceRange.setStart(startNodeFound, startOffsetFound);
              replaceRange.setEnd(activeRange.endContainer, activeRange.endOffset);
              sel.removeAllRanges();
              sel.addRange(replaceRange);
              activeRange = replaceRange;
            }
          }
        }
      }

      let inserted = false;
      try {
        if (document.execCommand) {
          inserted = document.execCommand('insertText', false, textToInsert);
        }
      } catch {
        inserted = false;
      }

      if (!inserted) {
        activeRange.deleteContents();
        const textNode = document.createTextNode(textToInsert);
        activeRange.insertNode(textNode);
        const nextRange = document.createRange();
        nextRange.setStartAfter(textNode);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        targetEl.dispatchEvent(new Event('input', { bubbles: true }));
      }

      const selAfter = window.getSelection();
      if (selAfter && selAfter.rangeCount > 0) {
        try {
          lastEditorRangeRef.current = selAfter.getRangeAt(0).cloneRange();
          lastEditableElRef.current = targetEl;
        } catch {
          // ignore
        }
      }
    }

    recordLearnedWord(suggestion.text);
    markUserTypingActivity(2200);
    requestAnimationFrame(() => refreshPredictionsRef.current(true));
  };

  const handlePasteClipboardItem = async (text: string) => {
    if (!text) return;
    if (mode === 'excel') {
      const activeEl = document.activeElement as HTMLElement | null;
      const isInlineEditing =
        activeEl &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable) &&
        !activeEl.closest('#unified-status-bar') &&
        !activeEl.closest('[data-virtual-keyboard-strip="true"]');

      if (isInlineEditing) {
        insertCharacterAtCaret(text);
        return;
      }
      try {
        localStorage.setItem('excel_internal_clipboard', text);
      } catch {}
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        }
      } catch {}
      onExecuteShortcut('paste');
      return;
    }

    insertCharacterAtCaret(text);
    hidePredictionBarNow();
  };

  const ensureEditableFocus = (): HTMLElement | null => {
    const desiredInputMode = activeInputSurface === 'system_keyboard' ? 'text' : 'none';
    const applyDesiredInputMode = (el: HTMLElement) => {
      if (!el.closest('[role="dialog"], .modal-overlay, [data-modal="true"], [data-word-ai-docked-panel="true"]')) {
        if (el.getAttribute('inputmode') !== desiredInputMode) {
          el.setAttribute('inputmode', desiredInputMode);
        }
      }
    };

    const activeEl = document.activeElement as HTMLElement | null;
    if (
      activeEl &&
      (activeEl.isContentEditable || activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
      !activeEl.closest('#unified-status-bar') &&
      !activeEl.closest('[data-virtual-keyboard-strip="true"]')
    ) {
      applyDesiredInputMode(activeEl);
      if (activeEl.isContentEditable) {
        const sel = window.getSelection();
        if (sel && (sel.rangeCount === 0 || !activeEl.contains(sel.getRangeAt(0).startContainer))) {
          const savedRange = lastEditorRangeRef.current;
          try {
            if (savedRange && activeEl.contains(savedRange.startContainer)) {
              sel.removeAllRanges();
              sel.addRange(savedRange);
            } else {
              const fallbackRange = document.createRange();
              fallbackRange.selectNodeContents(activeEl);
              fallbackRange.collapse(false);
              sel.removeAllRanges();
              sel.addRange(fallbackRange);
            }
          } catch {
            // ignore
          }
        }
      }
      return activeEl;
    }

    const savedEl = lastEditableElRef.current;
    if (savedEl && savedEl.isConnected) {
      applyDesiredInputMode(savedEl);
      if (savedEl.tagName === 'INPUT' || savedEl.tagName === 'TEXTAREA') {
        savedEl.focus({ preventScroll: true });
        return savedEl;
      }
      if (savedEl.isContentEditable) {
        savedEl.focus({ preventScroll: true });
        const savedRange = lastEditorRangeRef.current;
        try {
          const sel = window.getSelection();
          if (sel) {
            if (savedRange && savedEl.contains(savedRange.startContainer)) {
              sel.removeAllRanges();
              sel.addRange(savedRange);
            } else {
              const fallbackRange = document.createRange();
              fallbackRange.selectNodeContents(savedEl);
              fallbackRange.collapse(false);
              sel.removeAllRanges();
              sel.addRange(fallbackRange);
            }
          }
        } catch {
          // fallback to default caret
        }
        return savedEl;
      }
    }

    const bodyEl = (document.getElementById('word-body-editable') ||
      document.querySelector('[data-word-target="body"]')) as HTMLElement | null;
    if (bodyEl) {
      applyDesiredInputMode(bodyEl);
      bodyEl.focus({ preventScroll: true });
      const savedRange = lastEditorRangeRef.current;
      try {
        const sel = window.getSelection();
        if (sel) {
          if (savedRange && bodyEl.contains(savedRange.startContainer)) {
            sel.removeAllRanges();
            sel.addRange(savedRange);
          } else {
            const fallbackRange = document.createRange();
            fallbackRange.selectNodeContents(bodyEl);
            fallbackRange.collapse(false);
            sel.removeAllRanges();
            sel.addRange(fallbackRange);
          }
        }
      } catch {
        // ignore
      }
      return bodyEl;
    }
    return null;
  };

  const scrollCaretIntoViewAboveKeyboard = (targetEl: HTMLElement | null) => {
    if (!targetEl || targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA') return;
    requestAnimationFrame(() => {
      try {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        let rect = range.getBoundingClientRect();
        if (!rect || (rect.height === 0 && rect.top === 0)) {
          const el =
            range.startContainer.nodeType === Node.ELEMENT_NODE
              ? (range.startContainer as HTMLElement)
              : range.startContainer.parentElement;
          if (el) rect = el.getBoundingClientRect();
        }
        if (!rect || rect.height === 0) return;
        const stripEl = document.querySelector('[data-virtual-keyboard-strip="true"]') as HTMLElement | null;
        const keyboardOffsetPx = showKeyboardTab ? (stripEl?.getBoundingClientRect().height || 195) + 42 : 64;
        const keyboardTopGuard = window.innerHeight - keyboardOffsetPx;
        if (rect.bottom > keyboardTopGuard || rect.top < 64) {
          const anchorEl =
            range.startContainer.nodeType === Node.ELEMENT_NODE
              ? (range.startContainer as HTMLElement)
              : range.startContainer.parentElement;
          anchorEl?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        }
      } catch {
        // ignore
      }
    });
  };

  const ensureEditableCaretIntegrity = (targetEl: HTMLElement) => {
    if (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA') return;
    const sel = window.getSelection();
    if (!sel) return;

    if (
      targetEl.children.length === 0 &&
      !(targetEl.textContent || '').trim() &&
      !targetEl.querySelector('img, table, hr, br')
    ) {
      const p = document.createElement('p');
      p.setAttribute('dir', 'auto');
      p.innerHTML = '<br>';
      targetEl.appendChild(p);
      try {
        const r = document.createRange();
        r.setStart(p, 0);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      } catch {}
      return;
    }

    if (sel.rangeCount > 0) {
      const r = sel.getRangeAt(0);
      const startEl =
        r.startContainer.nodeType === Node.ELEMENT_NODE
          ? (r.startContainer as HTMLElement)
          : r.startContainer.parentElement;
      const block = startEl?.closest('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre') as HTMLElement | null;
      if (
        block &&
        targetEl.contains(block) &&
        !(block.textContent || '').length &&
        !block.querySelector('img, table, hr, br')
      ) {
        block.innerHTML = '<br>';
        try {
          const fixedRange = document.createRange();
          fixedRange.setStart(block, 0);
          fixedRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(fixedRange);
        } catch {}
      }
    }
  };

  const insertCharacterAtCaret = (char: string): boolean => {
    const targetEl = ensureEditableFocus();
    if (!targetEl) return false;

    if (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA') {
      const inputEl = targetEl as HTMLInputElement | HTMLTextAreaElement;
      const start = inputEl.selectionStart ?? inputEl.value.length;
      const end = inputEl.selectionEnd ?? inputEl.value.length;
      const nextVal = inputEl.value.substring(0, start) + char + inputEl.value.substring(end);
      const nativeSetter = Object.getOwnPropertyDescriptor(
        targetEl.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
        'value'
      )?.set;
      if (nativeSetter) {
        nativeSetter.call(inputEl, nextVal);
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        inputEl.value = nextVal;
      }
      const nextPos = start + char.length;
      inputEl.selectionStart = inputEl.selectionEnd = nextPos;
      lastEditableElRef.current = inputEl;
      return true;
    }

    const textToInsert = char === '\t' ? '\u00A0\u00A0\u00A0\u00A0' : char;
    let inserted = false;

    try {
      if (document.execCommand) {
        inserted = document.execCommand('insertText', false, textToInsert);
      }
    } catch {
      inserted = false;
    }

    if (!inserted) {
      const sel = window.getSelection();
      if (sel) {
        let range: Range;
        if (sel.rangeCount > 0) {
          range = sel.getRangeAt(0);
        } else {
          range = document.createRange();
          range.selectNodeContents(targetEl);
          range.collapse(false);
        }
        range.deleteContents();
        const textNode = document.createTextNode(textToInsert);
        range.insertNode(textNode);
        const nextRange = document.createRange();
        nextRange.setStartAfter(textNode);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        targetEl.dispatchEvent(new Event('input', { bubbles: true }));
        inserted = true;
      }
    }

    // تحديث مرجع المؤشر بعد كل إدراج للحفاظ على استمرارية الكتابة الدقيقة
    const selAfter = window.getSelection();
    if (selAfter && selAfter.rangeCount > 0) {
      try {
        lastEditorRangeRef.current = selAfter.getRangeAt(0).cloneRange();
        lastEditableElRef.current = targetEl;
      } catch {
        // ignore
      }
    }

    return inserted;
  };

  const handleVirtualKeyClick = (char: string) => {
    const lowerChar = char.toLowerCase();

    if (ctrlActive || isPhysicalModifierActive.ctrl) {
      const mappedKey = AndroidShortcutEngine.getMappedKey(lowerChar);
      const ctrlMap: Record<string, string> = {
        b: 'bold',
        i: 'italic',
        u: 'underline',
        z: (shiftActive || isPhysicalModifierActive.shift) ? 'redo' : 'undo',
        y: 'redo',
        c: 'copy',
        v: 'paste',
        x: 'cut',
        a: 'selectAll',
        s: 'save',
        f: 'find',
        p: 'print',
        k: 'link',
        e: 'alignCenter',
        r: 'alignRight',
        l: 'alignLeft',
        j: 'alignJustify',
      };
      if (mappedKey in ctrlMap) {
        triggerShortcutAction(ctrlMap[mappedKey]);
        return;
      }
    }

    insertCharacterAtCaret(char);
    markUserTypingActivity(2800);
    requestAnimationFrame(() => refreshPredictionsRef.current(false));

    if (!isStickyMode) {
      if (shiftActive) setShiftActive(false);
      if (altActive) setAltActive(false);
    }
  };

  const dispatchEditableInput = (targetEl: HTMLElement, inputType: string) => {
    try {
      targetEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }));
    } catch {
      targetEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };

  const handleVirtualDeleteClick = () => {
    const isCtrlDelete = ctrlActive || isPhysicalModifierActive.ctrl;

    if (mode === 'excel') {
      const activeEl = document.activeElement as HTMLElement | null;
      const isInlineEditing =
        activeEl &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable) &&
        !activeEl.closest('#unified-status-bar') &&
        !activeEl.closest('[data-virtual-keyboard-strip="true"]');

      if (!isInlineEditing) {
        onExecuteShortcut('delete');
        return;
      }
    }

    // وضع المستند Word: في حال تحديد المستند/الصفحات بالكامل
    const allSelected = Boolean(document.querySelector('[data-word-target="body"][data-all-selected="true"]'));
    if (allSelected) {
      onExecuteShortcut('delete');
      setHasActiveSelection(false);
      hidePredictionBarNow();
      return;
    }

    const targetEl = ensureEditableFocus();
    if (!targetEl) {
      return;
    }

    if (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA') {
      const inputEl = targetEl as HTMLInputElement | HTMLTextAreaElement;
      const start = inputEl.selectionStart ?? inputEl.value.length;
      const end = inputEl.selectionEnd ?? inputEl.value.length;
      if (start === end && start === 0) {
        return;
      }

      let delStart = start;
      if (start === end) {
        if (isCtrlDelete) {
          // حذف الكلمة السابقة بالكامل
          let idx = start;
          while (idx > 0 && /\s/.test(inputEl.value[idx - 1])) idx--;
          while (idx > 0 && !/\s/.test(inputEl.value[idx - 1])) idx--;
          delStart = idx;
        } else {
          // احترام الأزواج البديلة (Surrogate Pairs / Emoji) عند الحذف
          const prevUnit = start >= 2 ? inputEl.value.codePointAt(start - 2) : undefined;
          const step = prevUnit !== undefined && prevUnit > 0xffff ? 2 : 1;
          delStart = Math.max(0, start - step);
        }
      }

      const nextVal = inputEl.value.substring(0, delStart) + inputEl.value.substring(end);
      const nativeSetter = Object.getOwnPropertyDescriptor(
        targetEl.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
        'value'
      )?.set;
      if (nativeSetter) {
        nativeSetter.call(inputEl, nextVal);
      } else {
        inputEl.value = nextVal;
      }
      dispatchEditableInput(inputEl, isCtrlDelete ? 'deleteWordBackward' : 'deleteContentBackward');
      inputEl.selectionStart = inputEl.selectionEnd = delStart;
      setHasActiveSelection(false);
      if (isCtrlDelete && !isStickyMode) setCtrlActive(false);
      markUserTypingActivity(2500);
      requestAnimationFrame(() => refreshPredictionsRef.current(false));
      return;
    }

    // في وضع التحرير contenteditable: عند وجود تحديد نصي نطاقي
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed && sel.toString().length > 0) {
      let beforePrevented = false;
      try {
        const bi = new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'deleteContentBackward',
        });
        beforePrevented = !targetEl.dispatchEvent(bi);
      } catch {}

      if (!beforePrevented) {
        let deleted = false;
        try {
          if (document.execCommand) {
            deleted = document.execCommand('delete', false);
          }
        } catch {
          deleted = false;
        }
        if (!deleted && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          range.deleteContents();
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
        }
        ensureEditableCaretIntegrity(targetEl);
        dispatchEditableInput(targetEl, 'deleteContentBackward');
      }

      const selAfterSel = window.getSelection();
      if (selAfterSel && selAfterSel.rangeCount > 0) {
        try {
          lastEditorRangeRef.current = selAfterSel.getRangeAt(0).cloneRange();
          lastEditableElRef.current = targetEl;
        } catch {}
      }
      setHasActiveSelection(false);
      markUserTypingActivity(2500);
      scrollCaretIntoViewAboveKeyboard(targetEl);
      requestAnimationFrame(() => refreshPredictionsRef.current(false));
      return;
    }

    // CTRL + DELETE في contenteditable: حذف الكلمة السابقة بالكامل
    if (isCtrlDelete && sel && sel.rangeCount > 0) {
      try {
        const anySel = sel as Selection & {
          modify?: (alter: string, direction: string, granularity: string) => void;
        };
        if (typeof anySel.modify === 'function') {
          anySel.modify('extend', 'backward', 'word');
        }
        targetEl.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'deleteWordBackward',
          })
        );
        if (document.execCommand) {
          document.execCommand('delete', false);
        }
        ensureEditableCaretIntegrity(targetEl);
        dispatchEditableInput(targetEl, 'deleteWordBackward');
        const selAfterWord = window.getSelection();
        if (selAfterWord && selAfterWord.rangeCount > 0) {
          lastEditorRangeRef.current = selAfterWord.getRangeAt(0).cloneRange();
          lastEditableElRef.current = targetEl;
        }
      } catch {}
      if (!isStickyMode) setCtrlActive(false);
      setHasActiveSelection(false);
      markUserTypingActivity(2500);
      scrollCaretIntoViewAboveKeyboard(targetEl);
      requestAnimationFrame(() => refreshPredictionsRef.current(false));
      return;
    }

    // عند عدم وجود تحديد مسبق: حذف الحرف المجاور للسهم (Backspace)
    const bkEvent = new KeyboardEvent('keydown', {
      key: 'Backspace',
      code: 'Backspace',
      bubbles: true,
      cancelable: true,
    });
    targetEl.dispatchEvent(bkEvent);

    if (!bkEvent.defaultPrevented) {
      let beforeInputPrevented = false;
      try {
        const beforeEv = new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'deleteContentBackward',
        });
        beforeInputPrevented = !targetEl.dispatchEvent(beforeEv);
      } catch {}

      if (!beforeInputPrevented) {
        let execOk = false;
        try {
          if (document.execCommand) {
            execOk = document.execCommand('delete', false);
          }
        } catch {
          execOk = false;
        }

        // بديل آمن إذا لم ينفذ المتصفح execCommand('delete') داخل نص مفرد
        if (!execOk && sel && sel.rangeCount > 0 && sel.isCollapsed) {
          const r = sel.getRangeAt(0);
          if (r.startContainer.nodeType === Node.TEXT_NODE && r.startOffset > 0) {
            const tn = r.startContainer as Text;
            const txt = tn.textContent || '';
            const step = r.startOffset >= 2 && (txt.codePointAt(r.startOffset - 2) ?? 0) > 0xffff ? 2 : 1;
            const delFrom = Math.max(0, r.startOffset - step);
            tn.deleteData(delFrom, r.startOffset - delFrom);
            const nextR = document.createRange();
            nextR.setStart(tn, delFrom);
            nextR.collapse(true);
            sel.removeAllRanges();
            sel.addRange(nextR);
          }
        }

        ensureEditableCaretIntegrity(targetEl);
        dispatchEditableInput(targetEl, 'deleteContentBackward');
      }
    }

    const selAfter = window.getSelection();
    if (selAfter && selAfter.rangeCount > 0) {
      try {
        lastEditorRangeRef.current = selAfter.getRangeAt(0).cloneRange();
        lastEditableElRef.current = targetEl;
      } catch {}
    }
    setHasActiveSelection(false);
    markUserTypingActivity(2500);
    scrollCaretIntoViewAboveKeyboard(targetEl);
    requestAnimationFrame(() => refreshPredictionsRef.current(false));
  };

  const handleVirtualTabClick = () => {
    if (mode === 'excel') {
      onExecuteShortcut(shiftActive ? 'excelTabPrev' : 'excelTabNext');
      if (shiftActive) setShiftActive(false);
      hidePredictionBarNow();
      return;
    }

    const targetEl = ensureEditableFocus();
    if (targetEl) {
      const tabEvent = new KeyboardEvent('keydown', {
        key: 'Tab',
        code: 'Tab',
        bubbles: true,
        cancelable: true,
        shiftKey: shiftActive,
      });
      targetEl.dispatchEvent(tabEvent);
      if (!tabEvent.defaultPrevented) {
        insertCharacterAtCaret('\t');
      }
    } else {
      insertCharacterAtCaret('\t');
    }
    if (shiftActive) setShiftActive(false);
    hidePredictionBarNow();
    requestAnimationFrame(() => refreshPredictionsRef.current(false));
  };

  const handleVirtualEnterClick = () => {
    const isShift = shiftActive || isPhysicalModifierActive.shift;
    const isCtrl = ctrlActive || isPhysicalModifierActive.ctrl;
    const isAlt = altActive || isPhysicalModifierActive.alt;

    if (mode === 'excel') {
      const activeEl = document.activeElement as HTMLElement | null;
      const isInlineEditing =
        activeEl &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
        !activeEl.closest('#unified-status-bar') &&
        !activeEl.closest('[data-virtual-keyboard-strip="true"]');

      if (isInlineEditing) {
        if (isAlt && activeEl.tagName === 'TEXTAREA') {
          insertCharacterAtCaret('\n');
          if (altActive && !isStickyMode) setAltActive(false);
          hidePredictionBarNow();
          return;
        }
        const inlineEnterEvent = new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          bubbles: true,
          cancelable: true,
          shiftKey: isShift,
          altKey: isAlt,
        });
        activeEl.dispatchEvent(inlineEnterEvent);
        if (altActive && !isStickyMode) setAltActive(false);
        if (shiftActive && !isStickyMode) setShiftActive(false);
        hidePredictionBarNow();
        return;
      }

      if (isAlt) {
        onExecuteShortcut('excelNewLineInCell');
        if (!isStickyMode) setAltActive(false);
      } else if (isShift) {
        onExecuteShortcut('excelRowPrev');
        if (!isStickyMode) setShiftActive(false);
      } else {
        onExecuteShortcut('excelRowNext');
      }
      hidePredictionBarNow();
      return;
    }

    const targetEl = ensureEditableFocus();
    if (!targetEl) return;

    if (targetEl.tagName === 'TEXTAREA') {
      insertCharacterAtCaret('\n');
      if (shiftActive && !isStickyMode) setShiftActive(false);
      hidePredictionBarNow();
      requestAnimationFrame(() => refreshPredictionsRef.current(false));
      return;
    }

    if (targetEl.tagName === 'INPUT') {
      const inputEl = targetEl as HTMLInputElement;
      const enterKeyEv = new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
        shiftKey: isShift,
        ctrlKey: isCtrl,
      });
      inputEl.dispatchEvent(enterKeyEv);
      if (!enterKeyEv.defaultPrevented && inputEl.form) {
        try {
          inputEl.form.requestSubmit();
        } catch {}
      }
      inputEl.dispatchEvent(
        new KeyboardEvent('keyup', {
          key: 'Enter',
          code: 'Enter',
          keyCode: 13,
          which: 13,
          bubbles: true,
        })
      );
      if (shiftActive && !isStickyMode) setShiftActive(false);
      if (ctrlActive && !isStickyMode) setCtrlActive(false);
      hidePredictionBarNow();
      return;
    }

    // وضع التحرير الغني Word (contenteditable)
    const enterEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
      shiftKey: isShift,
      ctrlKey: isCtrl,
    });
    targetEl.dispatchEvent(enterEvent);

    if (!enterEvent.defaultPrevented) {
      if (isCtrl) {
        onExecuteShortcut('insertPageBreak');
      } else {
        const inputType = isShift ? 'insertLineBreak' : 'insertParagraph';
        let beforeInputPrevented = false;
        try {
          const beforeEv = new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType,
          });
          beforeInputPrevented = !targetEl.dispatchEvent(beforeEv);
        } catch {}

        if (!beforeInputPrevented) {
          let executed = false;
          try {
            if (document.execCommand) {
              executed = document.execCommand(inputType, false);
            }
          } catch {
            executed = false;
          }

          if (!executed) {
            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0) {
              const range = sel.getRangeAt(0);
              range.deleteContents();
              if (isShift) {
                const br = document.createElement('br');
                range.insertNode(br);
                range.setStartAfter(br);
                range.collapse(true);
              } else {
                const p = document.createElement('p');
                p.setAttribute('dir', 'auto');
                p.innerHTML = '<br>';
                range.insertNode(p);
                range.setStart(p, 0);
                range.collapse(true);
              }
              sel.removeAllRanges();
              sel.addRange(range);
            }
          }
          dispatchEditableInput(targetEl, inputType);
        }
      }
    }

    const selAfter = window.getSelection();
    if (selAfter && selAfter.rangeCount > 0) {
      try {
        lastEditorRangeRef.current = selAfter.getRangeAt(0).cloneRange();
        lastEditableElRef.current = targetEl;
      } catch {}
    }

    if (shiftActive && !isStickyMode) setShiftActive(false);
    if (ctrlActive && !isStickyMode) setCtrlActive(false);
    hidePredictionBarNow();
    scrollCaretIntoViewAboveKeyboard(targetEl);
    requestAnimationFrame(() => refreshPredictionsRef.current(false));
  };

  const handleInsertSpace = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();

    let selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
      const targetEl = ensureEditableFocus();
      if (targetEl && (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA')) {
        insertCharacterAtCaret(' ');
        markUserTypingActivity(2200);
        requestAnimationFrame(() => refreshPredictionsRef.current(false));
        return;
      }
      selection = window.getSelection();
    }
    if (!selection || selection.rangeCount === 0) return;

    const inserted = document.execCommand('insertText', false, ' ');
    if (!inserted) {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const spaceNode = document.createTextNode(' ');
      range.insertNode(spaceNode);
      range.setStartAfter(spaceNode);
      range.setEndAfter(spaceNode);
      selection.removeAllRanges();
      selection.addRange(range);
    }

    const anchorEl =
      selection.anchorNode?.nodeType === Node.ELEMENT_NODE
        ? (selection.anchorNode as HTMLElement)
        : selection.anchorNode?.parentElement;
    const activePage = anchorEl?.closest('[contenteditable="true"]') as HTMLElement | null;
    if (activePage) {
      activePage.dispatchEvent(new Event('input', { bubbles: true }));
      try {
        if (selection.rangeCount > 0) {
          lastEditorRangeRef.current = selection.getRangeAt(0).cloneRange();
          lastEditableElRef.current = activePage;
        }
      } catch {
        // ignore
      }
    }
    markUserTypingActivity(2200);
    requestAnimationFrame(() => refreshPredictionsRef.current(false));
  };

  // حالة إعادة تسمية ورقة العمل داخل الشريط السفلي المدمج
  const [editingSheetId, setEditingSheetId] = useState<string | null>(null);
  const [tempSheetName, setTempSheetName] = useState('');

  // تتبع ارتفاع لوحة المفاتيح الافتراضية تلقائياً إذا لم يُمرّر من المكون الأب
  useEffect(() => {
    if (propKeyboardHeight !== undefined) return;
    const handleResize = () => {
      if (window.visualViewport) {
        const heightDiff = Math.max(
          0,
          window.innerHeight - (window.visualViewport.height + window.visualViewport.offsetTop)
        );
        setInternalKeyboardHeight(heightDiff > 150 ? heightDiff : 0);
      }
    };

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleResize);
      window.visualViewport.addEventListener('scroll', handleResize);
    }
    return () => {
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', handleResize);
        window.visualViewport.removeEventListener('scroll', handleResize);
      }
    };
  }, [propKeyboardHeight]);

  const effectiveKeyboardHeight =
    propKeyboardHeight !== undefined ? propKeyboardHeight : internalKeyboardHeight;

  // مرجع لدعم التمرير بالسحب الأفقي (Touch & Drag Scroll)
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);
  const startX = useRef(0);
  const scrollLeft = useRef(0);

  // الاستماع لأحداث لوحة المفاتيح (keydown + beforeinput) وربطها مع محرك الاختصارات
  useEffect(() => {
    const resetModifiers = () => {
      setCtrlActive(false);
      setAltActive(false);
      setShiftActive(false);
      setIsShortcutsDeckExpanded(false);
    };

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const isShiftArrowSelection =
        (shiftActive || isPhysicalModifierActive.shift) &&
        !ctrlActive && !isPhysicalModifierActive.ctrl &&
        !altActive && !isPhysicalModifierActive.alt &&
        e.key.startsWith('Arrow');

      const handled = AndroidShortcutEngine.handleKeyDown(
        e,
        {
          ctrl: ctrlActive || isPhysicalModifierActive.ctrl,
          alt: altActive || isPhysicalModifierActive.alt,
          shift: shiftActive || isPhysicalModifierActive.shift,
        },
        (action) => {
          onExecuteShortcut(action);
          showToastForAction(action);
        },
        mode
      );

      if (handled) {
        if (!isShiftArrowSelection && !isStickyMode) {
          resetModifiers();
        }
      }
    };

    const handleGlobalBeforeInput = (e: InputEvent) => {
      const handled = AndroidShortcutEngine.handleBeforeInput(
        e,
        {
          ctrl: ctrlActive || isPhysicalModifierActive.ctrl,
          alt: altActive || isPhysicalModifierActive.alt,
          shift: shiftActive || isPhysicalModifierActive.shift,
        },
        (action) => {
          onExecuteShortcut(action);
          showToastForAction(action);
        },
        mode
      );

      if (handled) {
        if (!isStickyMode) {
          resetModifiers();
        }
      }
    };

    // الالتقاط في مرحلة Capture لضمان اعتراض الحرف قبل كتابته في المحرر أو الخلية
    window.addEventListener('keydown', handleGlobalKeyDown, true);
    window.addEventListener('beforeinput', handleGlobalBeforeInput as EventListener, true);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
      window.removeEventListener('beforeinput', handleGlobalBeforeInput as EventListener, true);
    };
  }, [ctrlActive, altActive, shiftActive, isPhysicalModifierActive, isStickyMode, mode, onExecuteShortcut]);

  // دوال التمرير بالسحب الأفقي مع حماية تركيز المحرر عند النقر على الأزرار
  const handleMouseDown = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('input, select, textarea, label')) return;
    if (target.closest('button')) {
      e.preventDefault();
    }
    if (!scrollContainerRef.current) return;
    isDragging.current = true;
    startX.current = e.pageX - scrollContainerRef.current.offsetLeft;
    scrollLeft.current = scrollContainerRef.current.scrollLeft;
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging.current || !scrollContainerRef.current) return;
    const x = e.pageX - scrollContainerRef.current.offsetLeft;
    if (Math.abs(x - startX.current) < 4) return;
    e.preventDefault();
    const walk = (x - startX.current) * 1.5;
    scrollContainerRef.current.scrollLeft = scrollLeft.current - walk;
  };

  const handleMouseUp = () => {
    isDragging.current = false;
  };

  // شريط أوراق العمل المدمج لإكسل (+ وأسماء الشيتات)
  const renderExcelSheetSwitcher = () => {
    if (mode !== 'excel' || !sheets || sheets.length === 0) return null;
    return (
      <div className="flex items-center gap-1 shrink-0 border-r border-slate-600 pr-2">
        {sheets.map((s) => {
          const isActive = s.id === activeSheetId;
          return (
            <div
              key={s.id}
              onMouseDown={(e) => {
                if ((e.target as HTMLElement).tagName !== 'INPUT') {
                  e.preventDefault();
                }
              }}
              onClick={() => onSelectSheet?.(s.id)}
              onDoubleClick={() => {
                if (!onRenameSheet) return;
                setEditingSheetId(s.id);
                setTempSheetName(s.name);
              }}
              className={`shrink-0 flex items-center gap-1 px-2 h-[26px] rounded border cursor-pointer transition font-bold text-[10.5px] whitespace-nowrap ${
                isActive
                  ? 'bg-emerald-600 text-white border-emerald-400 shadow-xs'
                  : 'bg-slate-800/90 text-slate-300 hover:bg-slate-700 border-slate-600'
              }`}
              title="انقر للتبديل أو انقر مرتين لإعادة التسمية"
            >
              <SheetIcon className={`w-3 h-3 shrink-0 ${isActive ? 'text-emerald-100' : 'text-emerald-400'}`} />
              {editingSheetId === s.id ? (
                <input
                  type="text"
                  autoFocus
                  value={tempSheetName}
                  onChange={(e) => setTempSheetName(e.target.value)}
                  onBlur={() => {
                    if (tempSheetName.trim()) {
                      onRenameSheet?.(s.id, tempSheetName.trim());
                    }
                    setEditingSheetId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (tempSheetName.trim()) {
                        onRenameSheet?.(s.id, tempSheetName.trim());
                      }
                      setEditingSheetId(null);
                    } else if (e.key === 'Escape') {
                      setEditingSheetId(null);
                    }
                  }}
                  className="w-20 px-1 text-[10.5px] rounded bg-white text-slate-900 outline-none h-[20px]"
                />
              ) : (
                <span className="max-w-[110px] truncate">{s.name}</span>
              )}
            </div>
          );
        })}

        {onAddSheet && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onAddSheet}
            className="shrink-0 w-[26px] h-[26px] flex items-center justify-center rounded bg-emerald-700/80 hover:bg-emerald-600 text-white border border-emerald-500 transition cursor-pointer"
            title="إضافة ورقة عمل جديدة (+)"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  };

  const renderCustomKeyboardStrip = () => {
    if (!showKeyboardTab) return null;
    const activeLayerMeta = KEYBOARD_LAYER_CONFIG[keyboardLayer];
    const controlBtnBase = isDark
      ? 'bg-slate-800 hover:bg-slate-700 active:bg-slate-600 text-slate-100 border-slate-600'
      : 'bg-white hover:bg-slate-200 active:bg-slate-300 text-slate-800 border-slate-300 shadow-2xs';

    const isLettersOrArabicLayer = keyboardLayer === 'letters' || keyboardLayer === 'arabic';
    const threeRowLayerSpec = THREE_ROW_LAYERS[keyboardLayer as ThreeRowLayerId];
    const letterKeyButtonClass = isDark
      ? 'flex-1 min-w-[24px] sm:min-w-[36px] h-[32px] px-0.5 sm:px-2 bg-slate-800 hover:bg-slate-700 active:bg-blue-600 active:text-white text-slate-100 rounded-md font-extrabold text-[15px] sm:text-[17px] leading-none shadow-xs transition-colors duration-100 cursor-pointer flex items-center justify-center shrink-0 border border-slate-600 border-b-2 border-b-slate-950'
      : 'flex-1 min-w-[24px] sm:min-w-[36px] h-[32px] px-0.5 sm:px-2 bg-white hover:bg-sky-50 active:bg-blue-600 active:text-white text-slate-900 rounded-md font-extrabold text-[15px] sm:text-[17px] leading-none shadow-xs transition-colors duration-100 cursor-pointer flex items-center justify-center shrink-0 border border-slate-300 border-b-2 border-b-slate-400/80';
    const symbolThreeRowKeyClass = isDark
      ? 'min-w-[36px] sm:min-w-[44px] h-[32px] px-2.5 bg-slate-800 hover:bg-slate-700 active:bg-blue-600 active:text-white text-slate-100 rounded-md font-extrabold text-[17px] sm:text-[19px] leading-none shadow-xs transition-colors duration-100 cursor-pointer flex items-center justify-center shrink-0 border border-slate-600 border-b-2 border-b-slate-950'
      : 'min-w-[36px] sm:min-w-[44px] h-[32px] px-2.5 bg-white hover:bg-sky-50 active:bg-blue-600 active:text-white text-slate-900 rounded-md font-extrabold text-[17px] sm:text-[19px] leading-none shadow-xs transition-colors duration-100 cursor-pointer flex items-center justify-center shrink-0 border border-slate-300 border-b-2 border-b-slate-400/80';

    const isPredictionBarVisible =
      !isClipboardPanelOpen && isPredictionBarEnabled && isActivelyTyping;
    const stripHeight = isClipboardPanelOpen
      ? '4.0cm'
      : isPredictionBarVisible
      ? '4.85cm'
      : '4.0cm';

    return (
      <div
        dir="ltr"
        data-virtual-keyboard-strip="true"
        className={`fixed left-0 right-0 z-[60] backdrop-blur-md border-t flex flex-col select-none no-print overflow-hidden transition-[height] duration-150 ${
          isDark
            ? 'bg-[#0f172a]/98 border-slate-700 text-slate-100 shadow-2xl'
            : 'bg-gradient-to-b from-sky-50/98 via-slate-100/98 to-sky-100/95 border-sky-200/90 text-slate-900 shadow-xl'
        }`}
        style={{
          height: stripHeight,
          minHeight: stripHeight,
          maxHeight: stripHeight,
          bottom: `calc(1.0cm + ${effectiveKeyboardHeight}px)`,
        }}
        onMouseDown={(e) => e.preventDefault()}
      >
        {/* شريط التنبؤ بالكلمات والاقتراحات الفورية أثناء الكتابة (يظهر أثناء الكتابة ويختفي تلقائياً عند الانتهاء) */}
        {isPredictionBarVisible && (
          <div
            dir={predictionDir}
            data-keyboard-prediction-bar="true"
            className={`w-full flex items-center gap-1.5 px-2 shrink-0 border-b ${
              isDark
                ? 'bg-slate-900/95 border-slate-700/90'
                : 'bg-gradient-to-b from-sky-50 via-sky-100/85 to-blue-100/75 border-sky-200/90'
            }`}
            style={{ height: '0.85cm', minHeight: '0.85cm', maxHeight: '0.85cm' }}
          >
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => hidePredictionBarNow()}
              title="إخفاء شريط التنبؤ الآن"
              className={`shrink-0 h-[23px] px-2 rounded-lg border flex items-center gap-1 text-[10.5px] font-bold transition cursor-pointer ${
                isDark
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : 'bg-gradient-to-b from-amber-100 to-amber-200/80 border-amber-400/90 text-amber-950 shadow-2xs'
              }`}
            >
              <Sparkles className="w-3 h-3 shrink-0" />
              <span className="whitespace-nowrap">
                {activeTypingPrefix ? activeTypingPrefix : 'تنبؤ'}
              </span>
            </button>

            <div className="flex-1 flex items-center gap-1.5 overflow-x-auto scrollbar-none touch-pan-x py-0.5">
              {typingSuggestions.length > 0 ? (
                typingSuggestions.map((s, idx) => {
                  const isTop = idx === 0;
                  const isFormula = s.source === 'formula';
                  return (
                    <React.Fragment key={`${s.text}-${idx}`}>
                      {idx > 0 && (
                        <span
                          aria-hidden="true"
                          className={`w-px h-3.5 shrink-0 ${isDark ? 'bg-slate-700' : 'bg-sky-300/70'}`}
                        />
                      )}
                      <button
                        type="button"
                        tabIndex={-1}
                        dir={isFormula ? 'ltr' : predictionDir}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => applyPredictedSuggestion(s)}
                        className={`shrink-0 h-[24px] px-2.5 rounded-lg border text-[12px] leading-none flex items-center justify-center whitespace-nowrap transition-all duration-100 cursor-pointer active:scale-95 ${
                          isFormula
                            ? isDark
                              ? 'font-mono bg-emerald-950/80 border-emerald-600 text-emerald-200 font-bold'
                              : 'font-mono bg-emerald-50 border-emerald-300 hover:bg-emerald-100 text-emerald-900 font-bold'
                            : isTop
                            ? isDark
                              ? 'bg-amber-500/25 border-amber-400/80 text-amber-100 font-extrabold shadow-xs'
                              : 'bg-gradient-to-b from-amber-50 via-yellow-50 to-amber-100 border-amber-400 text-amber-950 font-extrabold shadow-2xs'
                            : isDark
                            ? 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-100 font-semibold'
                            : 'bg-white hover:bg-sky-50 active:bg-blue-600 active:text-white border-slate-300/85 text-slate-800 font-semibold shadow-2xs'
                        }`}
                      >
                        {s.displayText || s.text}
                      </button>
                    </React.Fragment>
                  );
                })
              ) : (
                <span className={`text-[11px] px-1 whitespace-nowrap ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  ابدأ بالكتابة لعرض اقتراحات الكلمات...
                </span>
              )}
            </div>
          </div>
        )}

        {isClipboardPanelOpen ? (
          <div
            dir="rtl"
            data-keyboard-clipboard-panel="true"
            className={`w-full flex flex-col shrink-0 overflow-hidden ${
              isDark
                ? 'bg-slate-900/98 text-slate-100'
                : 'bg-gradient-to-b from-sky-50 via-blue-50/70 to-sky-100/75 text-slate-900'
            }`}
            style={{ height: '4.0cm', minHeight: '4.0cm', maxHeight: '4.0cm' }}
          >
            {/* شريط رأس حافظة النصوص المنسوخة */}
            <div
              className={`w-full flex items-center justify-between gap-2 px-2.5 h-[26px] shrink-0 border-b ${
                isDark ? 'border-slate-700/90 bg-slate-950/60' : 'border-sky-200/90 bg-white/75'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <ClipboardList className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-amber-400' : 'text-sky-600'}`} />
                <span className="text-[11px] font-extrabold truncate">حافظة النصوص المنسوخة</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[9.5px] font-black ${
                    isDark ? 'bg-slate-800 text-sky-300' : 'bg-sky-100 text-sky-800 border border-sky-200'
                  }`}
                >
                  {clipboardItems.length}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void syncFromSystemClipboard()}
                  title="جلب آخر نص منسوخ من النظام"
                  className={`h-[20px] px-2 rounded-md border flex items-center gap-1 text-[10px] font-bold transition cursor-pointer ${
                    isDark
                      ? 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-sky-300'
                      : 'bg-[#eef3f9] hover:bg-sky-100 border-slate-300 text-sky-800'
                  }`}
                >
                  <RefreshCw className="w-2.5 h-2.5 shrink-0" />
                  <span>تحديث</span>
                </button>

                {clipboardItems.some((item) => !item.pinned) && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setClipboardItems(clearUnpinnedClipboardHistory())}
                    title="مسح العناصر غير المثبّتة"
                    className={`h-[20px] px-2 rounded-md border flex items-center gap-1 text-[10px] font-bold transition cursor-pointer ${
                      isDark
                        ? 'bg-rose-950/70 hover:bg-rose-900 border-rose-800 text-rose-300'
                        : 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700'
                    }`}
                  >
                    <Trash2 className="w-2.5 h-2.5 shrink-0" />
                    <span>مسح</span>
                  </button>
                )}

                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setIsClipboardPanelOpen(false)}
                  title="العودة إلى أزرار لوحة المفاتيح"
                  className={`h-[20px] px-2 rounded-md border flex items-center gap-1 text-[10px] font-bold transition cursor-pointer ${
                    isDark
                      ? 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-200'
                      : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                  }`}
                >
                  <X className="w-3 h-3 shrink-0" />
                  <span>المفاتيح</span>
                </button>
              </div>
            </div>

            {/* قائمة النصوص المنسوخة للصق الفوري */}
            <div className="flex-1 overflow-y-auto px-2 py-1">
              {clipboardItems.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {clipboardItems.map((item) => (
                    <div
                      key={item.id}
                      className={`group flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg border transition ${
                        item.pinned
                          ? isDark
                            ? 'bg-amber-950/35 border-amber-500/60'
                            : 'bg-gradient-to-l from-amber-50/90 to-white border-amber-300/90 shadow-2xs'
                          : isDark
                          ? 'bg-slate-800/90 hover:bg-slate-700/90 border-slate-700'
                          : 'bg-white hover:bg-sky-50 border-slate-300/80 shadow-2xs'
                      }`}
                    >
                      <button
                        type="button"
                        tabIndex={-1}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handlePasteClipboardItem(item.text)}
                        title="اضغط للصق النص مباشرة عند موضع المؤشر"
                        className="flex-1 min-w-0 text-right cursor-pointer"
                      >
                        <div
                          dir="auto"
                          className={`text-[11px] font-semibold leading-tight truncate ${
                            isDark ? 'text-slate-100' : 'text-slate-800'
                          }`}
                        >
                          {item.text.replace(/\s+/g, ' ').trim()}
                        </div>
                        <div className={`text-[9px] mt-0.5 flex items-center gap-1.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          <span>{formatClipboardTimeAgo(item.createdAt)}</span>
                          {item.pinned && <span className="text-amber-600 dark:text-amber-400 font-bold">مثبّت</span>}
                        </div>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          tabIndex={-1}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setClipboardItems(togglePinClipboardItem(item.id))}
                          title={item.pinned ? 'إلغاء التثبيت' : 'تثبيت النص في الحافظة'}
                          className={`p-1 rounded transition cursor-pointer ${
                            item.pinned
                              ? 'text-amber-500 bg-amber-500/15'
                              : isDark
                              ? 'text-slate-400 hover:text-amber-300 hover:bg-slate-700'
                              : 'text-slate-400 hover:text-amber-600 hover:bg-amber-50'
                          }`}
                        >
                          <Pin className={`w-3 h-3 ${item.pinned ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          tabIndex={-1}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setClipboardItems(removeClipboardHistoryItem(item.id))}
                          title="حذف من الحافظة"
                          className={`p-1 rounded transition cursor-pointer ${
                            isDark
                              ? 'text-slate-400 hover:text-rose-300 hover:bg-rose-950/60'
                              : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                          }`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-1 text-center py-1">
                  <span className={`text-[11px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                    لا توجد نصوص منسوخة في الحافظة حتى الآن
                  </span>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void syncFromSystemClipboard()}
                    className={`px-2.5 py-0.5 rounded-md border text-[10px] font-bold cursor-pointer ${
                      isDark
                        ? 'bg-slate-800 border-slate-600 text-sky-300 hover:bg-slate-700'
                        : 'bg-white border-sky-300 text-sky-700 hover:bg-sky-50'
                    }`}
                  >
                    جلب النص المنسوخ من حافظة الجهاز
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div
            data-keyboard-rows-container="true"
            className="w-full flex flex-col m-0 p-0 gap-0 shrink-0 scroll-smooth touch-pan-x touch-pan-y"
            style={{
              height: '4.0cm',
              minHeight: '4.0cm',
              maxHeight: '4.0cm',
              overflowY: 'auto',
              overflowX: 'auto',
              WebkitOverflowScrolling: 'touch',
            }}
          >
            {threeRowLayerSpec.rows.map((rowSpec, rowIdx) => (
              <div
                key={`${keyboardLayer}-row-${rowIdx}`}
                dir={rowSpec.dir}
                className={`w-full flex items-center flex-nowrap overflow-x-auto scroll-smooth scrollbar-none touch-pan-x shrink-0 m-0 py-0 ${
                  isLettersOrArabicLayer
                    ? 'gap-1 px-1 sm:px-1.5'
                    : 'gap-1.5 px-1.5 sm:px-2'
                }`}
                style={{
                  height: '1.0cm',
                  minHeight: '1.0cm',
                  maxHeight: '1.0cm',
                  boxSizing: 'border-box',
                  WebkitOverflowScrolling: 'touch',
                }}
              >
                {rowSpec.keys.map((ch, idx) => {
                  const displayChar =
                    keyboardLayer === 'letters'
                      ? (shiftActive || isCapsLock ? ch.toUpperCase() : ch.toLowerCase())
                      : ch;
                  const shortcutHint = (ctrlActive || isPhysicalModifierActive.ctrl)
                    ? AndroidShortcutEngine.getShortcutHintForChar(displayChar)
                    : null;
                  return (
                    <button
                      key={`${keyboardLayer}-r${rowIdx}-${idx}-${ch}`}
                      type="button"
                      tabIndex={-1}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleVirtualKeyClick(displayChar)}
                      className={`${isLettersOrArabicLayer ? letterKeyButtonClass : symbolThreeRowKeyClass} ${
                        shortcutHint
                          ? 'ring-2 ring-amber-400 bg-amber-950/80 text-amber-200 border-amber-400 shadow-xs'
                          : ''
                      }`}
                      title={shortcutHint ? `اختصار: ${shortcutHint}` : undefined}
                    >
                      <div className="relative flex flex-col items-center justify-center w-full h-full">
                        <span className="text-[15px] sm:text-[17px] font-extrabold leading-none">{displayChar}</span>
                        {shortcutHint && (
                          <span className="absolute -top-1 px-1 bg-amber-500 text-slate-950 text-[7px] font-black rounded-full leading-none scale-90 whitespace-nowrap shadow-xs select-none">
                            {shortcutHint.split(' ')[0]}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}

            {/* Row 4: Control & Function Keys (1.0cm fixed height inside 4.0cm container) */}
            <div
              dir="ltr"
              className={`w-full flex items-center justify-between flex-nowrap gap-1 sm:gap-1.5 overflow-x-auto scroll-smooth scrollbar-none touch-pan-x px-2 m-0 py-0 shrink-0 border-t ${
                isDark ? 'border-slate-700/80' : 'border-sky-200/90'
              }`}
              style={{
                height: '1.0cm',
                minHeight: '1.0cm',
                maxHeight: '1.0cm',
                boxSizing: 'border-box',
                WebkitOverflowScrolling: 'touch',
              }}
            >
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setCtrlActive((prev) => !prev)}
                className={`flex-1 min-w-max flex items-center justify-center whitespace-nowrap px-2 sm:px-2.5 h-[30px] rounded-md font-bold text-[10.5px] sm:text-[11px] transition-colors duration-100 cursor-pointer shrink-0 border ${
                  ctrlActive
                    ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-md'
                    : controlBtnBase
                }`}
              >
                CTRL
              </button>

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setAltActive((prev) => !prev)}
            className={`flex-1 min-w-max flex items-center justify-center whitespace-nowrap px-2 sm:px-2.5 h-[30px] rounded-md font-bold text-[10.5px] sm:text-[11px] transition-colors duration-100 cursor-pointer shrink-0 border ${
              altActive
                ? 'bg-sky-500 text-slate-950 border-sky-300 shadow-md'
                : controlBtnBase
            }`}
          >
            ALT
          </button>

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setShiftActive((prev) => !prev)}
            className={`flex-1 min-w-max flex items-center justify-center whitespace-nowrap px-2 sm:px-2.5 h-[30px] rounded-md font-bold text-[10.5px] sm:text-[11px] transition-colors duration-100 cursor-pointer shrink-0 border ${
              shiftActive
                ? 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-md'
                : controlBtnBase
            }`}
          >
            SHIFT
          </button>

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              if (deleteActivePointerIdRef.current !== null) return;
              deleteActivePointerIdRef.current = e.pointerId;
              deleteSuppressClickRef.current = true;
              if (deleteSuppressTimerRef.current !== null) {
                window.clearTimeout(deleteSuppressTimerRef.current);
                deleteSuppressTimerRef.current = null;
              }
              handleVirtualDeleteClick();
            }}
            onPointerUp={(e) => {
              if (deleteActivePointerIdRef.current === e.pointerId) {
                deleteActivePointerIdRef.current = null;
              }
              if (deleteSuppressTimerRef.current !== null) {
                window.clearTimeout(deleteSuppressTimerRef.current);
              }
              deleteSuppressTimerRef.current = window.setTimeout(() => {
                deleteSuppressClickRef.current = false;
                deleteSuppressTimerRef.current = null;
              }, 250);
            }}
            onPointerCancel={(e) => {
              if (deleteActivePointerIdRef.current === e.pointerId) {
                deleteActivePointerIdRef.current = null;
              }
              if (deleteSuppressTimerRef.current !== null) {
                window.clearTimeout(deleteSuppressTimerRef.current);
              }
              deleteSuppressTimerRef.current = window.setTimeout(() => {
                deleteSuppressClickRef.current = false;
                deleteSuppressTimerRef.current = null;
              }, 250);
            }}
            onPointerLeave={(e) => {
              if (deleteActivePointerIdRef.current === e.pointerId) {
                deleteActivePointerIdRef.current = null;
                if (deleteSuppressTimerRef.current !== null) {
                  window.clearTimeout(deleteSuppressTimerRef.current);
                }
                deleteSuppressTimerRef.current = window.setTimeout(() => {
                  deleteSuppressClickRef.current = false;
                  deleteSuppressTimerRef.current = null;
                }, 250);
              }
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (deleteSuppressClickRef.current) {
                deleteSuppressClickRef.current = false;
                if (deleteSuppressTimerRef.current !== null) {
                  window.clearTimeout(deleteSuppressTimerRef.current);
                  deleteSuppressTimerRef.current = null;
                }
                return;
              }
              handleVirtualDeleteClick();
            }}
            aria-label="حذف"
            title={
              mode === 'excel'
                ? `مسح محتوى الخلية أو النطاق المحدد (${selectedCell || 'الخلية النشطة'})`
                : (ctrlActive || isPhysicalModifierActive.ctrl)
                ? 'حذف الكلمة السابقة بالكامل (Ctrl+Backspace)'
                : hasActiveSelection
                ? 'حذف النص أو النطاق المحدد بالكامل'
                : 'حذف الحرف السابق أو التحديد (استجابة فورية بضغطة واحدة)'
            }
            className={`flex-1 min-w-max flex items-center justify-center gap-1 whitespace-nowrap px-2 sm:px-2.5 h-[30px] rounded-md text-[10.5px] sm:text-[11px] transition-all duration-100 cursor-pointer shrink-0 border active:scale-95 touch-manipulation select-none ${
              (mode === 'excel' ? Boolean(selectedCell) : hasActiveSelection)
                ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-400 font-black shadow-md ring-2 ring-rose-400/90 scale-[1.04]'
                : isDark
                ? 'bg-rose-950/70 hover:bg-rose-900 active:bg-rose-800 text-rose-300 border-rose-800/80 font-bold'
                : 'bg-rose-100 hover:bg-rose-200 active:bg-rose-300 text-rose-700 border-rose-300 font-bold'
            }`}
          >
            <Delete className="w-3.5 h-3.5 shrink-0" />
            <span>
              {(ctrlActive || isPhysicalModifierActive.ctrl) && mode === 'word'
                ? 'حذف كلمة'
                : 'DELETE'}
            </span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              if (enterActivePointerIdRef.current !== null) return;
              enterActivePointerIdRef.current = e.pointerId;
              enterSuppressClickRef.current = true;
              if (enterSuppressTimerRef.current !== null) {
                window.clearTimeout(enterSuppressTimerRef.current);
                enterSuppressTimerRef.current = null;
              }
              handleVirtualEnterClick();
            }}
            onPointerUp={(e) => {
              if (enterActivePointerIdRef.current === e.pointerId) {
                enterActivePointerIdRef.current = null;
              }
              if (enterSuppressTimerRef.current !== null) {
                window.clearTimeout(enterSuppressTimerRef.current);
              }
              enterSuppressTimerRef.current = window.setTimeout(() => {
                enterSuppressClickRef.current = false;
                enterSuppressTimerRef.current = null;
              }, 250);
            }}
            onPointerCancel={(e) => {
              if (enterActivePointerIdRef.current === e.pointerId) {
                enterActivePointerIdRef.current = null;
              }
              if (enterSuppressTimerRef.current !== null) {
                window.clearTimeout(enterSuppressTimerRef.current);
              }
              enterSuppressTimerRef.current = window.setTimeout(() => {
                enterSuppressClickRef.current = false;
                enterSuppressTimerRef.current = null;
              }, 250);
            }}
            onPointerLeave={(e) => {
              if (enterActivePointerIdRef.current === e.pointerId) {
                enterActivePointerIdRef.current = null;
                if (enterSuppressTimerRef.current !== null) {
                  window.clearTimeout(enterSuppressTimerRef.current);
                }
                enterSuppressTimerRef.current = window.setTimeout(() => {
                  enterSuppressClickRef.current = false;
                  enterSuppressTimerRef.current = null;
                }, 250);
              }
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (enterSuppressClickRef.current) {
                enterSuppressClickRef.current = false;
                if (enterSuppressTimerRef.current !== null) {
                  window.clearTimeout(enterSuppressTimerRef.current);
                  enterSuppressTimerRef.current = null;
                }
                return;
              }
              handleVirtualEnterClick();
            }}
            aria-label="إدخال"
            title={
              mode === 'excel'
                ? altActive
                  ? 'سطر جديد داخل الخلية (Alt+Enter)'
                  : shiftActive
                  ? 'الانتقال للصف الأعلى (Shift+Enter)'
                  : 'الانتقال للصف الأسفل (Enter)'
                : (ctrlActive || isPhysicalModifierActive.ctrl)
                ? 'إدراج فاصل صفحات جديد (Ctrl+Enter)'
                : (shiftActive || isPhysicalModifierActive.shift)
                ? 'فاصل أسطر مرن (Shift+Enter)'
                : 'فقرة جديدة (Enter)'
            }
            className={`flex-1 min-w-max flex items-center justify-center gap-1 whitespace-nowrap px-2.5 sm:px-3 h-[30px] border rounded-md font-bold text-[10.5px] sm:text-[11px] transition-all duration-100 cursor-pointer shrink-0 active:scale-95 touch-manipulation select-none ${
              (ctrlActive || isPhysicalModifierActive.ctrl) && mode === 'word'
                ? 'bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-slate-950 border-amber-400 font-black'
                : 'bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white border-blue-500'
            }`}
          >
            <CornerDownLeft className="w-3.5 h-3.5 shrink-0" />
            <span>
              {(ctrlActive || isPhysicalModifierActive.ctrl) && mode === 'word'
                ? 'فاصل صفحة'
                : (shiftActive || isPhysicalModifierActive.shift) && mode === 'word'
                ? 'سطر مرن'
                : 'ENTER'}
            </span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={handleInsertSpace}
            onTouchStart={(e) => {
              e.stopPropagation();
            }}
            aria-label="مسافة"
            title="إدراج مسافة (Space)"
            className="px-6 py-1.5 min-w-[96px] h-[30px] flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer rounded-md bg-white active:bg-slate-200 text-slate-800 text-xs font-bold border border-slate-300 shadow-xs select-none"
          >
            مسافة ␣
          </button>

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setIsCapsLock((prev) => !prev)}
            className={`flex-1 min-w-max flex items-center justify-center whitespace-nowrap px-2 sm:px-2.5 h-[30px] rounded-md font-bold text-[10.5px] sm:text-[11px] transition-colors duration-100 cursor-pointer shrink-0 border ${
              isCapsLock
                ? 'bg-indigo-600 text-white border-indigo-400 shadow-sm'
                : controlBtnBase
            }`}
          >
            CAPS LOCK
          </button>

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleVirtualTabClick}
            aria-label="جدولة"
            title={
              mode === 'excel'
                ? shiftActive
                  ? 'الانتقال للخلية السابقة (Shift+Tab)'
                  : 'الانتقال للخلية التالية (Tab)'
                : 'إدراج مسافة جدولة (Tab)'
            }
            className={`flex-1 min-w-max flex items-center justify-center whitespace-nowrap px-2 sm:px-2.5 h-[30px] rounded-md font-bold text-[10.5px] sm:text-[11px] transition-colors duration-100 cursor-pointer shrink-0 border ${controlBtnBase}`}
          >
            TAB
          </button>

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setIsClipboardPanelOpen((prev) => {
                const next = !prev;
                if (next) hidePredictionBarNow();
                return next;
              });
            }}
            dir="rtl"
            className={`flex-1 min-w-max flex items-center justify-center gap-1 whitespace-nowrap px-2 sm:px-2.5 h-[30px] rounded-md font-bold text-[10.5px] sm:text-[11px] transition-colors duration-100 cursor-pointer shrink-0 border shadow-xs ${
              isClipboardPanelOpen
                ? 'bg-gradient-to-b from-amber-300 to-amber-400 text-slate-950 border-amber-500 shadow-md font-black'
                : controlBtnBase
            }`}
            title="فتح حافظة النصوص المنسوخة للصق الفوري"
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
            <span>الحافظة</span>
            {clipboardItems.length > 0 && (
              <span
                className={`px-1 rounded-full text-[9px] font-black leading-tight ${
                  isClipboardPanelOpen
                    ? 'bg-slate-900/15 text-slate-950'
                    : isDark
                    ? 'bg-sky-500/25 text-sky-300'
                    : 'bg-sky-100 text-sky-800'
                }`}
              >
                {clipboardItems.length}
              </span>
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setIsClipboardPanelOpen(false);
              cycleKeyboardLayer();
            }}
            dir="rtl"
            className={`flex-1 min-w-max flex items-center justify-center gap-1 whitespace-nowrap px-2 sm:px-2.5 h-[30px] rounded-md font-bold text-[10.5px] sm:text-[11px] transition-colors duration-100 cursor-pointer shrink-0 border shadow-xs ${
              isDark ? activeLayerMeta.badgeClassDark : activeLayerMeta.badgeClassLight
            }`}
            title="تبديل الطبقة (حروف ⇄ رياضيات ⇄ أشكال ⇄ علامات ترقيم)"
          >
            <span>{activeLayerMeta.label}</span>
          </button>
        </div>
          </div>
        )}
      </div>
    );
  };

  const isShortcutsModeActive =
    ctrlActive ||
    altActive ||
    shiftActive ||
    isPhysicalModifierActive.ctrl ||
    isPhysicalModifierActive.alt ||
    isShortcutsDeckExpanded;

  const renderShortcutsModeDeck = () => {
    if (!isShortcutsModeActive) return null;

    const isPredictionBarVisible =
      !isClipboardPanelOpen && isPredictionBarEnabled && isActivelyTyping;
    const keyboardStripOffset = showKeyboardTab
      ? isClipboardPanelOpen
        ? '4.0cm'
        : isPredictionBarVisible
        ? '4.85cm'
        : '4.0cm'
      : '0cm';

    return (
      <div
        dir="rtl"
        style={{ bottom: `calc(1.0cm + ${keyboardStripOffset} + ${effectiveKeyboardHeight}px)` }}
        className="fixed left-0 right-0 z-[55] bg-slate-900/98 backdrop-blur-md border-t border-b border-amber-500/60 shadow-2xl px-2.5 py-1.5 flex items-center justify-between gap-2 overflow-x-auto scrollbar-none select-none no-print transition-all duration-150 animate-in fade-in slide-in-from-bottom-2"
      >
        {/* مؤشر حالة الوضع النشط */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold text-[10.5px]">
            <Zap className="w-3.5 h-3.5 text-amber-400 animate-pulse shrink-0" />
            <span className="hidden sm:inline">وضع الاختصارات:</span>
            <div className="flex items-center gap-1" dir="ltr">
              {(ctrlActive || isPhysicalModifierActive.ctrl) && (
                <span className="px-1.5 py-0.2 rounded bg-amber-500 text-slate-950 font-black text-[9.5px] shadow-xs">
                  CTRL {isPhysicalModifierActive.ctrl && '⌨'}
                </span>
              )}
              {(altActive || isPhysicalModifierActive.alt) && (
                <span className="px-1.5 py-0.2 rounded bg-sky-500 text-slate-950 font-black text-[9.5px] shadow-xs">
                  ALT {isPhysicalModifierActive.alt && '⌨'}
                </span>
              )}
              {(shiftActive || isPhysicalModifierActive.shift) && (
                <span className="px-1.5 py-0.2 rounded bg-emerald-500 text-slate-950 font-black text-[9.5px] shadow-xs">
                  SHIFT
                </span>
              )}
            </div>
          </div>

          {/* زر تثبيت الوضع (Sticky Mode) */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setIsStickyMode((prev) => !prev)}
            className={`flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold border transition cursor-pointer shrink-0 ${
              isStickyMode
                ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-sm font-black'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 border-slate-600'
            }`}
            title="تثبيت وضع الاختصارات لتنفيذ أكثر من اختصار متتالي دون إغلاق الوضع تلقائياً"
          >
            <Pin className={`w-3 h-3 ${isStickyMode ? 'rotate-45' : ''}`} />
            <span>{isStickyMode ? 'مثبّت 📌' : 'تثبيت'}</span>
          </button>
        </div>

        {/* أزرار الإجراءات السريعة الفورية */}
        <div className="flex items-center gap-1 shrink-0 overflow-x-auto">
          {mode === 'word' ? (
            <>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('undo')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="تراجع (Ctrl + Z)"
              >
                <Undo className="w-3 h-3 text-amber-400" />
                <span>تراجع</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('redo')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="إعادة (Ctrl + Y)"
              >
                <Redo className="w-3 h-3 text-amber-400" />
                <span>إعادة</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('save')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-600 transition cursor-pointer shrink-0"
                title="حفظ المستند (Ctrl + S)"
              >
                <Save className="w-3 h-3 text-emerald-400" />
                <span>حفظ</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('copy')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="نسخ (Ctrl + C)"
              >
                <Copy className="w-3 h-3 text-sky-400" />
                <span>نسخ</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('paste')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="لصق (Ctrl + V)"
              >
                <Clipboard className="w-3 h-3 text-sky-400" />
                <span>لصق</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('cut')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-rose-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="قص (Ctrl + X)"
              >
                <Scissors className="w-3 h-3 text-rose-400" />
                <span>قص</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('selectAll')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-purple-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="تحديد الكل (Ctrl + A)"
              >
                <Maximize2 className="w-3 h-3 text-purple-400" />
                <span>الكل</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('bold')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-black bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="عريض (Ctrl + B)"
              >
                <Bold className="w-3 h-3 text-indigo-400" />
                <span>عريض</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('italic')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-600 transition cursor-pointer shrink-0 italic"
                title="مائل (Ctrl + I)"
              >
                <Italic className="w-3 h-3 text-indigo-400" />
                <span>مائل</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('underline')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-600 transition cursor-pointer shrink-0 underline"
                title="تسطير (Ctrl + U)"
              >
                <Underline className="w-3 h-3 text-indigo-400" />
                <span>تسطير</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('pageBreak')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-teal-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="فاصل صفحات فوري (Ctrl + Enter)"
              >
                <FileText className="w-3 h-3 text-teal-400" />
                <span>فاصل صفحات</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('print')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="طباعة ومعاينة (Ctrl + P)"
              >
                <Printer className="w-3 h-3" />
                <span>طباعة</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('find')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="بحث في المستند (Ctrl + F)"
              >
                <Search className="w-3 h-3" />
                <span>بحث</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('excelAutoSum')}
                className="flex items-center gap-1 px-2.5 h-[24px] rounded text-[10px] font-bold bg-emerald-900/90 hover:bg-emerald-800 text-emerald-200 border border-emerald-500 transition cursor-pointer shrink-0"
                title="دالة الجمع التلقائي (Alt + =)"
              >
                <Sigma className="w-3.5 h-3.5 text-emerald-400" />
                <span>AutoSum</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('undo')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="تراجع (Ctrl + Z)"
              >
                <Undo className="w-3 h-3 text-amber-400" />
                <span>تراجع</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('redo')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="إعادة (Ctrl + Y)"
              >
                <Redo className="w-3 h-3 text-amber-400" />
                <span>إعادة</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('save')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-emerald-950/80 hover:bg-emerald-900 text-emerald-300 border border-emerald-600 transition cursor-pointer shrink-0"
                title="حفظ المصنف (Ctrl + S)"
              >
                <Save className="w-3 h-3 text-emerald-400" />
                <span>حفظ</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('copy')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="نسخ (Ctrl + C)"
              >
                <Copy className="w-3 h-3 text-sky-400" />
                <span>نسخ</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('paste')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="لصق (Ctrl + V)"
              >
                <Clipboard className="w-3 h-3 text-sky-400" />
                <span>لصق</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('clearCell')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-rose-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="مسح محتوى الخلية (Delete)"
              >
                <Trash2 className="w-3 h-3 text-rose-400" />
                <span>مسح</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('excelFormatCells')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="تنسيق الخلايا والأرقام (Ctrl + 1)"
              >
                <Table className="w-3 h-3 text-indigo-400" />
                <span>تنسيق الخلايا</span>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => triggerShortcutAction('excelNewLineInCell')}
                className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-teal-300 border border-slate-600 transition cursor-pointer shrink-0"
                title="سطر جديد داخل الخلية (Alt + Enter)"
              >
                <CornerDownLeft className="w-3 h-3 text-teal-400" />
                <span>سطر جديد</span>
              </button>
            </>
          )}
        </div>

        {/* أدوات الإغلاق ودليل الاختصارات */}
        <div className="flex items-center gap-1 shrink-0">
          {onToggleKeyboard && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onToggleKeyboard}
              className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-teal-300 border border-slate-600 transition cursor-pointer shrink-0"
              title="دليل واختصارات لوحة المفاتيح الكامل (F1)"
            >
              <HelpCircle className="w-3 h-3" />
              <span className="hidden sm:inline">الدليل</span>
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setCtrlActive(false);
              setAltActive(false);
              setShiftActive(false);
              setIsShortcutsDeckExpanded(false);
            }}
            className="p-1 rounded hover:bg-rose-950/80 text-slate-400 hover:text-rose-300 transition cursor-pointer shrink-0 border border-transparent hover:border-rose-800"
            title="إلغاء وضع الاختصارات والخروج (Esc)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  // الوضع المضغوط عند إخفاء الأشرطة: يبقي زر إظهار الأشرطة ومفتاح لوحة المفاتيح ومفتاح كيبورد النظام عند الحاجة بارتفاع 1.0cm
  if (isBarsHidden) {
    return (
      <>
        {renderShortcutsModeDeck()}
        {executedShortcutToast && (
          <div
            dir="rtl"
            className="fixed top-14 left-1/2 -translate-x-1/2 z-[160] px-4 py-2 bg-slate-900/95 text-white border border-amber-400/90 rounded-full shadow-2xl flex items-center gap-2 text-xs font-bold animate-in fade-in zoom-in-95 pointer-events-none select-none backdrop-blur-sm"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            <span>تم تنفيذ الاختصار:</span>
            <span className="text-amber-300">{executedShortcutToast.label}</span>
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          </div>
        )}
        <div
          id="unified-status-bar"
          ref={scrollContainerRef}
          dir="rtl"
          style={{
            height: '1.0cm',
            minHeight: '1.0cm',
            maxHeight: '1.0cm',
            bottom: `${effectiveKeyboardHeight}px`,
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className="bottom-ribbon-container fixed left-0 right-0 z-50 bg-gradient-to-r from-sky-50 via-blue-50 to-sky-100 dark:from-slate-900 dark:via-blue-950 dark:to-slate-900 text-slate-800 dark:text-slate-100 border-t border-sky-200 dark:border-sky-900 border-b-2 border-b-sky-600 rounded-t-2xl flex items-center justify-between flex-nowrap overflow-x-auto scrollbar-none px-3.5 gap-2 select-none shadow-2xl touch-pan-x transition-colors duration-150 no-print"
        >
          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleBarsHidden && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onToggleBarsHidden}
                className="flex items-center gap-1 px-2.5 h-[26px] rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] shadow transition-colors duration-100 active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
                title="إظهار شريط التبويبات والأدوات السفلية وإخفاء لوحات المفاتيح"
              >
                <ChevronUp className="w-3.5 h-3.5" />
                <span>إظهار الأشرطة</span>
              </button>
            )}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleToggleCustomKeyboard}
              className={`flex items-center gap-1 px-2.5 h-[26px] rounded text-[10.5px] font-bold border transition-colors duration-100 cursor-pointer shrink-0 whitespace-nowrap ${
                showKeyboardTab
                  ? 'bg-indigo-600 text-white border-indigo-400 shadow-md'
                  : 'bg-slate-800 hover:bg-slate-700 text-indigo-300 border-slate-600'
              }`}
              title={
                showKeyboardTab
                  ? 'إغلاق الكيبورد الملحق واستعادة لوحة النظام/الأشرطة'
                  : 'تفعيل الكيبورد الملحق وإخفاء لوحة مفاتيح أندرويد الافتراضية'
              }
            >
              <Keyboard className="w-3.5 h-3.5 text-indigo-300" />
              <span>لوحة المفاتيح</span>
            </button>
            {onActivateSystemKeyboard && activeInputSurface !== 'system_keyboard' && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onActivateSystemKeyboard()}
                className="flex items-center gap-1 px-2 h-[26px] rounded text-[10px] font-bold border bg-slate-800 hover:bg-slate-700 text-emerald-300 border-slate-600 transition-colors duration-100 cursor-pointer shrink-0 whitespace-nowrap"
                title="التبديل المباشر إلى لوحة مفاتيح أندرويد الافتراضية"
              >
                <Smartphone className="w-3 h-3 text-emerald-400" />
                <span>لوحة النظام</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {mode === 'excel' && selectedCell && (
              <span className="px-2 h-[24px] inline-flex items-center rounded bg-emerald-950/90 border border-emerald-700 text-[10.5px] font-mono font-bold text-emerald-300 shrink-0">
                {selectedCell}
              </span>
            )}
            <span className="flex items-center gap-1 px-2 h-[24px] rounded bg-slate-800 border border-slate-600 text-[10px] font-bold text-slate-300 whitespace-nowrap shrink-0">
              {mode === 'word' ? <FileText className="w-3 h-3 text-sky-400" /> : <Table className="w-3 h-3 text-emerald-400" />}
              <span>{mode === 'word' ? 'Word' : 'Excel'}</span>
            </span>
          </div>
        </div>
        {renderCustomKeyboardStrip()}
      </>
    );
  }

  const hasRightSection = Boolean(onToggleBarsHidden) || (mode === 'excel' && sheets && sheets.length > 0);

  return (
    <>
      {renderShortcutsModeDeck()}
      {executedShortcutToast && (
        <div
          dir="rtl"
          className="fixed top-14 left-1/2 -translate-x-1/2 z-[160] px-4 py-2 bg-slate-900/95 text-white border border-amber-400/90 rounded-full shadow-2xl flex items-center gap-2 text-xs font-bold animate-in fade-in zoom-in-95 pointer-events-none select-none backdrop-blur-sm"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          <span>تم تنفيذ الاختصار:</span>
          <span className="text-amber-300">{executedShortcutToast.label}</span>
          <Check className="w-3.5 h-3.5 text-emerald-400" />
        </div>
      )}
      <div
        id="unified-status-bar"
        ref={scrollContainerRef}
        dir="rtl"
        style={{
          height: '1.0cm',
          minHeight: '1.0cm',
          maxHeight: '1.0cm',
          bottom: `${effectiveKeyboardHeight}px`,
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className="bottom-ribbon-container fixed left-0 right-0 z-50 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-800 dark:text-slate-100 border-t border-slate-200/90 dark:border-slate-800/90 rounded-t-xl flex items-center justify-between flex-nowrap overflow-x-auto scrollbar-none px-3.5 gap-2.5 select-none shadow-2xl touch-pan-x cursor-grab active:cursor-grabbing transition-colors duration-150 no-print"
      >
      {/* القسم الأيمن: زر الطي اليدوي + أوراق إكسل (+ وأسماء الشيتات) */}
      {hasRightSection && (
        <div className="flex items-center gap-2 shrink-0">
          {onToggleBarsHidden && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onToggleBarsHidden}
              className="flex items-center gap-1 px-2.5 h-[26px] rounded bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-600 text-[10.5px] font-bold transition cursor-pointer shrink-0"
              title="طَي شريط التبويبات وشريط الحالة مؤقتاً لتوسيع مساحة الكتابة"
            >
              <ChevronDown className="w-3.5 h-3.5" />
              <span>طَي الأشرطة</span>
            </button>
          )}

          {renderExcelSheetSwitcher()}
        </div>
      )}

      {/* القسم الأوسط: مؤشر الخلية النشطة والصفحات والكلمات وحالة الحفظ ووضع العرض وأدوات التحكم */}
      <div className="flex items-center gap-2 shrink-0">
        {mode === 'excel' && selectedCell && (
          <span
            className="inline-flex items-center gap-1 px-2 h-[24px] rounded bg-emerald-950/90 border border-emerald-600 text-[10.5px] font-mono font-bold text-emerald-300 whitespace-nowrap shrink-0"
            title="مؤشر الخلية النشطة"
          >
            <span className="text-[9.5px] font-sans text-emerald-400">خلية:</span>
            <span>{selectedCell}</span>
          </span>
        )}

        <span className="flex items-center gap-1 px-2 h-[24px] rounded bg-blue-900/60 border border-blue-700 text-[10px] font-bold text-blue-200 whitespace-nowrap shrink-0">
          {mode === 'word' ? <FileText className="w-3 h-3" /> : <Table className="w-3 h-3" />}
          <span>{mode === 'word' ? 'Word' : 'Excel'}</span>
        </span>

        {mode === 'word' && pageCount !== undefined && (
          <span className="inline-flex items-center gap-1 px-2 h-[24px] rounded bg-indigo-950/70 border border-indigo-700/60 text-[10px] font-bold text-indigo-200 whitespace-nowrap shrink-0">
            <span>صفحة {Math.max(1, pageCount)}</span>
            {wordCount !== undefined && <span>• {wordCount} كلمة</span>}
            {charCount !== undefined && <span className="hidden sm:inline">• {charCount} حرف</span>}
          </span>
        )}

        <span className="flex items-center gap-1 px-2 h-[24px] rounded bg-emerald-950/80 border border-emerald-700 text-[10px] font-bold text-emerald-300 whitespace-nowrap shrink-0">
          <Check className="w-3 h-3" />
          <span>{statusText}</span>
        </span>

        {mode === 'word' && onViewModeChange && (
          <div className="flex items-center bg-slate-900/90 rounded border border-slate-700 p-0.5 gap-0.5 shrink-0">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onViewModeChange('page');
                if (isReadingMode) onToggleReadingMode?.();
              }}
              className={`flex items-center gap-0.5 px-1.5 h-[22px] rounded text-[9.5px] font-bold transition cursor-pointer shrink-0 ${
                viewMode === 'page' && !isReadingMode ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="وضع الصفحة"
            >
              <FileText className="w-2.5 h-2.5" />
              <span>صفحة</span>
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onViewModeChange('web');
                if (isReadingMode) onToggleReadingMode?.();
              }}
              className={`flex items-center gap-0.5 px-1.5 h-[22px] rounded text-[9.5px] font-bold transition cursor-pointer shrink-0 ${
                viewMode === 'web' && !isReadingMode ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="وضع الويب المتصل"
            >
              <Globe className="w-2.5 h-2.5" />
              <span>ويب</span>
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onViewModeChange('reading');
                if (!isReadingMode) onToggleReadingMode?.();
              }}
              className={`flex items-center gap-0.5 px-1.5 h-[22px] rounded text-[9.5px] font-bold transition cursor-pointer shrink-0 ${
                viewMode === 'reading' || isReadingMode ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="وضع القراءة"
            >
              <BookOpen className="w-2.5 h-2.5" />
              <span>قراءة</span>
            </button>
          </div>
        )}

        {/* زر تبويب لوحة المفاتيح المدمجة */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleToggleCustomKeyboard}
          className={`flex items-center gap-1 px-2.5 h-[24px] rounded text-[10.5px] font-bold border transition-colors duration-100 cursor-pointer shrink-0 ${
            showKeyboardTab
              ? 'bg-indigo-600 text-white border-indigo-400 shadow-md'
              : 'bg-slate-800 hover:bg-slate-700 text-indigo-300 border-slate-600'
          }`}
          title="تفعيل لوحة المفاتيح المدمجة وإخفاء الأشرطة ولوحة النظام تلقائياً"
        >
          <Keyboard className="w-3.5 h-3.5 text-indigo-300" />
          <span>لوحة المفاتيح</span>
        </button>

        {onActivateSystemKeyboard && activeInputSurface !== 'system_keyboard' && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onActivateSystemKeyboard()}
            className="flex items-center gap-1 px-2.5 h-[24px] rounded text-[10.5px] font-bold border bg-slate-800 hover:bg-slate-700 text-emerald-300 border-slate-600 transition-colors duration-100 cursor-pointer shrink-0 whitespace-nowrap"
            title="تفعيل لوحة مفاتيح أندرويد الافتراضية (لوحة النظام)"
          >
            <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
            <span>لوحة النظام</span>
          </button>
        )}

        {onToggleKeyboard && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onToggleKeyboard}
            className={`flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold border transition cursor-pointer shrink-0 ${
              isKeyboardOpen
                ? 'bg-teal-600 text-white border-teal-400'
                : 'bg-slate-800 hover:bg-slate-700 text-teal-300 border-slate-600'
            }`}
            title="دليل الاختصارات"
          >
            <Keyboard className="w-3 h-3" />
            <span>اختصارات</span>
          </button>
        )}

        {onOpenStorageManager && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onOpenStorageManager}
            className="flex items-center gap-1 px-2 h-[24px] rounded text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-blue-300 border border-slate-600 transition cursor-pointer shrink-0"
            title="إدارة مجلدات الذاكرة المحلية"
          >
            <Folder className="w-3 h-3" />
            <span>الذاكرة</span>
          </button>
        )}
      </div>

      {/* القسم الأيسر: شريط التكبير والتصغير (Zoom) */}
      <div className="flex items-center gap-1.5 shrink-0" dir="ltr">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onZoomChange(Math.max(40, zoom - 10))}
          className="p-1 hover:bg-slate-700 rounded text-slate-300 transition cursor-pointer shrink-0"
          title="تصغير"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <input
          type="range"
          min="40"
          max="200"
          step="10"
          value={zoom}
          onChange={(e) => onZoomChange(Number(e.target.value))}
          className="w-20 accent-sky-400 cursor-pointer h-1 bg-slate-600 rounded-lg shrink-0"
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onZoomChange(Math.min(200, zoom + 10))}
          className="p-1 hover:bg-slate-700 rounded text-slate-300 transition cursor-pointer shrink-0"
          title="تكبير"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onZoomChange(100)}
          className="text-[11px] font-bold text-slate-200 min-w-[36px] text-center cursor-pointer hover:text-sky-300 shrink-0"
          title="إعادة ضبط إلى 100%"
        >
          {zoom}%
        </button>
      </div>
    </div>
    {renderCustomKeyboardStrip()}
  </>
  );
};

