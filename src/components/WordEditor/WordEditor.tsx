import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { WordDocumentState } from '../../types';
import { PageBorderDecorator } from './PageBorderDecorator';
import { resolvePageBackground } from '../../utils/pageBackgroundConfig';
import { WorkspaceScrollbars } from './WorkspaceScrollbars';
import { checkTextSpelling, ignoreWordLocally } from '../../utils/spellChecker';
import { clearFormattingInParagraphs } from '../../utils/formattingUtils';
import { memoryManager } from '../../utils/memoryManager';
import { addClipboardHistoryItem } from '../../utils/clipboardHistory';
import { 
  resolveWordDocumentMetrics,
  buildUnifiedWordContentCss,
  calculateUnifiedDocumentPagesWithMeta,
  reassembleLinkedDocumentHtml,
  MANUAL_PAGE_BREAK_HTML,
  deduplicateConsecutiveHtmlBlocks,
  CSS_PX_PER_CM,
  getUnifiedPageLayout,
  toPaperMetrics,
  syncPagesReflow,
  mergeLinkedFlowHtml,
  clearUnifiedPaginationCache,
  computePageNumberMap,
  formatPageNumberLabel
} from '../../utils/paperDimensions';
import {
  unwrapPageFlowContainer,
  isFlowWrapperClass
} from '../../utils/wordHtmlNormalizer';
import {
  pdfImportSessionManager,
  PdfRecoverySession
} from '../../utils/pdfTextExtractor';
import { 
  Plus, 
  Trash2, 
  Columns, 
  Palette, 
  Check, 
  AlignRight, 
  AlignCenter, 
  AlignLeft,
  AlignJustify,
  ChevronDown,
  Table as TableIcon,
  X,
  ArrowUp,
  ArrowDown,
  ArrowLeftRight,
  Move,
  WrapText,
  Crop,
  RotateCw,
  Layers,
  FileText,
  Sparkles,
  Pause,
  Image as ImageIcon,
  Loader2,
  Sliders
} from 'lucide-react';
import { ImageCropModal } from './ImageInsertModal';
import { AdvancedImageModal } from './AdvancedImageModal';
import {
  WordAiDockedPanel,
  WordAiPanelTab,
  WordAiApplyMode,
} from './WordAiDockedPanel';
import { PlatformMiniWindow } from './PlatformMiniWindow';
import type { ExternalAiPlatformId } from '../../utils/externalAiPlatforms';

export interface WordEditorAction {
  id: number;
  type: 'table' | 'image' | 'selectAll' | 'clipboard' | string;
  action: string;
  value?: string;
}

interface WordEditorProps {
  docState: WordDocumentState;
  onUpdateContent: (html: string) => void;
  editorRef: React.RefObject<HTMLDivElement | null>;
  onSelectTable?: (inTable: boolean) => void;
  onUpdateDoc?: (partial: Partial<WordDocumentState>) => void;
  lastAction?: WordEditorAction | null;
  activeTarget?: 'body' | 'header' | 'footer';
  onTargetFocus?: (target: 'body' | 'header' | 'footer') => void;
  isDarkMode?: boolean;
  isReadMode?: boolean;
  suppressSystemKeyboard?: boolean;
  onAddNewPage?: (position?: 'end' | 'cursor') => void;
  onInsertPageBreak?: () => void;
  onDeletePage?: (pageIndex?: number) => void;
  onSelectImage?: (inImage: boolean) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onExecCommand?: (command: string, value?: string) => void;
  activePdfSessionId?: string | null;
  onAppendPdfRecoveredHtml?: (html: string) => void;
  onDismissPdfSession?: () => void;
  isAiPanelOpen?: boolean;
  aiPanelTab?: WordAiPanelTab;
  aiPanelPreset?: string;
  aiPanelTriggerSeq?: number;
  onCloseAiPanel?: () => void;
  onApplyAiText?: (text: string, mode: WordAiApplyMode, isHtml?: boolean) => void;
  onNewDocumentWithContent?: (title: string, contentHtml: string) => void;
  onSyncExternalAiStatus?: (msg: string) => void;
  savedSelectedText?: string;
  hasActiveSelectionOrParagraph?: boolean;
  onRestoreWordCaret?: () => void;
  isPlatformMiniWindowOpen?: boolean;
  platformMiniWindowId?: ExternalAiPlatformId;
  onOpenPlatformMiniWindow?: (platform: ExternalAiPlatformId) => void;
  onClosePlatformMiniWindow?: () => void;
  sharedExternalAiResult?: string;
  onSharedExternalAiResultChange?: (text: string) => void;
  onLatestAiEnhancementChange?: (text: string) => void;
}

export interface WordPageFooterProps {
  pageNumber: number;
  totalPages: number;
  className?: string;
}

export const WordPageFooter: React.FC<WordPageFooterProps> = React.memo(({ pageNumber, totalPages, className = '' }) => (
  <div 
    className={`absolute bottom-2.5 left-0 right-0 px-8 flex justify-center items-center text-[10px] text-slate-400 select-none pt-1 no-print pointer-events-none z-20 ${className}`} 
    dir="rtl"
  >
    <span className="font-mono font-bold text-slate-500 bg-slate-100/80 px-2.5 py-0.5 rounded-full border border-slate-200/80">
      صفحة {pageNumber} من {totalPages}
    </span>
  </div>
));

export const WordEditor: React.FC<WordEditorProps> = React.memo(({
  docState,
  onUpdateContent,
  editorRef,
  onSelectTable,
  onUpdateDoc,
  lastAction,
  activeTarget = 'body',
  onTargetFocus,
  isDarkMode = false,
  isReadMode = false,
  suppressSystemKeyboard = true,
  onAddNewPage,
  onInsertPageBreak,
  onDeletePage,
  onSelectImage,
  onExecCommand,
  activePdfSessionId,
  onAppendPdfRecoveredHtml,
  onDismissPdfSession,
  isAiPanelOpen = false,
  aiPanelTab = 'rewrite',
  aiPanelPreset,
  aiPanelTriggerSeq = 0,
  onCloseAiPanel,
  onApplyAiText,
  onNewDocumentWithContent,
  onSyncExternalAiStatus,
  savedSelectedText,
  hasActiveSelectionOrParagraph = false,
  onRestoreWordCaret,
  isPlatformMiniWindowOpen = false,
  platformMiniWindowId = 'gemini',
  onOpenPlatformMiniWindow,
  onClosePlatformMiniWindow,
  sharedExternalAiResult = '',
  onSharedExternalAiResultChange,
  onLatestAiEnhancementChange,
}) => {
  const isUpdatingFromState = useRef(false);
  const lastSyncedHtmlRef = useRef<string>(docState.contentHtml || '');

  // Progressive PDF Recovery Session tracking
  const [pdfSessionTick, setPdfSessionTick] = useState(0);
  const [isAutoRecoveringPdf, setIsAutoRecoveringPdf] = useState(false);
  const pdfAutoStopRef = useRef(false);

  useEffect(() => {
    const unsub = pdfImportSessionManager.subscribe(() => {
      setPdfSessionTick((t) => t + 1);
    });
    return unsub;
  }, []);

  useEffect(() => {
    pdfAutoStopRef.current = true;
    setIsAutoRecoveringPdf(false);
  }, [activePdfSessionId]);

  const activePdfSession: PdfRecoverySession | null = useMemo(
    () => pdfImportSessionManager.getSession(activePdfSessionId),
    [activePdfSessionId, pdfSessionTick]
  );

  const handleRecoverNextPdfBatch = useCallback(async () => {
    if (!activePdfSessionId || !onAppendPdfRecoveredHtml) return;
    const res = await pdfImportSessionManager.processNextOcrBatch(activePdfSessionId, 6);
    if (res.html) {
      onAppendPdfRecoveredHtml(res.html);
    }
  }, [activePdfSessionId, onAppendPdfRecoveredHtml]);

  const handleToggleAutoRecoverAllPdf = useCallback(async () => {
    if (!activePdfSessionId || !onAppendPdfRecoveredHtml) return;
    if (isAutoRecoveringPdf) {
      pdfAutoStopRef.current = true;
      setIsAutoRecoveringPdf(false);
      return;
    }
    pdfAutoStopRef.current = false;
    setIsAutoRecoveringPdf(true);
    try {
      while (!pdfAutoStopRef.current) {
        const curr = pdfImportSessionManager.getSession(activePdfSessionId);
        if (!curr || curr.pendingPageNumbers.length === 0) break;
        const res = await pdfImportSessionManager.processNextOcrBatch(activePdfSessionId, 6);
        if (res.html) {
          onAppendPdfRecoveredHtml(res.html);
        }
        if (res.error || res.processedCount === 0) break;
      }
    } finally {
      setIsAutoRecoveringPdf(false);
    }
  }, [activePdfSessionId, isAutoRecoveringPdf, onAppendPdfRecoveredHtml]);

  const handleRenderRemainingPdfImages = useCallback(async () => {
    if (!activePdfSessionId || !onAppendPdfRecoveredHtml) return;
    const res = await pdfImportSessionManager.renderRemainingBatchAsImages(activePdfSessionId, 10);
    if (res.html) {
      onAppendPdfRecoveredHtml(res.html);
    }
  }, [activePdfSessionId, onAppendPdfRecoveredHtml]);

  // Page Deletion state
  const [pageToDelete, setPageToDelete] = useState<number | null>(null);
  const showPageBreaks = docState.showPageBreaks !== false && docState.viewLayoutMode !== 'continuous' && !isReadMode;

  

  // Direct In-place Header and Footer Editable Refs
  const headerRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);

  // Table Floating Controls & Draggable Toolbar State
  const [activeTableNode, setActiveTableNode] = useState<HTMLTableElement | null>(null);
  const [activeCellNode, setActiveCellNode] = useState<HTMLTableCellElement | null>(null);
  const [showTableColorMenu, setShowTableColorMenu] = useState(false);
  const miniWindowContainerRef = useRef<HTMLDivElement | null>(null);
  const [showTableFormatMenu, setShowTableFormatMenu] = useState(false);
  const [tableToolbarPos, setTableToolbarPos] = useState<{ x: number; y: number } | null>(null);
  const tableToolbarDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!tableToolbarDragRef.current) return;
      const dx = e.clientX - tableToolbarDragRef.current.startX;
      const dy = e.clientY - tableToolbarDragRef.current.startY;
      setTableToolbarPos({
        x: tableToolbarDragRef.current.origX + dx,
        y: tableToolbarDragRef.current.origY + dy,
      });
    };
    const handleMouseUp = () => {
      tableToolbarDragRef.current = null;
    };
    const handleTouchMove = (e: TouchEvent) => {
      if (!tableToolbarDragRef.current || !e.touches[0]) return;
      const dx = e.touches[0].clientX - tableToolbarDragRef.current.startX;
      const dy = e.touches[0].clientY - tableToolbarDragRef.current.startY;
      setTableToolbarPos({
        x: tableToolbarDragRef.current.origX + dx,
        y: tableToolbarDragRef.current.origY + dy,
      });
    };
    const handleTouchEnd = () => {
      tableToolbarDragRef.current = null;
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, []);

  const handleTableToolbarDragStart = (e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    const toolbarEl = (e.currentTarget as HTMLElement).closest('.table-floating-toolbar') as HTMLElement;
    const rect = toolbarEl ? toolbarEl.getBoundingClientRect() : { left: 100, top: 100 };

    tableToolbarDragRef.current = {
      startX: clientX,
      startY: clientY,
      origX: tableToolbarPos ? tableToolbarPos.x : rect.left,
      origY: tableToolbarPos ? tableToolbarPos.y : rect.top,
    };
  };

  // Image Floating Controls, Interactive Drag/Resize & Cropping
  const [activeImageNode, setActiveImageNode] = useState<HTMLImageElement | null>(null);
  const [isImageCropOpen, setIsImageCropOpen] = useState(false);
  const [isAdvancedImageModalOpen, setIsAdvancedImageModalOpen] = useState(false);
  const [activeImageBox, setActiveImageBox] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
    isFree: boolean;
    rotationDeg: number;
  } | null>(null);
  const [dropIndicatorRect, setDropIndicatorRect] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const imageDragSessionRef = useRef<{
    type: 'move-free' | 'move-flow' | 'resize';
    handle?: 'nw' | 'ne' | 'sw' | 'se';
    img: HTMLImageElement;
    startX: number;
    startY: number;
    startWidth: number;
    startLeft: number;
    startTop: number;
    pageEl: HTMLElement;
    zoomScale: number;
    hasMoved: boolean;
    dropTargetBlock: HTMLElement | null;
    dropPosition: 'before' | 'after';
  } | null>(null);

  useEffect(() => {
    if (onSelectImage) {
      onSelectImage(Boolean(activeImageNode));
    }
  }, [activeImageNode, onSelectImage]);

  // Spell Checker state & handlers
  const [isSpellCheckActive] = useState<boolean>(true);
  const [spellMenu, setSpellMenu] = useState<{
    show: boolean;
    x: number;
    y: number;
    word: string;
    suggestions: string[];
    explanation?: string;
    type?: string;
    targetNode?: HTMLElement;
  }>({ show: false, x: 0, y: 0, word: '', suggestions: [] });

  const handleApplySpellSuggestion = (suggestion: string) => {
    if (spellMenu.targetNode && spellMenu.targetNode.parentNode) {
      const textNode = document.createTextNode(suggestion);
      spellMenu.targetNode.parentNode.replaceChild(textNode, spellMenu.targetNode);
      handleInput();
    }
    setSpellMenu({ show: false, x: 0, y: 0, word: '', suggestions: [] });
  };

  const handleIgnoreWord = (wordToIgnore: string) => {
    ignoreWordLocally(wordToIgnore);
    if (spellMenu.targetNode && spellMenu.targetNode.parentNode) {
      const textNode = document.createTextNode(wordToIgnore);
      spellMenu.targetNode.parentNode.replaceChild(textNode, spellMenu.targetNode);
      handleInput();
    }
    setSpellMenu({ show: false, x: 0, y: 0, word: '', suggestions: [] });
  };

  const handleEditorClick = (e: React.MouseEvent) => {
    handleSelectionOrClick(e);
    const target = (e.target as HTMLElement).closest('.spellcheck-error') as HTMLElement;
    if (target) {
      e.stopPropagation();
      const word = target.getAttribute('data-word') || target.textContent || '';
      const suggestionsStr = target.getAttribute('data-suggestions') || '';
      const explanation = target.getAttribute('data-explanation') || '';
      const type = target.getAttribute('data-type') || 'spelling';
      const suggestions = suggestionsStr ? suggestionsStr.split('|') : ['تصحيح إملائي'];
      const rect = target.getBoundingClientRect();
      setSpellMenu({
        show: true,
        x: rect.left,
        y: rect.bottom + 6,
        word,
        suggestions,
        explanation,
        type,
        targetNode: target,
      });
    } else {
      if (spellMenu.show) {
        setSpellMenu(prev => ({ ...prev, show: false }));
      }
    }
  };

  // Idle-debounced spell check highlight pass (never blocks active typing or mutates the caret text node)
  useEffect(() => {
    if (!isSpellCheckActive || !editorRef.current || isUpdatingFromState.current) return;
    if ((docState.contentHtml?.length || 0) > 250_000) return;

    const runSpellPass = () => {
      if (!editorRef.current || isUpdatingFromState.current) return;
      const sel = window.getSelection();
      const activeCaretNode = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).startContainer : null;
      const walker = document.createTreeWalker(editorRef.current, NodeFilter.SHOW_TEXT, null);
      const textNodes: Text[] = [];
      let n: Node | null;
      while ((n = walker.nextNode()) && textNodes.length < 220) {
        if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) {
          if (n === activeCaretNode) continue;
          if (n.parentElement && n.parentElement.tagName !== 'A' && !n.parentElement.classList.contains('spellcheck-error')) {
            textNodes.push(n as Text);
          }
        }
      }

      for (const textNode of textNodes) {
        const text = textNode.nodeValue || '';
        const words = text.match(/[\u0600-\u06FFa-zA-Z]+/g) || [];
        let modified = false;
        let newHtml = text;

        for (const w of words) {
          if (w.length <= 1) continue;
          const errors = checkTextSpelling(w);
          if (errors.length > 0) {
            const suggestions = errors[0].suggestions.join('|');
            const explanation = errors[0].explanation || '';
            const type = errors[0].type || 'spelling';
            const regex = new RegExp(`\\b${w}\\b`, 'g');
            newHtml = newHtml.replace(
              regex, 
              `<span class="spellcheck-error" data-word="${w}" data-suggestions="${suggestions}" data-explanation="${explanation}" data-type="${type}" title="خطأ إملائي/لغوي: انقر للتصحيح والاقتراحات">${w}</span>`
            );
            modified = true;
          }
        }

        if (modified && textNode.parentNode) {
          const span = document.createElement('span');
          span.innerHTML = newHtml;
          textNode.parentNode.replaceChild(span, textNode);
        }
      }
    };

    const timer = setTimeout(() => {
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        window.requestIdleCallback(runSpellPass, { timeout: 600 });
      } else {
        runSpellPass();
      }
    }, 900);

    return () => clearTimeout(timer);
  }, [docState.contentHtml, isSpellCheckActive, editorRef]);

  // Multi-Page Full Document Selection State
  const [isAllPagesSelected, setIsAllPagesSelected] = useState<boolean>(false);
  const longPressTimerRef = useRef<any>(null);

  const handleContextMenuEvent = (e: React.MouseEvent) => {
    const target = (e.target as HTMLElement).closest('.spellcheck-error') as HTMLElement;
    if (target) {
      e.preventDefault();
      e.stopPropagation();
      const word = target.getAttribute('data-word') || target.textContent || '';
      const suggestionsStr = target.getAttribute('data-suggestions') || '';
      const explanation = target.getAttribute('data-explanation') || '';
      const type = target.getAttribute('data-type') || 'spelling';
      const suggestions = suggestionsStr ? suggestionsStr.split('|') : ['تصحيح إملائي'];
      setSpellMenu({
        show: true,
        x: e.clientX,
        y: e.clientY + 6,
        word,
        suggestions,
        explanation,
        type,
        targetNode: target,
      });
      return;
    }
  };

  const handleDeselectAll = useCallback(() => {
    setIsAllPagesSelected(false);
    pageRefs.current.forEach((el) => {
      if (el) {
        el.removeAttribute('data-all-selected');
        el.classList.remove('word-page-selected-all');
      }
    });
    if (editorRef.current) {
      editorRef.current.removeAttribute('data-all-selected');
      editorRef.current.classList.remove('word-page-selected-all');
    }
  }, [editorRef]);

  const handleCopySelection = async () => {
    try {
      if (isAllPagesSelected) {
        const chunks = unifiedPages.map((slice, idx) => {
          const el = pageRefs.current[idx] || (idx === 0 ? editorRef.current : null);
          return el ? el.innerHTML : slice;
        });
        const fullHtml = reassembleLinkedDocumentHtml(chunks, manualBreakAfter, MANUAL_PAGE_BREAK_HTML);
        const temp = document.createElement('div');
        temp.innerHTML = fullHtml;
        const text = temp.innerText || temp.textContent || '';
        try {
          localStorage.setItem('word_internal_clipboard', text);
          addClipboardHistoryItem(text, 'word');
        } catch {}
        await navigator.clipboard.writeText(text);
      } else {
        const selection = window.getSelection();
        const text = selection ? selection.toString() : '';
        if (text) {
          try {
            localStorage.setItem('word_internal_clipboard', text);
            addClipboardHistoryItem(text, 'word');
          } catch {}
          await navigator.clipboard.writeText(text);
        } else {
          document.execCommand('copy');
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleCutSelection = async () => {
    try {
      if (isAllPagesSelected) {
        const chunks = unifiedPages.map((slice, idx) => {
          const el = pageRefs.current[idx] || (idx === 0 ? editorRef.current : null);
          return el ? el.innerHTML : slice;
        });
        const fullHtml = reassembleLinkedDocumentHtml(chunks, manualBreakAfter, MANUAL_PAGE_BREAK_HTML);
        const temp = document.createElement('div');
        temp.innerHTML = fullHtml;
        const text = temp.innerText || temp.textContent || '';
        try {
          localStorage.setItem('word_internal_clipboard', text);
          addClipboardHistoryItem(text, 'word');
        } catch {}
        await navigator.clipboard.writeText(text);

        handleDeselectAll();
        isUpdatingFromState.current = true;
        lastSyncedHtmlRef.current = '<p><br></p>';
        pageRefs.current.forEach((el, idx) => {
          if (el) el.innerHTML = idx === 0 ? '<p><br></p>' : '';
        });
        onUpdateContent('<p><br></p>');
        if (editorRef.current) {
          editorRef.current.innerHTML = '<p><br></p>';
        }
        focusPageAtStart(0);
        setTimeout(() => {
          isUpdatingFromState.current = false;
        }, 70);
      } else {
        const selText = window.getSelection()?.toString() || '';
        if (selText) {
          try {
            localStorage.setItem('word_internal_clipboard', selText);
            addClipboardHistoryItem(selText, 'word');
          } catch {}
        }
        document.execCommand('cut');
        handleInput();
      }
    } catch (e) {
      console.error(e);
    }
  };

  const sanitizeAndFormatPastedNodes = useCallback((htmlData: string, textData: string): { nodes: Node[]; hasBlocks: boolean } => {
    const cleanPastedText = (str: string): string =>
      str
        .replace(/[\u200B\uFEFF\u200E\u200F]/g, '')
        .replace(/\u00A0/g, ' ');

    const createEditableParagraph = (): HTMLParagraphElement => {
      const p = document.createElement('p');
      p.setAttribute('dir', 'auto');
      return p;
    };

    const normalizePlainLinesToParagraphs = (raw: string): Node[] => {
      const normalized = cleanPastedText(raw).replace(/\r\n?/g, '\n');
      const lines = normalized.split('\n');
      if (lines.length === 1) {
        return lines[0] ? [document.createTextNode(lines[0])] : [];
      }
      return lines.map((line) => {
        const p = createEditableParagraph();
        if (line.length > 0) {
          p.textContent = line;
        } else {
          p.innerHTML = '<br>';
        }
        return p;
      });
    };

    if (htmlData && htmlData.trim()) {
      try {
        const cleanedHtml = htmlData
          .replace(/<!--[\s\S]*?-->/g, '')
          .replace(/<o:p>\s*<\/o:p>/gi, '');
        const host = document.createElement('div');
        host.innerHTML = cleanedHtml;

        host.querySelectorAll('script, style, meta, link, title, xml, head, noscript, iframe, object, embed, button, input, select, textarea, svg').forEach((n) => n.remove());

        // Replace deprecated <font> tags with editable <span> elements
        host.querySelectorAll('font').forEach((fontEl) => {
          const span = document.createElement('span');
          const face = fontEl.getAttribute('face');
          const color = fontEl.getAttribute('color');
          if (face) span.style.fontFamily = face;
          if (color && !/^#?f{3,6}$/i.test(color.trim())) span.style.color = color;
          while (fontEl.firstChild) span.appendChild(fontEl.firstChild);
          fontEl.parentNode?.replaceChild(span, fontEl);
        });

        host.querySelectorAll<HTMLElement>('*').forEach((el) => {
          el.removeAttribute('contenteditable');
          el.removeAttribute('unselectable');
          el.removeAttribute('draggable');
          el.removeAttribute('aria-hidden');
          el.removeAttribute('tabindex');
          el.removeAttribute('readonly');
          el.removeAttribute('disabled');
          el.removeAttribute('data-flow-id');
          el.removeAttribute('data-flow-part');
          el.removeAttribute('data-flow-item-id');
          el.removeAttribute('data-word-caret');
          el.removeAttribute('data-manual');
          el.removeAttribute('data-page-break');
          el.removeAttribute('data-doc-editor');
          el.removeAttribute('data-word-target');
          el.classList.remove('page-container', 'word-page-editor', 'word-page-break', 'page-break', 'court-memo-document', 'pdf-content', 'docx-content', 'html-imported-content', 'spellcheck-error');

          if (el.style) {
            const tag = el.tagName.toLowerCase();
            el.style.minHeight = '';
            el.style.maxHeight = '';
            el.style.userSelect = '';
            (el.style as any).webkitUserSelect = '';
            (el.style as any).webkitUserModify = '';
            el.style.pointerEvents = '';
            el.style.touchAction = '';
            el.style.resize = '';
            el.style.clip = '';
            el.style.clipPath = '';

            if (tag !== 'img' && tag !== 'table' && tag !== 'td' && tag !== 'th' && tag !== 'tr') {
              el.style.height = '';
              el.style.width = '';
              el.style.minWidth = '';
              el.style.maxWidth = '';
              el.style.lineHeight = '';
              el.style.float = '';
            }
            if (tag === 'table') {
              el.style.width = '100%';
              el.style.maxWidth = '100%';
              el.style.borderCollapse = 'collapse';
            }
            if (tag === 'p' || tag === 'li' || tag === 'div' || tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6' || tag === 'blockquote' || tag === 'pre') {
              el.style.lineHeight = '';
              el.style.marginLeft = '';
              el.style.marginRight = '';
              el.style.paddingLeft = '';
              el.style.paddingRight = '';
              el.style.textIndent = '';
              if (el.style.marginTop && parseFloat(el.style.marginTop) > 10) {
                el.style.marginTop = '';
              }
              if (el.style.marginBottom && parseFloat(el.style.marginBottom) > 10) {
                el.style.marginBottom = '';
              }
              if (['flex', 'grid', 'inline-block', 'inline-flex', 'inline-grid'].includes(el.style.display)) {
                el.style.display = '';
              }
            }
            if (tag !== 'td' && tag !== 'th') {
              el.style.background = '';
              el.style.backgroundColor = '';
            }
            // Prevent invisible white-on-white pasted text
            const c = (el.style.color || '').replace(/\s+/g, '').toLowerCase();
            if (c === '#fff' || c === '#ffffff' || c === 'white' || c === 'rgb(255,255,255)') {
              el.style.color = '';
            }
            if (el.style.overflow === 'hidden' || el.style.overflowY === 'hidden' || el.style.overflowX === 'hidden') {
              el.style.overflow = '';
              el.style.overflowY = '';
              el.style.overflowX = '';
            }
            if (el.style.position === 'fixed' || el.style.position === 'absolute' || el.style.position === 'sticky') {
              el.style.position = '';
            }
            if (el.style.whiteSpace === 'nowrap' || el.style.whiteSpace === 'pre' || el.style.whiteSpace === 'pre-wrap') {
              el.style.whiteSpace = '';
            }
            if (el.style.wordBreak === 'keep-all') {
              el.style.wordBreak = '';
            }
          }
        });

        // Clean invisible zero-width & non-breaking spaces in text nodes so Arabic wrapping, Backspace, and Delete work smoothly
        const textWalker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, null);
        let tNode: Text | null;
        while ((tNode = textWalker.nextNode() as Text | null)) {
          if (tNode.nodeValue) {
            tNode.nodeValue = cleanPastedText(tNode.nodeValue);
          }
        }

        // Unwrap structural/web container wrappers (section, article, main, div wrappers with block children)
        let unwrapped = true;
        let unwrapPasses = 0;
        while (unwrapped && unwrapPasses < 6) {
          unwrapped = false;
          unwrapPasses++;
          const containers = Array.from(host.querySelectorAll('section, article, main, aside, header, footer, figure, form, fieldset, center, div'));
          for (const container of containers) {
            if (!container.parentNode) continue;
            const tag = container.tagName;
            const hasBlockChildren = Array.from(container.children).some((ch) =>
              ['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR', 'SECTION', 'ARTICLE'].includes(ch.tagName)
            );
            if (tag !== 'DIV' || hasBlockChildren) {
              while (container.firstChild) {
                container.parentNode.insertBefore(container.firstChild, container);
              }
              container.remove();
              unwrapped = true;
            }
          }
        }

        // Convert plain leaf <div> and <pre> blocks into uniform editable <p> blocks
        host.querySelectorAll<HTMLElement>('div, pre').forEach((blk) => {
          if (!blk.parentNode) return;
          const p = createEditableParagraph();
          const dir = blk.getAttribute('dir');
          if (dir) p.setAttribute('dir', dir);
          if (blk.style?.textAlign) p.style.textAlign = blk.style.textAlign;
          while (blk.firstChild) p.appendChild(blk.firstChild);
          if (!p.textContent?.trim() && !p.querySelector('img, table, br')) {
            p.innerHTML = '<br>';
          }
          blk.parentNode.replaceChild(p, blk);
        });

        // Split <p> blocks containing multiple <br>-separated text lines into separate editable <p> blocks
        Array.from(host.querySelectorAll('p')).forEach((pEl) => {
          const innerBrs = pEl.querySelectorAll('br');
          if (innerBrs.length === 0) return;
          const hasText = Boolean(pEl.textContent?.trim());
          if (!hasText && innerBrs.length <= 1) return;

          const partsHtml = pEl.innerHTML.split(/<br\s*\/?>/gi);
          if (partsHtml.length <= 1) return;

          // Ignore trailing single empty split caused by placeholder <br>
          const trimmedParts = partsHtml.length === 2 && !partsHtml[1].replace(/<[^>]*>/g, '').trim()
            ? [partsHtml[0]]
            : partsHtml;
          if (trimmedParts.length <= 1) return;

          const frag = document.createDocumentFragment();
          trimmedParts.forEach((partHtml) => {
            const np = createEditableParagraph();
            const dir = pEl.getAttribute('dir');
            if (dir) np.setAttribute('dir', dir);
            if (pEl.style.textAlign) np.style.textAlign = pEl.style.textAlign;
            np.innerHTML = partHtml.trim() ? partHtml : '<br>';
            frag.appendChild(np);
          });
          pEl.parentNode?.replaceChild(frag, pEl);
        });

        // Ensure pasted table cells are never trapped empty/unclickable
        host.querySelectorAll('td, th').forEach((cell) => {
          if (!cell.textContent?.trim() && !cell.querySelector('img, br, p')) {
            cell.innerHTML = '<br>';
          }
        });

        const brCount = host.querySelectorAll('br').length;
        if (brCount >= 3 && host.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, table').length <= 1) {
          const plainFallback = (host.innerText || textData || '').replace(/\r\n?/g, '\n');
          if (plainFallback.includes('\n')) {
            const paraNodes = normalizePlainLinesToParagraphs(plainFallback);
            return { nodes: paraNodes, hasBlocks: paraNodes.some((n) => n.nodeType === Node.ELEMENT_NODE) };
          }
        }

        const extracted = Array.from(host.childNodes).filter((n) => {
          if (n.nodeType === Node.TEXT_NODE) return (n.nodeValue || '').length > 0;
          return n.nodeType === Node.ELEMENT_NODE;
        });

        if (extracted.length > 0) {
          const blockTags = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR', 'SECTION', 'ARTICLE']);
          const hasBlocks = extracted.some((n) => n.nodeType === Node.ELEMENT_NODE && blockTags.has((n as HTMLElement).tagName));
          return { nodes: extracted, hasBlocks };
        }
      } catch (err) {
        console.warn('Paste HTML sanitize notice:', err);
      }
    }

    if (textData) {
      const nodes = normalizePlainLinesToParagraphs(textData);
      const hasBlocks = nodes.some((n) => n.nodeType === Node.ELEMENT_NODE);
      return { nodes, hasBlocks };
    }

    return { nodes: [], hasBlocks: false };
  }, [docState.lineSpacing]);

  const handleSelectAllText = useCallback(() => {
    try {
      setIsAllPagesSelected(true);
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();

      pageRefs.current.forEach((el) => {
        if (el) {
          el.setAttribute('data-all-selected', 'true');
          el.classList.add('word-page-selected-all');
        }
      });
      if (editorRef.current) {
        editorRef.current.setAttribute('data-all-selected', 'true');
        editorRef.current.classList.add('word-page-selected-all');
      }

      const bodyEls = Array.from(document.querySelectorAll<HTMLElement>('[data-word-target="body"]'));
      if (bodyEls.length > 0 && sel) {
        const firstPage = bodyEls[0];
        const lastPage = bodyEls[bodyEls.length - 1];
        const range = document.createRange();
        range.setStart(firstPage, 0);
        try {
          range.setEndAfter(lastPage.lastChild || lastPage);
        } catch {
          range.setEnd(lastPage, lastPage.childNodes.length);
        }
        sel.addRange(range);
        if (workspaceRef.current) {
          workspaceRef.current.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
    } catch (e) {
      console.warn('Select All failed:', e);
    }
  }, [editorRef]);

  const handleDeleteSelection = () => {
    handleDeselectAll();
    const emptyContent = '<p><br></p>';
    isUpdatingFromState.current = true;
    lastSyncedHtmlRef.current = emptyContent;
    pageRefs.current.forEach((el, idx) => {
      if (el) el.innerHTML = idx === 0 ? emptyContent : '';
    });
    if (editorRef.current) {
      editorRef.current.innerHTML = emptyContent;
    }
    onUpdateContent(emptyContent);
    focusPageAtStart(0);
    setTimeout(() => {
      isUpdatingFromState.current = false;
    }, 70);
  };

  const handleReplaceSelection = (char: string) => {
    handleDeselectAll();
    const escaped = char.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const newContent = `<p>${escaped}</p>`;
    isUpdatingFromState.current = true;
    lastSyncedHtmlRef.current = newContent;
    pageRefs.current.forEach((el, idx) => {
      if (el) el.innerHTML = idx === 0 ? newContent : '';
    });
    if (editorRef.current) {
      editorRef.current.innerHTML = newContent;
    }
    onUpdateContent(newContent);
    setTimeout(() => {
      const targetEl = pageRefs.current[0] || editorRef.current;
      if (targetEl) {
        targetEl.focus();
        try {
          const sel = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(targetEl);
          range.collapse(false);
          sel?.removeAllRanges();
          sel?.addRange(range);
        } catch {}
      }
      isUpdatingFromState.current = false;
    }, 20);
  };

  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const pageShellRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [visiblePageIndices, setVisiblePageIndices] = useState<Set<number>>(() => new Set([0, 1, 2]));
  const [activeFocusedPageIdx, setActiveFocusedPageIdx] = useState<number>(0);
  const [fontsVersion, setFontsVersion] = useState(0);

  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return;
    let cancelled = false;
    const bumpFonts = () => {
      if (!cancelled) {
        clearUnifiedPaginationCache();
        setFontsVersion((v) => v + 1);
      }
    };
    document.fonts.ready.then(bumpFonts).catch(() => {});
    document.fonts.addEventListener?.('loadingdone', bumpFonts);
    return () => {
      cancelled = true;
      document.fonts.removeEventListener?.('loadingdone', bumpFonts);
    };
  }, []);

  // Unified mathematical dimensions, scale, margins and capacity
  const effectivePaperSize = (docState as any).pageSize || docState.paperSize || 'A4';
  const effectiveCustomMargins = useMemo(() => {
    const custom = docState.customMargins;
    const mtb = (docState as any).marginTopBottom !== undefined ? parseFloat(String((docState as any).marginTopBottom)) : undefined;
    const mlr = (docState as any).marginLeftRight !== undefined ? parseFloat(String((docState as any).marginLeftRight)) : undefined;

    if (mtb !== undefined || mlr !== undefined) {
      return {
        top: mtb !== undefined && !isNaN(mtb) ? mtb : (custom?.top ?? 1.8),
        bottom: mtb !== undefined && !isNaN(mtb) ? mtb : (custom?.bottom ?? 1.8),
        left: mlr !== undefined && !isNaN(mlr) ? mlr : (custom?.left ?? 1.8),
        right: mlr !== undefined && !isNaN(mlr) ? mlr : (custom?.right ?? 1.8),
      };
    }
    return custom;
  }, [(docState as any).marginTopBottom, (docState as any).marginLeftRight, docState.customMargins]);

  const effectiveMargins = ((docState as any).marginTopBottom !== undefined || (docState as any).marginLeftRight !== undefined)
    ? 'custom'
    : docState.margins;

  const effectiveShowHeader =
    docState.showHeader !== false ||
    (docState.pageNumbering?.enabled !== false && Boolean(docState.pageNumbering?.position?.startsWith('top')));

  const effectiveShowFooter =
    docState.showFooter !== false ||
    (docState.pageNumbering?.enabled === true && !docState.pageNumbering?.position?.startsWith('top'));

  const paperMetrics = useMemo(() => {
    return resolveWordDocumentMetrics(docState, {
      paperSize: effectivePaperSize,
      orientation: docState.orientation,
      zoom: docState.zoom,
      margins: effectiveMargins,
      customMargins: effectiveCustomMargins,
      showHeader: effectiveShowHeader,
      showFooter: effectiveShowFooter,
    });
  }, [
    effectivePaperSize,
    docState.orientation,
    docState.zoom,
    effectiveMargins,
    effectiveCustomMargins,
    effectiveShowHeader,
    effectiveShowFooter,
    docState.showBorders,
    docState.borderStyle,
    docState.fontSize,
    docState.lineSpacing,
    docState.linesPerPage,
    docState.fontFamily,
    docState.wordSpacing,
    docState.paragraphSpacingBefore,
    docState.paragraphSpacingAfter,
    docState.firstLineIndent,
    docState.textAlign,
    docState.direction,
  ]);

  const isLandscape = paperMetrics.isLandscape;
  const pageWidthCm = paperMetrics.widthCm;
  const pageHeightCm = paperMetrics.heightCm;

  const unifiedLayout = useMemo(() => {
    return getUnifiedPageLayout(toPaperMetrics(paperMetrics));
  }, [paperMetrics]);

  const isWebMode = docState.viewLayoutMode === 'continuous' || docState.showPageBreaks === false;

  // Unified Document Pages + Manual Break Metadata
  const paginationMeta = useMemo(() => {
    if (isWebMode) {
      const mergedHtml = mergeLinkedFlowHtml(docState.contentHtml || '');
      return {
        pages: [mergedHtml || '<p><br></p>'],
        manualBreakAfter: [false],
      };
    }
    return calculateUnifiedDocumentPagesWithMeta(docState.contentHtml, paperMetrics);
  }, [docState.contentHtml, paperMetrics, fontsVersion, isWebMode]);

  const unifiedPages = paginationMeta.pages;
  const manualBreakAfter = paginationMeta.manualBreakAfter;
  const executeDeletePage = (targetIdx: number) => {
    if (unifiedPages.length <= 1) {
      if (typeof window !== 'undefined' && window.confirm ? confirm('المستند يحتوي على صفحة واحدة فقط. هل تريد إفراغ محتوى هذه الصفحة بالكامل؟') : true) {
        handleDeselectAll();
        lastSyncedHtmlRef.current = '<p><br></p>';
        onUpdateContent('<p><br></p>');
        if (editorRef.current) {
          editorRef.current.innerHTML = '<p><br></p>';
        }
      }
      setPageToDelete(null);
      return;
    }
    const remainingChunks: string[] = [];
    const remainingManualBreaks: boolean[] = [];
    for (let i = 0; i < unifiedPages.length; i++) {
      if (i === targetIdx) continue;
      const el = pageRefs.current[i] || (i === 0 ? editorRef.current : null);
      remainingChunks.push(el ? el.innerHTML : (unifiedPages[i] || ''));
      remainingManualBreaks.push(Boolean(manualBreakAfter[i]));
    }
    const combined = reassembleLinkedDocumentHtml(remainingChunks, remainingManualBreaks, MANUAL_PAGE_BREAK_HTML);
    isUpdatingFromState.current = true;
    lastSyncedHtmlRef.current = combined;
    onUpdateContent(combined.trim() ? combined : '<p><br></p>');
    setPageToDelete(null);
    onDeletePage?.(targetIdx);
    setTimeout(() => {
      isUpdatingFromState.current = false;
    }, 100);
  };

  const pages = useMemo(() => {
    return unifiedPages.map((html, idx) => ({
      id: `page-${idx}`,
      html,
    }));
  }, [unifiedPages]);

  useEffect(() => {
    pageRefs.current.length = unifiedPages.length;
    pageShellRefs.current.length = unifiedPages.length;
  }, [unifiedPages.length]);

  useEffect(() => {
    const ws = workspaceRef.current;
    if (!ws || typeof IntersectionObserver === 'undefined' || unifiedPages.length <= 30) {
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        setVisiblePageIndices((prev) => {
          const next = new Set(prev);
          let changed = false;
          entries.forEach((entry) => {
            const idxAttr = entry.target.getAttribute('data-shell-page-idx');
            if (idxAttr === null) return;
            const idx = parseInt(idxAttr, 10);
            if (Number.isNaN(idx)) return;
            if (entry.isIntersecting) {
              if (!next.has(idx)) {
                next.add(idx);
                changed = true;
              }
            } else if (next.has(idx) && idx !== 0 && idx !== activeFocusedPageIdx) {
              next.delete(idx);
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      },
      { root: ws, rootMargin: '950px 0px', threshold: 0.01 }
    );

    pageShellRefs.current.forEach((shellEl) => {
      if (shellEl) io.observe(shellEl);
    });

    return () => {
      io.disconnect();
    };
  }, [unifiedPages.length, activeFocusedPageIdx]);

  useEffect(() => {
    if (unifiedPages.length <= 30) return;
    unifiedPages.forEach((sliceHtml, idx) => {
      const el = pageRefs.current[idx] || (idx === 0 ? editorRef.current : null);
      if (el && (!el.innerHTML || el.innerHTML.trim() === '')) {
        el.innerHTML = sliceHtml || '<p><br></p>';
      }
    });
  }, [visiblePageIndices, unifiedPages, editorRef]);

  useEffect(() => {
    return () => {
      pageRefs.current = [];
      pageShellRefs.current = [];
      memoryManager.cleanAll();
    };
  }, []);

  const measureLogicalLengthBefore = useCallback((root: Node, endNode: Node, endOffset?: number): number => {
    try {
      const r = document.createRange();
      r.selectNodeContents(root);
      if (typeof endOffset === 'number') {
        r.setEnd(endNode, endOffset);
      } else {
        r.setEndBefore(endNode);
      }
      const frag = r.cloneContents();
      let len = 0;
      const walker = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        if (node.nodeType === Node.TEXT_NODE) {
          len += (node.nodeValue || '').length;
        } else if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === 'BR') {
          len += 1;
        }
      }
      return len;
    } catch {
      return 0;
    }
  }, []);

  const placeCaretAtLogicalOffset = useCallback((
    container: HTMLElement,
    logicalOffset: number,
    sel: Selection
  ): HTMLElement | null => {
    try {
      if (logicalOffset <= 0) {
        const firstWalker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null);
        let node: Node | null;
        while ((node = firstWalker.nextNode())) {
          if (node.nodeType === Node.TEXT_NODE && (node.nodeValue || '').length > 0) {
            const r = document.createRange();
            r.setStart(node, 0);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
            return node.parentElement || container;
          }
          if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === 'BR') {
            const r = document.createRange();
            r.setStartBefore(node);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
            return node.parentElement || container;
          }
        }
        const r = document.createRange();
        r.setStart(container, 0);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        return container;
      }

      let cur = 0;
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null);
      let node: Node | null;
      let lastAfterBr: HTMLElement | null = null;

      while ((node = walker.nextNode())) {
        if (node.nodeType === Node.TEXT_NODE) {
          const len = node.nodeValue?.length || 0;
          if (cur + len >= logicalOffset) {
            const r = document.createRange();
            r.setStart(node, Math.max(0, Math.min(logicalOffset - cur, len)));
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
            return node.parentElement || container;
          }
          cur += len;
          lastAfterBr = null;
        } else if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === 'BR') {
          if (cur === logicalOffset) {
            const r = document.createRange();
            r.setStartBefore(node);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
            return node.parentElement || container;
          }
          cur += 1;
          if (cur === logicalOffset) {
            lastAfterBr = node as HTMLElement;
          } else {
            lastAfterBr = null;
          }
        }
      }

      const r = document.createRange();
      if (lastAfterBr && lastAfterBr.parentNode) {
        r.setStartAfter(lastAfterBr);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        return lastAfterBr.parentElement || container;
      }
      r.selectNodeContents(container);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
      return container;
    } catch {
      return null;
    }
  }, []);

  const setCaretPosition = useCallback((element: HTMLElement, offset: number) => {
    const sel = window.getSelection();
    if (!sel) return;
    const placed = placeCaretAtLogicalOffset(element, offset, sel);
    if (!placed) {
      element.focus();
    }
  }, [placeCaretAtLogicalOffset]);

  const savedSelectionRef = useRef<Range | null>(null);

  const saveExactRange = useCallback(() => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      try {
        savedSelectionRef.current = sel.getRangeAt(0).cloneRange();
      } catch {
        savedSelectionRef.current = null;
      }
    }
  }, []);

  const saveCaretPosition = useCallback((context: HTMLElement) => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);

    const charOffset = measureLogicalLengthBefore(context, range.endContainer, range.endOffset);

    let blockIdx = -1;
    let nestedBlockIdx: number | undefined = undefined;
    let offsetInBlock = 0;
    try {
      const root = unwrapPageFlowContainer(context);
      const children = Array.from(root.children) as HTMLElement[];
      blockIdx = children.findIndex((c) => c === range.startContainer || c.contains(range.startContainer));
      if (blockIdx >= 0) {
        let leafContainer: HTMLElement = children[blockIdx];
        if (leafContainer.tagName === 'UL' || leafContainer.tagName === 'OL') {
          const liChildren = Array.from(leafContainer.children) as HTMLElement[];
          const liIdx = liChildren.findIndex((li) => li === range.startContainer || li.contains(range.startContainer));
          if (liIdx >= 0) {
            nestedBlockIdx = liIdx;
            leafContainer = liChildren[liIdx];
          }
        }
        offsetInBlock = measureLogicalLengthBefore(leafContainer, range.startContainer, range.startOffset);
      }
    } catch {
      blockIdx = -1;
    }

    return {
      startContainer: range.startContainer,
      startOffset: range.startOffset,
      endContainer: range.endContainer,
      endOffset: range.endOffset,
      charOffset,
      blockIdx,
      nestedBlockIdx,
      offsetInBlock,
      context,
    };
  }, [measureLogicalLengthBefore]);

  const restoreCaretPosition = useCallback((savedPosition: any, fallbackContext?: HTMLElement) => {
    if (!savedPosition) return;
    const selection = window.getSelection();
    if (!selection) return;

    try {
      if (
        savedPosition.startContainer &&
        document.contains(savedPosition.startContainer) &&
        savedPosition.endContainer &&
        document.contains(savedPosition.endContainer)
      ) {
        const range = document.createRange();
        range.setStart(savedPosition.startContainer, savedPosition.startOffset);
        range.setEnd(savedPosition.endContainer, savedPosition.endOffset);
        selection.removeAllRanges();
        selection.addRange(range);
        return;
      }
    } catch {}

    const targetContext = fallbackContext || savedPosition.context;
    if (targetContext && typeof savedPosition.blockIdx === 'number' && savedPosition.blockIdx >= 0) {
      try {
        const root = unwrapPageFlowContainer(targetContext);
        const blk = root.children[savedPosition.blockIdx] as HTMLElement | undefined;
        if (blk) {
          let leaf: HTMLElement = blk;
          if (blk.tagName === 'UL' || blk.tagName === 'OL') {
            if (typeof savedPosition.nestedBlockIdx === 'number' && blk.children[savedPosition.nestedBlockIdx]) {
              leaf = blk.children[savedPosition.nestedBlockIdx] as HTMLElement;
            } else if (blk.firstElementChild) {
              leaf = blk.firstElementChild as HTMLElement;
            }
          }
          if (placeCaretAtLogicalOffset(leaf, savedPosition.offsetInBlock || 0, selection)) {
            return;
          }
        }
      } catch {}
    }

    if (targetContext && typeof savedPosition.charOffset === 'number') {
      setCaretPosition(targetContext, savedPosition.charOffset);
    }
  }, [placeCaretAtLogicalOffset, setCaretPosition]);

  const isCaretAtAbsolutePageStart = useCallback((pageEl: HTMLElement): boolean => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
    try {
      const range = sel.getRangeAt(0);
      const root = unwrapPageFlowContainer(pageEl);

      const topBlocks = Array.from(root.children) as HTMLElement[];
      if (topBlocks.length > 0) {
        const firstBlock = topBlocks[0];
        if (range.startContainer !== root && range.startContainer !== pageEl && !firstBlock.contains(range.startContainer)) {
          return false;
        }
        if ((range.startContainer === root || range.startContainer === pageEl) && range.startOffset > 0) {
          return false;
        }
        let firstLeaf: HTMLElement = firstBlock;
        if (firstBlock.tagName === 'UL' || firstBlock.tagName === 'OL') {
          firstLeaf = (firstBlock.firstElementChild as HTMLElement) || firstBlock;
        } else if (firstBlock.tagName === 'DIV') {
          const nestedFirst = firstBlock.querySelector('p, li, h1, h2, h3, h4, h5, h6, blockquote, pre') as HTMLElement | null;
          if (nestedFirst) firstLeaf = nestedFirst;
        }
        if (firstBlock !== firstLeaf && !firstLeaf.contains(range.startContainer) && range.startContainer !== firstBlock) {
          return false;
        }
        const preRange = document.createRange();
        preRange.selectNodeContents(firstLeaf);
        if (firstLeaf.contains(range.startContainer) || firstLeaf === range.startContainer) {
          preRange.setEnd(range.startContainer, range.startOffset);
        } else {
          preRange.collapse(true);
        }
        const preText = preRange.toString().replace(/[\u200B\uFEFF\s]/g, '');
        if (preText.length > 0) return false;
        const preFrag = preRange.cloneContents();
        if (preFrag.querySelector('img, table, hr')) return false;
        const preBrs = preFrag.querySelectorAll('br').length;
        if (preBrs > 0) {
          const leafHasRealContent = Boolean(firstLeaf.textContent?.trim() || firstLeaf.querySelector('img, table, hr'));
          if (leafHasRealContent || preBrs > 1) return false;
        }
        return true;
      }

      const preRange = document.createRange();
      preRange.selectNodeContents(root);
      preRange.setEnd(range.startContainer, range.startOffset);
      return preRange.toString().replace(/[\u200B\uFEFF\s]/g, '').length === 0;
    } catch {
      return false;
    }
  }, []);

  const isCaretAtAbsolutePageEnd = useCallback((pageEl: HTMLElement): boolean => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
    try {
      const range = sel.getRangeAt(0);
      const root = unwrapPageFlowContainer(pageEl);

      const topBlocks = Array.from(root.children) as HTMLElement[];
      if (topBlocks.length > 0) {
        const lastBlock = topBlocks[topBlocks.length - 1];
        if (range.endContainer !== root && range.endContainer !== pageEl && !lastBlock.contains(range.endContainer)) {
          return false;
        }
        if ((range.endContainer === root || range.endContainer === pageEl) && range.endOffset < root.childNodes.length) {
          return false;
        }
        let lastLeaf: HTMLElement = lastBlock;
        if (lastBlock.tagName === 'UL' || lastBlock.tagName === 'OL') {
          lastLeaf = (lastBlock.lastElementChild as HTMLElement) || lastBlock;
        } else if (lastBlock.tagName === 'DIV') {
          const nestedAll = lastBlock.querySelectorAll<HTMLElement>('p, li, h1, h2, h3, h4, h5, h6, blockquote, pre');
          if (nestedAll.length > 0) lastLeaf = nestedAll[nestedAll.length - 1];
        }
        if (lastBlock !== lastLeaf && !lastLeaf.contains(range.endContainer) && range.endContainer !== lastBlock) {
          return false;
        }
        const postRange = document.createRange();
        postRange.selectNodeContents(lastLeaf);
        if (lastLeaf.contains(range.endContainer) || lastLeaf === range.endContainer) {
          postRange.setStart(range.endContainer, range.endOffset);
        } else {
          postRange.collapse(false);
        }
        const postText = postRange.toString().replace(/[\u200B\uFEFF\s]/g, '');
        if (postText.length > 0) return false;
        const postFrag = postRange.cloneContents();
        if (postFrag.querySelector('img, table, hr')) return false;
        const postBrs = postFrag.querySelectorAll('br').length;
        if (postBrs > 1) return false;
        return true;
      }

      const postRange = document.createRange();
      postRange.selectNodeContents(root);
      postRange.setStart(range.endContainer, range.endOffset);
      return postRange.toString().replace(/[\u200B\uFEFF\s]/g, '').length === 0;
    } catch {
      return false;
    }
  }, []);

  interface PendingCaretTarget {
    pageIdx: number;
    blockIdx: number;
    nestedBlockIdx?: number;
    offsetInBlock: number;
    totalCharOffset: number;
  }

  const pendingCaretRestoreRef = useRef<PendingCaretTarget | null>(null);
  const forceDomReflowSyncRef = useRef<boolean>(false);
  const isComposingRef = useRef<boolean>(false);
  const lastInputTypeRef = useRef<string>('');
  const pendingIsDeleteOpRef = useRef<boolean>(false);
  const lastAlignCaretAtRef = useRef<number>(0);

  const restoreCaretToTarget = useCallback((target: PendingCaretTarget, attempt = 0) => {
    const el = pageRefs.current[target.pageIdx] || (target.pageIdx === 0 ? editorRef.current : null);
    if (!el) {
      if (attempt < 15) {
        setTimeout(() => restoreCaretToTarget(target, attempt + 1), 25);
      }
      return;
    }

    el.focus({ preventScroll: true });
    const sel = window.getSelection();
    if (!sel) return;

    try {
      const container = unwrapPageFlowContainer(el);
      const targetBlock = container.children[target.blockIdx] as HTMLElement | undefined;
      if (targetBlock) {
        let leafTarget: HTMLElement = targetBlock;
        if (targetBlock.tagName === 'UL' || targetBlock.tagName === 'OL') {
          if (typeof target.nestedBlockIdx === 'number' && targetBlock.children[target.nestedBlockIdx]) {
            leafTarget = targetBlock.children[target.nestedBlockIdx] as HTMLElement;
          } else if (targetBlock.firstElementChild) {
            leafTarget = targetBlock.firstElementChild as HTMLElement;
          }
        }
        const placedNode = placeCaretAtLogicalOffset(leafTarget, target.offsetInBlock, sel);
        if (placedNode) {
          try {
            const ws = workspaceRef.current;
            if (ws) {
              const nodeRect = placedNode.getBoundingClientRect();
              const wsRect = ws.getBoundingClientRect();
              if (nodeRect.top < wsRect.top + 30 || nodeRect.bottom > wsRect.bottom - 30) {
                placedNode.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
              }
            }
          } catch {}
          saveExactRange();
          return;
        }
      }
    } catch {}

    setCaretPosition(el, target.totalCharOffset);
    saveExactRange();
  }, [editorRef, placeCaretAtLogicalOffset, saveExactRange, setCaretPosition]);

  const pendingFocusClickRef = useRef<{ pageIdx: number; clientX?: number; clientY?: number } | null>(null);

  const ensureEditableBodyHasParagraph = useCallback((container: HTMLElement): HTMLElement => {
    const root = unwrapPageFlowContainer(container);
    if (root.children.length === 0) {
      const existingText = root.textContent?.trim();
      if (existingText) {
        const p = document.createElement('p');
        p.textContent = existingText;
        root.innerHTML = '';
        root.appendChild(p);
      } else {
        root.innerHTML = '<p><br></p>';
      }
    }
    return root;
  }, []);

  const placeCaretInEditableBody = useCallback((bodyEl: HTMLElement, clientX?: number, clientY?: number) => {
    if (isReadMode) return;
    const root = ensureEditableBodyHasParagraph(bodyEl);
    bodyEl.focus({ preventScroll: true });

    const sel = window.getSelection();
    if (!sel) return;

    const leafSelector = 'p, h1, h2, h3, h4, h5, h6, li, td, th, blockquote, pre';
    const isInsideLeafOrText = (node: Node | null): boolean => {
      if (!node || !bodyEl.contains(node)) return false;
      if (node.nodeType === Node.TEXT_NODE) return true;
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el === bodyEl || el === root || isFlowWrapperClass(el)) return false;
        return Boolean(el.closest(leafSelector));
      }
      return false;
    };

    try {
      if (typeof clientX === 'number' && typeof clientY === 'number' && (clientX > 0 || clientY > 0)) {
        let hitRange: Range | null = null;
        if (document.caretRangeFromPoint) {
          hitRange = document.caretRangeFromPoint(clientX, clientY);
        } else if ((document as any).caretPositionFromPoint) {
          const pos = (document as any).caretPositionFromPoint(clientX, clientY);
          if (pos && pos.offsetNode) {
            hitRange = document.createRange();
            hitRange.setStart(pos.offsetNode, pos.offset);
            hitRange.collapse(true);
          }
        }
        if (hitRange && isInsideLeafOrText(hitRange.startContainer)) {
          sel.removeAllRanges();
          sel.addRange(hitRange);
          saveExactRange();
          return;
        }
      }

      const blocks: HTMLElement[] = Array.from(root.querySelectorAll(leafSelector)) as HTMLElement[];
      const candidates: HTMLElement[] =
        blocks.length > 0
          ? blocks
          : Array.from(root.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
      if (candidates.length > 0) {
        let targetBlock = candidates[candidates.length - 1];
        let collapseToStart = false;

        if (typeof clientY === 'number' && clientY > 0) {
          const firstRect = candidates[0].getBoundingClientRect();
          if (clientY < firstRect.top) {
            targetBlock = candidates[0];
            collapseToStart = true;
          } else {
            for (const blk of candidates) {
              const r = blk.getBoundingClientRect();
              if (clientY >= r.top && clientY <= r.bottom) {
                targetBlock = blk;
                break;
              }
            }
          }
        }

        const walker = document.createTreeWalker(targetBlock, NodeFilter.SHOW_TEXT, null);
        let textNode: Text | null = null;
        let n: Text | null;
        while ((n = walker.nextNode() as Text | null)) {
          if ((n.nodeValue || '').length > 0) {
            textNode = n;
            if (collapseToStart) break;
          }
        }

        const fallbackRange = document.createRange();
        if (textNode) {
          fallbackRange.setStart(textNode, collapseToStart ? 0 : (textNode.nodeValue?.length || 0));
          fallbackRange.collapse(true);
        } else if (!targetBlock.textContent?.trim()) {
          fallbackRange.setStart(targetBlock, 0);
          fallbackRange.collapse(true);
        } else {
          fallbackRange.selectNodeContents(targetBlock);
          fallbackRange.collapse(collapseToStart);
        }
        sel.removeAllRanges();
        sel.addRange(fallbackRange);
        saveExactRange();
      }
    } catch {}
  }, [ensureEditableBodyHasParagraph, isReadMode, saveExactRange]);

  const focusAndActivatePage = useCallback((pageIdx: number, clientX?: number, clientY?: number) => {
    if (isReadMode) return;
    setActiveFocusedPageIdx(pageIdx);
    onTargetFocus?.('body');
    const el = pageRefs.current[pageIdx] || (pageIdx === 0 ? editorRef.current : null);
    if (el) {
      placeCaretInEditableBody(el, clientX, clientY);
    } else {
      pendingFocusClickRef.current = { pageIdx, clientX, clientY };
    }
  }, [editorRef, isReadMode, onTargetFocus, placeCaretInEditableBody]);

  // Synchronize DOM elements for ALL pages when unifiedPages or docState.contentHtml changes
  useEffect(() => {
    const pendingCaret = pendingCaretRestoreRef.current;
    const forceReflowSync = Boolean(pendingCaret) || forceDomReflowSyncRef.current;
    forceDomReflowSyncRef.current = false;
    const normalizedIncoming = docState.contentHtml || '';
    const isExternalChange = lastSyncedHtmlRef.current !== normalizedIncoming;

    if (isExternalChange || forceReflowSync) {
      isUpdatingFromState.current = false;
      lastSyncedHtmlRef.current = normalizedIncoming;
      cleanedPageCacheRef.current.clear();
    }

    unifiedPages.forEach((sliceHtml, idx) => {
      const el = pageRefs.current[idx] || (idx === 0 ? editorRef.current : null);
      if (!el) return;

      // الحفاظ على فقرات الأسطر الجديدة (Enter) عند نهاية الصفحة دون اقتطاعها
      let sanitizedSlice = sliceHtml || '<p><br></p>';
      if (!sanitizedSlice.trim()) sanitizedSlice = '<p><br></p>';

      const sel = window.getSelection();
      const hasSelectionInEl = sel && sel.anchorNode && (el === sel.anchorNode || el.contains(sel.anchorNode));
      const isCurrentActive = document.activeElement === el || el.contains(document.activeElement) || Boolean(hasSelectionInEl);

      if (forceReflowSync || isExternalChange || !isCurrentActive) {
        if (el.innerHTML.trim() !== sanitizedSlice.trim()) {
          const savedPosition = !forceReflowSync && isCurrentActive ? saveCaretPosition(el) : null;
          el.innerHTML = sanitizedSlice;
          el.dataset.hydratedPage = String(idx);
          memoryManager.optimizeContainerImages(el);
          if (!forceReflowSync && isCurrentActive && savedPosition) {
            restoreCaretPosition(savedPosition, el);
          }
        }
      }
    });

    if (pendingCaret) {
      setActiveFocusedPageIdx(pendingCaret.pageIdx);
      pendingCaretRestoreRef.current = null;
      restoreCaretToTarget(pendingCaret);
    } else if (pendingFocusClickRef.current) {
      const pending = pendingFocusClickRef.current;
      const targetEl = pageRefs.current[pending.pageIdx] || (pending.pageIdx === 0 ? editorRef.current : null);
      if (targetEl) {
        pendingFocusClickRef.current = null;
        requestAnimationFrame(() => {
          placeCaretInEditableBody(targetEl, pending.clientX, pending.clientY);
        });
      }
    }
  }, [unifiedPages, docState.contentHtml, saveCaretPosition, restoreCaretPosition, restoreCaretToTarget, placeCaretInEditableBody, editorRef]);

  useEffect(() => {
    try {
      document.execCommand('defaultParagraphSeparator', false, 'p');
    } catch {}
    unifiedPages.forEach((sliceHtml, idx) => {
      const el = pageRefs.current[idx] || (idx === 0 ? editorRef.current : null);
      if (el && (!el.innerHTML || el.innerHTML.trim() === '')) {
        el.innerHTML = sliceHtml || '<p><br></p>';
      }
    });
  }, []);

  const resetInternalScroll = useCallback(() => {
    const activeEl = pageRefs.current[activeFocusedPageIdx] || editorRef.current;
    if (activeEl) {
      if (activeEl.scrollTop !== 0) activeEl.scrollTop = 0;
      if (activeEl.scrollLeft !== 0) activeEl.scrollLeft = 0;
    }
  }, [activeFocusedPageIdx, editorRef]);

  useEffect(() => {
    resetInternalScroll();
  }, [docState.contentHtml, resetInternalScroll]);

  useEffect(() => {
    if (headerRef.current && document.activeElement !== headerRef.current) {
      if (headerRef.current.innerText !== docState.headerText) {
        headerRef.current.innerText = docState.headerText;
      }
    }
  }, [docState.headerText]);

  useEffect(() => {
    if (footerRef.current && document.activeElement !== footerRef.current) {
      if (footerRef.current.innerText !== docState.footerText) {
        footerRef.current.innerText = docState.footerText;
      }
    }
  }, [docState.footerText]);

  const focusPageAtStart = useCallback((pageIndex: number, attempts = 0) => {
    const el = pageRefs.current[pageIndex] || (pageIndex === 0 ? editorRef.current : null);
    if (el) {
      el.focus({ preventScroll: true });
      try {
        const root = unwrapPageFlowContainer(el);
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        let firstText: Text | null = null;
        let node: Text | null;
        while ((node = walker.nextNode() as Text | null)) {
          if ((node.nodeValue || '').length > 0) {
            firstText = node;
            break;
          }
        }
        const sel = window.getSelection();
        const range = document.createRange();
        if (firstText) {
          range.setStart(firstText, 0);
        } else {
          let leaf: HTMLElement = (root.firstElementChild as HTMLElement) || root;
          if ((leaf.tagName === 'UL' || leaf.tagName === 'OL') && leaf.firstElementChild) {
            leaf = leaf.firstElementChild as HTMLElement;
          }
          range.setStart(leaf, 0);
        }
        range.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(range);
      } catch (e) {
        console.warn('Focus page range notice:', e);
      }
    } else if (attempts < 15) {
      setTimeout(() => focusPageAtStart(pageIndex, attempts + 1), 30);
    }
  }, [editorRef]);

  const stripCaretMarkerFromHtml = useCallback((html: string): string => {
    return (html || '').replace(/<span[^>]*data-word-caret="1"[^>]*>[\s\S]*?<\/span>/gi, '');
  }, []);

  const getPageFlowSignature = useCallback((html: string): string => {
    return (html || '')
      .replace(/<span[^>]*data-word-caret="1"[^>]*>[\s\S]*?<\/span>/gi, '')
      .replace(/<span[^>]*class="[^"]*spellcheck-error[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '$1')
      .replace(/<(p|div|li|h[1-6]|tr)[^>]*>/gi, '|$1:')
      .replace(/<br\s*\/?>/gi, '<br>')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/[\u200B\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }, []);

  const findCaretTargetInPages = useCallback((markedPages: string[]): PendingCaretTarget | null => {
    for (let pIdx = 0; pIdx < markedPages.length; pIdx++) {
      const pageHtml = markedPages[pIdx] || '';
      if (!pageHtml.includes('data-word-caret="1"')) continue;

      const probe = document.createElement('div');
      probe.innerHTML = pageHtml;
      const marker = probe.querySelector('[data-word-caret="1"]');
      if (!marker) continue;

      const totalCharOffset = measureLogicalLengthBefore(probe, marker);

      const root = unwrapPageFlowContainer(probe);
      const rootChildren = Array.from(root.children) as HTMLElement[];
      let blockIdx = rootChildren.findIndex((child) => child === marker || child.contains(marker));
      if (blockIdx < 0) blockIdx = 0;

      let nestedBlockIdx: number | undefined = undefined;
      let offsetInBlock = 0;
      const targetBlock = rootChildren[blockIdx];
      if (targetBlock) {
        let leafContainer: HTMLElement = targetBlock;
        if (targetBlock.tagName === 'UL' || targetBlock.tagName === 'OL') {
          const liChildren = Array.from(targetBlock.children) as HTMLElement[];
          const liIdx = liChildren.findIndex((li) => li === marker || li.contains(marker));
          if (liIdx >= 0) {
            nestedBlockIdx = liIdx;
            leafContainer = liChildren[liIdx];
          }
        }
        offsetInBlock = measureLogicalLengthBefore(leafContainer, marker);
      }

      return { pageIdx: pIdx, blockIdx, nestedBlockIdx, offsetInBlock, totalCharOffset };
    }
    return null;
  }, [measureLogicalLengthBefore]);

  // Measure actual rendered content height inside a page editor ignoring trailing blank lines (O(1) tail scan)
  const measureUnscaledContentHeightPx = useCallback((el: HTMLElement): number => {
    try {
      const zoomScale = Math.max(0.1, (docState.zoom || 100) / 100);
      const isBodyTarget = el.getAttribute('data-word-target') === 'body';
      const padTop = isBodyTarget
        ? (paperMetrics.bodyPaddingTopCm || 0) * CSS_PX_PER_CM
        : parseFloat(window.getComputedStyle(el).paddingTop) || 0;
      const elRect = el.getBoundingClientRect();
      const contentStartTop = elRect.top + padTop * zoomScale;

      const container = unwrapPageFlowContainer(el);
      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
      const activeRangeNode = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).startContainer : null;

      let maxChildBottom = contentStartTop;
      const children = container.children;
      const childCount = children.length;
      const isBlankElement = (node: HTMLElement) =>
        (node.tagName === 'P' || node.tagName === 'DIV') &&
        !node.textContent?.trim() &&
        !node.querySelector('img, table, hr');

      // Find last meaningful non-blank child index (still include trailing blank block if it holds the user's caret)
      let lastEffectiveIdx = childCount - 1;
      while (lastEffectiveIdx >= 0) {
        const tail = children[lastEffectiveIdx] as HTMLElement;
        if (
          tail.getAttribute('data-page-break') === 'true' ||
          tail.classList.contains('word-page-break')
        ) {
          lastEffectiveIdx--;
          continue;
        }
        const hasCaretInside = Boolean(activeRangeNode && tail.contains(activeRangeNode));
        if (isBlankElement(tail) && !hasCaretInside && lastEffectiveIdx > 0) {
          lastEffectiveIdx--;
          continue;
        }
        break;
      }

      // Scan only the tail meaningful blocks (max 6) instead of measuring every block in the page on every keystroke
      const startScanIdx = Math.max(0, lastEffectiveIdx - 5);
      for (let i = lastEffectiveIdx; i >= startScanIdx; i--) {
        const child = children[i] as HTMLElement;
        if (
          child.getAttribute('data-page-break') === 'true' ||
          child.classList.contains('word-page-break')
        ) {
          continue;
        }
        if (isBlankElement(child) && childCount <= 1) continue;

        const rect = child.getBoundingClientRect();
        if (rect.bottom > maxChildBottom) {
          maxChildBottom = rect.bottom;
        }
      }

      if (childCount === 0 && (el.textContent || '').trim().length > 0) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rect = range.getBoundingClientRect();
        if (rect.bottom > maxChildBottom) {
          maxChildBottom = rect.bottom;
        }
      }

      return Math.max(0, (maxChildBottom - contentStartTop) / zoomScale);
    } catch {
      return 0;
    }
  }, [docState.zoom, paperMetrics.bodyPaddingTopCm]);

  const cleanedPageCacheRef = useRef<Map<number, { raw: string; cleaned: string }>>(new Map());

  const syncLinkedDocumentFlow = useCallback((activePageIndex?: number, forceRepaginate = false, overrideManualBreakAfter?: boolean[]) => {
    isUpdatingFromState.current = true;
    const effectiveManualBreaks = overrideManualBreakAfter || manualBreakAfter;

    const cleanIntraPageDuplicateFlowAttrs = (chunkHtml: string): string => {
      if (!chunkHtml) return '';
      try {
        const cleaned = chunkHtml;
        if (!cleaned.includes('data-flow-')) {
          return cleaned;
        }

        const probe = document.createElement('div');
        probe.innerHTML = cleaned;
        ['data-flow-id', 'data-flow-item-id'].forEach((attrName) => {
          const seen = new Map<string, HTMLElement[]>();
          probe.querySelectorAll<HTMLElement>(`[${attrName}]`).forEach((node) => {
            const val = node.getAttribute(attrName);
            if (!val) return;
            const list = seen.get(val) || [];
            list.push(node);
            seen.set(val, list);
          });
          seen.forEach((nodes) => {
            if (nodes.length <= 1) return;
            for (let k = 0; k < nodes.length - 1; k++) {
              nodes[k].removeAttribute(attrName);
              nodes[k].removeAttribute('data-flow-part');
            }
          });
        });
        return probe.innerHTML;
      } catch {
        return chunkHtml;
      }
    };

    const cleanChunks: string[] = [];
    const pageCache = cleanedPageCacheRef.current;
    for (let i = 0; i < unifiedPages.length; i++) {
      const el = pageRefs.current[i] || (i === 0 ? editorRef.current : null);
      const inner = el ? el.innerHTML : (unifiedPages[i] || '');
      const cached = pageCache.get(i);
      if (cached && cached.raw === inner) {
        cleanChunks.push(cached.cleaned);
        continue;
      }
      const normalized = cleanIntraPageDuplicateFlowAttrs(
        stripCaretMarkerFromHtml(inner).replace(/<(p|div)([^>]*)>\s*<\/\1>/gi, '<$1$2><br></$1>')
      );
      pageCache.set(i, { raw: inner, cleaned: normalized });
      cleanChunks.push(normalized);
    }
    if (pageCache.size > unifiedPages.length) {
      for (const k of pageCache.keys()) {
        if (k >= unifiedPages.length) pageCache.delete(k);
      }
    }

    // إذا فاضت الصفحة الحالية وكان الفاصل بعدها يدوياً نحو صفحة تالية فارغة، افتح الفاصل ليتدفق النص بسلاسة للصفحة التالية
    let workingManualBreaks = [...effectiveManualBreaks];
    const activeProbeEl =
      activePageIndex !== undefined
        ? (pageRefs.current[activePageIndex] || (activePageIndex === 0 ? editorRef.current : null))
        : (pageRefs.current[activeFocusedPageIdx] || editorRef.current);
    const activeProbeIdx = activePageIndex ?? activeFocusedPageIdx;
    if (
      !isWebMode &&
      activeProbeEl &&
      activeProbeIdx >= 0 &&
      activeProbeIdx < cleanChunks.length - 1 &&
      workingManualBreaks[activeProbeIdx]
    ) {
      const probeH = measureUnscaledContentHeightPx(activeProbeEl);
      const maxH = Math.max(100, Math.floor(unifiedLayout.printableHeightPx) - 12);
      if (probeH > maxH + 1) {
        const nextRaw = cleanChunks[activeProbeIdx + 1] || '';
        const nextText = nextRaw.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
        const nextHasMedia = /<(?:img|table|canvas|svg|iframe)\b/i.test(nextRaw);
        if (!nextText && !nextHasMedia) {
          workingManualBreaks[activeProbeIdx] = false;
        }
      }
    }

    const rawCombined = reassembleLinkedDocumentHtml(cleanChunks, workingManualBreaks, MANUAL_PAGE_BREAK_HTML);
    const cleanCombined = (forceRepaginate || rawCombined.length < 16_000)
      ? deduplicateConsecutiveHtmlBlocks(rawCombined)
      : rawCombined;

    const resolveActivePageIdx = (): number => {
      if (activePageIndex !== undefined) return activePageIndex;
      try {
        const activeNode =
          (document.activeElement as HTMLElement | null) ||
          (window.getSelection()?.anchorNode as HTMLElement | null);
        const anchorEl =
          activeNode && activeNode.nodeType === Node.TEXT_NODE
            ? activeNode.parentElement
            : (activeNode as HTMLElement | null);
        const pageHost = anchorEl?.closest?.('[data-page-index]') as HTMLElement | null;
        if (pageHost) {
          const parsed = parseInt(pageHost.getAttribute('data-page-index') || '0', 10);
          if (!Number.isNaN(parsed)) return parsed;
        }
      } catch {}
      return Math.max(0, Math.min(activeFocusedPageIdx, unifiedPages.length - 1));
    };

    const activeIdx = resolveActivePageIdx();
    const activeEl = pageRefs.current[activeIdx] || (activeIdx === 0 ? editorRef.current : null);
    const currentInputType = lastInputTypeRef.current || '';
    const isDeleteOp = currentInputType.startsWith('delete') || pendingIsDeleteOpRef.current || forceRepaginate;
    lastInputTypeRef.current = '';
    pendingIsDeleteOpRef.current = false;

    if (isWebMode) {
      if (cleanCombined !== lastSyncedHtmlRef.current) {
        lastSyncedHtmlRef.current = cleanCombined;
        onUpdateContent(cleanCombined);
      }
      setTimeout(() => {
        isUpdatingFromState.current = false;
      }, 40);
      return;
    }

    let shouldCheckReflow = forceRepaginate;
    if (!shouldCheckReflow && activeEl) {
      const activeContentH = measureUnscaledContentHeightPx(activeEl);
      const maxAllowedH = Math.max(100, Math.floor(unifiedLayout.printableHeightPx) - 12);
      const isOverflowing =
        activeContentH > maxAllowedH + 2 ||
        (activeEl.scrollHeight > activeEl.clientHeight + 2 && activeContentH > maxAllowedH - 8);

      const lineHeightPx = paperMetrics.capacity.lineHeightPx || 20;
      const hasSpaceForMore = activeContentH <= maxAllowedH - lineHeightPx * 0.65;

      // Only pull text backward from next page on deletions (skip full-doc repagination during normal forward typing unless overflowing!)
      const canPullFromNext =
        isDeleteOp &&
        activeIdx < unifiedPages.length - 1 &&
        !workingManualBreaks[activeIdx] &&
        hasSpaceForMore;

      let canPullIntoPrevPage = false;
      if (isDeleteOp && activeIdx > 0 && !workingManualBreaks[activeIdx - 1]) {
        const prevEl = pageRefs.current[activeIdx - 1] || (activeIdx - 1 === 0 ? editorRef.current : null);
        if (prevEl) {
          const prevContentH = measureUnscaledContentHeightPx(prevEl);
          if (prevContentH <= maxAllowedH - lineHeightPx * 0.65) {
            canPullIntoPrevPage = true;
          }
        }
      }

      if (isOverflowing || canPullFromNext || canPullIntoPrevPage) {
        shouldCheckReflow = true;
      }
    }

    const manualBreaksChanged = workingManualBreaks.some((v, idx) => v !== effectiveManualBreaks[idx]);
    if (shouldCheckReflow) {
      const testMeta = calculateUnifiedDocumentPagesWithMeta(cleanCombined, paperMetrics);
      const pageCountChanged = testMeta.pages.length !== unifiedPages.length;
      const boundaryShifted =
        pageCountChanged ||
        testMeta.pages.some((p, i) => getPageFlowSignature(p) !== getPageFlowSignature(cleanChunks[i] || ''));

      if (boundaryShifted || Boolean(overrideManualBreakAfter) || manualBreaksChanged) {
        let insertedMarker: HTMLSpanElement | null = null;
        let injectedTempBr: HTMLBRElement | null = null;
        const sel = window.getSelection();
        const selectionOwnerEl =
          sel && sel.rangeCount > 0
            ? (pageRefs.current.find((p) => p && p.contains(sel.getRangeAt(0).startContainer)) ||
                (activeEl && activeEl.contains(sel.getRangeAt(0).startContainer) ? activeEl : null))
            : null;
        if (sel && sel.rangeCount > 0 && selectionOwnerEl) {
          try {
            const range = sel.getRangeAt(0).cloneRange();
            range.collapse(true);
            insertedMarker = document.createElement('span');
            insertedMarker.setAttribute('data-word-caret', '1');
            insertedMarker.setAttribute('style', 'display:inline;font-size:0;line-height:0;');
            range.insertNode(insertedMarker);

            const parentBlock = insertedMarker.parentElement;
            if (
              parentBlock &&
              (parentBlock.tagName === 'P' || parentBlock.tagName === 'DIV') &&
              !parentBlock.textContent?.trim() &&
              !parentBlock.querySelector('br, img, table')
            ) {
              injectedTempBr = document.createElement('br');
              parentBlock.appendChild(injectedTempBr);
            }
          } catch {
            insertedMarker = null;
          }
        }

        if (insertedMarker) {
          const markedChunks: string[] = [];
          for (let i = 0; i < unifiedPages.length; i++) {
            const el = pageRefs.current[i] || (i === 0 ? editorRef.current : null);
            const rawChunk = el ? el.innerHTML : (unifiedPages[i] || '');
            markedChunks.push(
              cleanIntraPageDuplicateFlowAttrs(
                rawChunk.replace(/<(p|div)([^>]*)>\s*<\/\1>/gi, '<$1$2><br></$1>')
              )
            );
          }
          if (insertedMarker.parentNode) {
            insertedMarker.parentNode.removeChild(insertedMarker);
          }
          if (injectedTempBr && injectedTempBr.parentNode) {
            injectedTempBr.parentNode.removeChild(injectedTempBr);
          }

          const markedCombined = deduplicateConsecutiveHtmlBlocks(
            reassembleLinkedDocumentHtml(markedChunks, workingManualBreaks, MANUAL_PAGE_BREAK_HTML)
          );
          const markedMeta = calculateUnifiedDocumentPagesWithMeta(markedCombined, paperMetrics);
          const caretTarget = findCaretTargetInPages(markedMeta.pages);
          if (caretTarget) {
            pendingCaretRestoreRef.current = caretTarget;
          }
        }

        forceDomReflowSyncRef.current = true;
        cleanedPageCacheRef.current.clear();
        lastSyncedHtmlRef.current = cleanCombined;
        onUpdateContent(cleanCombined);
        setTimeout(() => {
          isUpdatingFromState.current = false;
        }, 70);
        return;
      }
    }

    if (cleanCombined === lastSyncedHtmlRef.current) {
      isUpdatingFromState.current = false;
      return;
    }

    lastSyncedHtmlRef.current = cleanCombined;
    onUpdateContent(cleanCombined);
    setTimeout(() => {
      isUpdatingFromState.current = false;
    }, 70);
  }, [
    unifiedPages,
    manualBreakAfter,
    showPageBreaks,
    paperMetrics,
    activeFocusedPageIdx,
    measureUnscaledContentHeightPx,
    stripCaretMarkerFromHtml,
    getPageFlowSignature,
    findCaretTargetInPages,
    onUpdateContent,
    editorRef,
    isWebMode,
    unifiedLayout,
  ]);

  const autoOverflowGuardRef = useRef<{ sig: string; count: number }>({ sig: '', count: 0 });
  useEffect(() => {
    if (isReadMode || isWebMode) return;
    const sig = `${paperMetrics.heightCm}|${paperMetrics.printableHeightPx}|${fontsVersion}|${unifiedPages.length}`;
    if (autoOverflowGuardRef.current.sig !== sig) {
      autoOverflowGuardRef.current = { sig, count: 0 };
    }
    if (autoOverflowGuardRef.current.count >= 2) return;

    const rafId = requestAnimationFrame(() => {
      if (isUpdatingFromState.current || isComposingRef.current) return;
      const maxPrintable = Math.max(120, Math.floor(paperMetrics.printableHeightPx) - 12);
      for (let i = 0; i < unifiedPages.length; i++) {
        const el = pageRefs.current[i] || (i === 0 ? editorRef.current : null);
        if (!el || el.scrollHeight <= el.clientHeight + 2) continue;
        const contentH = measureUnscaledContentHeightPx(el);
        if (contentH > maxPrintable + 4) {
          autoOverflowGuardRef.current.count += 1;
          syncLinkedDocumentFlow(i, true);
          break;
        }
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [unifiedPages, paperMetrics, showPageBreaks, fontsVersion, isReadMode, isWebMode, measureUnscaledContentHeightPx, syncLinkedDocumentFlow, editorRef]);

  const handleUnlockPageBreak = useCallback((boundaryPageIdx: number, caretOwnerPageIdx?: number) => {
    const updatedBreaks = [...manualBreakAfter];
    updatedBreaks[boundaryPageIdx] = false;
    syncLinkedDocumentFlow(caretOwnerPageIdx ?? boundaryPageIdx, true, updatedBreaks);
  }, [manualBreakAfter, syncLinkedDocumentFlow]);

  const focusPageAtEnd = useCallback((pageIndex: number) => {
    const targetPage = pageRefs.current[pageIndex] || (pageIndex === 0 ? editorRef.current : null);
    if (!targetPage) return;
    targetPage.focus({ preventScroll: true });
    try {
      const root = unwrapPageFlowContainer(targetPage);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      let lastText: Text | null = null;
      let node: Text | null;
      while ((node = walker.nextNode() as Text | null)) {
        if ((node.nodeValue || '').length > 0) lastText = node;
      }
      const range = document.createRange();
      if (lastText) {
        range.setStart(lastText, lastText.nodeValue?.length || 0);
        range.collapse(true);
      } else {
        let leaf: HTMLElement = (root.lastElementChild as HTMLElement) || root;
        if ((leaf.tagName === 'UL' || leaf.tagName === 'OL') && leaf.lastElementChild) {
          leaf = leaf.lastElementChild as HTMLElement;
        }
        range.selectNodeContents(leaf);
        range.collapse(false);
      }
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    } catch {}
  }, [editorRef]);

  const handleCrossPageBoundaryEdit = useCallback((direction: 'backspace' | 'delete', pageIdx: number): boolean => {
    const unwrapFlowRoot = (pageEl: HTMLElement): HTMLElement => unwrapPageFlowContainer(pageEl);

    const deleteLastCharInNode = (block: HTMLElement): boolean => {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, null);
      let lastText: Text | null = null;
      let n: Text | null;
      while ((n = walker.nextNode() as Text | null)) {
        if ((n.nodeValue || '').length > 0) lastText = n;
      }
      if (lastText && lastText.nodeValue) {
        lastText.nodeValue = lastText.nodeValue.slice(0, -1);
        return true;
      }
      return false;
    };

    const deleteFirstCharInNode = (block: HTMLElement): boolean => {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, null);
      let firstText: Text | null = null;
      let n: Text | null;
      while ((n = walker.nextNode() as Text | null)) {
        if ((n.nodeValue || '').length > 0) {
          firstText = n;
          break;
        }
      }
      if (firstText && firstText.nodeValue) {
        firstText.nodeValue = firstText.nodeValue.slice(1);
        return true;
      }
      return false;
    };

    if (direction === 'backspace' && pageIdx > 0) {
      const prevPage = pageRefs.current[pageIdx - 1] || (pageIdx - 1 === 0 ? editorRef.current : null);
      const currPage = pageRefs.current[pageIdx];
      if (!prevPage || !currPage) return false;

      const prevRoot = unwrapFlowRoot(prevPage);
      const currRoot = unwrapFlowRoot(currPage);
      const lastBlock = prevRoot.lastElementChild as HTMLElement | null;
      const firstBlock = currRoot.firstElementChild as HTMLElement | null;

      if (manualBreakAfter[pageIdx - 1]) {
        const updatedBreaks = [...manualBreakAfter];
        updatedBreaks[pageIdx - 1] = false;
        const currHasContent = Boolean(currRoot.textContent?.trim() || currRoot.querySelector('img, table, hr'));
        if (!currHasContent) {
          currRoot.innerHTML = '';
          focusPageAtEnd(pageIdx - 1);
          syncLinkedDocumentFlow(pageIdx - 1, true, updatedBreaks);
          return true;
        }
        if (lastBlock && !lastBlock.textContent?.trim() && !lastBlock.querySelector('img, table, hr')) {
          lastBlock.remove();
        }
        syncLinkedDocumentFlow(pageIdx, true, updatedBreaks);
        return true;
      }

      if (firstBlock && !firstBlock.textContent?.trim() && !firstBlock.querySelector('img, table')) {
        firstBlock.remove();
        focusPageAtEnd(pageIdx - 1);
        syncLinkedDocumentFlow(pageIdx - 1, true);
        return true;
      }

      if (lastBlock && !lastBlock.textContent?.trim() && !lastBlock.querySelector('img, table')) {
        lastBlock.remove();
        syncLinkedDocumentFlow(pageIdx, true);
        return true;
      }

      const isListSeam = Boolean(
        lastBlock && firstBlock &&
        (lastBlock.tagName === 'UL' || lastBlock.tagName === 'OL') &&
        (firstBlock.tagName === 'UL' || firstBlock.tagName === 'OL')
      );
      const lastLiSeam = isListSeam ? (lastBlock!.lastElementChild as HTMLElement | null) : null;
      const firstLiSeam = isListSeam ? (firstBlock!.firstElementChild as HTMLElement | null) : null;
      const hasSplitItemSeam = Boolean(
        lastLiSeam && firstLiSeam &&
        lastLiSeam.getAttribute('data-flow-item-id') &&
        lastLiSeam.getAttribute('data-flow-item-id') === firstLiSeam.getAttribute('data-flow-item-id')
      );

      if (
        lastBlock && firstBlock && !isListSeam &&
        lastBlock.getAttribute('data-flow-id') &&
        lastBlock.getAttribute('data-flow-id') === firstBlock.getAttribute('data-flow-id')
      ) {
        deleteLastCharInNode(lastBlock);
        lastBlock.removeAttribute('data-flow-id');
        lastBlock.removeAttribute('data-flow-part');

        prevPage.focus({ preventScroll: true });
        try {
          const sel = window.getSelection();
          const r = document.createRange();
          const walker = document.createTreeWalker(lastBlock, NodeFilter.SHOW_TEXT, null);
          let lastT: Text | null = null;
          let tn: Text | null;
          while ((tn = walker.nextNode() as Text | null)) {
            if ((tn.nodeValue || '').length > 0) lastT = tn;
          }
          if (lastT) r.setStart(lastT, lastT.nodeValue?.length || 0);
          else r.selectNodeContents(lastBlock);
          r.collapse(false);
          sel?.removeAllRanges();
          sel?.addRange(r);
        } catch {}

        while (firstBlock.firstChild) lastBlock.appendChild(firstBlock.firstChild);
        firstBlock.remove();
        syncLinkedDocumentFlow(pageIdx - 1, true);
        return true;
      }

      if (hasSplitItemSeam && lastLiSeam && firstLiSeam) {
        deleteLastCharInNode(lastLiSeam);
        lastLiSeam.removeAttribute('data-flow-item-id');
        lastLiSeam.removeAttribute('data-flow-part');

        prevPage.focus({ preventScroll: true });
        try {
          const sel = window.getSelection();
          const r = document.createRange();
          const walker = document.createTreeWalker(lastLiSeam, NodeFilter.SHOW_TEXT, null);
          let lastT: Text | null = null;
          let tn: Text | null;
          while ((tn = walker.nextNode() as Text | null)) {
            if ((tn.nodeValue || '').length > 0) lastT = tn;
          }
          if (lastT) r.setStart(lastT, lastT.nodeValue?.length || 0);
          else r.selectNodeContents(lastLiSeam);
          r.collapse(false);
          sel?.removeAllRanges();
          sel?.addRange(r);
        } catch {}

        while (firstLiSeam.firstChild) lastLiSeam.appendChild(firstLiSeam.firstChild);
        firstLiSeam.remove();
        if (firstBlock && firstBlock.children.length === 0) firstBlock.remove();
        syncLinkedDocumentFlow(pageIdx - 1, true);
        return true;
      }

      if (lastBlock && firstBlock) {
        const mergeTarget =
          (lastBlock.tagName === 'UL' || lastBlock.tagName === 'OL') && lastBlock.lastElementChild
            ? (lastBlock.lastElementChild as HTMLElement)
            : lastBlock;
        const mergeSource =
          (firstBlock.tagName === 'UL' || firstBlock.tagName === 'OL') && firstBlock.firstElementChild
            ? (firstBlock.firstElementChild as HTMLElement)
            : firstBlock;

        mergeTarget.removeAttribute('data-flow-id');
        mergeTarget.removeAttribute('data-flow-part');
        mergeTarget.removeAttribute('data-flow-item-id');

        prevPage.focus({ preventScroll: true });
        try {
          const sel = window.getSelection();
          const r = document.createRange();
          const walker = document.createTreeWalker(mergeTarget, NodeFilter.SHOW_TEXT, null);
          let lastT: Text | null = null;
          let tn: Text | null;
          while ((tn = walker.nextNode() as Text | null)) {
            if ((tn.nodeValue || '').length > 0) lastT = tn;
          }
          if (lastT) {
            r.setStart(lastT, lastT.nodeValue?.length || 0);
            r.collapse(true);
          } else {
            r.selectNodeContents(mergeTarget);
            r.collapse(false);
          }
          sel?.removeAllRanges();
          sel?.addRange(r);
        } catch {}

        while (mergeSource.firstChild) mergeTarget.appendChild(mergeSource.firstChild);
        mergeSource.remove();
        if (firstBlock !== mergeSource && firstBlock.children.length === 0) firstBlock.remove();
        syncLinkedDocumentFlow(pageIdx - 1, true);
        return true;
      }

      focusPageAtEnd(pageIdx - 1);
      syncLinkedDocumentFlow(pageIdx - 1, true);
      return true;
    }

    if (direction === 'delete' && pageIdx < unifiedPages.length - 1) {
      const currPage = pageRefs.current[pageIdx] || (pageIdx === 0 ? editorRef.current : null);
      const nextPage = pageRefs.current[pageIdx + 1];
      if (!currPage || !nextPage) return false;

      const currRoot = unwrapFlowRoot(currPage);
      const nextRoot = unwrapFlowRoot(nextPage);
      const lastBlock = currRoot.lastElementChild as HTMLElement | null;
      const firstBlock = nextRoot.firstElementChild as HTMLElement | null;

      const updatedBreaks = manualBreakAfter[pageIdx] ? [...manualBreakAfter] : undefined;
      if (updatedBreaks) updatedBreaks[pageIdx] = false;

      if (firstBlock && !firstBlock.textContent?.trim() && !firstBlock.querySelector('img, table')) {
        firstBlock.remove();
        syncLinkedDocumentFlow(pageIdx, true, updatedBreaks);
        return true;
      }

      if (lastBlock && !lastBlock.textContent?.trim() && !lastBlock.querySelector('img, table')) {
        if (firstBlock) {
          lastBlock.innerHTML = '';
          while (firstBlock.firstChild) lastBlock.appendChild(firstBlock.firstChild);
          if (!lastBlock.textContent?.trim() && !lastBlock.querySelector('img, table, br')) {
            lastBlock.innerHTML = '<br>';
          }
          firstBlock.remove();
          try {
            const sel = window.getSelection();
            const r = document.createRange();
            r.setStart(lastBlock, 0);
            r.collapse(true);
            sel?.removeAllRanges();
            sel?.addRange(r);
          } catch {}
        } else {
          lastBlock.remove();
          focusPageAtEnd(pageIdx);
        }
        syncLinkedDocumentFlow(pageIdx, true, updatedBreaks);
        return true;
      }

      if (updatedBreaks) {
        syncLinkedDocumentFlow(pageIdx, true, updatedBreaks);
        return true;
      }

      const isListSeam = Boolean(
        lastBlock && firstBlock &&
        (lastBlock.tagName === 'UL' || lastBlock.tagName === 'OL') &&
        (firstBlock.tagName === 'UL' || firstBlock.tagName === 'OL')
      );
      const lastLiSeam = isListSeam ? (lastBlock!.lastElementChild as HTMLElement | null) : null;
      const firstLiSeam = isListSeam ? (firstBlock!.firstElementChild as HTMLElement | null) : null;
      const hasSplitItemSeam = Boolean(
        lastLiSeam && firstLiSeam &&
        lastLiSeam.getAttribute('data-flow-item-id') &&
        lastLiSeam.getAttribute('data-flow-item-id') === firstLiSeam.getAttribute('data-flow-item-id')
      );

      if (
        lastBlock && firstBlock && !isListSeam &&
        lastBlock.getAttribute('data-flow-id') &&
        lastBlock.getAttribute('data-flow-id') === firstBlock.getAttribute('data-flow-id')
      ) {
        deleteFirstCharInNode(firstBlock);
        lastBlock.removeAttribute('data-flow-id');
        lastBlock.removeAttribute('data-flow-part');

        currPage.focus({ preventScroll: true });
        try {
          const sel = window.getSelection();
          const r = document.createRange();
          const walker = document.createTreeWalker(lastBlock, NodeFilter.SHOW_TEXT, null);
          let lastT: Text | null = null;
          let tn: Text | null;
          while ((tn = walker.nextNode() as Text | null)) {
            if ((tn.nodeValue || '').length > 0) lastT = tn;
          }
          if (lastT) {
            r.setStart(lastT, lastT.nodeValue?.length || 0);
            r.collapse(true);
          } else {
            r.selectNodeContents(lastBlock);
            r.collapse(false);
          }
          sel?.removeAllRanges();
          sel?.addRange(r);
        } catch {}

        while (firstBlock.firstChild) lastBlock.appendChild(firstBlock.firstChild);
        firstBlock.remove();
        syncLinkedDocumentFlow(pageIdx, true);
        return true;
      }

      if (hasSplitItemSeam && lastLiSeam && firstLiSeam) {
        deleteFirstCharInNode(firstLiSeam);
        lastLiSeam.removeAttribute('data-flow-item-id');
        lastLiSeam.removeAttribute('data-flow-part');

        currPage.focus({ preventScroll: true });
        try {
          const sel = window.getSelection();
          const r = document.createRange();
          r.selectNodeContents(lastLiSeam);
          r.collapse(false);
          sel?.removeAllRanges();
          sel?.addRange(r);
        } catch {}

        while (firstLiSeam.firstChild) lastLiSeam.appendChild(firstLiSeam.firstChild);
        firstLiSeam.remove();
        if (firstBlock && firstBlock.children.length === 0) firstBlock.remove();
        syncLinkedDocumentFlow(pageIdx, true);
        return true;
      }

      if (lastBlock && firstBlock) {
        const mergeTarget =
          (lastBlock.tagName === 'UL' || lastBlock.tagName === 'OL') && lastBlock.lastElementChild
            ? (lastBlock.lastElementChild as HTMLElement)
            : lastBlock;
        const mergeSource =
          (firstBlock.tagName === 'UL' || firstBlock.tagName === 'OL') && firstBlock.firstElementChild
            ? (firstBlock.firstElementChild as HTMLElement)
            : firstBlock;

        mergeTarget.removeAttribute('data-flow-id');
        mergeTarget.removeAttribute('data-flow-part');
        mergeTarget.removeAttribute('data-flow-item-id');

        currPage.focus({ preventScroll: true });
        try {
          const sel = window.getSelection();
          const r = document.createRange();
          const walker = document.createTreeWalker(mergeTarget, NodeFilter.SHOW_TEXT, null);
          let lastT: Text | null = null;
          let tn: Text | null;
          while ((tn = walker.nextNode() as Text | null)) {
            if ((tn.nodeValue || '').length > 0) lastT = tn;
          }
          if (lastT) {
            r.setStart(lastT, lastT.nodeValue?.length || 0);
            r.collapse(true);
          } else {
            r.selectNodeContents(mergeTarget);
            r.collapse(false);
          }
          sel?.removeAllRanges();
          sel?.addRange(r);
        } catch {}

        while (mergeSource.firstChild) mergeTarget.appendChild(mergeSource.firstChild);
        mergeSource.remove();
        if (firstBlock !== mergeSource && firstBlock.children.length === 0) firstBlock.remove();
        syncLinkedDocumentFlow(pageIdx, true);
        return true;
      }

      syncLinkedDocumentFlow(pageIdx, true);
      return true;
    }

    return false;
  }, [manualBreakAfter, unifiedPages.length, handleUnlockPageBreak, focusPageAtEnd, syncLinkedDocumentFlow, editorRef]);

  const typingSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingTypingPageIdxRef = useRef<number | undefined>(undefined);
  const alignCaretRafRef = useRef<number | null>(null);
  const lastPasteGuardRef = useRef<{ signature: string; at: number; handling: boolean }>({
    signature: '',
    at: 0,
    handling: false,
  });
  const suppressInputAfterPasteUntilRef = useRef<number>(0);
  const lastHandledActionIdRef = useRef<number>(0);

  const flushPendingTypingSync = useCallback((fallbackPageIdx?: number) => {
    if (typingSyncTimerRef.current) {
      clearTimeout(typingSyncTimerRef.current);
      typingSyncTimerRef.current = null;
      const idx = pendingTypingPageIdxRef.current ?? fallbackPageIdx;
      pendingTypingPageIdxRef.current = undefined;
      syncLinkedDocumentFlow(idx, false);
    }
  }, [syncLinkedDocumentFlow]);

  useEffect(() => {
    return () => {
      if (typingSyncTimerRef.current) {
        clearTimeout(typingSyncTimerRef.current);
      }
      if (alignCaretRafRef.current !== null) {
        cancelAnimationFrame(alignCaretRafRef.current);
      }
    };
  }, []);

  const handleInput = useCallback((activePageIndex?: number, forceRepaginate = false) => {
    const curInput = lastInputTypeRef.current || '';
    if (Date.now() < suppressInputAfterPasteUntilRef.current && (!forceRepaginate || curInput === 'insertFromPaste')) {
      return;
    }
    if (curInput.startsWith('delete') || curInput === 'historyUndo' || curInput === 'historyRedo') {
      pendingIsDeleteOpRef.current = true;
    }

    if (forceRepaginate) {
      if (typingSyncTimerRef.current) {
        clearTimeout(typingSyncTimerRef.current);
        typingSyncTimerRef.current = null;
      }
      pendingTypingPageIdxRef.current = undefined;
      syncLinkedDocumentFlow(activePageIndex, true);
      return;
    }

    pendingTypingPageIdxRef.current = activePageIndex;
    if (typingSyncTimerRef.current) {
      clearTimeout(typingSyncTimerRef.current);
    }
    const scheduleTypingFlush = () => {
      typingSyncTimerRef.current = setTimeout(() => {
        if (isComposingRef.current) {
          scheduleTypingFlush();
          return;
        }
        typingSyncTimerRef.current = null;
        const idx = pendingTypingPageIdxRef.current;
        pendingTypingPageIdxRef.current = undefined;
        syncLinkedDocumentFlow(idx, false);
      }, 520);
    };
    scheduleTypingFlush();
  }, [syncLinkedDocumentFlow]);

  const alignCaretToViewportCenter = useCallback((isImmediate = false) => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!isImmediate && now - lastAlignCaretAtRef.current < 90) {
      return;
    }
    lastAlignCaretAtRef.current = now;

    if (alignCaretRafRef.current !== null) {
      cancelAnimationFrame(alignCaretRafRef.current);
    }
    alignCaretRafRef.current = requestAnimationFrame(() => {
      alignCaretRafRef.current = null;
      try {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        const container = (workspaceRef.current || document.getElementById('editor-main-container')) as HTMLElement | null;
        if (!container) return;

        const clientRects = range.getClientRects();
        let rect: DOMRect | null = clientRects.length > 0 ? clientRects[0] : range.getBoundingClientRect();

        if (!rect || (rect.top === 0 && rect.height === 0)) {
          const fallbackEl = range.startContainer.nodeType === Node.ELEMENT_NODE
            ? (range.startContainer as HTMLElement)
            : range.startContainer.parentElement;
          rect = fallbackEl ? fallbackEl.getBoundingClientRect() : null;
        }

        if (rect && rect.top !== 0) {
          const containerRect = container.getBoundingClientRect();
          // Only scroll if caret leaves the safe visible band (eliminates constant reflow + jitter per keystroke)
          if (rect.top < containerRect.top + 32 || rect.bottom > containerRect.bottom - 32) {
            const viewportCenterY = containerRect.top + (container.clientHeight / 2);
            const caretY = (rect.top + rect.bottom) / 2;
            const deltaY = caretY - viewportCenterY;
            if (Math.abs(deltaY) > 36) {
              container.scrollBy({
                top: deltaY,
                behavior: 'auto',
              });
            }
          }
        }
      } catch {}
    });
  }, []);

  const insertPastedNodesAtSelection = useCallback((nodes: Node[], hasBlocks: boolean, pageIdx: number) => {
    if (nodes.length === 0) return;

    if (typingSyncTimerRef.current) {
      clearTimeout(typingSyncTimerRef.current);
      typingSyncTimerRef.current = null;
      pendingTypingPageIdxRef.current = undefined;
    }

    let resolvedPageIdx = pageIdx;
    if (isAllPagesSelected) {
      handleDeselectAll();
      resolvedPageIdx = 0;
      pageRefs.current.forEach((el, idx) => {
        if (el) el.innerHTML = idx === 0 ? '<p><br></p>' : '';
      });
      if (editorRef.current) {
        editorRef.current.innerHTML = '<p><br></p>';
      }
    }

    const targetPage =
      pageRefs.current[resolvedPageIdx] ||
      (resolvedPageIdx === 0 ? editorRef.current : null) ||
      (document.querySelector('[data-word-target="body"]:focus') as HTMLElement | null) ||
      editorRef.current;
    if (!targetPage) return;

    const flowRoot = ensureEditableBodyHasParagraph(targetPage);
    targetPage.focus({ preventScroll: true });
    const sel = window.getSelection();
    if (!sel) return;

    let range: Range;
    if (sel.rangeCount > 0 && targetPage.contains(sel.getRangeAt(0).startContainer)) {
      range = sel.getRangeAt(0);
    } else if (
      savedSelectionRef.current &&
      document.contains(savedSelectionRef.current.startContainer) &&
      targetPage.contains(savedSelectionRef.current.startContainer)
    ) {
      range = savedSelectionRef.current.cloneRange();
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      const lastChild = flowRoot.lastElementChild || flowRoot;
      range = document.createRange();
      range.selectNodeContents(lastChild);
      range.collapse(false);
    }

    range.deleteContents();

    const blockTags = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR']);
    let anchorEl: HTMLElement | null =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as HTMLElement)
        : range.startContainer.parentElement;
    const currentBlock = anchorEl?.closest('p, h1, h2, h3, h4, h5, h6, li, td, th, blockquote, pre, div') as HTMLElement | null;
    const isEditableBlock = Boolean(
      currentBlock &&
      currentBlock !== targetPage &&
      currentBlock !== flowRoot &&
      !currentBlock.hasAttribute('data-doc-editor') &&
      !isFlowWrapperClass(currentBlock)
    );

    const removeEmptyPlaceholderBrs = (blk: HTMLElement) => {
      if (!blk.textContent?.trim() && !blk.querySelector('img, table')) {
        blk.querySelectorAll('br').forEach((br) => br.remove());
      }
    };

    let lastInserted: Node = nodes[nodes.length - 1];
    let caretAnchorNode: Node | null = null;
    let caretAnchorOffset: number | null = null;

    if (hasBlocks && isEditableBlock && currentBlock && currentBlock.parentNode) {
      const isCurrentEmpty = !currentBlock.textContent?.trim() && !currentBlock.querySelector('img, table');
      if (isCurrentEmpty) {
        const parent = currentBlock.parentNode;
        const refNext = currentBlock.nextSibling;
        currentBlock.remove();
        for (const n of nodes) {
          parent.insertBefore(n, refNext);
        }
      } else if (currentBlock.tagName === 'LI') {
        const parentList = currentBlock.parentElement;
        const afterRange = range.cloneRange();
        afterRange.selectNodeContents(currentBlock);
        afterRange.setStart(range.endContainer, range.endOffset);
        const tailFrag = afterRange.extractContents();
        const insertPointParent = parentList?.parentNode || currentBlock.parentNode;
        const refAfterList = parentList ? parentList.nextSibling : currentBlock.nextSibling;
        for (const n of nodes) {
          if (n.nodeType === Node.ELEMENT_NODE && !blockTags.has((n as HTMLElement).tagName)) {
            const p = document.createElement('p');
            p.setAttribute('dir', 'auto');
            p.appendChild(n);
            insertPointParent.insertBefore(p, refAfterList);
            lastInserted = p;
          } else {
            insertPointParent.insertBefore(n, refAfterList);
          }
        }
        if (tailFrag.textContent?.trim()) {
          const tailP = document.createElement('p');
          tailP.setAttribute('dir', 'auto');
          tailP.appendChild(tailFrag);
          insertPointParent.insertBefore(tailP, refAfterList);
        }
      } else {
        const afterRange = range.cloneRange();
        afterRange.selectNodeContents(currentBlock);
        afterRange.setStart(range.endContainer, range.endOffset);
        const tailFrag = afterRange.extractContents();
        const hasTailText = Boolean(tailFrag.textContent?.trim() || tailFrag.querySelector('img, table'));
        removeEmptyPlaceholderBrs(currentBlock);

        const firstNode = nodes[0];
        let startIdx = 0;
        if (firstNode.nodeType === Node.TEXT_NODE) {
          const fragRange = document.createRange();
          fragRange.selectNodeContents(currentBlock);
          fragRange.collapse(false);
          fragRange.insertNode(firstNode);
          lastInserted = firstNode;
          startIdx = 1;
        } else if (firstNode.nodeType === Node.ELEMENT_NODE && ['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'].includes((firstNode as HTMLElement).tagName)) {
          while (firstNode.firstChild) {
            const moved = firstNode.firstChild;
            currentBlock.appendChild(moved);
            if (nodes.length === 1) lastInserted = moved;
          }
          startIdx = 1;
          if (nodes.length === 1 && !currentBlock.firstChild) {
            lastInserted = currentBlock;
          } else if (nodes.length > 1) {
            lastInserted = nodes[nodes.length - 1];
          }
        }

        const parent = currentBlock.parentNode;
        const refNext = currentBlock.nextSibling;
        for (let k = startIdx; k < nodes.length; k++) {
          const n = nodes[k];
          if (n.nodeType === Node.TEXT_NODE) {
            const p = document.createElement('p');
            p.setAttribute('dir', 'auto');
            p.appendChild(n);
            parent.insertBefore(p, refNext);
            lastInserted = p;
          } else {
            parent.insertBefore(n, refNext);
            lastInserted = n;
          }
        }

        // Capture caret position right after pasted content BEFORE appending trailing text
        if (lastInserted.nodeType === Node.TEXT_NODE) {
          caretAnchorNode = lastInserted;
          caretAnchorOffset = (lastInserted as Text).nodeValue?.length || 0;
        } else {
          const walker = document.createTreeWalker(lastInserted, NodeFilter.SHOW_TEXT, null);
          let deepest: Text | null = null;
          let t: Text | null;
          while ((t = walker.nextNode() as Text | null)) {
            if ((t.nodeValue || '').length > 0) deepest = t;
          }
          if (deepest) {
            caretAnchorNode = deepest;
            caretAnchorOffset = deepest.nodeValue?.length || 0;
          }
        }

        if (hasTailText) {
          if (lastInserted.nodeType === Node.ELEMENT_NODE && ['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'].includes((lastInserted as HTMLElement).tagName)) {
            lastInserted.appendChild(tailFrag);
          } else if (nodes.length === 1 && lastInserted.parentNode === currentBlock) {
            currentBlock.appendChild(tailFrag);
          } else {
            const tailP = document.createElement('p');
            tailP.setAttribute('dir', 'auto');
            tailP.appendChild(tailFrag);
            parent.insertBefore(tailP, refNext);
          }
        }
      }
    } else if (!hasBlocks && isEditableBlock && currentBlock) {
      removeEmptyPlaceholderBrs(currentBlock);
      const frag = document.createDocumentFragment();
      for (const n of nodes) {
        frag.appendChild(n);
      }
      range.insertNode(frag);
    } else {
      // Cursor was directly on page container / flowRoot: keep all pasted content inside structured editable <p> blocks
      let activeInlinePara: HTMLParagraphElement | null = null;
      const insertedTopNodes: Node[] = [];
      for (const n of nodes) {
        const isBlockEl = n.nodeType === Node.ELEMENT_NODE && blockTags.has((n as HTMLElement).tagName);
        if (isBlockEl) {
          activeInlinePara = null;
          flowRoot.appendChild(n);
          insertedTopNodes.push(n);
        } else {
          if (!activeInlinePara) {
            activeInlinePara = document.createElement('p');
            activeInlinePara.setAttribute('dir', 'auto');
            flowRoot.appendChild(activeInlinePara);
            insertedTopNodes.push(activeInlinePara);
          }
          activeInlinePara.appendChild(n);
        }
      }
      if (insertedTopNodes.length > 0) {
        lastInserted = insertedTopNodes[insertedTopNodes.length - 1];
      }
    }

    // Ensure non-paragraph trailing blocks (table/list/hr) always have a trailing editable paragraph below
    if (
      lastInserted.nodeType === Node.ELEMENT_NODE &&
      ['TABLE', 'UL', 'OL', 'HR'].includes((lastInserted as HTMLElement).tagName) &&
      lastInserted.parentNode &&
      !lastInserted.nextSibling
    ) {
      const trailingP = document.createElement('p');
      trailingP.setAttribute('dir', 'auto');
      trailingP.innerHTML = '<br>';
      lastInserted.parentNode.appendChild(trailingP);
    }

    try {
      const nextRange = document.createRange();
      if (caretAnchorNode && document.contains(caretAnchorNode) && caretAnchorOffset !== null) {
        nextRange.setStart(caretAnchorNode, Math.min(caretAnchorOffset, (caretAnchorNode as Text).nodeValue?.length || 0));
        nextRange.collapse(true);
      } else if (lastInserted.nodeType === Node.TEXT_NODE && document.contains(lastInserted)) {
        nextRange.setStart(lastInserted, (lastInserted as Text).nodeValue?.length || 0);
        nextRange.collapse(true);
      } else if (document.contains(lastInserted)) {
        const walker = document.createTreeWalker(lastInserted, NodeFilter.SHOW_TEXT, null);
        let deepestText: Text | null = null;
        let t: Text | null;
        while ((t = walker.nextNode() as Text | null)) {
          if ((t.nodeValue || '').length > 0) deepestText = t;
        }
        if (deepestText) {
          nextRange.setStart(deepestText, deepestText.nodeValue?.length || 0);
          nextRange.collapse(true);
        } else {
          nextRange.selectNodeContents(lastInserted);
          nextRange.collapse(false);
        }
      }
      sel.removeAllRanges();
      sel.addRange(nextRange);
      savedSelectionRef.current = nextRange.cloneRange();
    } catch {}

    cleanedPageCacheRef.current.delete(resolvedPageIdx);
    lastInputTypeRef.current = 'insertFromPaste';
    suppressInputAfterPasteUntilRef.current = Date.now() + 220;
    syncLinkedDocumentFlow(resolvedPageIdx, true);
    alignCaretToViewportCenter(false);
  }, [editorRef, docState.lineSpacing, isAllPagesSelected, handleDeselectAll, ensureEditableBodyHasParagraph, syncLinkedDocumentFlow, alignCaretToViewportCenter]);

  const runDeduplicatedPaste = useCallback((htmlData: string, textData: string, pageIdx: number): boolean => {
    const now = Date.now();
    if (lastPasteGuardRef.current.handling) {
      return false;
    }

    const cleanSigText = (textData || '').replace(/\r\n?/g, '\n').trim();
    const cleanSigHtml = (htmlData || '').trim();
    const signature = `${cleanSigText.slice(0, 300)}|${cleanSigText.length}|${cleanSigHtml.length}`;

    if (
      signature !== '|0|0' &&
      lastPasteGuardRef.current.signature === signature &&
      now - lastPasteGuardRef.current.at < 260
    ) {
      return false;
    }

    lastPasteGuardRef.current = { signature, at: now, handling: true };
    try {
      const { nodes, hasBlocks } = sanitizeAndFormatPastedNodes(htmlData, textData);
      if (nodes.length > 0) {
        insertPastedNodesAtSelection(nodes, hasBlocks, pageIdx);
        return true;
      }
      return false;
    } finally {
      lastPasteGuardRef.current = {
        signature,
        at: Date.now(),
        handling: false,
      };
    }
  }, [sanitizeAndFormatPastedNodes, insertPastedNodesAtSelection]);

  const handlePasteClipboard = async () => {
    const activeNode = document.activeElement as HTMLElement | null;
    const savedAnchor = savedSelectionRef.current?.startContainer;
    const savedAnchorEl = savedAnchor
      ? (savedAnchor.nodeType === Node.ELEMENT_NODE ? (savedAnchor as HTMLElement) : savedAnchor.parentElement)
      : null;
    const pageEl =
      (activeNode?.closest('[data-page-index]') as HTMLElement | null) ||
      (savedAnchorEl?.closest('[data-page-index]') as HTMLElement | null);
    const pageIdxAttr = pageEl?.getAttribute('data-page-index');
    const resolvedPageIdx = pageIdxAttr !== null && pageIdxAttr !== undefined ? Math.max(0, parseInt(pageIdxAttr, 10) || 0) : activeFocusedPageIdx;

    let htmlText = '';
    let plainText = '';
    try {
      if (navigator.clipboard?.read) {
        const clipboardItems = await navigator.clipboard.read();
        for (const item of clipboardItems) {
          if (!htmlText && item.types.includes('text/html')) {
            const blob = await item.getType('text/html');
            htmlText = await blob.text();
          }
          if (!plainText && item.types.includes('text/plain')) {
            const blob = await item.getType('text/plain');
            plainText = await blob.text();
          }
        }
      } else if (navigator.clipboard?.readText) {
        plainText = await navigator.clipboard.readText();
      }
    } catch {
      try {
        if (navigator.clipboard?.readText) {
          plainText = await navigator.clipboard.readText();
        }
      } catch {}
    }

    if (htmlText || plainText) {
      runDeduplicatedPaste(htmlText, plainText, resolvedPageIdx);
      return;
    }

    const beforePasteAt = lastPasteGuardRef.current.at;
    let execOk = false;
    try {
      execOk = document.execCommand('paste');
    } catch {
      execOk = false;
    }
    const handledByPasteEvent = lastPasteGuardRef.current.at > beforePasteAt;
    if (execOk) {
      if (!handledByPasteEvent) {
        handleInput(resolvedPageIdx, true);
      }
      return;
    }

    try {
      const internalText = localStorage.getItem('word_internal_clipboard') || '';
      if (internalText) {
        runDeduplicatedPaste('', internalText, resolvedPageIdx);
      }
    } catch {}
  };

  const handlePasteEvent = (e: React.ClipboardEvent<HTMLDivElement>, pageIdx: number) => {
    e.preventDefault();
    e.stopPropagation();
    const clipboardData = e.clipboardData;
    if (!clipboardData) return;

    const htmlData = clipboardData.getData('text/html');
    const textData = clipboardData.getData('text/plain');
    runDeduplicatedPaste(htmlData, textData, pageIdx);
  };

  // Caret centering is triggered directly by React input/keyup/focus handlers without attaching hundreds of duplicate DOM listeners.

  const getActiveCaretRect = useCallback((): DOMRect | null => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    try {
      const range = sel.getRangeAt(0).cloneRange();
      const directRect = range.getBoundingClientRect();
      if (directRect && (directRect.height > 0 || directRect.top !== 0)) {
        return directRect;
      }
      const probe = document.createElement('span');
      probe.innerHTML = '&#8203;';
      range.collapse(true);
      range.insertNode(probe);
      const rect = probe.getBoundingClientRect();
      probe.parentNode?.removeChild(probe);
      return rect;
    } catch {
      return null;
    }
  }, []);

  const isCaretOnFirstVisualLine = useCallback((pageEl: HTMLElement): boolean => {
    if (isCaretAtAbsolutePageStart(pageEl)) return true;
    const caretRect = getActiveCaretRect();
    if (!caretRect) return false;
    try {
      const walker = document.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT, null);
      let firstText: Text | null = null;
      while ((firstText = walker.nextNode() as Text | null)) {
        if ((firstText.nodeValue || '').trim().length > 0) break;
      }
      if (!firstText) return true;
      const r = document.createRange();
      r.setStart(firstText, 0);
      r.setEnd(firstText, 1);
      const firstRect = r.getBoundingClientRect();
      const lineH = paperMetrics.capacity.lineHeightPx || 22;
      return caretRect.top <= firstRect.top + lineH * 0.65;
    } catch {
      return false;
    }
  }, [getActiveCaretRect, isCaretAtAbsolutePageStart, paperMetrics.capacity.lineHeightPx]);

  const isCaretOnLastVisualLine = useCallback((pageEl: HTMLElement): boolean => {
    if (isCaretAtAbsolutePageEnd(pageEl)) return true;
    const caretRect = getActiveCaretRect();
    if (!caretRect) return false;
    try {
      const walker = document.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT, null);
      let node: Text | null;
      let lastText: Text | null = null;
      while ((node = walker.nextNode() as Text | null)) {
        if ((node.nodeValue || '').trim().length > 0) lastText = node;
      }
      if (!lastText) return true;
      const len = lastText.nodeValue?.length || 1;
      const r = document.createRange();
      r.setStart(lastText, Math.max(0, len - 1));
      r.setEnd(lastText, len);
      const lastRect = r.getBoundingClientRect();
      const lineH = paperMetrics.capacity.lineHeightPx || 22;
      return caretRect.bottom >= lastRect.bottom - lineH * 0.65;
    } catch {
      return false;
    }
  }, [getActiveCaretRect, isCaretAtAbsolutePageEnd, paperMetrics.capacity.lineHeightPx]);

  const performSmartEnterSplit = useCallback((pageIdx: number, isShiftEnter: boolean): boolean => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return false;
    const range = selection.getRangeAt(0);

    let parentElement = range.commonAncestorContainer as HTMLElement;
    if (parentElement.nodeType === Node.TEXT_NODE) {
      parentElement = parentElement.parentElement!;
    }
    if (!parentElement) return false;

    const activeLi = parentElement.closest('li');

    if (activeLi && !isShiftEnter) {
      if (activeLi.textContent?.trim() === '' || activeLi.innerHTML === '<br>') {
        const parentList = activeLi.parentElement;
        activeLi.remove();

        const p = document.createElement('p');
        p.setAttribute('dir', 'auto');
        p.innerHTML = '<br>';

        if (parentList) {
          parentList.parentNode?.insertBefore(p, parentList.nextSibling);
          if (parentList.children.length === 0) parentList.remove();
        } else {
          range.insertNode(p);
        }

        range.setStart(p, 0);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
      } else {
        const newLi = document.createElement('li');
        newLi.innerHTML = '<br>';

        const itemFlowId = activeLi.getAttribute('data-flow-item-id');
        const itemFlowPart = activeLi.getAttribute('data-flow-part');
        if (itemFlowId) {
          newLi.setAttribute('data-flow-item-id', itemFlowId);
          if (itemFlowPart) newLi.setAttribute('data-flow-part', itemFlowPart);
          activeLi.removeAttribute('data-flow-item-id');
          activeLi.removeAttribute('data-flow-part');
        }

        range.deleteContents();
        const rangeAfter = range.cloneRange();
        rangeAfter.selectNodeContents(activeLi);
        rangeAfter.setStart(range.endContainer, range.endOffset);
        const frag = rangeAfter.extractContents();
        const tmp = document.createElement('div');
        tmp.appendChild(frag);
        if (tmp.textContent?.trim() || tmp.querySelector('img, table, br')) {
          newLi.innerHTML = '';
          while (tmp.firstChild) newLi.appendChild(tmp.firstChild);
        }
        if (!activeLi.textContent?.trim() && !activeLi.querySelector('img, table, br')) {
          activeLi.innerHTML = '<br>';
        }

        activeLi.insertAdjacentElement('afterend', newLi);
        placeCaretAtLogicalOffset(newLi, 0, selection);
      }

      lastInputTypeRef.current = 'insertParagraph';
      syncLinkedDocumentFlow(pageIdx, true);
      setTimeout(() => alignCaretToViewportCenter(false), 15);
      return true;
    }

    if (isShiftEnter) {
      const br = document.createElement('br');
      range.deleteContents();
      range.insertNode(br);
      // At the end of a block, browsers require a trailing sentinel <br> for the new line to become visually selectable
      const parentBlock =
        br.parentElement?.closest('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, div') || br.parentElement;
      let needsTrailingBr = false;
      if (parentBlock) {
        const afterRange = document.createRange();
        afterRange.setStartAfter(br);
        afterRange.setEnd(parentBlock, parentBlock.childNodes.length);
        const afterFrag = afterRange.cloneContents();
        const afterTmp = document.createElement('div');
        afterTmp.appendChild(afterFrag);
        if (!afterTmp.textContent?.trim() && !afterTmp.querySelector('br, img, table')) {
          needsTrailingBr = true;
        }
      }
      if (needsTrailingBr) {
        const trailingBr = document.createElement('br');
        br.parentNode?.insertBefore(trailingBr, br.nextSibling);
      }
      range.setStartAfter(br);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    } else {
      const listDetectBlock = parentElement.closest('p, h1, h2, h3, h4, h5, h6, div[data-doc-editor]');
      const textContent = listDetectBlock?.textContent || '';

      const bulletMarker = textContent.match(/^[\*\-]\s/);
      const numberMarker = textContent.match(/^\d+[\.\-\)]\s/);
      const arabicMarker = textContent.match(/^[أ-ي][\.\-]\s/);

      if (listDetectBlock && (bulletMarker || numberMarker || arabicMarker)) {
        const isOrdered = !!(numberMarker || arabicMarker);
        const listType = isOrdered ? 'ol' : 'ul';
        const markerStr = bulletMarker?.[0] || numberMarker?.[0] || arabicMarker?.[0] || '';

        const list = document.createElement(listType);
        if (arabicMarker) list.setAttribute('type', 'a');

        const li = document.createElement('li');
        li.innerHTML = textContent.replace(markerStr, '').trim() || '<br>';

        list.appendChild(li);
        listDetectBlock.parentNode?.replaceChild(list, listDetectBlock);

        const nextLi = document.createElement('li');
        nextLi.innerHTML = '<br>';
        list.appendChild(nextLi);

        range.setStart(nextLi, 0);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
      } else {
        const currentBlock = parentElement.closest('p, h1, h2, h3, h4, h5, h6, blockquote, pre, div');
        const canSplitBlock =
          currentBlock &&
          !currentBlock.hasAttribute('data-doc-editor') &&
          !isFlowWrapperClass(currentBlock) &&
          ['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'DIV'].includes(currentBlock.tagName);

        const p = document.createElement('p');
        p.setAttribute('dir', currentBlock?.getAttribute('dir') || 'auto');
        if (currentBlock instanceof HTMLElement) {
          if (currentBlock.style?.textAlign) p.style.textAlign = currentBlock.style.textAlign;
          if (currentBlock.tagName === 'P') {
            if (currentBlock.style?.lineHeight) p.style.lineHeight = currentBlock.style.lineHeight;
            if (currentBlock.style?.fontFamily) p.style.fontFamily = currentBlock.style.fontFamily;
            if (currentBlock.style?.fontSize) p.style.fontSize = currentBlock.style.fontSize;
          }
        }
        p.innerHTML = '<br>';

        if (canSplitBlock && currentBlock) {
          const flowId = currentBlock.getAttribute('data-flow-id');
          const flowPart = currentBlock.getAttribute('data-flow-part');

          range.deleteContents();
          const rangeAfter = range.cloneRange();
          rangeAfter.selectNodeContents(currentBlock);
          rangeAfter.setStart(range.endContainer, range.endOffset);
          const frag = rangeAfter.extractContents();
          const tmp = document.createElement('div');
          tmp.appendChild(frag);
          const hasExtractedContent = Boolean(tmp.textContent?.trim() || tmp.querySelector('img, table'));
          if (hasExtractedContent || tmp.querySelector('br')) {
            p.innerHTML = '';
            while (tmp.firstChild) p.appendChild(tmp.firstChild);
          }
          if (!currentBlock.textContent?.trim() && !currentBlock.querySelector('img, table, br')) {
            currentBlock.innerHTML = '<br>';
          }
          if (flowId) {
            currentBlock.removeAttribute('data-flow-id');
            currentBlock.removeAttribute('data-flow-part');
            if (hasExtractedContent) {
              p.setAttribute('data-flow-id', flowId);
              if (flowPart) p.setAttribute('data-flow-part', flowPart);
            } else {
              const nextPageEl = pageRefs.current[pageIdx + 1];
              if (nextPageEl) {
                nextPageEl.querySelectorAll<HTMLElement>(`[data-flow-id="${flowId}"]`).forEach((n) => {
                  n.removeAttribute('data-flow-id');
                  n.removeAttribute('data-flow-part');
                });
              }
            }
          }
          currentBlock.parentNode?.insertBefore(p, currentBlock.nextSibling);
        } else {
          range.deleteContents();
          range.insertNode(p);
        }

        placeCaretAtLogicalOffset(p, 0, selection);
      }
    }

    lastInputTypeRef.current = 'insertParagraph';
    syncLinkedDocumentFlow(pageIdx, true);
    setTimeout(() => alignCaretToViewportCenter(false), 20);
    return true;
  }, [alignCaretToViewportCenter, placeCaretAtLogicalOffset, syncLinkedDocumentFlow]);

  const performIntraPageBackspace = useCallback((pageIdx: number): boolean => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
    const pageEl = pageRefs.current[pageIdx] || (pageIdx === 0 ? editorRef.current : null);
    if (!pageEl) return false;

    const range = sel.getRangeAt(0);
    const startEl =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as HTMLElement)
        : range.startContainer.parentElement;
    if (!startEl) return false;

    const currentBlock = startEl.closest('p, h1, h2, h3, h4, h5, h6, li, blockquote, pre') as HTMLElement | null;
    if (!currentBlock || !pageEl.contains(currentBlock)) return false;

    // Only intercept when caret is at logical offset 0 of the current block
    const offsetInCurrent = measureLogicalLengthBefore(currentBlock, range.startContainer, range.startOffset);
    if (offsetInCurrent > 0) {
      // Allow single-empty-line deletion even if caret sits after placeholder <br>
      const isEmptyBlock = !currentBlock.textContent?.trim() && !currentBlock.querySelector('img, table, hr');
      if (!isEmptyBlock) return false;
    }

    const root = unwrapPageFlowContainer(pageEl);
    if (currentBlock.tagName === 'LI') {
      const prevLi = currentBlock.previousElementSibling as HTMLElement | null;
      const parentList = currentBlock.parentElement;
      if (!prevLi) {
        // First item of a list: convert cleanly to editable <p> if previous sibling exists or list is intra-page
        if (!parentList || parentList === root) return false;
        const p = document.createElement('p');
        p.setAttribute('dir', 'auto');
        while (currentBlock.firstChild) p.appendChild(currentBlock.firstChild);
        if (!p.textContent?.trim() && !p.querySelector('img, table, br')) {
          p.innerHTML = '<br>';
        }
        currentBlock.remove();
        parentList.parentNode?.insertBefore(p, parentList);
        if (parentList.children.length === 0) parentList.remove();
        placeCaretAtLogicalOffset(p, 0, sel);
        pendingIsDeleteOpRef.current = true;
        lastInputTypeRef.current = 'deleteContentBackward';
        syncLinkedDocumentFlow(pageIdx, true);
        alignCaretToViewportCenter(false);
        return true;
      }

      const prevIsEmpty = !prevLi.textContent?.trim() && !prevLi.querySelector('img, table, hr');
      const curIsEmpty = !currentBlock.textContent?.trim() && !currentBlock.querySelector('img, table, hr');
      const seamOffset = prevIsEmpty ? 0 : measureLogicalLengthBefore(prevLi, prevLi, prevLi.childNodes.length);
      if (prevIsEmpty) {
        prevLi.innerHTML = '';
      }
      if (!curIsEmpty) {
        while (currentBlock.firstChild) prevLi.appendChild(currentBlock.firstChild);
      } else if (prevIsEmpty) {
        prevLi.innerHTML = '<br>';
      }
      currentBlock.remove();
      prevLi.removeAttribute('data-flow-item-id');
      prevLi.removeAttribute('data-flow-part');
      placeCaretAtLogicalOffset(prevLi, seamOffset, sel);
      pendingIsDeleteOpRef.current = true;
      lastInputTypeRef.current = 'deleteContentBackward';
      syncLinkedDocumentFlow(pageIdx, true);
      alignCaretToViewportCenter(false);
      return true;
    }

    const prevBlock = currentBlock.previousElementSibling as HTMLElement | null;
    if (!prevBlock) return false;
    if (prevBlock.tagName === 'TABLE' || prevBlock.tagName === 'HR' || prevBlock.hasAttribute('data-manual')) {
      return false;
    }

    const prevLeaf: HTMLElement =
      (prevBlock.tagName === 'UL' || prevBlock.tagName === 'OL') && prevBlock.lastElementChild
        ? (prevBlock.lastElementChild as HTMLElement)
        : prevBlock;

    const prevIsEmpty = !prevLeaf.textContent?.trim() && !prevLeaf.querySelector('img, table, hr');
    const curIsEmpty = !currentBlock.textContent?.trim() && !currentBlock.querySelector('img, table, hr');

    if (prevIsEmpty) {
      // Remove trailing placeholder <br> inside empty previous line so moved content replaces cleanly
      prevLeaf.querySelectorAll('br').forEach((br) => br.remove());
    } else {
      // Trim a single trailing <br> in prevLeaf if present
      const lastChild = prevLeaf.lastChild;
      if (lastChild && lastChild.nodeType === Node.ELEMENT_NODE && (lastChild as HTMLElement).tagName === 'BR') {
        lastChild.remove();
      }
    }

    const seamOffset = measureLogicalLengthBefore(prevLeaf, prevLeaf, prevLeaf.childNodes.length);

    if (!curIsEmpty) {
      while (currentBlock.firstChild) {
        prevLeaf.appendChild(currentBlock.firstChild);
      }
    }
    if (!prevLeaf.textContent?.trim() && !prevLeaf.querySelector('img, table, br')) {
      prevLeaf.innerHTML = '<br>';
    }

    currentBlock.remove();
    prevLeaf.removeAttribute('data-flow-id');
    prevLeaf.removeAttribute('data-flow-part');

    placeCaretAtLogicalOffset(prevLeaf, seamOffset, sel);
    pendingIsDeleteOpRef.current = true;
    lastInputTypeRef.current = 'deleteContentBackward';
    syncLinkedDocumentFlow(pageIdx, true);
    alignCaretToViewportCenter(false);
    return true;
  }, [alignCaretToViewportCenter, editorRef, measureLogicalLengthBefore, placeCaretAtLogicalOffset, syncLinkedDocumentFlow]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, pageIdx: number) => {
    if (e.repeat && (e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete')) {
      e.preventDefault();
      return;
    }
    if (isAllPagesSelected) {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'c' || e.code === 'KeyC' || e.key === 'ؤ')) {
        e.preventDefault();
        handleCopySelection();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'x' || e.code === 'KeyX' || e.key === 'ء')) {
        e.preventDefault();
        handleCutSelection();
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter') {
        e.preventDefault();
        handleDeleteSelection();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
        e.preventDefault();
        handleReplaceSelection(e.key);
        return;
      }
      if (['Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        handleDeselectAll();
        return;
      }
    }

    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      if (performSmartEnterSplit(pageIdx, e.shiftKey)) {
        e.preventDefault();
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'a' || e.code === 'KeyA' || e.key === 'ش')) {
      e.preventDefault();
      handleSelectAllText();
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      if (key === 'r' || key === 'ق') {
        e.preventDefault();
        onExecCommand?.('justifyRight');
        onUpdateDoc?.({ textAlign: 'right' });
        handleInput(pageIdx);
        return;
      }
      if (key === 'e' || key === 'ث') {
        e.preventDefault();
        onExecCommand?.('justifyCenter');
        onUpdateDoc?.({ textAlign: 'center' });
        handleInput(pageIdx);
        return;
      }
      if (key === 'l' || key === 'م') {
        e.preventDefault();
        onExecCommand?.('justifyLeft');
        onUpdateDoc?.({ textAlign: 'left' });
        handleInput(pageIdx);
        return;
      }
      if (key === 'j' || key === 'ت') {
        e.preventDefault();
        onExecCommand?.('justifyFull');
        onUpdateDoc?.({ textAlign: 'justify' });
        handleInput(pageIdx);
        return;
      }
    }

    const activePageEl = e.currentTarget;
    if (activePageEl) {
      const isAtPageStart = isCaretAtAbsolutePageStart(activePageEl);
      const isAtPageEnd = isCaretAtAbsolutePageEnd(activePageEl);
      const isRtl = docState.direction !== 'ltr';

      if (e.key === 'ArrowDown' && pageIdx < unifiedPages.length - 1 && isCaretOnLastVisualLine(activePageEl)) {
        e.preventDefault();
        focusPageAtStart(pageIdx + 1);
      } else if (e.key === 'ArrowUp' && pageIdx > 0 && isCaretOnFirstVisualLine(activePageEl)) {
        e.preventDefault();
        focusPageAtEnd(pageIdx - 1);
      } else if (
        ((isRtl && e.key === 'ArrowLeft') || (!isRtl && e.key === 'ArrowRight')) &&
        isAtPageEnd &&
        pageIdx < unifiedPages.length - 1
      ) {
        e.preventDefault();
        focusPageAtStart(pageIdx + 1);
      } else if (
        ((isRtl && e.key === 'ArrowRight') || (!isRtl && e.key === 'ArrowLeft')) &&
        isAtPageStart &&
        pageIdx > 0
      ) {
        e.preventDefault();
        focusPageAtEnd(pageIdx - 1);
      } else if (e.key === 'Backspace') {
        if (isAtPageStart && pageIdx > 0) {
          if (handleCrossPageBoundaryEdit('backspace', pageIdx)) {
            e.preventDefault();
          }
        } else if (performIntraPageBackspace(pageIdx)) {
          e.preventDefault();
        }
      } else if (e.key === 'Delete' && isAtPageEnd && pageIdx < unifiedPages.length - 1) {
        if (handleCrossPageBoundaryEdit('delete', pageIdx)) {
          e.preventDefault();
        }
      }
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (onInsertPageBreak) onInsertPageBreak();
      else if (onAddNewPage) onAddNewPage('cursor');
    }
  };

  const lastTableStateRef = useRef<{ table: HTMLTableElement | null; cell: HTMLTableCellElement | null; inTable: boolean }>({
    table: null,
    cell: null,
    inTable: false,
  });
  const touchStartPos = useRef<{ x: number; y: number; time: number } | null>(null);
  const touchMovedRef = useRef<boolean>(false);

  const handleTouchStartCapture = (e: React.TouchEvent) => {
    if (e.touches.length > 0) {
      const touch = e.touches[0];
      const clientX = touch.clientX;
      const clientY = touch.clientY;
      touchStartPos.current = { x: clientX, y: clientY, time: Date.now() };
      touchMovedRef.current = false;

      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }

      const target = e.target as HTMLElement | null;
      const editableContainer = target?.closest('[contenteditable="true"]') as HTMLElement | null;
      const currentSel = window.getSelection();
      const hasActiveSelection = Boolean(currentSel && !currentSel.isCollapsed && currentSel.toString().length > 0);
      if (
        editableContainer &&
        (target === editableContainer || isFlowWrapperClass(target)) &&
        !hasActiveSelection
      ) {
        placeCaretInEditableBody(editableContainer, clientX, clientY);
      }
    }
  };

  const handleTouchMoveCapture = (e: React.TouchEvent) => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (!touchMovedRef.current && touchStartPos.current && e.touches.length > 0) {
      const dx = Math.abs(e.touches[0].clientX - touchStartPos.current.x);
      const dy = Math.abs(e.touches[0].clientY - touchStartPos.current.y);
      if (dx > 10 || dy > 10) {
        touchMovedRef.current = true;
      }
    }
  };

  const handleTouchEndCapture = (e: React.TouchEvent) => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (touchMovedRef.current) {
      touchMovedRef.current = false;
      return;
    }
    requestAnimationFrame(() => {
      saveExactRange();
      handleSelectionOrClick(e);
    });
  };

  const handleContextMenuOnBody = (e: React.MouseEvent) => {
    const spellTarget = (e.target as HTMLElement).closest('.spellcheck-error');
    if (spellTarget) {
      handleContextMenuEvent(e);
    }
  };

  useEffect(() => {
    if (docState.contentHtml && (docState.contentHtml.includes('";') || docState.contentHtml.includes('<";'))) {
      const scrubbed = docState.contentHtml
        .replace(/<";[^>]*\. ;/g, ' ')
        .replace(/<";[^>]*\. /g, ' ')
        .replace(/";font-weight: bold ;\./g, '')
        .replace(/";3px \./g, '')
        .replace(/";4px \./g, '')
        .replace(/";6px \./g, '')
        .replace(/";8px \./g, '')
        .replace(/;000000\./g, '');
      
      if (scrubbed !== docState.contentHtml) {
        onUpdateContent(scrubbed);
      }
    }
  }, []);

  const handleSelectionOrClick = (e?: React.SyntheticEvent) => {
    const target = e?.target as HTMLElement | null;
    const sel = window.getSelection();

    if (isAllPagesSelected) {
      const isInteraction = e?.type === 'click' || e?.type === 'mousedown';
      const isPartialSelection = sel && !sel.isCollapsed && sel.toString().length < 50;
      if (isInteraction || isPartialSelection) {
        handleDeselectAll();
      }
    }
    
    if (target && target.tagName === 'IMG') {
      setActiveImageNode(target as HTMLImageElement);
    } else if (
      activeImageNode &&
      target &&
      !target.closest('.image-floating-toolbar') &&
      !target.closest('.image-selection-overlay')
    ) {
      setActiveImageNode(null);
    }

    if (!sel || !sel.anchorNode) return;
    
    let node: Node | null = sel.anchorNode;
    let foundTable: HTMLTableElement | null = null;
    let foundCell: HTMLTableCellElement | null = null;

    while (node && node !== editorRef.current) {
      if (node.nodeName === 'TD' || node.nodeName === 'TH') {
        foundCell = node as HTMLTableCellElement;
      }
      if (node.nodeName === 'TABLE') {
        foundTable = node as HTMLTableElement;
        break;
      }
      node = node.parentNode;
    }

    const inTable = Boolean(foundTable);
    const prev = lastTableStateRef.current;
    if (prev.table !== foundTable) {
      prev.table = foundTable;
      setActiveTableNode(foundTable);
    }
    if (prev.cell !== foundCell) {
      prev.cell = foundCell;
      setActiveCellNode(foundCell);
    }
    if (prev.inTable !== inTable) {
      prev.inTable = inTable;
      onSelectTable?.(inTable);
    }
  };

  const getBorderInlineStyles = () => ({ border: 'none', outline: 'none' });

  // Table Manipulation Functions
  const handleAddRow = (position: 'above' | 'below') => {
    if (!activeTableNode || !activeCellNode) return;
    const currentRow = activeCellNode.parentElement as HTMLTableRowElement | null;
    if (!currentRow) return;

    const colCount = currentRow.cells.length;
    const newRow = document.createElement('tr');
    for (let i = 0; i < colCount; i++) {
      const td = document.createElement('td');
      td.style.border = '1px solid #cbd5e1';
      td.style.padding = '8px';
      td.innerHTML = 'خلية جديدة';
      newRow.appendChild(td);
    }

    if (position === 'above') {
      currentRow.parentNode?.insertBefore(newRow, currentRow);
    } else {
      currentRow.parentNode?.insertBefore(newRow, currentRow.nextSibling);
    }
    handleInput();
  };

  const handleDeleteRow = () => {
    if (!activeTableNode || !activeCellNode) return;
    const currentRow = activeCellNode.parentElement as HTMLTableRowElement | null;
    if (!currentRow) return;
    currentRow.remove();
    handleInput();
    setActiveCellNode(null);
  };

  const handleAddColumn = (position: 'left' | 'right') => {
    if (!activeTableNode || !activeCellNode) return;
    const colIndex = activeCellNode.cellIndex;
    const rows = activeTableNode.rows;

    for (let i = 0; i < rows.length; i++) {
      const newCell = rows[i].insertCell(position === 'left' ? colIndex : colIndex + 1);
      newCell.style.border = '1px solid #cbd5e1';
      newCell.style.padding = '8px';
      newCell.innerHTML = i === 0 ? 'عمود جديد' : 'بيان جديد';
      if (i === 0) newCell.style.fontWeight = 'bold';
    }
    handleInput();
  };

  const handleDeleteColumn = () => {
    if (!activeTableNode || !activeCellNode) return;
    const colIndex = activeCellNode.cellIndex;
    const rows = activeTableNode.rows;

    for (let i = 0; i < rows.length; i++) {
      if (rows[i].cells.length > colIndex) {
        rows[i].deleteCell(colIndex);
      }
    }
    handleInput();
    setActiveCellNode(null);
  };

  const handleSetCellBg = (color: string) => {
    if (activeCellNode) {
      activeCellNode.style.backgroundColor = color;
      handleInput();
      setShowTableColorMenu(false);
    }
  };

  const handleSetTableBorderColor = (color: string) => {
    const table = activeTableNode || editorRef.current?.querySelector('table');
    if (!table) return;
    table.style.borderCollapse = 'collapse';
    table.style.borderColor = color;
    for (let r = 0; r < table.rows.length; r++) {
      for (let c = 0; c < table.rows[r].cells.length; c++) {
        table.rows[r].cells[c].style.borderColor = color;
      }
    }
    handleInput();
  };

  const handleSetEvenRowBgColor = (color: string) => {
    const table = activeTableNode || editorRef.current?.querySelector('table');
    if (!table) return;
    for (let r = 0; r < table.rows.length; r++) {
      if (r % 2 === 1) {
        for (let c = 0; c < table.rows[r].cells.length; c++) {
          table.rows[r].cells[c].style.backgroundColor = color;
        }
      }
    }
    handleInput();
  };

  const handleSetTableCellAlignment = (align: 'right' | 'center' | 'left' | 'justify') => {
    if (activeCellNode) {
      activeCellNode.style.textAlign = align;
    } else {
      const table = activeTableNode || editorRef.current?.querySelector('table');
      if (!table) return;
      for (let r = 0; r < table.rows.length; r++) {
        for (let c = 0; c < table.rows[r].cells.length; c++) {
          table.rows[r].cells[c].style.textAlign = align;
        }
      }
    }
    handleInput();
  };

  const handleDeleteTable = () => {
    if (activeTableNode) {
      activeTableNode.remove();
      handleInput();
      setActiveTableNode(null);
      setActiveCellNode(null);
      onSelectTable?.(false);
    }
  };

  const handleAdjustCellWidth = (deltaPx: number) => {
    const table = activeTableNode || editorRef.current?.querySelector('table');
    const cell = activeCellNode || table?.querySelector('td, th') as HTMLTableCellElement | null;
    if (!cell || !table) return;

    const colIndex = cell.cellIndex;
    const currentW = cell.getBoundingClientRect().width;
    const newW = Math.max(35, Math.round(currentW + deltaPx));

    for (let i = 0; i < table.rows.length; i++) {
      const c = table.rows[i].cells[colIndex];
      if (c) {
        c.style.width = `${newW}px`;
        c.style.minWidth = `${newW}px`;
      }
    }
    handleInput();
  };

  const handleAdjustCellHeight = (deltaPx: number) => {
    const table = activeTableNode || editorRef.current?.querySelector('table');
    const cell = activeCellNode || table?.querySelector('td, th') as HTMLTableCellElement | null;
    if (!cell) return;

    const row = cell.parentElement as HTMLTableRowElement | null;
    if (!row) return;

    const currentH = row.getBoundingClientRect().height;
    const newH = Math.max(26, Math.round(currentH + deltaPx));
    row.style.height = `${newH}px`;
    for (let i = 0; i < row.cells.length; i++) {
      row.cells[i].style.height = `${newH}px`;
    }
    handleInput();
  };

  const handleDistributeCols = () => {
    const table = activeTableNode || editorRef.current?.querySelector('table');
    if (!table || table.rows.length === 0) return;
    const colsCount = table.rows[0].cells.length;
    if (colsCount === 0) return;
    const pct = (100 / colsCount).toFixed(2);
    for (let i = 0; i < table.rows.length; i++) {
      for (let j = 0; j < table.rows[i].cells.length; j++) {
        table.rows[i].cells[j].style.width = `${pct}%`;
      }
    }
    handleInput();
  };

  const handleDistributeRows = () => {
    const table = activeTableNode || editorRef.current?.querySelector('table');
    if (!table || table.rows.length === 0) return;
    for (let i = 0; i < table.rows.length; i++) {
      table.rows[i].style.height = '36px';
      for (let j = 0; j < table.rows[i].cells.length; j++) {
        table.rows[i].cells[j].style.height = '36px';
      }
    }
    handleInput();
  };

  const handleSetTableBorder = (style: 'all' | 'outline' | 'none') => {
    const table = activeTableNode || editorRef.current?.querySelector('table');
    if (!table) return;
    if (style === 'none') {
      table.style.border = 'none';
      for (let i = 0; i < table.rows.length; i++) {
        for (let j = 0; j < table.rows[i].cells.length; j++) {
          table.rows[i].cells[j].style.border = 'none';
        }
      }
    } else if (style === 'outline') {
      table.style.border = '2px solid #0f172a';
      for (let i = 0; i < table.rows.length; i++) {
        for (let j = 0; j < table.rows[i].cells.length; j++) {
          table.rows[i].cells[j].style.border = 'none';
        }
      }
    } else {
      table.style.border = '1px solid #94a3b8';
      for (let i = 0; i < table.rows.length; i++) {
        for (let j = 0; j < table.rows[i].cells.length; j++) {
          table.rows[i].cells[j].style.border = '1px solid #cbd5e1';
        }
      }
    }
    handleInput();
  };

  const handleCustomTableBorder = (configStr?: string) => {
    const table = activeTableNode || editorRef.current?.querySelector('table');
    if (!table) return;

    let config: any = {
      sides: { top: true, bottom: true, left: true, right: true, insideH: true, insideV: true },
      color: '#334155',
      width: '1px',
      style: 'solid',
      target: 'table'
    };

    if (configStr) {
      try {
        config = { ...config, ...JSON.parse(configStr) };
      } catch {}
    }

    const { sides, color, width, style: bStyle, target } = config;
    const borderCss = `${width} ${bStyle} ${color}`;
    const noneCss = 'none';

    if (target === 'cell' && activeCellNode) {
      if (sides.top !== undefined) activeCellNode.style.borderTop = sides.top ? borderCss : noneCss;
      if (sides.bottom !== undefined) activeCellNode.style.borderBottom = sides.bottom ? borderCss : noneCss;
      if (sides.right !== undefined) activeCellNode.style.borderRight = sides.right ? borderCss : noneCss;
      if (sides.left !== undefined) activeCellNode.style.borderLeft = sides.left ? borderCss : noneCss;
    } else {
      table.style.borderCollapse = 'collapse';
      if (sides.top !== undefined) table.style.borderTop = sides.top ? borderCss : noneCss;
      if (sides.bottom !== undefined) table.style.borderBottom = sides.bottom ? borderCss : noneCss;
      if (sides.right !== undefined) table.style.borderRight = sides.right ? borderCss : noneCss;
      if (sides.left !== undefined) table.style.borderLeft = sides.left ? borderCss : noneCss;

      const totalRows = table.rows.length;
      for (let r = 0; r < totalRows; r++) {
        const row = table.rows[r];
        const isFirstRow = r === 0;
        const isLastRow = r === totalRows - 1;
        const totalCols = row.cells.length;

        for (let c = 0; c < totalCols; c++) {
          const cell = row.cells[c];
          const isFirstCol = c === 0;
          const isLastCol = c === totalCols - 1;

          if (isFirstRow) {
            if (sides.top !== undefined) cell.style.borderTop = sides.top ? borderCss : noneCss;
          } else {
            if (sides.insideH !== undefined) cell.style.borderTop = sides.insideH ? borderCss : noneCss;
          }

          if (isLastRow) {
            if (sides.bottom !== undefined) cell.style.borderBottom = sides.bottom ? borderCss : noneCss;
          } else {
            if (sides.insideH !== undefined) cell.style.borderBottom = sides.insideH ? borderCss : noneCss;
          }

          if (isFirstCol) {
            if (sides.right !== undefined) cell.style.borderRight = sides.right ? borderCss : noneCss;
          } else {
            if (sides.insideV !== undefined) cell.style.borderRight = sides.insideV ? borderCss : noneCss;
          }

          if (isLastCol) {
            if (sides.left !== undefined) cell.style.borderLeft = sides.left ? borderCss : noneCss;
          } else {
            if (sides.insideV !== undefined) cell.style.borderLeft = sides.insideV ? borderCss : noneCss;
          }
        }
      }
    }
    handleInput();
  };

  // Image manipulation, wrap modes, rotation, cropping, and smooth dragging
  const updateActiveImageBox = useCallback(() => {
    const ws = workspaceRef.current;
    const img = activeImageNode;
    if (!ws || !img || !img.isConnected) {
      setActiveImageBox(null);
      return;
    }
    const wsRect = ws.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();
    const cs = window.getComputedStyle(img);
    const isFree = cs.position === 'absolute' || img.getAttribute('data-free-position') === 'true';
    const rotMatch = (img.style.transform || '').match(/rotate\((-?\d+)deg\)/);
    setActiveImageBox({
      top: imgRect.top - wsRect.top + ws.scrollTop,
      left: imgRect.left - wsRect.left + ws.scrollLeft,
      width: imgRect.width,
      height: imgRect.height,
      isFree,
      rotationDeg: rotMatch ? parseInt(rotMatch[1], 10) : 0,
    });
  }, [activeImageNode]);

  useEffect(() => {
    updateActiveImageBox();
    if (!activeImageNode) return;
    const handleRefresh = () => updateActiveImageBox();
    window.addEventListener('resize', handleRefresh);
    return () => window.removeEventListener('resize', handleRefresh);
  }, [activeImageNode, docState.zoom, docState.contentHtml, updateActiveImageBox]);

  const handleResizeImage = (widthPercent: string) => {
    const img = activeImageNode || editorRef.current?.querySelector('img');
    if (img) {
      img.style.width = widthPercent;
      img.style.maxWidth = '100%';
      img.style.height = 'auto';
      handleInput();
      setTimeout(updateActiveImageBox, 20);
    }
  };

  const handleAlignImage = (alignment: 'right' | 'center' | 'left') => {
    const img = activeImageNode || editorRef.current?.querySelector('img');
    if (img) {
      const parent = img.parentElement;
      if (parent && parent.classList.contains('word-image-wrapper')) {
        parent.style.textAlign = alignment;
      }
      if (img.style.position === 'absolute') {
        const pageEl = img.closest('[data-doc-editor="true"]') as HTMLElement | null;
        if (pageEl) {
          const maxLeft = Math.max(0, pageEl.clientWidth - img.offsetWidth - 16);
          if (alignment === 'left') img.style.left = '16px';
          else if (alignment === 'center') img.style.left = `${Math.round(maxLeft / 2)}px`;
          else img.style.left = `${maxLeft}px`;
        }
      } else {
        img.style.margin = alignment === 'center' ? '8px auto' : alignment === 'right' ? '8px 0 8px auto' : '8px auto 8px 0';
      }
      handleInput();
      setTimeout(updateActiveImageBox, 20);
    }
  };

  const handleWrapImage = (wrap: 'inline' | 'float-right' | 'float-left' | 'in-front' | 'behind') => {
    const img = activeImageNode || editorRef.current?.querySelector('img');
    if (!img) return;
    const pageEl = (img.closest('[data-doc-editor="true"]') as HTMLElement) || editorRef.current;

    if (wrap === 'in-front' || wrap === 'behind') {
      const wrapper = img.closest('.word-image-wrapper');
      let targetLeft = img.offsetLeft || 40;
      let targetTop = img.offsetTop || 40;
      if (wrapper && pageEl && wrapper.parentElement === pageEl) {
        targetLeft = (wrapper as HTMLElement).offsetLeft || 40;
        targetTop = (wrapper as HTMLElement).offsetTop || 40;
        pageEl.insertBefore(img, wrapper);
        wrapper.remove();
      }
      img.setAttribute('data-free-position', 'true');
      img.setAttribute('data-wrap-mode', wrap);
      img.style.position = 'absolute';
      img.style.float = 'none';
      img.style.margin = '0';
      img.style.left = `${Math.max(8, targetLeft)}px`;
      img.style.top = `${Math.max(8, targetTop)}px`;
      img.style.zIndex = wrap === 'in-front' ? '25' : '5';
      img.style.opacity = wrap === 'behind' ? '0.72' : '1';
      img.style.boxShadow = wrap === 'in-front' ? '0 10px 24px rgba(0,0,0,0.2)' : 'none';
      img.style.cursor = 'grab';
    } else {
      img.removeAttribute('data-free-position');
      img.setAttribute('data-wrap-mode', wrap);
      img.style.position = 'relative';
      img.style.left = '';
      img.style.top = '';
      img.style.zIndex = '';
      img.style.opacity = '1';
      img.style.boxShadow = '';
      if (wrap === 'float-right') {
        img.style.float = 'right';
        img.style.margin = '0 0 12px 16px';
        img.style.display = 'inline-block';
      } else if (wrap === 'float-left') {
        img.style.float = 'left';
        img.style.margin = '0 16px 12px 0';
        img.style.display = 'inline-block';
      } else {
        img.style.float = 'none';
        img.style.margin = '8px auto';
        img.style.display = 'block';
      }
    }
    handleInput();
    setTimeout(updateActiveImageBox, 25);
  };

  const handleRotateImage = () => {
    const img = activeImageNode || editorRef.current?.querySelector('img');
    if (!img) return;
    const rotMatch = (img.style.transform || '').match(/rotate\((-?\d+)deg\)/);
    const current = rotMatch ? parseInt(rotMatch[1], 10) : 0;
    const next = (current + 90) % 360;
    img.style.transform = next === 0 ? '' : `rotate(${next}deg)`;
    handleInput();
    setTimeout(updateActiveImageBox, 25);
  };

  const handleMoveImageToPage = (targetPageIndex: number) => {
    const img = activeImageNode;
    if (!img) return;
    const targetPageEl = pageRefs.current[targetPageIndex];
    if (!targetPageEl) return;

    const wrapper = img.closest('.word-image-wrapper');
    const nodeToMove = wrapper || img;
    nodeToMove.remove();

    targetPageEl.appendChild(nodeToMove);
    handleInput();
    setTimeout(updateActiveImageBox, 50);
  };

  const handleApplyCropToActiveImage = (croppedDataUrl: string) => {
    const img = activeImageNode;
    if (!img) return;
    img.src = croppedDataUrl;
    handleInput();
    setTimeout(updateActiveImageBox, 40);
  };

  const startImageDragOrResize = useCallback((
    e: React.PointerEvent,
    type: 'move-free' | 'move-flow' | 'resize',
    img: HTMLImageElement,
    handle?: 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    if (isReadMode) return;
    e.preventDefault();
    e.stopPropagation();

    const pageEl = (img.closest('[data-doc-editor="true"]') as HTMLElement) || editorRef.current;
    if (!pageEl) return;

    const zoomScale = Math.max(0.25, (docState.zoom || 100) / 100);
    const cs = window.getComputedStyle(img);
    const isActuallyFree = cs.position === 'absolute' || img.getAttribute('data-free-position') === 'true';
    const effectiveType = type === 'resize' ? 'resize' : (isActuallyFree ? 'move-free' : 'move-flow');

    setActiveImageNode(img);

    imageDragSessionRef.current = {
      type: effectiveType,
      handle,
      img,
      startX: e.clientX,
      startY: e.clientY,
      startWidth: img.getBoundingClientRect().width / zoomScale,
      startLeft: parseFloat(img.style.left) || img.offsetLeft || 0,
      startTop: parseFloat(img.style.top) || img.offsetTop || 0,
      pageEl,
      zoomScale,
      hasMoved: false,
      dropTargetBlock: null,
      dropPosition: 'after',
    };
  }, [docState.zoom, editorRef, isReadMode]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const session = imageDragSessionRef.current;
      if (!session) return;

      const rawDx = e.clientX - session.startX;
      const rawDy = e.clientY - session.startY;
      if (!session.hasMoved && Math.hypot(rawDx, rawDy) < 4) return;
      session.hasMoved = true;

      const dx = rawDx / session.zoomScale;
      const dy = rawDy / session.zoomScale;
      const { img, pageEl } = session;

      if (session.type === 'resize') {
        const sign = (session.handle === 'nw' || session.handle === 'sw') ? -1 : 1;
        const maxWidth = Math.max(80, pageEl.clientWidth - 20);
        const nextWidth = Math.max(40, Math.min(maxWidth, session.startWidth + dx * sign));
        img.style.width = `${Math.round(nextWidth)}px`;
        img.style.maxWidth = '100%';
        img.style.height = 'auto';
        updateActiveImageBox();
        return;
      }

      if (session.type === 'move-free') {
        const imgW = img.offsetWidth || 100;
        const imgH = img.offsetHeight || 100;
        const maxLeft = Math.max(0, pageEl.clientWidth - imgW);
        const maxTop = Math.max(0, pageEl.clientHeight - imgH);
        const nextLeft = Math.max(0, Math.min(maxLeft, session.startLeft + dx));
        const nextTop = Math.max(0, Math.min(maxTop, session.startTop + dy));
        img.style.left = `${Math.round(nextLeft)}px`;
        img.style.top = `${Math.round(nextTop)}px`;
        img.style.cursor = 'grabbing';
        updateActiveImageBox();
        return;
      }

      if (session.type === 'move-flow') {
        const elements = document.elementsFromPoint(e.clientX, e.clientY);
        const hoveredEditor = elements.find((el) => el.getAttribute?.('data-doc-editor') === 'true') as HTMLElement | undefined;
        const targetEditor = hoveredEditor || pageEl;
        const candidateBlocks = (Array.from(targetEditor.children) as HTMLElement[]).filter(
          (child) => child !== img && !child.contains(img)
        );

        let closest: HTMLElement | null = null;
        let minDist = Infinity;
        let pos: 'before' | 'after' = 'after';

        for (const blk of candidateBlocks) {
          const rect = blk.getBoundingClientRect();
          const midY = rect.top + rect.height / 2;
          const dist = Math.abs(e.clientY - midY);
          if (dist < minDist) {
            minDist = dist;
            closest = blk;
            pos = e.clientY < midY ? 'before' : 'after';
          }
        }

        const ws = workspaceRef.current;
        if (closest && ws) {
          const blkRect = closest.getBoundingClientRect();
          const wsRect = ws.getBoundingClientRect();
          session.dropTargetBlock = closest;
          session.dropPosition = pos;
          setDropIndicatorRect({
            top: (pos === 'before' ? blkRect.top : blkRect.bottom) - wsRect.top + ws.scrollTop,
            left: blkRect.left - wsRect.left + ws.scrollLeft,
            width: blkRect.width,
          });
        } else if (ws && hoveredEditor) {
          const edRect = hoveredEditor.getBoundingClientRect();
          const wsRect = ws.getBoundingClientRect();
          session.dropTargetBlock = hoveredEditor;
          session.dropPosition = 'after';
          setDropIndicatorRect({
            top: edRect.top - wsRect.top + ws.scrollTop + 20,
            left: edRect.left - wsRect.left + ws.scrollLeft + 20,
            width: Math.max(120, edRect.width - 40),
          });
        }
      }
    };
        const onPointerUp = () => {
      const session = imageDragSessionRef.current;
      if (!session) return;
      imageDragSessionRef.current = null;
      setDropIndicatorRect(null);

      session.img.style.cursor = 'grab';

      if (session.hasMoved) {
        if (session.type === 'move-flow' && session.dropTargetBlock) {
          const movingEl = (session.img.closest('.word-image-wrapper') as HTMLElement) || session.img;
          if (session.dropTargetBlock.getAttribute('data-doc-editor') === 'true') {
            session.dropTargetBlock.appendChild(movingEl);
          } else if (session.dropTargetBlock.parentElement) {
            if (session.dropPosition === 'before') {
              session.dropTargetBlock.parentElement.insertBefore(movingEl, session.dropTargetBlock);
            } else {
              session.dropTargetBlock.parentElement.insertBefore(movingEl, session.dropTargetBlock.nextSibling);
            }
          }
        }
        handleInput();
        setTimeout(updateActiveImageBox, 30);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [updateActiveImageBox]);

  const handleMoveImage = (direction: 'up' | 'down') => {
    const img = activeImageNode || editorRef.current?.querySelector('img');
    if (!img) return;
    if (img.style.position === 'absolute') {
      const pageEl = img.closest('[data-doc-editor="true"]') as HTMLElement | null;
      const maxTop = pageEl ? Math.max(0, pageEl.clientHeight - img.offsetHeight) : 900;
      const curTop = parseFloat(img.style.top) || img.offsetTop || 0;
      img.style.top = `${Math.max(0, Math.min(maxTop, curTop + (direction === 'up' ? -25 : 25)))}px`;
      handleInput();
      setTimeout(updateActiveImageBox, 20);
      return;
    }
    const pageEditor = img.closest('[data-doc-editor="true"]') || editorRef.current;
    const parent = (img.parentElement && img.parentElement !== pageEditor) ? img.parentElement : img;
    if (direction === 'up' && parent.previousElementSibling) {
      parent.parentElement?.insertBefore(parent, parent.previousElementSibling);
    } else if (direction === 'down' && parent.nextElementSibling) {
      parent.parentElement?.insertBefore(parent.nextElementSibling, parent);
    }
    handleInput();
    setTimeout(updateActiveImageBox, 20);
  };

  const handleDeleteImage = () => {
    const img = activeImageNode || editorRef.current?.querySelector('img');
    if (img) {
      const parent = img.parentElement;
      img.remove();
      if (parent && parent.classList.contains('word-image-wrapper') && parent.childNodes.length === 0) {
        parent.remove();
      }
      handleInput();
      setActiveImageNode(null);
      setActiveImageBox(null);
    }
  };

  // Listen to remote actions from WordRibbon (Insert Tab)
  useEffect(() => {
    if (!lastAction) return;
    if (lastAction.id && lastHandledActionIdRef.current === lastAction.id) return;
    if (lastAction.id) lastHandledActionIdRef.current = lastAction.id;
    const { type, action, value } = lastAction;

    if (type === 'table') {
      switch (action) {
        case 'insertRowAbove': handleAddRow('above'); break;
        case 'insertRowBelow': handleAddRow('below'); break;
        case 'insertColRight': handleAddColumn('right'); break;
        case 'insertColLeft': handleAddColumn('left'); break;
        case 'deleteRow': handleDeleteRow(); break;
        case 'deleteCol': handleDeleteColumn(); break;
        case 'deleteTable': handleDeleteTable(); break;
        case 'cellWidthPlus': handleAdjustCellWidth(25); break;
        case 'cellWidthMinus': handleAdjustCellWidth(-25); break;
        case 'cellHeightPlus': handleAdjustCellHeight(10); break;
        case 'cellHeightMinus': handleAdjustCellHeight(-10); break;
        case 'distributeCols': handleDistributeCols(); break;
        case 'distributeRows': handleDistributeRows(); break;
        case 'setCellBg': handleSetCellBg(value || '#f1f5f9'); break;
        case 'setTableBorder': handleSetTableBorder((value as any) || 'all'); break;
        case 'customBorder': handleCustomTableBorder(value); break;
        case 'formatTable': setShowTableFormatMenu(!showTableFormatMenu); break;
        case 'setTableBorderColor': handleSetTableBorderColor(value || '#334155'); break;
        case 'setEvenRowBg': handleSetEvenRowBgColor(value || '#f8fafc'); break;
        case 'setTableCellAlign': handleSetTableCellAlignment((value as any) || 'right'); break;
      }
    } else if (type === 'image') {
      switch (action) {
        case 'resize': handleResizeImage(value || '50%'); break;
        case 'align': handleAlignImage((value as any) || 'center'); break;
        case 'wrap': handleWrapImage((value as any) || 'inline'); break;
        case 'moveUp': handleMoveImage('up'); break;
        case 'moveDown': handleMoveImage('down'); break;
        case 'delete': handleDeleteImage(); break;
      }
    } else if (type === 'selectAll' || action === 'selectAll') {
      handleSelectAllText();
    } else if (action === 'copy') {
      handleCopySelection();
    } else if (action === 'cut') {
      handleCutSelection();
    } else if (action === 'paste') {
      handlePasteClipboard();
    } else if (action === 'deleteSelection') {
      handleDeleteSelection();
    } else if (action === 'clearFormatting' || action === 'removeFormat') {
      clearFormattingInParagraphs(docState.lineSpacing || 1.6);
      handleInput();
    }
  }, [lastAction]);

  // Exact Dynamic Synchronization between Paper Page and Rulers
  const workspaceRef = useRef<HTMLDivElement>(null);
  const horizontalRulerRef = useRef<HTMLDivElement>(null);
  const cursorYRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const cursorYLabelRefs = useRef<Record<number, HTMLSpanElement | null>>({});
  const activeCursorYPageRef = useRef<number | null>(null);
  const cursorXRef = useRef<HTMLDivElement | null>(null);
  const cursorXLabelRef = useRef<HTMLSpanElement | null>(null);
  const [pageRulerBoxes, setPageRulerBoxes] = useState<Array<{ topPx: number; heightPx: number }>>([]);
  
  const [pageBounds, setPageBounds] = useState<{
    top: number;
    right: number;
    left: number;
    width: number;
    height: number;
  }>({
    top: 0,
    right: 0,
    left: 0,
    width: 0,
    height: 0,
  });

  const scrollRafRef = useRef<number | null>(null);
  const mouseMoveRafRef = useRef<number | null>(null);

  const updateRulerAlignment = useCallback((scrollOnly = false) => {
    const pageEl = document.getElementById('word-document-page');
    const ws = workspaceRef.current;
    const rulerEl = horizontalRulerRef.current;
    if (!pageEl || !ws) return;

    const pageRect = pageEl.getBoundingClientRect();
    const wsRect = ws.getBoundingClientRect();
    const rulerRect = rulerEl ? rulerEl.getBoundingClientRect() : wsRect;

    const computedRight = rulerEl 
      ? Math.round(rulerRect.right - pageRect.right) 
      : Math.max(0, Math.round(wsRect.right - pageRect.right));

    const nextTop = Math.round(pageRect.top - wsRect.top);
    const nextLeft = Math.max(0, Math.round(pageRect.left - wsRect.left));
    const nextWidth = Math.round(pageRect.width);
    const nextHeight = Math.round(pageRect.height);

    setPageBounds((prev) =>
      prev.top === nextTop &&
      prev.right === computedRight &&
      prev.left === nextLeft &&
      prev.width === nextWidth &&
      prev.height === nextHeight
        ? prev
        : {
            top: nextTop,
            right: computedRight,
            left: nextLeft,
            width: nextWidth,
            height: nextHeight,
          }
    );

    if (scrollOnly) return;

    const totalPagesCount = Math.max(1, unifiedPages.length);
    const nextBoxes: Array<{ topPx: number; heightPx: number }> = [];
    const fallbackH = pageHeightCm * CSS_PX_PER_CM * (docState.zoom / 100);
    const fallbackGap = showPageBreaks ? 0.2 * CSS_PX_PER_CM * (docState.zoom / 100) : 0;

    for (let i = 0; i < totalPagesCount; i++) {
      const targetEl = i === 0 ? pageEl : pageShellRefs.current[i] || document.getElementById(`word-document-page-${i}`);
      if (targetEl) {
        const r = targetEl.getBoundingClientRect();
        nextBoxes.push({
          topPx: Math.round((r.top - pageRect.top) * 10) / 10,
          heightPx: Math.round(r.height * 10) / 10,
        });
      } else {
        const prev = nextBoxes[i - 1];
        nextBoxes.push({
          topPx: Math.round((prev ? prev.topPx + prev.heightPx + fallbackGap : i * (fallbackH + fallbackGap)) * 10) / 10,
          heightPx: Math.round(fallbackH * 10) / 10,
        });
      }
    }

    setPageRulerBoxes((prev) => {
      if (
        prev.length === nextBoxes.length &&
        prev.every((b, idx) => b.topPx === nextBoxes[idx].topPx && b.heightPx === nextBoxes[idx].heightPx)
      ) {
        return prev;
      }
      return nextBoxes;
    });
  }, [unifiedPages.length, pageHeightCm, docState.zoom, showPageBreaks]);

  useEffect(() => {
    updateRulerAlignment(false);
    let id2 = 0;
    const id1 = requestAnimationFrame(() => {
      updateRulerAlignment(false);
      id2 = requestAnimationFrame(() => {
        updateRulerAlignment(false);
      });
    });
    const handleResize = () => updateRulerAlignment(false);
    window.addEventListener('resize', handleResize);
    return () => {
      cancelAnimationFrame(id1);
      if (id2) cancelAnimationFrame(id2);
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
      if (mouseMoveRafRef.current !== null) cancelAnimationFrame(mouseMoveRafRef.current);
      window.removeEventListener('resize', handleResize);
    };
  }, [updateRulerAlignment, docState.zoom, docState.paperSize, docState.orientation, docState.margins, docState.showRuler, showPageBreaks, pageWidthCm, pageHeightCm, unifiedPages.length, fontsVersion]);

  useEffect(() => {
    const ws = workspaceRef.current;
    const pageEl = document.getElementById('word-document-page');
    const pagesWrapperEl = document.getElementById('pages-wrapper');
    if (!ws || !pageEl || typeof ResizeObserver === 'undefined') return;

    const ro = new ResizeObserver(() => {
      updateRulerAlignment(false);
    });
    ro.observe(ws);
    ro.observe(pageEl);
    if (pagesWrapperEl) ro.observe(pagesWrapperEl);
    return () => ro.disconnect();
  }, [updateRulerAlignment, unifiedPages.length]);

  useEffect(() => {
    const onForceReflow = (ev: Event) => {
      const customEv = ev as CustomEvent<{ pageIndex?: number }>;
      const targetIdx =
        typeof customEv?.detail?.pageIndex === 'number'
          ? customEv.detail.pageIndex
          : activeFocusedPageIdx;
      autoOverflowGuardRef.current.count = 0;
      forceDomReflowSyncRef.current = true;
      cleanedPageCacheRef.current.clear();
      requestAnimationFrame(() => {
        syncLinkedDocumentFlow(targetIdx, true);
        requestAnimationFrame(() => {
          updateRulerAlignment(false);
        });
      });
    };
    window.addEventListener('word-force-reflow-pagination', onForceReflow);
    return () => window.removeEventListener('word-force-reflow-pagination', onForceReflow);
  }, [activeFocusedPageIdx, syncLinkedDocumentFlow, updateRulerAlignment]);

  const hideRulerCursorIndicators = useCallback(() => {
    if (activeCursorYPageRef.current !== null) {
      const prevEl = cursorYRefs.current[activeCursorYPageRef.current];
      if (prevEl) prevEl.style.display = 'none';
      activeCursorYPageRef.current = null;
    }
    if (cursorXRef.current) {
      cursorXRef.current.style.display = 'none';
    }
  }, []);

  const handleWorkspaceMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!docState.showRuler) return;
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (mouseMoveRafRef.current !== null) return;
    mouseMoveRafRef.current = requestAnimationFrame(() => {
      mouseMoveRafRef.current = null;
      const pageEl = document.getElementById('word-document-page');
      if (!pageEl) return;
      const totalPagesCount = Math.max(1, unifiedPages.length || 1);
      let matchedY: { pageIdx: number; cm: number } | null = null;
      let activeRect: DOMRect | null = null;

      for (let i = 0; i < totalPagesCount; i++) {
        const el = i === 0 ? pageEl : pageShellRefs.current[i];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (!activeRect) activeRect = r;
        if (clientY >= r.top && clientY <= r.bottom && r.height > 0) {
          const pageRelativeCm = ((clientY - r.top) / r.height) * pageHeightCm;
          matchedY = { pageIdx: i, cm: Math.round(pageRelativeCm * 10) / 10 };
          activeRect = r;
          break;
        }
      }

      if (matchedY) {
        if (activeCursorYPageRef.current !== null && activeCursorYPageRef.current !== matchedY.pageIdx) {
          const oldEl = cursorYRefs.current[activeCursorYPageRef.current];
          if (oldEl) oldEl.style.display = 'none';
        }
        const curYEl = cursorYRefs.current[matchedY.pageIdx];
        const curYLabel = cursorYLabelRefs.current[matchedY.pageIdx];
        if (curYEl) {
          curYEl.style.display = 'flex';
          curYEl.style.top = `${(matchedY.cm / pageHeightCm) * 100}%`;
        }
        if (curYLabel) {
          curYLabel.textContent = matchedY.cm.toFixed(1);
        }
        activeCursorYPageRef.current = matchedY.pageIdx;
      } else if (activeCursorYPageRef.current !== null) {
        const oldEl = cursorYRefs.current[activeCursorYPageRef.current];
        if (oldEl) oldEl.style.display = 'none';
        activeCursorYPageRef.current = null;
      }

      if (activeRect && activeRect.width > 0 && cursorXRef.current) {
        const relXPx = activeRect.right - clientX;
        const cmX = (relXPx / activeRect.width) * pageWidthCm;
        if (cmX >= 0 && cmX <= pageWidthCm) {
          const roundedX = Math.round(cmX * 10) / 10;
          cursorXRef.current.style.display = 'flex';
          cursorXRef.current.style.right = `${(roundedX / pageWidthCm) * 100}%`;
          if (cursorXLabelRef.current) {
            cursorXLabelRef.current.textContent = roundedX.toFixed(1);
          }
        } else {
          cursorXRef.current.style.display = 'none';
        }
      }
    });
  }, [docState.showRuler, unifiedPages.length, pageHeightCm, pageWidthCm]);

  // Dynamic Paper Dimensions based on unified paperMetrics
  const getPageDimensions = () => {
    return { 
      width: `${paperMetrics.widthCm}cm`, 
      minWidth: `${paperMetrics.widthCm}cm`,
      minHeight: `${paperMetrics.heightCm}cm`,
      flexShrink: 0
    };
  };

  const getPageBorderCSS = () => {
    return { border: 'none', outline: 'none' };
  };

  const activeMargins = paperMetrics.marginsCm;
  const headerHeight = paperMetrics.headerHeightCm;
  const footerHeight = paperMetrics.footerHeightCm;


  const computedTotalPages = Math.max(1, unifiedPages.length);

  // حساب خريطة أرقام الصفحات بدقة عبر الدالة الموحدة المشتركة مع المعاينة والطباعة و PDF
  const pageNumberMap = useMemo(() => {
    return computePageNumberMap(
      pages.map((p) => p.html || ''),
      docState
    );
  }, [pages, docState.pageNumbering?.numberingMode, docState.pageNumbering?.startAt]);

  const getFormattedPageNumber = (pageIndex: number = 0) => {
    return formatPageNumberLabel(pageIndex, computedTotalPages, docState, pageNumberMap);
  };

  const formattedPageNumber = getFormattedPageNumber(0);

  const handleJumpToCaret = () => {
    const sel = window.getSelection();
    const ws = workspaceRef.current;
    if (sel && sel.rangeCount > 0 && ws) {
      try {
        const range = sel.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        if (rect && rect.top !== 0) {
          ws.scrollBy({ top: rect.top - ws.clientHeight / 2, behavior: 'smooth' });
          return;
        }
      } catch {}
    }
    const editor = document.getElementById('word-body-editable');
    if (editor && ws) {
      ws.scrollTo({ top: editor.offsetTop - 50, behavior: 'smooth' });
    }
  };

  // Sync computedTotalPages with docState
  useEffect(() => {
    if (onUpdateDoc && docState.totalPages !== computedTotalPages) {
      onUpdateDoc({ totalPages: computedTotalPages });
    }
  }, [computedTotalPages, docState.totalPages, onUpdateDoc]);

  const isAnyAiSurfaceOpen = Boolean(isAiPanelOpen || isPlatformMiniWindowOpen);

  const plainAiDocumentText = useMemo(() => {
    if (!isAnyAiSurfaceOpen) return '';
    return (docState.contentHtml || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }, [docState.contentHtml, isAnyAiSurfaceOpen]);

  const activePageAiText = useMemo(() => {
    if (!isAnyAiSurfaceOpen) return '';
    const safeIdx = Math.max(0, Math.min(activeFocusedPageIdx, Math.max(0, unifiedPages.length - 1)));
    const pageHtml = unifiedPages[safeIdx] || '';
    return pageHtml
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }, [activeFocusedPageIdx, unifiedPages, isAnyAiSurfaceOpen]);

  const effectiveAiSelectedText = isAnyAiSurfaceOpen
    ? (typeof window !== 'undefined' ? window.getSelection()?.toString()?.trim() : '') ||
      savedSelectedText ||
      ''
    : '';

  return (
    <div className={`flex-1 flex flex-col lg:flex-row overflow-hidden relative min-w-0 min-h-0 ${isDarkMode ? 'bg-[#0f172a]' : 'bg-[#e2e8f0]'}`} dir="rtl">
      {isAiPanelOpen && onApplyAiText && onCloseAiPanel && (
        <div className="order-first lg:order-last shrink-0 flex flex-col">
          <WordAiDockedPanel
            isOpen={isAiPanelOpen}
            onClose={() => {
              onCloseAiPanel();
              requestAnimationFrame(() => onRestoreWordCaret?.());
            }}
            initialTab={aiPanelTab}
            initialPreset={aiPanelPreset}
            triggerSeq={aiPanelTriggerSeq}
            selectedText={effectiveAiSelectedText}
            activePageText={activePageAiText}
            documentText={plainAiDocumentText}
            documentTitle={docState.title}
            hasActiveSelectionOrParagraph={hasActiveSelectionOrParagraph}
            onApplyText={onApplyAiText}
            onNewDocumentWithContent={onNewDocumentWithContent}
            onSyncExternalStatus={onSyncExternalAiStatus}
            onOpenPlatformMiniWindow={onOpenPlatformMiniWindow}
            onClosePlatformMiniWindow={onClosePlatformMiniWindow}
            isPlatformMiniWindowOpen={isPlatformMiniWindowOpen}
            platformMiniWindowId={platformMiniWindowId}
            externalResultValue={sharedExternalAiResult}
            onExternalResultChange={onSharedExternalAiResultChange}
            onLatestEnhancementChange={onLatestAiEnhancementChange}
            isDark={isDarkMode}
          />
        </div>
      )}
      <div
        ref={miniWindowContainerRef}
        className={`flex-1 flex flex-col overflow-hidden relative min-w-0 min-h-0 ${isDarkMode ? 'bg-[#0f172a]' : 'bg-[#e2e8f0]'}`}
        dir="rtl"
      >
      {isPlatformMiniWindowOpen && onApplyAiText && onClosePlatformMiniWindow && onOpenPlatformMiniWindow && (
        <PlatformMiniWindow
          isOpen={isPlatformMiniWindowOpen}
          platform={platformMiniWindowId}
          onSelectPlatform={onOpenPlatformMiniWindow}
          onClose={onClosePlatformMiniWindow}
          sourceText={effectiveAiSelectedText}
          activePageText={activePageAiText}
          documentText={plainAiDocumentText}
          documentTitle={docState.title}
          hasActiveSelectionOrParagraph={hasActiveSelectionOrParagraph}
          onApplyText={onApplyAiText}
          onRestoreCaret={onRestoreWordCaret}
          onSyncStatus={onSyncExternalAiStatus}
          resultText={sharedExternalAiResult}
          onResultTextChange={(val) => {
            onSharedExternalAiResultChange?.(val);
            onLatestAiEnhancementChange?.(val);
          }}
          containerRef={miniWindowContainerRef}
          isDark={isDarkMode}
        />
      )}
      {/* Top-Right Corner Junction Box (0.0 cm) */}
      {docState.showRuler && (
        <div 
          onClick={() => {
            if (workspaceRef.current) {
              workspaceRef.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
            }
          }}
          className={`absolute top-0 right-0 w-[24px] border-b border-l z-40 flex items-center justify-center font-mono text-[8px] font-bold shadow-2xs select-none no-print cursor-pointer transition-colors ${
            isDarkMode
              ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
          }`}
          style={{ height: 'calc(28px + 0.3cm)' }}
          title="نقطة الصفر الموحدة للزاوية العليا اليمنى (0.0 سم) - انقر للعودة لبداية المستند"
        >
          0.0
        </div>
      )}

      {/* Interactive Vertical Ruler (المسطرة القياسية التفاعلية العمودية في الحافة الجانبية اليمنى) */}
      {docState.showRuler ? (
        <div 
          className={`absolute bottom-0 right-0 w-[24px] border-l select-none shadow-2xs z-30 overflow-hidden no-print flex flex-col items-center ${
            isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-100 border-slate-300'
          }`}
          style={{ top: 'calc(28px + 0.3cm)' }}
          title="المسطرة العمودية التفاعلية بالسنتيمتر (تتزامن تلقائياً مع مقاس واتجاه وموضع الصفحة)"
        >
          {/* Synchronized Vertical Ruler Track */}
          {(() => {
            const fallbackSinglePagePx = pageHeightCm * CSS_PX_PER_CM * (docState.zoom / 100);
            const fallbackGapPx = showPageBreaks ? 0.2 * CSS_PX_PER_CM * (docState.zoom / 100) : 0;
            const lastBox = pageRulerBoxes[computedTotalPages - 1];
            const totalTrackHeightPx = lastBox
              ? lastBox.topPx + lastBox.heightPx
              : computedTotalPages * fallbackSinglePagePx + Math.max(0, computedTotalPages - 1) * fallbackGapPx;

            return (
              <div
                className="w-full relative shrink-0 cursor-default transition-transform duration-75"
                style={{
                  height: `${Math.max(fallbackSinglePagePx, totalTrackHeightPx)}px`,
                  transform: `translateY(${pageBounds.top}px)`,
                  transformOrigin: 'top right',
                }}
                title="المسطرة العمودية القياسية بالسنتيمتر (دليل القياس وموقع المؤشر)"
              >
                {/* Render Vertical Track for each page aligned 1:1 with real page top & height */}
                {Array.from({ length: computedTotalPages }).map((_, pageIdx) => {
                  const box = pageRulerBoxes[pageIdx];
                  const trackTopPx = box ? box.topPx : pageIdx * (fallbackSinglePagePx + fallbackGapPx);
                  const trackHeightPx = box ? box.heightPx : fallbackSinglePagePx;

                  return (
                    <div
                      key={pageIdx}
                      className="w-full bg-white border-y border-slate-300 shadow-xs"
                      style={{
                        position: 'absolute',
                        top: `${trackTopPx}px`,
                        left: 0,
                        right: 0,
                        height: `${trackHeightPx}px`,
                        minHeight: `${trackHeightPx}px`,
                      }}
                    >
                      {/* Live Cursor Indicator Line on Active Hovered Page (direct ref updated, zero re-renders) */}
                      <div
                        ref={(el) => {
                          cursorYRefs.current[pageIdx] = el;
                        }}
                        className="absolute right-0 left-0 z-40 pointer-events-none items-center justify-between"
                        style={{ display: 'none', top: '0%' }}
                      >
                        <div className="w-full h-px bg-rose-500 shadow-xs" />
                        <span
                          ref={(el) => {
                            cursorYLabelRefs.current[pageIdx] = el;
                          }}
                          className="absolute left-0.5 -top-2 bg-rose-600 text-white font-mono text-[7px] px-0.5 rounded-xs leading-none shadow-xs"
                        >
                          0.0
                        </span>
                      </div>

                      {/* Top Margin Guide Zone */}
                      <div 
                        className="absolute top-0 right-0 left-0 bg-slate-200/80 border-b border-slate-400/80 z-10 hover:bg-blue-100/90 transition-colors pointer-events-none"
                        style={{ height: `${(activeMargins.top / pageHeightCm) * 100}%` }}
                        title={`الهامش العلوي (صفحة ${pageIdx + 1}): ${activeMargins.top} سم`}
                      >
                        <div className="absolute bottom-0 right-0 left-0 h-1 bg-blue-500/40" />
                      </div>

                      {/* Bottom Margin Guide Zone */}
                      <div 
                        className="absolute bottom-0 right-0 left-0 bg-slate-200/80 border-t border-slate-400/80 z-10 hover:bg-blue-100/90 transition-colors pointer-events-none"
                        style={{ height: `${(activeMargins.bottom / pageHeightCm) * 100}%` }}
                        title={`الهامش السفلي (صفحة ${pageIdx + 1}): ${activeMargins.bottom} سم`}
                      >
                        <div className="absolute top-0 right-0 left-0 h-1 bg-blue-500/40" />
                      </div>

                      {/* Millimeter Sub-ticks (every 0.1cm) */}
                      {Array.from({ length: Math.floor(pageHeightCm) * 10 }).map((_, mi) => {
                        const mm = (mi + 1) / 10;
                        if (mm % 0.5 === 0 || mm >= pageHeightCm) return null;
                        const pct = (mm / pageHeightCm) * 100;
                        return (
                          <div
                            key={`v-mm-${mi}`}
                            className="absolute left-0 select-none pointer-events-none opacity-30"
                            style={{
                              top: `${pct}%`,
                              transform: 'translateY(-50%)',
                            }}
                          >
                            <div className="h-[0.5px] w-1 bg-slate-400" />
                          </div>
                        );
                      })}

                      {/* Vertical Half-Centimeters */}
                      {Array.from({ length: Math.floor(pageHeightCm) }).map((_, i) => {
                        const halfCm = i + 0.5;
                        if (halfCm >= pageHeightCm) return null;
                        const pct = (halfCm / pageHeightCm) * 100;
                        return (
                          <div
                            key={`vh-${i}`}
                            className="absolute left-0 select-none pointer-events-none"
                            style={{
                              top: `${pct}%`,
                              transform: 'translateY(-50%)',
                            }}
                          >
                            <div className="h-[1px] w-1.5 bg-slate-400" />
                          </div>
                        );
                      })}

                      {/* Vertical Full Centimeters (All numbers 0.0, 1, 2, ... maxIntCm, and end mark) */}
                      {(() => {
                        const maxIntCm = Math.floor(pageHeightCm);
                        const items = [];
                        for (let cm = 0; cm <= maxIntCm; cm++) {
                          items.push(cm);
                        }
                        const hasDecimal = Math.abs(pageHeightCm - maxIntCm) > 0.15;

                        return (
                          <>
                            {items.map((cm) => {
                              const pct = (cm / pageHeightCm) * 100;
                              const isZero = cm === 0;

                              return (
                                <div
                                  key={`v-cm-${cm}`}
                                  className="absolute right-0 left-0 flex items-center justify-between select-none pointer-events-none px-0.5"
                                  style={{
                                    top: isZero ? '1.5px' : `${pct}%`,
                                    transform: isZero ? 'none' : 'translateY(-50%)',
                                  }}
                                >
                                  <span className="text-[7px] font-mono font-medium text-slate-700 leading-none">
                                    {isZero ? '0.0' : cm}
                                  </span>
                                  <div
                                    className={`h-[1px] bg-slate-600 ${
                                      cm % 5 === 0 ? 'w-2 bg-slate-900 font-bold' : 'w-1.5 bg-slate-500'
                                    }`}
                                  />
                                </div>
                              );
                            })}

                            {/* Bottom End Mark matching exact paper height */}
                            <div
                              className="absolute right-0 left-0 flex items-center justify-between select-none pointer-events-none px-0.5"
                              style={{
                                bottom: '1.5px',
                              }}
                            >
                              <span className="text-[7px] font-mono font-semibold text-slate-700 leading-none">
                                {hasDecimal ? pageHeightCm.toFixed(1) : `${maxIntCm}.0`}
                              </span>
                              <div className="h-[1.5px] w-2 bg-slate-800" />
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      ) : null}

      {/* Lateral Peripheral Spaces (المساحة الجانبية المحيطية: 2 سم بالجنب الأيسر و 2 سم بالجنب الأيمن) */}
      {/* Left Lateral Peripheral Space (2.0 cm) */}
      <div 
        className="absolute top-0 bottom-0 left-0 w-[2.0cm] bg-transparent pointer-events-none z-20 no-print"
        style={{ width: '2.0cm' }}
        title="المساحة المحيطية الجانبية اليسرى (2.0 سم)" 
      />

      {/* Right Lateral Peripheral Space (2.0 cm) */}
      <div 
        className="absolute top-0 bottom-0 bg-transparent pointer-events-none z-20 no-print"
        style={{ right: docState.showRuler ? '24px' : '0px', width: '2.0cm' }}
        title="المساحة المحيطية الجانبية اليمنى (2.0 سم)" 
      />

      {/* Horizontal Ruler (المسطرة الأفقية القياسية المتزامنة تلقائياً) */}
      {docState.showRuler && (
        <div 
          ref={horizontalRulerRef}
          className="bg-slate-100 border-b border-slate-300 h-7 select-none shadow-2xs overflow-hidden no-print shrink-0 relative"
          style={{
            marginRight: '24px',
            marginLeft: '24px',
          }}
        >
          {(() => {
            const effectivePageWidthPx = pageBounds.width > 0 
              ? pageBounds.width 
              : pageWidthCm * 37.79527559 * (docState.zoom / 100);

            return (
              <div 
                className="flex items-end h-full text-[9px] font-mono text-slate-500 border-x border-slate-300 absolute top-0 bg-white shrink-0 cursor-default transition-all duration-75"
                style={{ 
                  width: `${effectivePageWidthPx}px`, 
                  minWidth: `${effectivePageWidthPx}px`,
                  right: pageBounds.width > 0 ? `${pageBounds.right}px` : `max(0px, calc(50% - (${effectivePageWidthPx}px / 2)))`,
                }}
                title="المسطرة الأفقية القياسية بالسنتيمتر (دليل القياس وموقع المؤشر)"
              >
                {/* Margin Guides */}
                <div 
                  className="absolute top-0 bottom-0 left-0 bg-slate-200/80 border-r border-slate-400/80 hover:bg-blue-100/90 transition-colors z-20 pointer-events-none" 
                  style={{ width: `${(activeMargins.left / pageWidthCm) * 100}%` }}
                  title={`الهامش الأيسر: ${activeMargins.left} سم (انقر للتعديل)`}
                >
                  <div className="absolute right-0 top-0 bottom-0 w-1 bg-blue-500/40" />
                  {/* Downward triangle marker indicator */}
                  <div className="absolute right-0 bottom-0 translate-x-1/2 flex flex-col items-center">
                    <div className="w-2.5 h-2 bg-slate-600 border border-slate-800 rounded-t-xs shadow-xs" />
                    <div className="w-0 h-0 border-x-[4px] border-x-transparent border-t-[5px] border-t-slate-800" />
                  </div>
                </div>

                <div 
                  className="absolute top-0 bottom-0 right-0 bg-slate-200/80 border-l border-slate-400/80 hover:bg-blue-100/90 transition-colors z-20 pointer-events-none" 
                  style={{ width: `${(activeMargins.right / pageWidthCm) * 100}%` }}
                  title={`الهامش الأيمن: ${activeMargins.right} سم (انقر للتعديل)`}
                >
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-blue-500/40" />
                  {/* Upward triangle marker indicator */}
                  <div className="absolute left-0 bottom-0 -translate-x-1/2 flex flex-col items-center">
                    <div className="w-2.5 h-2 bg-slate-600 border border-slate-800 rounded-t-xs shadow-xs" />
                    <div className="w-0 h-0 border-x-[4px] border-x-transparent border-t-[5px] border-t-slate-800" />
                  </div>
                </div>

                {/* Live Cursor Indicator Line on Horizontal Ruler (direct ref updated, zero re-renders) */}
                <div
                  ref={cursorXRef}
                  className="absolute top-0 bottom-0 z-30 pointer-events-none flex-col items-center"
                  style={{ display: 'none', right: '0%', transform: 'translateX(50%)' }}
                >
                  <div className="w-px h-full bg-rose-500 shadow-xs" />
                  <span
                    ref={cursorXLabelRef}
                    className="absolute -top-1 bg-rose-600 text-white font-mono text-[7px] px-0.5 rounded-xs leading-none shadow-xs"
                  >
                    0.0
                  </span>
                </div>

                {/* Millimeter Sub-ticks (0.1, 0.2, 0.3...) */}
                {Array.from({ length: Math.floor(pageWidthCm) * 10 }).map((_, mi) => {
                  const mm = (mi + 1) / 10;
                  if (mm % 0.5 === 0 || mm >= pageWidthCm) return null;
                  const pct = (mm / pageWidthCm) * 100;
                  return (
                    <div
                      key={`mm-${mi}`}
                      className="absolute bottom-0 select-none pointer-events-none opacity-30"
                      style={{
                        right: `${pct}%`,
                        transform: 'translateX(50%)',
                      }}
                    >
                      <div className="w-[1px] h-1 bg-slate-500" />
                    </div>
                  );
                })}

                {/* Half-Centimeter Ticks (0.5, 1.5, 2.5...) */}
                {Array.from({ length: Math.floor(pageWidthCm) }).map((_, i) => {
                  const halfCm = i + 0.5;
                  if (halfCm >= pageWidthCm) return null;
                  const pct = (halfCm / pageWidthCm) * 100;
                  return (
                    <div
                      key={`half-${i}`}
                      className="absolute bottom-0 select-none pointer-events-none"
                      style={{
                        right: `${pct}%`,
                        transform: 'translateX(50%)',
                      }}
                    >
                      <div className="w-[1px] h-1.5 bg-slate-600" />
                    </div>
                  );
                })}

                {/* Full Centimeter Ticks & Numbers (0, 1, 2, ... maxIntCm, and end mark) */}
                {(() => {
                  const maxIntCm = Math.floor(pageWidthCm);
                  const items = [];
                  for (let cm = 0; cm <= maxIntCm; cm++) {
                    items.push(cm);
                  }
                  const hasDecimal = Math.abs(pageWidthCm - maxIntCm) > 0.15;

                  return (
                    <>
                      {items.map((cm) => {
                        const pct = (cm / pageWidthCm) * 100;
                        return (
                          <div
                            key={`h-cm-${cm}`}
                            className="absolute top-0 bottom-0 flex flex-col items-center select-none pointer-events-none"
                            style={{
                              right: `${pct}%`,
                              transform: 'translateX(50%)',
                            }}
                          >
                            <span className="text-[7.5px] font-mono font-medium text-slate-700 leading-none mt-1">
                              {cm}
                            </span>
                            <div
                              className={`w-[1px] mt-auto bg-slate-600 ${
                                cm % 5 === 0 ? 'h-3 bg-slate-900 font-bold' : 'h-2 bg-slate-600'
                              }`}
                            />
                          </div>
                        );
                      })}

                      {/* Final edge mark if non-integer width */}
                      {hasDecimal && (
                        <div
                          className="absolute top-0 bottom-0 flex flex-col items-center select-none pointer-events-none"
                          style={{
                            right: '100%',
                            transform: 'translateX(50%)',
                          }}
                        >
                          <span className="text-[7.5px] font-mono font-bold text-slate-800 leading-none mt-1">
                            {pageWidthCm.toFixed(1)}
                          </span>
                          <div className="w-[1.5px] mt-auto h-3 bg-slate-900" />
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            );
          })()}
        </div>
      )}

      {/* Top Peripheral Separating Space Line between Horizontal Ruler and Editor Container Box (سطر المساحة المحيطة الفاصلة = 0.3 cm) */}
      <div 
        className="top-peripheral-separator-strip w-full shrink-0 select-none no-print border-b border-slate-300/80 shadow-2xs z-20 transition-colors"
        style={{
          height: '0.3cm',
          minHeight: '0.3cm',
          maxHeight: '0.3cm',
          backgroundColor: isDarkMode ? '#1e293b' : '#cbd5e1',
          marginRight: docState.showRuler ? '24px' : '0px',
          marginLeft: docState.showRuler ? '24px' : '0px',
        }}
        title="سطر المساحة المحيطة الفاصلة بين شريط المسطرة الأفقية في الأعلى وصفحة حاوية المحرر (0.3 سم)"
      />

      {/* Floating Table Tools Bar (عند تحديد جدول - قابل للتحريك بحرية) */}
      {activeTableNode && (
        <div 
          className="table-floating-toolbar absolute bg-white/95 backdrop-blur-md rounded-xl border border-slate-300 shadow-2xl px-3 py-1.5 z-40 flex items-center gap-1 text-xs no-print flex-wrap max-w-[95vw] justify-center"
          style={
            tableToolbarPos 
              ? { top: `${tableToolbarPos.y}px`, left: `${tableToolbarPos.x}px`, transform: 'none', touchAction: 'none' } 
              : { top: '32px', left: '50%', transform: 'translateX(-50%)', touchAction: 'none' }
          }
        >
          <div 
            className="flex items-center gap-1 font-bold text-blue-700 ml-1 cursor-move select-none px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 rounded transition"
            onMouseDown={handleTableToolbarDragStart}
            onTouchStart={handleTableToolbarDragStart}
            title="اسحب لتحريك شريط أدوات الجدول إلى أي مكان على الشاشة"
          >
            <Move className="w-3.5 h-3.5 text-blue-600" />
            <span>أدوات الجدول:</span>
          </div>
          
          {/* Cell width */}
          <button
            onClick={() => handleAdjustCellWidth(25)}
            className="flex items-center gap-0.5 px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-800 rounded font-bold transition"
            title="زيادة عرض الخلية والعمود"
          >
            <ArrowLeftRight className="w-3 h-3 text-blue-600" />
            <span>عرض +</span>
          </button>
          <button
            onClick={() => handleAdjustCellWidth(-25)}
            className="flex items-center gap-0.5 px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-800 rounded font-bold transition"
            title="إنقاص عرض الخلية والعمود"
          >
            <span>عرض -</span>
          </button>

          {/* Cell height */}
          <button
            onClick={() => handleAdjustCellHeight(10)}
            className="flex items-center gap-0.5 px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 rounded font-bold transition"
            title="زيادة ارتفاع الخلية والصف"
          >
            <ArrowUp className="w-3 h-3 text-indigo-600" />
            <span>ارتفاع +</span>
          </button>
          <button
            onClick={() => handleAdjustCellHeight(-10)}
            className="flex items-center gap-0.5 px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 rounded font-bold transition"
            title="إنقاص ارتفاع الخلية والصف"
          >
            <span>ارتفاع -</span>
          </button>

          <button
            onClick={handleDistributeCols}
            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded transition"
            title="توزيع الأعمدة بالتساوي"
          >
            تساوي الأعمدة
          </button>

          <div className="w-px h-4 bg-slate-300 mx-0.5" />
          
          <button
            onClick={() => handleAddRow('above')}
            className="flex items-center gap-0.5 px-2 py-1 bg-slate-100 hover:bg-blue-100 text-slate-700 rounded transition"
            title="إدراج صف لأعلى"
          >
            <Plus className="w-3 h-3 text-blue-600" />
            <span>صف ↑</span>
          </button>

          <button
            onClick={() => handleAddRow('below')}
            className="flex items-center gap-0.5 px-2 py-1 bg-slate-100 hover:bg-blue-100 text-slate-700 rounded transition"
            title="إدراج صف لأسفل"
          >
            <Plus className="w-3 h-3 text-blue-600" />
            <span>صف ↓</span>
          </button>

          <button
            onClick={() => handleAddColumn('right')}
            className="flex items-center gap-0.5 px-2 py-1 bg-slate-100 hover:bg-blue-100 text-slate-700 rounded transition"
            title="إدراج عمود لليمين"
          >
            <Columns className="w-3 h-3 text-emerald-600" />
            <span>عمود ⇦</span>
          </button>

          <button
            onClick={() => handleAddColumn('left')}
            className="flex items-center gap-0.5 px-2 py-1 bg-slate-100 hover:bg-blue-100 text-slate-700 rounded transition"
            title="إدراج عمود لليسار"
          >
            <Columns className="w-3 h-3 text-emerald-600" />
            <span>عمود ⇨</span>
          </button>

          <div className="w-px h-4 bg-slate-300 mx-0.5" />

          {/* Table Formatting Dropdown Tool */}
          <div className="relative">
            <button
              onClick={() => {
                setShowTableFormatMenu(!showTableFormatMenu);
                setShowTableColorMenu(false);
              }}
              className="flex items-center gap-1 px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded font-bold shadow-2xs transition cursor-pointer"
              title="تنسيق الجدول (لون الحدود، خلفية الصفوف الزوجية، محاذاة الخلايا)"
            >
              <TableIcon className="w-3.5 h-3.5 text-white" />
              <span>تنسيق الجدول</span>
              <ChevronDown className="w-2.5 h-2.5 opacity-80" />
            </button>

            {showTableFormatMenu && (
              <div 
                className="absolute top-9 right-0 bg-white p-3 rounded-xl shadow-2xl border border-slate-300 z-[100] w-72 space-y-3 ring-1 ring-black/5 animate-in fade-in slide-in-from-top-1 text-right text-xs"
                dir="rtl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b pb-1.5 font-bold text-slate-800">
                  <div className="flex items-center gap-1.5 text-blue-700">
                    <TableIcon className="w-4 h-4" />
                    <span>خيارات تنسيق الجدول</span>
                  </div>
                  <button 
                    onClick={() => setShowTableFormatMenu(false)}
                    className="text-slate-400 hover:text-slate-600 p-0.5 rounded"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* 1. Border Color */}
                <div className="space-y-1">
                  <div className="font-bold text-slate-700 text-[11px]">لون حدود الجدول:</div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {['#334155', '#1e3a8a', '#047857', '#b45309', '#dc2626', '#6b21a8', '#000000', '#94a3b8'].map((c) => (
                      <button
                        key={`bcolor-${c}`}
                        onClick={() => {
                          handleSetTableBorderColor(c);
                        }}
                        className="w-6 h-6 rounded-md border border-slate-300 hover:scale-110 transition shadow-xs"
                        style={{ backgroundColor: c }}
                        title={`لون حدود: ${c}`}
                      />
                    ))}
                    <input
                      type="color"
                      onChange={(e) => handleSetTableBorderColor(e.target.value)}
                      className="w-6 h-6 p-0 border border-slate-300 rounded cursor-pointer"
                      title="لون مخصص لربط الحدود"
                    />
                  </div>
                </div>

                {/* 2. Even Row Background / Zebra Striping */}
                <div className="space-y-1">
                  <div className="font-bold text-slate-700 text-[11px]">خلفية الصفوف الزوجية (تظليل تبادلي):</div>
                  <div className="grid grid-cols-4 gap-1 text-[10px]">
                    <button
                      onClick={() => handleSetEvenRowBgColor('transparent')}
                      className="p-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded font-medium text-center"
                    >
                      شفاف / بلا
                    </button>
                    <button
                      onClick={() => handleSetEvenRowBgColor('#f8fafc')}
                      className="p-1 bg-[#f8fafc] hover:bg-slate-200 border border-slate-300 rounded font-medium text-center text-slate-800"
                    >
                      رمادي هادئ
                    </button>
                    <button
                      onClick={() => handleSetEvenRowBgColor('#eff6ff')}
                      className="p-1 bg-[#eff6ff] hover:bg-blue-100 border border-blue-200 rounded font-medium text-center text-blue-900"
                    >
                      أزرق فاتح
                    </button>
                    <button
                      onClick={() => handleSetEvenRowBgColor('#f0fdf4')}
                      className="p-1 bg-[#f0fdf4] hover:bg-emerald-100 border border-emerald-200 rounded font-medium text-center text-emerald-900"
                    >
                      أخضر فاتح
                    </button>
                  </div>
                </div>

                {/* 3. Text Alignment inside cells */}
                <div className="space-y-1">
                  <div className="font-bold text-slate-700 text-[11px]">محاذاة النصوص داخل الخلايا:</div>
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                    <button
                      onClick={() => handleSetTableCellAlignment('right')}
                      className="flex-1 py-1 bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 rounded border border-slate-200 flex items-center justify-center gap-1 font-semibold transition"
                      title="محاذاة لليمين"
                    >
                      <AlignRight className="w-3.5 h-3.5" />
                      <span>يمين</span>
                    </button>
                    <button
                      onClick={() => handleSetTableCellAlignment('center')}
                      className="flex-1 py-1 bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 rounded border border-slate-200 flex items-center justify-center gap-1 font-semibold transition"
                      title="محاذاة للتوسيط"
                    >
                      <AlignCenter className="w-3.5 h-3.5" />
                      <span>توسيط</span>
                    </button>
                    <button
                      onClick={() => handleSetTableCellAlignment('left')}
                      className="flex-1 py-1 bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 rounded border border-slate-200 flex items-center justify-center gap-1 font-semibold transition"
                      title="محاذاة لليسار"
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                      <span>يسار</span>
                    </button>
                    <button
                      onClick={() => handleSetTableCellAlignment('justify')}
                      className="flex-1 py-1 bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 rounded border border-slate-200 flex items-center justify-center gap-1 font-semibold transition"
                      title="ضبط نصوص الخلايا"
                    >
                      <AlignJustify className="w-3.5 h-3.5" />
                      <span>ضبط</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Cell Color */}
          <div className="relative">
            <button
              onClick={() => {
                setShowTableColorMenu(!showTableColorMenu);
                setShowTableFormatMenu(false);
              }}
              className="flex items-center gap-0.5 px-2 py-1 bg-slate-100 hover:bg-amber-100 text-slate-700 rounded transition cursor-pointer"
              title="تلوين الخلية الحالية"
            >
              <Palette className="w-3 h-3 text-amber-600" />
              <span>لون الخلية</span>
            </button>

            {showTableColorMenu && (
              <div className="absolute top-8 right-0 bg-white p-2 rounded-lg shadow-xl border border-slate-200 z-50 flex gap-1 w-44 flex-wrap">
                {['#ffffff', '#f8fafc', '#f1f5f9', '#dcfce7', '#bae6fd', '#fef08a', '#fee2e2', '#f3e8ff'].map((c) => (
                  <button
                    key={c}
                    onClick={() => handleSetCellBg(c)}
                    className="w-5 h-5 rounded border border-slate-300 hover:scale-110 transition"
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            )}
          </div>

          <button
            onClick={handleDeleteRow}
            className="flex items-center gap-0.5 px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded transition"
            title="حذف الصف الحالي"
          >
            <Trash2 className="w-3 h-3" />
            <span>حذف صف</span>
          </button>

          <button
            onClick={handleDeleteColumn}
            className="flex items-center gap-0.5 px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded transition"
            title="حذف العمود الحالي"
          >
            <Trash2 className="w-3 h-3" />
            <span>حذف عمود</span>
          </button>

          <button
            onClick={handleDeleteTable}
            className="flex items-center gap-0.5 px-2 py-1 bg-red-600 hover:bg-red-700 text-white rounded font-bold transition mr-1"
            title="حذف الجدول كاملاً"
          >
            <X className="w-3 h-3" />
            <span>حذف الجدول</span>
          </button>
        </div>
      )}

      {/* Floating Image Tools Bar (عند تحديد صورة) */}
      {activeImageNode && (
        <div className="image-floating-toolbar absolute top-8 left-1/2 -translate-x-1/2 bg-white/95 backdrop-blur-md rounded-xl border border-slate-300 shadow-2xl px-3 py-1.5 z-40 flex items-center gap-1 text-xs no-print animate-in fade-in slide-in-from-top-2 flex-wrap justify-center max-w-[95%]">
          <span className="font-bold text-emerald-700 ml-1 flex items-center gap-1">
            <Move className="w-3.5 h-3.5" />
            <span>الصورة:</span>
          </span>

          <button
            type="button"
            onClick={() => setIsImageCropOpen(true)}
            className="flex items-center gap-1 px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold transition cursor-pointer shadow-2xs"
            title="قص وتحديد الصورة"
          >
            <Crop className="w-3.5 h-3.5" />
            <span>قص</span>
          </button>

          <button
            type="button"
            onClick={handleRotateImage}
            className="flex items-center gap-1 px-2 py-1 bg-slate-100 hover:bg-blue-50 text-slate-700 rounded font-bold transition cursor-pointer"
            title="تدوير الصورة 90°"
          >
            <RotateCw className="w-3.5 h-3.5 text-blue-600" />
            <span>تدوير</span>
          </button>

          <div className="w-px h-4 bg-slate-300 mx-0.5" />
          
          {['25%', '50%', '75%', '100%'].map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => handleResizeImage(pct)}
              className="px-1.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded transition cursor-pointer font-mono text-[10.5px]"
            >
              {pct}
            </button>
          ))}

          <div className="w-px h-4 bg-slate-300 mx-0.5" />

          {/* Move in Document */}
          <button
            type="button"
            onClick={() => handleMoveImage('up')}
            className="flex items-center gap-0.5 px-1.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded font-bold transition cursor-pointer"
            title="نقل الصورة لأعلى"
          >
            <ArrowUp className="w-3.5 h-3.5 text-emerald-600" />
          </button>
          <button
            type="button"
            onClick={() => handleMoveImage('down')}
            className="flex items-center gap-0.5 px-1.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded font-bold transition cursor-pointer"
            title="نقل الصورة لأسفل"
          >
            <ArrowDown className="w-3.5 h-3.5 text-emerald-600" />
          </button>

          <div className="w-px h-4 bg-slate-300 mx-0.5" />

          {/* Wrap & Free Positioning Modes */}
          <button
            type="button"
            onClick={() => handleWrapImage('in-front')}
            className={`flex items-center gap-1 px-2 py-1 rounded font-bold transition cursor-pointer ${
              activeImageBox?.isFree
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'bg-blue-50 hover:bg-blue-100 text-blue-700'
            }`}
            title="وضع سحب حر: تحريك الصورة بسلاسة في أي موضع بالصفحة"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>سحب حر</span>
          </button>
          <button
            type="button"
            onClick={() => handleWrapImage('float-right')}
            className="flex items-center gap-0.5 px-1.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
            title="التفاف النص مع الصورة لليمين"
          >
            <WrapText className="w-3.5 h-3.5 text-blue-600" />
            <span>التفاف</span>
          </button>
          <button
            type="button"
            onClick={() => handleWrapImage('inline')}
            className="px-1.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
            title="مضمن مع النص سطر بسطر"
          >
            مضمن
          </button>

          <div className="w-px h-4 bg-slate-300 mx-0.5" />

          <button
            type="button"
            onClick={() => handleAlignImage('right')}
            className="p-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
            title="محاذاة يمين"
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleAlignImage('center')}
            className="p-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
            title="توسيط"
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleAlignImage('left')}
            className="p-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
            title="محاذاة يسار"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-slate-300 mx-0.5" />

          {/* Page Target Selector */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
            <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">نقل لصفحة:</span>
            {unifiedPages.map((_, pIdx) => (
              <button
                key={`img-page-target-${pIdx}`}
                type="button"
                onClick={() => handleMoveImageToPage(pIdx)}
                className="w-5 h-5 flex items-center justify-center bg-white dark:bg-slate-700 hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 rounded text-[10px] font-mono shadow-2xs transition cursor-pointer"
                title={`نقل الصورة إلى الصفحة ${pIdx + 1}`}
              >
                {pIdx + 1}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleDeleteImage}
            className="flex items-center gap-0.5 px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded transition mr-1 font-bold cursor-pointer"
            title="حذف الصورة"
          >
            <Trash2 className="w-3 h-3" />
            <span>حذف</span>
          </button>
        </div>
      )}

      {activePdfSession && (activePdfSession.pendingPageNumbers.length > 0 || activePdfSession.lastError) && !isReadMode && (
        <div
          dir="rtl"
          className="no-print shrink-0 px-3 py-2 bg-amber-50 dark:bg-slate-800/95 border-b border-amber-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs z-30"
        >
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                تحسين استيراد PDF: تمت قراءة {activePdfSession.cleanPageCount + activePdfSession.completedPageNumbers.length} من {activePdfSession.totalPages} صفحة
                {activePdfSession.pendingPageNumbers.length > 0 && (
                  <span className="text-amber-700 dark:text-amber-300 font-semibold mr-1">
                    (متبقي {activePdfSession.pendingPageNumbers.length} صفحة)
                  </span>
                )}
              </div>
              {activePdfSession.lastError && (
                <div className="text-[11px] text-rose-600 dark:text-rose-400 truncate">
                  {activePdfSession.lastError}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {activePdfSession.pendingPageNumbers.length > 0 && (
              <>
                <button
                  type="button"
                  disabled={activePdfSession.isProcessing && !isAutoRecoveringPdf}
                  onClick={handleRecoverNextPdfBatch}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold transition cursor-pointer"
                >
                  {activePdfSession.isProcessing && !isAutoRecoveringPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>استخراج +{Math.min(6, activePdfSession.pendingPageNumbers.length)} صفحات</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleAutoRecoverAllPdf}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-bold transition cursor-pointer ${
                    isAutoRecoveringPdf
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  {isAutoRecoveringPdf ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>إيقاف الاستخراج</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>استخراج الكل تلقائياً</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={activePdfSession.isProcessing}
                  onClick={handleRenderRemainingPdfImages}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-100 border border-slate-300 dark:border-slate-600 font-bold disabled:opacity-50 transition cursor-pointer"
                  title="إدراج الدفعة التالية كصور صفحات واضحة"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>إدراج كصور (+{Math.min(10, activePdfSession.pendingPageNumbers.length)})</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                pdfAutoStopRef.current = true;
                setIsAutoRecoveringPdf(false);
                if (activePdfSessionId) pdfImportSessionManager.dismissSession(activePdfSessionId);
                onDismissPdfSession?.();
              }}
              className="p-1 rounded hover:bg-amber-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer"
              title="إخفاء الشريط"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div 
        ref={workspaceRef}
        id="editor-main-container"
        className={`document-editor-container editor-container flex-1 transition-colors relative pl-[1cm] ${
          docState.showRuler ? 'with-right-ruler' : ''
        } ${
          isDarkMode ? 'bg-[#0f172a]' : 'bg-[#5d6d7e]'
        }`}
        data-view-mode={isWebMode ? 'web' : 'document'}
        data-show-page-breaks={!isWebMode && showPageBreaks ? "true" : "false"}
        onScroll={() => {
          if (scrollRafRef.current === null) {
            scrollRafRef.current = requestAnimationFrame(() => {
              scrollRafRef.current = null;
              updateRulerAlignment(true);
              if (activeImageNode) updateActiveImageBox();
            });
          }
        }}
        onMouseMove={handleWorkspaceMouseMove}
        onMouseLeave={hideRulerCursorIndicators}
        onClick={handleEditorClick}
      >
        {/* حاوية المستند مع تطبيق نسبة العرض ديناميكياً (Zoom Wrapper) */}
        <div 
          id="pages-wrapper"
          className={`pages-wrapper document-editor editable-content-stream ${!showPageBreaks || isWebMode ? 'no-page-breaks continuous-flow-mode' : ''}`}
          data-view-mode={isWebMode ? 'web' : 'document'}
          data-show-page-breaks={!isWebMode && showPageBreaks ? "true" : "false"}
          style={{ 
            '--page-width-px': `${paperMetrics.widthPx}px`,
            '--page-height-px': `${paperMetrics.heightPx}px`,
            '--page-padding-top-px': '0px',
            '--page-padding-bottom-px': '0px',
            '--page-width': `${paperMetrics.widthCm}cm`,
            '--page-height': `${pageHeightCm}cm`,
            '--header-height': `${paperMetrics.headerHeightCm}cm`,
            '--footer-height': `${paperMetrics.footerHeightCm}cm`,
            '--content-height': `calc(${pageHeightCm}cm - ${paperMetrics.headerHeightCm + paperMetrics.footerHeightCm}cm)`,
            '--content-padding-top': `${paperMetrics.bodyPaddingTopCm}cm`,
            '--content-padding-bottom': `${paperMetrics.bodyPaddingBottomCm}cm`,
            '--content-margin-left': `${activeMargins.left}cm`,
            '--content-margin-right': `${activeMargins.right}cm`,
            '--line-spacing': paperMetrics.capacity.lineSpacing,
            '--font-size': `${paperMetrics.capacity.fontSizePt}pt`,
            '--font-family': paperMetrics.capacity.fontFamily,
            transform: `scale(${docState.zoom / 100})`,
            transformOrigin: 'top center',
            marginTop: '20px',
          } as React.CSSProperties}
        >

          {pages.map((page, pageIndex) => {
            const pageHtml = page.html;
            const pageIdx = pageIndex;
            const isFirst = pageIdx === 0;
            const isLast = pageIdx === pages.length - 1;
            const pageNum = pageNumberMap[pageIdx] || (pageIdx + 1);
            const pageFormattedNum = getFormattedPageNumber(pageIdx);

            // Mount up to 30 pages directly in DOM, and keep neighbors around activeFocusedPageIdx mounted for cross-page editing
            let isNearViewport =
              pages.length <= 30 ||
              !showPageBreaks ||
              isAllPagesSelected ||
              isFirst ||
              Math.abs(pageIdx - activeFocusedPageIdx) <= 2;
            if (!isNearViewport) {
              if (visiblePageIndices.has(pageIdx) || visiblePageIndices.has(pageIdx - 1) || visiblePageIndices.has(pageIdx + 1) || visiblePageIndices.has(pageIdx - 2) || visiblePageIndices.has(pageIdx + 2)) {
                isNearViewport = true;
              }
            }

            if (!isNearViewport) {
              pageRefs.current[pageIdx] = null;
            }

            return (
              <div 
                key={page.id || `page-${pageIndex}`} 
                ref={(el) => {
                  pageShellRefs.current[pageIdx] = el;
                }}
                data-shell-page-idx={pageIdx}
                className={`relative group/page ${!showPageBreaks ? 'no-page-breaks-group' : ''}`}
                style={{ marginBottom: '0px' }}
              >
                {/* Delete Page Quick Button on Page Corner (Available for subsequent pages) */}
                {!isReadMode && pageIdx > 0 && showPageBreaks && (
                  <div className="absolute top-2 left-[-100px] z-30 opacity-70 group-hover/page:opacity-100 transition-opacity no-print">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPageToDelete(pageIdx);
                      }}
                      className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950 text-slate-500 hover:text-rose-600 border border-slate-300 dark:border-slate-700 shadow-md text-[10px] font-bold transition-all active:scale-95 cursor-pointer"
                      title={`حذف الصفحة رقم ${pageNum}`}
                    >
                      <Trash2 className="w-3 h-3 text-rose-500" />
                      <span>حذف صفحة {pageNum}</span>
                    </button>
                  </div>
                )}

                {!isNearViewport ? (
                  <div
                    id={`word-document-page-${pageIdx}`}
                    data-virtualized-page={pageIdx}
                    onClick={(e) => focusAndActivatePage(pageIdx, e.clientX, e.clientY)}
                    className="page-container relative flex flex-col items-center justify-center cursor-text select-none"
                    style={{
                      ...getPageDimensions(),
                      width: `${paperMetrics.widthCm}cm`,
                      minWidth: `${paperMetrics.widthCm}cm`,
                      maxWidth: `${paperMetrics.widthCm}cm`,
                      height: `${pageHeightCm}cm`,
                      minHeight: `${pageHeightCm}cm`,
                      maxHeight: `${pageHeightCm}cm`,
                      backgroundColor: isDarkMode ? '#1e293b' : resolvePageBackground(docState).baseColor,
                      color: isDarkMode ? '#94a3b8' : '#64748b',
                      boxSizing: 'border-box',
                      flexShrink: 0,
                    }}
                  >
                    <div className="text-xs font-bold opacity-75">صفحة {pageNum} من {computedTotalPages}</div>
                    <div className="text-[10px] opacity-50 mt-1">انقر للتنشيط والتحرير الفوري</div>
                  </div>
                ) : (


                  <div
                    id={isFirst ? "word-document-page" : `word-document-page-${pageIdx}`}
                    onClick={(e) => {
                      if (isReadMode) return;
                      const target = e.target as HTMLElement | null;
                      if (!target) return;
                      if (
                        target.closest('[data-header-area="true"]') ||
                        target.closest('[data-footer-area="true"]') ||
                        target.closest('[data-word-target="body"]') ||
                        target.closest('button')
                      ) {
                        return;
                      }
                      focusAndActivatePage(pageIdx, e.clientX, e.clientY);
                    }}
                    className={`page-container word-page-editor editor-page relative flex flex-col justify-between ${
                      !isReadMode ? 'cursor-text' : ''
                    } ${
                      isDarkMode ? 'text-slate-100' : 'text-slate-900'
                    } ${isAllPagesSelected ? 'word-page-sheet-selected' : ''}`}
                    style={{
                      ...getPageDimensions(),
                      ...getPageBorderCSS(),
                      width: `var(--page-width, ${paperMetrics.widthCm}cm)`,
                      minWidth: `var(--page-width, ${paperMetrics.widthCm}cm)`,
                      maxWidth: `var(--page-width, ${paperMetrics.widthCm}cm)`,
                      height: isWebMode ? 'auto' : `var(--page-height, ${pageHeightCm}cm)`,
                      minHeight: isWebMode ? '100%' : `var(--page-height, ${pageHeightCm}cm)`,
                      maxHeight: isWebMode ? 'none' : `var(--page-height, ${pageHeightCm}cm)`,
                      padding: 0,
                      boxSizing: 'border-box',
                      backgroundColor: isDarkMode ? '#1e293b' : resolvePageBackground(docState).baseColor,
                      color: isDarkMode ? '#f8fafc' : (docState.textColor || '#0f172a'),
                      borderColor: docState.themeColor || '#2563eb',
                      fontFamily: 'var(--font-family, inherit)',
                      fontSize: 'var(--font-size, 14pt)',
                      lineHeight: 'var(--line-spacing, 1.6)',
                      textAlign: docState.textAlign,
                      direction: docState.direction,
                      overflow: isWebMode ? 'visible' : 'hidden',
                      flexShrink: 0,
                      marginBottom: '0px',
                      WebkitPrintColorAdjust: 'exact',
                      printColorAdjust: 'exact',
                      ...getBorderInlineStyles(),
                    }}
                  >
                  {/* Authentic Page Border & Decorative Frame */}
                  <PageBorderDecorator 
                    docState={docState} 
                    pageWidthCm={pageWidthCm} 
                    pageHeightCm={pageHeightCm} 
                    totalPages={computedTotalPages}
                    pageNumber={pageNum}
                  />

                  {/* Watermark */}
                  {docState.watermarkText && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden z-0">
                      <span className="text-slate-300/40 text-7xl font-bold -rotate-45 font-serif uppercase tracking-widest">
                        {docState.watermarkText}
                      </span>
                    </div>
                  )}

                  {/* Optional Dashed Print Margin Guides (حدود الطباعة) */}
                  {docState.showMarginGuides === true && !isWebMode && (
                    <div
                      data-print-margin-guide="true"
                      style={{
                        top: `${activeMargins.top}cm`,
                        bottom: `${activeMargins.bottom}cm`,
                        right: `${activeMargins.right}cm`,
                        left: `${activeMargins.left}cm`,
                      }}
                      className="absolute pointer-events-none border border-dashed border-indigo-400/60 z-20 no-print"
                    />
                  )}

                  {/* Header Area (يظهر تلقائياً عند تفعيل الرأس أو اختيار الترقيم في الأعلى) */}
                  {(docState.showHeader !== false || (docState.pageNumbering?.enabled !== false && docState.pageNumbering?.position?.startsWith('top'))) && (
                    <div 
                      data-header-area="true"
                      className={`border-b border-dashed transition-all select-text relative rounded-t-xs group mx-auto ${
                        activeTarget === 'header'
                          ? 'border-blue-500 ring-2 ring-blue-400/40 bg-blue-50/25'
                          : 'border-slate-300 hover:border-blue-400 focus-within:border-blue-500'
                      }`}
                      style={{
                        width: '100%',
                        paddingLeft: `${activeMargins.left}cm`,
                        paddingRight: `${activeMargins.right}cm`,
                        paddingTop: `${docState.showBorders ? '0.35cm' : '0.15cm'}`,
                        paddingBottom: '0.1cm',
                        height: `${headerHeight}cm`,
                        minHeight: `${headerHeight}cm`,
                        maxHeight: `${headerHeight}cm`,
                        boxSizing: 'border-box',
                      }}
                    >
                      <div className="w-full h-full flex items-center justify-between overflow-hidden px-1">
                        <div
                          ref={isFirst ? headerRef : undefined}
                          id={isFirst ? "word-header-editable" : undefined}
                          data-word-target="header"
                          contentEditable={isFirst && !isReadMode}
                          inputMode={suppressSystemKeyboard ? 'none' : 'text'}
                          suppressContentEditableWarning
                          onFocus={() => onTargetFocus?.('header')}
                          onClick={() => onTargetFocus?.('header')}
                          onTouchStart={handleTouchStartCapture}
                          onTouchEnd={handleTouchEndCapture}
                          onInput={() => {
                            if (headerRef.current && onUpdateDoc) {
                              onUpdateDoc({ headerText: headerRef.current.innerText });
                            }
                          }}
                          onKeyUp={handleSelectionOrClick}
                          onMouseUp={handleSelectionOrClick}
                          className="flex-1 focus:outline-none transition-colors overflow-hidden leading-normal"
                          style={{
                            fontFamily: docState.fontFamily,
                            color: docState.textColor || '#1e293b',
                            fontSize: `${Math.max(10, (docState.fontSize || 14) - 2)}pt`,
                            textAlign: docState.textAlign || 'right',
                            direction: docState.direction || 'rtl',
                          }}
                        >
                          {isFirst ? (docState.headerText || '') : (docState.headerText || '')}
                        </div>

                        {pageFormattedNum && docState.pageNumbering?.position?.startsWith('top') && (
                          <div 
                            className={`flex items-center gap-1 font-bold text-slate-600 text-[11px] shrink-0 bg-slate-100/95 px-2.5 py-0.5 rounded-full border border-slate-300 select-none shadow-2xs z-20 ${
                              (docState.pageNumbering?.position || 'top-center') === 'top-center'
                                ? 'absolute left-1/2 -translate-x-1/2'
                                : docState.pageNumbering?.position === 'top-left'
                                ? 'mr-auto ml-1'
                                : 'mr-3'
                            }`}
                            title={`ترقيم الصفحات في الرأس: ${pageFormattedNum}`}
                          >
                            <span className="text-blue-700 font-bold font-sans">{pageFormattedNum}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Document Body Content (Editable across all pages) */}
                  <div
                    ref={(el) => {
                      if (isFirst) {
                        (editorRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
                      }
                      pageRefs.current[pageIdx] = el;
                      if (el) {
                        const sel = window.getSelection();
                        const hasSelectionInEl = sel && sel.anchorNode && (el === sel.anchorNode || el.contains(sel.anchorNode));
                        const isCurrentActive = document.activeElement === el || el.contains(document.activeElement) || Boolean(hasSelectionInEl);
                        const needsInitialHydration = el.dataset.hydratedPage !== String(pageIdx);
                        if ((!isCurrentActive && needsInitialHydration) || !el.innerHTML || el.innerHTML.trim() === '') {
                          el.innerHTML = pageHtml || '<p><br></p>';
                          el.dataset.hydratedPage = String(pageIdx);
                        }
                      }
                    }}
                    id={isFirst ? "word-body-editable" : `word-body-editable-${pageIdx}`}
                    data-word-target="body"
                    data-page-index={pageIdx}
                    data-all-selected={isAllPagesSelected ? "true" : undefined}
                    contentEditable={!isReadMode}
                    inputMode={suppressSystemKeyboard ? 'none' : 'text'}
                    suppressContentEditableWarning
                    onScroll={(e) => {
                      if (e.currentTarget.scrollTop !== 0) {
                        e.currentTarget.scrollTop = 0;
                      }
                      if (e.currentTarget.scrollLeft !== 0) {
                        e.currentTarget.scrollLeft = 0;
                      }
                    }}
                    onFocus={() => {
                      setActiveFocusedPageIdx(pageIdx);
                      resetInternalScroll();
                      onTargetFocus?.('body');
                    }}
                    onClick={(e) => {
                      if (isReadMode) return;
                      setActiveFocusedPageIdx(pageIdx);
                      resetInternalScroll();
                      onTargetFocus?.('body');
                      const container = e.currentTarget;
                      const clickTarget = e.target as HTMLElement | null;
                      const sel = window.getSelection();
                      const hasExpandedSel = Boolean(sel && !sel.isCollapsed && sel.toString().length > 0);
                      const clickedBlankHost =
                        clickTarget === container ||
                        isFlowWrapperClass(clickTarget);
                      const caretOnHostOnly = Boolean(
                        sel &&
                        sel.isCollapsed &&
                        (sel.anchorNode === container ||
                          (sel.anchorNode instanceof HTMLElement && isFlowWrapperClass(sel.anchorNode)))
                      );
                      if (!hasExpandedSel && (clickedBlankHost || caretOnHostOnly || !sel || sel.rangeCount === 0)) {
                        placeCaretInEditableBody(container, e.clientX, e.clientY);
                      }
                    }}
                    onTouchStart={handleTouchStartCapture}
                    onTouchMove={handleTouchMoveCapture}
                    onTouchEnd={handleTouchEndCapture}
                    onContextMenu={handleContextMenuOnBody}
                    onCompositionStart={() => {
                      isComposingRef.current = true;
                    }}
                    onCompositionEnd={() => {
                      isComposingRef.current = false;
                      handleInput(pageIdx, true);
                      alignCaretToViewportCenter(false);
                    }}
                    onBeforeInput={(e) => {
                      const nativeEvt = e.nativeEvent as InputEvent;
                      const inputType = nativeEvt?.inputType || '';
                      lastInputTypeRef.current = inputType;
                      if (inputType.startsWith('delete')) {
                        pendingIsDeleteOpRef.current = true;
                      }
                      if (
                        inputType === 'insertParagraph' ||
                        inputType === 'insertLineBreak' ||
                        inputType === 'insertFromPaste' ||
                        inputType.startsWith('delete')
                      ) {
                        isComposingRef.current = false;
                      }
                      if (inputType === 'insertFromPaste') {
                        if (lastPasteGuardRef.current.handling || Date.now() - lastPasteGuardRef.current.at < 350) {
                          e.preventDefault();
                          e.stopPropagation();
                          return;
                        }
                        const dt = (nativeEvt as any)?.dataTransfer as DataTransfer | null | undefined;
                        if (dt) {
                          e.preventDefault();
                          e.stopPropagation();
                          runDeduplicatedPaste(dt.getData('text/html') || '', dt.getData('text/plain') || nativeEvt.data || '', pageIdx);
                          return;
                        }
                        if (nativeEvt?.data) {
                          e.preventDefault();
                          e.stopPropagation();
                          runDeduplicatedPaste('', nativeEvt.data, pageIdx);
                          return;
                        }
                      }
                      if (isAllPagesSelected) {
                        if (inputType.startsWith('delete') || inputType === 'insertParagraph' || inputType === 'insertLineBreak') {
                          e.preventDefault();
                          handleDeleteSelection();
                        } else if (inputType === 'insertText' && nativeEvt?.data) {
                          e.preventDefault();
                          handleReplaceSelection(nativeEvt.data);
                        }
                        return;
                      }
                      // Deterministic Enter & Backspace support for Android IME virtual keyboards
                      if (inputType === 'insertParagraph') {
                        if (performSmartEnterSplit(pageIdx, false)) {
                          e.preventDefault();
                        }
                        return;
                      }
                      if (inputType === 'insertLineBreak') {
                        if (performSmartEnterSplit(pageIdx, true)) {
                          e.preventDefault();
                        }
                        return;
                      }
                      if (inputType === 'deleteContentBackward') {
                        if (pageIdx > 0 && isCaretAtAbsolutePageStart(e.currentTarget)) {
                          if (handleCrossPageBoundaryEdit('backspace', pageIdx)) {
                            e.preventDefault();
                          }
                        } else if (performIntraPageBackspace(pageIdx)) {
                          e.preventDefault();
                        }
                        return;
                      }
                      if (inputType === 'deleteContentForward' && pageIdx < unifiedPages.length - 1 && isCaretAtAbsolutePageEnd(e.currentTarget)) {
                        if (handleCrossPageBoundaryEdit('delete', pageIdx)) {
                          e.preventDefault();
                        }
                      }
                    }}
                    onInput={(e) => {
                      const bodyEl = e.currentTarget;
                      if (
                        bodyEl.children.length === 0 &&
                        !(bodyEl.textContent || '').trim() &&
                        !bodyEl.querySelector('img, table, hr')
                      ) {
                        bodyEl.innerHTML = '<p><br></p>';
                        const p = bodyEl.firstElementChild as HTMLElement | null;
                        if (p) {
                          try {
                            const sel = window.getSelection();
                            const r = document.createRange();
                            r.setStart(p, 0);
                            r.collapse(true);
                            sel?.removeAllRanges();
                            sel?.addRange(r);
                          } catch {}
                        }
                      }
                      const nativeEvt = e.nativeEvent as InputEvent;
                      const inputType = nativeEvt?.inputType || lastInputTypeRef.current || '';
                      lastInputTypeRef.current = inputType;
                      const isStructuralInput =
                        inputType === 'insertParagraph' ||
                        inputType === 'insertLineBreak' ||
                        inputType === 'deleteWordBackward' ||
                        inputType === 'deleteWordForward' ||
                        inputType === 'deleteSoftLineBackward' ||
                        inputType === 'deleteHardLineBackward' ||
                        inputType === 'deleteByCut' ||
                        inputType === 'insertFromPaste' ||
                        inputType === 'historyUndo' ||
                        inputType === 'historyRedo';
                      const isDiscreteDeleteInput =
                        inputType === 'deleteContentBackward' ||
                        inputType === 'deleteContentForward';
                      if (isDiscreteDeleteInput && !isComposingRef.current) {
                        if (typingSyncTimerRef.current) {
                          clearTimeout(typingSyncTimerRef.current);
                          typingSyncTimerRef.current = null;
                        }
                        pendingTypingPageIdxRef.current = undefined;
                        pendingIsDeleteOpRef.current = true;
                        syncLinkedDocumentFlow(pageIdx, false);
                      } else {
                        handleInput(pageIdx, isStructuralInput);
                      }
                      alignCaretToViewportCenter(false);
                    }}
                    onKeyDown={(e) => handleKeyDown(e, pageIdx)}
                    onBlur={() => flushPendingTypingSync(pageIdx)}
                    onKeyUp={(e) => {
                      if (lastTableStateRef.current.inTable || ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Backspace', 'Delete', 'Tab'].includes(e.key)) {
                        handleSelectionOrClick();
                      }
                      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Enter'].includes(e.key)) {
                        alignCaretToViewportCenter(false);
                      }
                    }}
                    onMouseUp={handleSelectionOrClick}
                    onPointerDown={(e) => {
                      const imgEl = (e.target as HTMLElement)?.closest('img') as HTMLImageElement | null;
                      if (imgEl && !isReadMode) {
                        startImageDragOrResize(e, 'move-flow', imgEl);
                      }
                    }}
                    onPaste={(e) => handlePasteEvent(e, pageIdx)}
                    data-doc-editor="true"
                    placeholder="ابدأ الكتابة هنا..."
                    spellCheck={false}
                    className={`flex-1 focus:outline-none max-w-none z-10 word-page-editor editable-content-stream ${
                      isAllPagesSelected ? 'word-page-selected-all' : ''
                    } ${
                      activeTarget === 'body' ? 'ring-1 ring-transparent' : ''
                    }`}
                    style={{
                      fontFamily: 'var(--font-family, inherit)',
                      color: docState.textColor,
                      fontSize: 'var(--font-size, 14pt)',
                      lineHeight: 'var(--line-spacing, 1.6)',
                      textAlign: docState.textAlign || 'right',
                      letterSpacing: 0,
                      fontVariantLigatures: 'normal common-ligatures contextual',
                      fontFeatureSettings: '"kern" 1, "liga" 1, "calt" 1',
                      paddingLeft: `var(--content-margin-left, ${activeMargins.left}cm)`,
                      paddingRight: `var(--content-margin-right, ${activeMargins.right}cm)`,
                      paddingTop: `var(--content-padding-top, ${paperMetrics.bodyPaddingTopCm}cm)`,
                      paddingBottom: `var(--content-padding-bottom, ${paperMetrics.bodyPaddingBottomCm}cm)`,
                      height: isWebMode ? 'auto' : `var(--content-height, calc(${pageHeightCm}cm - ${paperMetrics.headerHeightCm + paperMetrics.footerHeightCm}cm))`,
                      minHeight: isWebMode ? '100%' : `var(--content-height, calc(${pageHeightCm}cm - ${paperMetrics.headerHeightCm + paperMetrics.footerHeightCm}cm))`,
                      maxHeight: isWebMode ? 'none' : `var(--content-height, calc(${pageHeightCm}cm - ${paperMetrics.headerHeightCm + paperMetrics.footerHeightCm}cm))`,
                      overflow: isWebMode ? 'visible' : 'hidden',
                      position: 'relative',
                      zIndex: 10,
                      boxSizing: 'border-box',
                      flexShrink: 0,
                    }}
                  />

                  {/* Footer Area (Real-Time Footer per page) */}
                  {(docState.showFooter !== false || (docState.pageNumbering?.enabled === true && !docState.pageNumbering?.position?.startsWith('top'))) && (
                    <div 
                      data-footer-area="true"
                      className={`border-t border-dashed transition-all select-text relative text-xs rounded-b-xs group mx-auto ${
                        activeTarget === 'footer'
                          ? 'border-blue-500 ring-2 ring-blue-400/40 bg-blue-50/25'
                          : 'border-slate-300 hover:border-blue-400 focus-within:border-blue-500'
                      }`}
                      style={{
                        width: '100%',
                        paddingLeft: `${activeMargins.left}cm`,
                        paddingRight: `${activeMargins.right}cm`,
                        height: `${footerHeight}cm`,
                        minHeight: `${footerHeight}cm`,
                        maxHeight: `${footerHeight}cm`,
                        boxSizing: 'border-box',
                      }}
                    >
                      <div className="w-full h-full relative flex items-center justify-between overflow-hidden px-3">
                        <div
                          ref={isFirst ? footerRef : undefined}
                          id={isFirst ? "word-footer-editable" : undefined}
                          data-word-target="footer"
                          contentEditable={isFirst && !isReadMode}
                          inputMode={suppressSystemKeyboard ? 'none' : 'text'}
                          suppressContentEditableWarning
                          onFocus={() => onTargetFocus?.('footer')}
                          onClick={() => onTargetFocus?.('footer')}
                          onTouchStart={handleTouchStartCapture}
                          onTouchEnd={handleTouchEndCapture}
                          onInput={() => {
                            if (footerRef.current && onUpdateDoc) {
                              onUpdateDoc({ footerText: footerRef.current.innerText });
                            }
                          }}
                          onKeyUp={handleSelectionOrClick}
                          onMouseUp={handleSelectionOrClick}
                          className="flex-1 focus:outline-none leading-normal transition-colors z-10"
                          style={{
                            fontFamily: docState.fontFamily,
                            color: docState.textColor || '#475569',
                            fontSize: `${Math.max(10, (docState.fontSize || 14) - 3)}pt`,
                            textAlign: docState.textAlign || 'right',
                            direction: docState.direction || 'rtl',
                          }}
                        >
                          {docState.footerText || ''}
                        </div>

                        {pageFormattedNum && (!docState.pageNumbering?.position || !docState.pageNumbering.position.startsWith('top')) && (
                          <div 
                            className={`flex items-center gap-1 font-bold text-slate-700 text-[11px] shrink-0 bg-slate-100/95 px-2.5 py-0.5 rounded-full border border-slate-300/90 select-none shadow-2xs z-20 ${
                              (docState.pageNumbering?.position || 'bottom-center') === 'bottom-center'
                                ? 'absolute left-1/2 -translate-x-1/2'
                                : docState.pageNumbering?.position === 'bottom-left'
                                ? 'mr-auto ml-1'
                                : 'mr-3'
                            }`}
                            title={`ترقيم الصفحات الرسمي في الحاشية السفلية: ${pageFormattedNum}`}
                          >
                            <span className="text-blue-700 font-bold font-sans">{pageFormattedNum}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Dynamic Official Page Numbering Footer (Only if custom footer area is hidden) */}
                  {showPageBreaks && docState.showFooter === false && (docState.pageNumbering?.enabled !== false) && (
                    <WordPageFooter pageNumber={pageNum} totalPages={computedTotalPages || pages.length} />
                  )}
                  </div>
                )}
                {/* (Shared dynamic style moved once outside pages loop for RAM efficiency) */}

                {/* Clean Translucent Page Break Strip with Optional Visual Indicators */}
                {!isLast && (
                  <div
                    className={`page-break-divider page-break-indicator group/divider ${showPageBreaks ? '' : 'compact-continuous-divider'} ${
                      manualBreakAfter[pageIdx] ? 'manual-locked-divider' : ''
                    }`}
                    style={{
                      width: `${paperMetrics.widthCm}cm`,
                      maxWidth: `${paperMetrics.widthCm}cm`,
                      height: showPageBreaks ? (docState.showPageBreakMarks !== false ? '0.4cm' : '0.2cm') : '0px',
                      minHeight: showPageBreaks ? (docState.showPageBreakMarks !== false ? '0.4cm' : '0.2cm') : '0px',
                      maxHeight: showPageBreaks ? (docState.showPageBreakMarks !== false ? '0.4cm' : '0.2cm') : '0px',
                    }}
                    onClick={() => {
                      if (isReadMode) return;
                      if (manualBreakAfter[pageIdx]) {
                        handleUnlockPageBreak(pageIdx, pageIdx);
                        return;
                      }
                      if (showPageBreaks) {
                        focusPageAtStart(pageIdx + 1);
                      }
                    }}
                    onDoubleClick={() => {
                      if (manualBreakAfter[pageIdx]) {
                        handleUnlockPageBreak(pageIdx, pageIdx);
                        return;
                      }
                      if (onUpdateDoc) {
                        const nextShow = !showPageBreaks;
                        if (!nextShow) {
                          const mergedHtml = mergeLinkedFlowHtml(docState?.contentHtml || '');
                          onUpdateDoc({
                            showPageBreaks: false,
                            viewLayoutMode: 'continuous',
                            contentHtml: mergedHtml,
                          });
                        } else {
                          onUpdateDoc({
                            showPageBreaks: true,
                            viewLayoutMode: 'paginated',
                          });
                        }
                      }
                    }}
                    title={
                      manualBreakAfter[pageIdx]
                        ? 'فاصل يدوي مقيد - انقر لفتحه والسماح بالتدفق العكسي والمتصل بين الصفحتين'
                        : showPageBreaks
                        ? 'فاصل صفحات متصل وخفيف - انقر لنقل التركيز أو التبديل'
                        : 'فاصل صفحات مخفي - انقر نقراً مزدوجاً لإظهار فواصل الصفحات'
                    }
                  >
                    {showPageBreaks && docState.showPageBreakMarks !== false && !manualBreakAfter[pageIdx] && (
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 z-10 px-2 py-0.5 rounded-full bg-slate-200/90 text-slate-700 text-[9px] font-bold border border-slate-300 select-none shadow-2xs no-print pointer-events-none">
                        📄 فاصل صفحات ({pageNum} ← {pageNum + 1})
                      </span>
                    )}

                    {showPageBreaks && manualBreakAfter[pageIdx] && !isReadMode && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleUnlockPageBreak(pageIdx, pageIdx);
                        }}
                        className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 z-20 px-2.5 py-0.5 rounded-full bg-blue-50/95 hover:bg-blue-600 text-blue-700 hover:text-white border border-blue-300 shadow-xs text-[9.5px] font-bold transition-all whitespace-nowrap cursor-pointer no-print"
                        title="إلغاء عزل هذه الصفحة والسماح بالتدفق العكسي للنصوص بين الصفحات بحرية"
                      >
                        🔗 فتح الفاصل للتدفق العكسي
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Single Shared Dynamic Styles for Line Spacing, Paragraph Spacing, Word Spacing, Indent & Page Breaks */}
          <style>{`
            @media print {
              @page {
                size: ${pageWidthCm}cm ${pageHeightCm}cm ${isLandscape ? 'landscape' : 'portrait'};
                margin: 0;
              }
              body {
                margin: 0 !important;
                padding: 0 !important;
                background: white !important;
              }
              .no-print, button:not(.page-container *), [contenteditable="false"]:not(.page-container *) {
                display: none !important;
              }
              .page-container.word-page-editor {
                width: ${pageWidthCm}cm !important;
                min-width: ${pageWidthCm}cm !important;
                max-width: ${pageWidthCm}cm !important;
                height: ${pageHeightCm}cm !important;
                min-height: ${pageHeightCm}cm !important;
                max-height: ${pageHeightCm}cm !important;
                box-shadow: none !important;
                border: none !important;
                margin: 0 auto !important;
                padding: 0 !important;
                page-break-after: always !important;
                break-after: page !important;
                overflow: hidden !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .page-container.word-page-editor:last-of-type {
                page-break-after: avoid !important;
                break-after: avoid !important;
              }
            }
            :root {
              --page-width: ${pageWidthCm}cm;
              --page-height: ${pageHeightCm}cm;
              --header-height: ${paperMetrics.headerHeightCm}cm;
              --footer-height: ${paperMetrics.footerHeightCm}cm;
              --content-height: calc(${pageHeightCm}cm - ${paperMetrics.headerHeightCm + paperMetrics.footerHeightCm}cm);
              --content-padding-top: ${paperMetrics.bodyPaddingTopCm}cm;
              --content-padding-bottom: ${paperMetrics.bodyPaddingBottomCm}cm;
              --content-margin-left: ${activeMargins.left}cm;
              --content-margin-right: ${activeMargins.right}cm;
              --line-spacing: ${paperMetrics.capacity.lineSpacing};
              --font-size: ${paperMetrics.capacity.fontSizePt}pt;
              --font-family: ${paperMetrics.capacity.fontFamily};
            }
            .page-container.word-page-editor {
              width: var(--page-width, ${pageWidthCm}cm) !important;
              min-width: var(--page-width, ${pageWidthCm}cm) !important;
              max-width: var(--page-width, ${pageWidthCm}cm) !important;
              height: var(--page-height, ${pageHeightCm}cm) !important;
              min-height: var(--page-height, ${pageHeightCm}cm) !important;
              max-height: var(--page-height, ${pageHeightCm}cm) !important;
              overflow: hidden !important;
              box-sizing: border-box !important;
            }
            .editor-container[data-view-mode="web"] {
              padding: 2rem;
            }
            .editor-page {
              width: var(--page-width-px, var(--page-width, ${pageWidthCm}cm));
              min-height: var(--page-height-px, var(--page-height, ${pageHeightCm}cm));
              height: var(--page-height-px, var(--page-height, ${pageHeightCm}cm));
              padding-top: var(--page-padding-top-px, 0);
              padding-bottom: var(--page-padding-bottom-px, 0);
              box-sizing: border-box;
              position: relative;
              transition: transform 0.2s ease;
              will-change: transform;
            }

            /* في وضع الويب: حاوية المحتوى height: auto; min-height: 100%; overflow: visible; */
            .editor-container[data-view-mode="web"] .editor-page,
            .editor-container[data-view-mode="web"] .page-container,
            .editor-container[data-view-mode="web"] .word-page-editor {
              height: auto !important;
              min-height: 100% !important;
              max-height: none !important;
              overflow: visible !important;
              box-shadow: none !important;
              border-radius: 0 !important;
            }

            .editor-container[data-view-mode="web"] [data-doc-editor="true"] {
              height: auto !important;
              min-height: 100% !important;
              max-height: none !important;
              overflow: visible !important;
            }

            /* إظهار أو إخفاء فواصل الصفحات بصرياً فقط */
            .editor-container[data-show-page-breaks="false"] .page-break-indicator,
            .editor-container[data-view-mode="web"] .page-break-indicator,
            .editor-container[data-view-mode="web"] .page-break-divider {
              display: none !important;
            }
            ${buildUnifiedWordContentCss('[data-doc-editor="true"]', paperMetrics)}
            [data-doc-editor="true"] {
              height: var(--content-height, calc(${pageHeightCm}cm - ${paperMetrics.headerHeightCm + paperMetrics.footerHeightCm}cm)) !important;
              min-height: var(--content-height, calc(${pageHeightCm}cm - ${paperMetrics.headerHeightCm + paperMetrics.footerHeightCm}cm)) !important;
              max-height: var(--content-height, calc(${pageHeightCm}cm - ${paperMetrics.headerHeightCm + paperMetrics.footerHeightCm}cm)) !important;
              overflow: hidden !important;
              line-height: var(--line-spacing, ${paperMetrics.capacity.lineSpacing}) !important;
              font-size: var(--font-size, ${paperMetrics.capacity.fontSizePt}pt) !important;
              color: ${docState.textColor || '#000000'};
              -webkit-font-smoothing: antialiased;
              -webkit-text-size-adjust: 100% !important;
              text-size-adjust: 100% !important;
              caret-color: ${isDarkMode ? '#60a5fa' : '#2563eb'} !important;
              outline: none !important;
              word-wrap: break-word !important;
              overflow-wrap: break-word !important;
              word-break: break-word !important;
              box-sizing: border-box !important;
            }
            [data-doc-editor="true"] td, [data-doc-editor="true"] th {
              max-width: 100% !important;
            }
            [data-doc-editor="true"] p {
              position: relative;
            }
            [data-doc-editor="true"] p:empty::before {
              content: '\\FEFF' !important;
            }
            [data-doc-editor="true"]:empty:before {
              content: "ابدأ الكتابة هنا... أو الصق محتوى المستند";
              color: #94a3b8;
              pointer-events: none;
              display: block;
              font-style: italic;
            }
            /* وضع الويب والتدفق المستمر: إلغاء تقييد الارتفاع وجعله تلقائياً وسلساً */
            .editor-container[data-view-mode="web"] .editor-page,
            .editor-container[data-view-mode="web"] .page-container,
            .editor-container[data-view-mode="web"] .word-page-editor,
            .editor-container[data-view-mode="web"] [data-doc-editor="true"],
            .pages-wrapper.no-page-breaks .editor-page,
            .pages-wrapper.no-page-breaks .page-container,
            .pages-wrapper.no-page-breaks .word-page-editor,
            .pages-wrapper.no-page-breaks [data-doc-editor="true"],
            .pages-wrapper.continuous-flow-mode .editor-page,
            .pages-wrapper.continuous-flow-mode .page-container,
            .pages-wrapper.continuous-flow-mode .word-page-editor,
            .pages-wrapper.continuous-flow-mode [data-doc-editor="true"] {
              height: auto !important;
              min-height: 100% !important;
              max-height: none !important;
              overflow: visible !important;
              box-shadow: none !important;
              border-radius: 0 !important;
            }
            .page-container {
              box-shadow: 0 16px 40px -8px rgba(15, 23, 42, 0.16), 0 0 1px 1px rgba(15, 23, 42, 0.08);
              transition: box-shadow 0.25s ease, border-color 0.25s ease;
              border-radius: 6px;
              border: 1px solid rgba(203, 213, 225, 0.9);
              box-sizing: border-box !important;
              background-color: #ffffff;
            }
            .editor-page {
              transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
              will-change: transform;
            }
            .editor-container:not([data-view-mode="web"]) .editor-page:hover {
              transform: scale(1.006);
              border-color: rgba(59, 130, 246, 0.55);
              box-shadow: 0 22px 50px -8px rgba(37, 99, 235, 0.2), 0 0 0 1px rgba(59, 130, 246, 0.35);
            }
            .page-container:hover {
              box-shadow: 0 20px 48px -6px rgba(15, 23, 42, 0.2), 0 0 1px 1px rgba(15, 23, 42, 0.12);
              border-color: rgba(148, 163, 184, 0.9);
            }
            .page-container:focus-within {
              box-shadow: 0 22px 52px -6px rgba(37, 99, 235, 0.18), 0 0 0 2px rgba(37, 99, 235, 0.35);
              border-color: rgba(37, 99, 235, 0.8);
            }
            .page-break {
              height: 0.2cm !important;
            }
            .word-page-break {
              display: block !important;
              page-break-after: always !important;
              break-after: page !important;
              clear: both !important;
              position: relative !important;
              z-index: 0 !important;
              height: 0.2cm !important;
              min-height: 0.2cm !important;
              max-height: 0.2cm !important;
              line-height: 0.2cm !important;
              margin: 0 !important;
              padding: 0 !important;
              background: rgba(59, 130, 246, 0.08) !important;
              border-top: 1px dashed rgba(59, 130, 246, 0.28) !important;
              border-bottom: none !important;
              border-radius: 0 !important;
              user-select: none !important;
              pointer-events: none !important;
              overflow: hidden !important;
              outline: none !important;
              -webkit-user-modify: read-only !important;
            }
            .word-page-break::before {
              content: '' !important;
              position: absolute !important;
              top: 50% !important;
              left: 0 !important;
              right: 0 !important;
              height: 1px !important;
              border-bottom: 1px dashed rgba(59, 130, 246, 0.3) !important;
              opacity: 0.55 !important;
              transform: translateY(-50%) !important;
            }
            .word-page-break::after {
              content: none !important;
              display: none !important;
            }
            .word-section-break {
              page-break-before: always;
              break-before: page;
              clear: both;
              margin: 0 !important;
              height: 0.2cm !important;
            }
            .document-section-content {
              position: relative;
              margin-top: 12px;
            }
            @media print {
              .word-page-break {
                page-break-after: always !important;
                break-after: page !important;
                display: block !important;
                visibility: hidden !important;
                height: 0 !important;
                margin: 0 !important;
                padding: 0 !important;
                border: none !important;
              }
              .word-page-break::before {
                display: none !important;
              }
              .no-print {
                display: none !important;
              }
            }
          `}</style>

          {/* Add New Page Quick Action Button at Document Bottom */}
          {!isReadMode && (
            <div className="no-print flex flex-col items-center justify-center py-6 gap-2 w-full">
              <button
                type="button"
                onClick={() => onAddNewPage ? onAddNewPage('end') : onInsertPageBreak?.()}
                className="group flex items-center gap-2.5 px-6 py-2.5 bg-white hover:bg-blue-50 text-blue-700 hover:text-blue-800 border-2 border-dashed border-blue-300 hover:border-blue-500 rounded-xl font-bold text-xs shadow-xs hover:shadow-md transition-all active:scale-98 cursor-pointer"
                title="إضافة صفحة جديدة فارغة إلى نهاية المستند مع فاصل صفحات تلقائي"
              >
                <span className="w-5 h-5 rounded-full bg-blue-100 group-hover:bg-blue-600 text-blue-600 group-hover:text-white flex items-center justify-center font-bold text-xs transition-colors">
                  +
                </span>
                <span>إضافة صفحة جديدة ضمن المستند (مع فاصل صفحات تلقائي)</span>
                <span className="text-[10px] bg-blue-100/80 text-blue-800 px-2.5 py-0.5 rounded-full font-sans">
                  صفحة {unifiedPages.length + 1}
                </span>
              </button>
              <div className="text-[11px] text-slate-400 flex items-center gap-2 select-none">
                <span>💡 تلميح: يمكنك أيضاً الضغط على</span>
                <kbd className="px-1.5 py-0.5 bg-slate-200 text-slate-700 rounded font-mono text-[10px] font-bold">Ctrl + Enter</kbd>
                <span>لإدراج فاصل صفحات فوري</span>
              </div>
            </div>
          )}
        </div>

        {/* Live Paragraph Drop Indicator when Dragging Inline/Float Image */}
        {dropIndicatorRect && (
          <div
            className="no-print pointer-events-none absolute z-50 h-1 bg-blue-500 rounded-full shadow-md transition-all"
            style={{
              top: `${dropIndicatorRect.top}px`,
              left: `${dropIndicatorRect.left}px`,
              width: `${dropIndicatorRect.width}px`,
            }}
          >
            <span className="absolute -top-2.5 right-2 bg-blue-600 text-white text-[9px] font-bold px-1.5 py-0.2 rounded-full">
              إفلات الصورة هنا
            </span>
          </div>
        )}

        {/* Interactive Image Selection Box with Corner Resize & Quick Floating Action Toolbar */}
        {activeImageNode && activeImageBox && !isReadMode && (
          <div
            className="image-selection-overlay no-print pointer-events-none absolute z-30 border-2 border-emerald-500 rounded-xs shadow-sm"
            style={{
              top: `${activeImageBox.top}px`,
              left: `${activeImageBox.left}px`,
              width: `${activeImageBox.width}px`,
              height: `${activeImageBox.height}px`,
            }}
          >
            {/* Quick Floating Action Toolbar directly above image */}
            <div className="pointer-events-auto absolute -top-12 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-xs rounded-xl shadow-xl border border-slate-700 px-2.5 py-1.5 flex items-center gap-1.5 whitespace-nowrap z-40" dir="rtl">
              <button
                type="button"
                onPointerDown={(e) => startImageDragOrResize(e, 'move-free', activeImageNode)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg flex items-center gap-1 cursor-grab active:cursor-grabbing transition"
                title="اسحب لتحريك الصورة"
              >
                <Move className="w-3 h-3" />
                <span>نقل</span>
              </button>
              <div className="w-px h-3.5 bg-slate-700 mx-0.5" />
              <button
                type="button"
                onClick={() => handleAlignImage('right')}
                className="px-1.5 py-0.5 hover:bg-slate-800 rounded text-slate-300 hover:text-white font-bold text-[11px] cursor-pointer"
                title="محاذاة لليمين"
              >
                يمين
              </button>
              <button
                type="button"
                onClick={() => handleAlignImage('center')}
                className="px-1.5 py-0.5 hover:bg-slate-800 rounded text-slate-300 hover:text-white font-bold text-[11px] cursor-pointer"
                title="توسيط"
              >
                وسط
              </button>
              <button
                type="button"
                onClick={() => handleAlignImage('left')}
                className="px-1.5 py-0.5 hover:bg-slate-800 rounded text-slate-300 hover:text-white font-bold text-[11px] cursor-pointer"
                title="محاذاة لليسار"
              >
                يسار
              </button>
              <div className="w-px h-3.5 bg-slate-700 mx-0.5" />
              <button
                type="button"
                onClick={() => {
                  const img = activeImageNode;
                  if (!img) return;
                  const currRot = parseInt(img.style.transform?.match(/rotate\((-?\d+)deg\)/)?.[1] || '0', 10);
                  const nextRot = (currRot + 90) % 360;
                  const existingTransforms = img.style.transform.replace(/rotate\(-?\d+deg\)/g, '').trim();
                  img.style.transform = `rotate(${nextRot}deg) ${existingTransforms}`.trim();
                  handleInput();
                  updateActiveImageBox();
                }}
                className="p-1 hover:bg-slate-800 rounded text-slate-300 hover:text-white cursor-pointer"
                title="تدوير 90 درجة"
              >
                <RotateCw className="w-3.5 h-3.5 text-sky-400" />
              </button>
              <button
                type="button"
                onClick={() => setIsAdvancedImageModalOpen(true)}
                className="px-2 py-0.5 bg-amber-500 hover:bg-amber-600 text-white rounded font-bold text-[11px] flex items-center gap-1 cursor-pointer transition shadow-xs"
                title="أدوات الصورة المتقدمة (السطوع، التباين، الشفافية، الحدود، والظلال)"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>أدوات متقدمة</span>
              </button>
              <button
                type="button"
                onClick={() => setIsImageCropOpen(true)}
                className="p-1 hover:bg-slate-800 rounded text-slate-300 hover:text-white cursor-pointer"
                title="قص الصورة"
              >
                <Crop className="w-3.5 h-3.5 text-emerald-400" />
              </button>
              <button
                type="button"
                onClick={handleDeleteImage}
                className="p-1 hover:bg-rose-900/60 rounded text-rose-400 hover:text-rose-200 cursor-pointer"
                title="حذف الصورة"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* 4 Corner Resize Handles */}
            {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
              <div
                key={corner}
                onPointerDown={(e) => startImageDragOrResize(e, 'resize', activeImageNode, corner)}
                className={`pointer-events-auto absolute w-3.5 h-3.5 bg-white border-2 border-emerald-600 rounded-full shadow-md ${
                  corner === 'nw'
                    ? '-top-2 -left-2 cursor-nwse-resize'
                    : corner === 'ne'
                    ? '-top-2 -right-2 cursor-nesw-resize'
                    : corner === 'sw'
                    ? '-bottom-2 -left-2 cursor-nesw-resize'
                    : '-bottom-2 -right-2 cursor-nwse-resize'
                }`}
                title="اسحب لتغيير حجم الصورة"
              />
            ))}
          </div>
        )}
      </div>

      {/* In-Editor Image Crop Modal for Already Inserted Images */}
      {activeImageNode && (
        <ImageCropModal
          isOpen={isImageCropOpen}
          onClose={() => setIsImageCropOpen(false)}
          imageSrc={activeImageNode.src}
          onApplyCrop={handleApplyCropToActiveImage}
        />
      )}

      {/* Advanced Image Tools Modal */}
      {activeImageNode && (
        <AdvancedImageModal
          isOpen={isAdvancedImageModalOpen}
          onClose={() => setIsAdvancedImageModalOpen(false)}
          activeImageNode={activeImageNode}
          onUpdate={handleInput}
        />
      )}



      {/* Spell Check Suggestions Context Menu */}
      {spellMenu.show && (
        <div 
          className="fixed z-50 bg-white text-slate-900 shadow-2xl rounded-xl border border-slate-200 py-2.5 px-3 flex flex-col gap-2 animate-in fade-in zoom-in-95 duration-150 min-w-[220px] max-w-[280px]"
          style={{ 
            top: `${Math.min(window.innerHeight - 260, Math.max(10, spellMenu.y))}px`, 
            left: `${Math.min(window.innerWidth - 290, Math.max(10, spellMenu.x - 50))}px` 
          }}
          dir="rtl"
        >
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 text-xs">
            <span className="font-bold text-rose-600 flex items-center gap-1.5 truncate max-w-[190px]">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0"></span>
              <span className="truncate">تنبيه لغوي: "{spellMenu.word}"</span>
            </span>
            <button
              onClick={() => setSpellMenu(prev => ({ ...prev, show: false }))}
              className="p-1 hover:bg-slate-100 rounded text-slate-400 hover:text-slate-600 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {spellMenu.explanation && (
            <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200/80 rounded-lg p-2 leading-relaxed font-medium">
              💡 {spellMenu.explanation}
            </div>
          )}

          <div className="text-[11px] text-slate-500 font-semibold px-0.5">
            اقتراحات التصحيح:
          </div>
          <div className="flex flex-col gap-1 max-h-[160px] overflow-y-auto">
            {spellMenu.suggestions.map((sugg, idx) => (
              <button
                key={`sugg-${idx}`}
                onClick={() => handleApplySpellSuggestion(sugg)}
                className="w-full text-right px-2.5 py-1.5 text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-900 rounded-lg transition flex items-center justify-between group cursor-pointer border border-emerald-200/60"
              >
                <span>{sugg}</span>
                <Check className="w-3.5 h-3.5 text-emerald-600 opacity-0 group-hover:opacity-100 transition-opacity" />
              </button>
            ))}
          </div>

          <div className="pt-1.5 border-t border-slate-100 flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleIgnoreWord(spellMenu.word)}
              className="w-full py-1 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-[10.5px] font-bold transition text-center cursor-pointer flex items-center justify-center gap-1"
              title="إضافة هذه الكلمة إلى القاموس المحلي وتجاهل التنبيهات مستقبلاً"
            >
              <span>إضافة للمجم (تجاهل)</span>
            </button>
          </div>
        </div>
      )}

      {/* Delete Page Confirmation Modal */}
      {pageToDelete !== null && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in" dir="rtl">
          <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl p-5 max-w-sm w-full shadow-2xl text-right">
            <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center mb-3">
              <Trash2 className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-1">
              تأكيد حذف الصفحة رقم {pageToDelete + 1}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4 leading-relaxed">
              {unifiedPages.length <= 1 
                ? 'هذه هي الصفحة الوحيدة في المستند. حذفها سيؤدي إلى تفريغ محتواها بالكامل والبدء من جديد.' 
                : `هل أنت متأكد من رغبتك في حذف الصفحة رقم (${pageToDelete + 1}) من المستند؟ سيتم إزالة كافة محتويات هذه الصفحة وفواصلها.`}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => executeDeletePage(pageToDelete)}
                className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
              >
                تأكيد الحذف
              </button>
              <button
                type="button"
                onClick={() => setPageToDelete(null)}
                className="flex-1 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}








      {/* Interactive Horizontal and Vertical Scrollbars matching the attached screenshot */}
      <WorkspaceScrollbars workspaceRef={workspaceRef} showRuler={docState.showRuler} />

      </div>
    </div>
  );
});