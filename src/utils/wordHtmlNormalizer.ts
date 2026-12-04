/**
 * Shared HTML normalization & flow-container unwrapping utilities for WordEditor,
 * UniversalImporter, fileHandlers, and paperDimensions pagination.
 */

const FLOW_WRAPPER_CLASSES = [
  'court-memo-document',
  'pdf-content',
  'docx-content',
  'html-imported-content',
];

const BLOCK_CHILD_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'TABLE',
  'BLOCKQUOTE',
  'PRE',
  'HR',
  'DIV',
  'SECTION',
  'ARTICLE',
]);

export function isFlowWrapperClass(el: Element | null | undefined): boolean {
  if (!el || el.nodeType !== 1) return false;
  for (const cls of FLOW_WRAPPER_CLASSES) {
    if (el.classList.contains(cls)) return true;
  }
  return false;
}

export function isProtectedBlockContainer(el: HTMLElement): boolean {
  if (!el) return true;
  if (
    el.hasAttribute('data-manual') ||
    el.hasAttribute('data-page-break') ||
    el.hasAttribute('data-word-image-wrapper') ||
    el.classList.contains('word-image-wrapper') ||
    el.classList.contains('word-page-break') ||
    el.classList.contains('page-break')
  ) {
    return true;
  }
  const styleAttr = (el.getAttribute('style') || '').toLowerCase();
  if (/display\s*:\s*(?:flex|grid|inline-flex|inline-grid)/i.test(styleAttr)) {
    return true;
  }
  const hasVisibleBorder = /border(?:-top|-bottom|-left|-right)?\s*:\s*(?!none\b|0(?:px|pt|cm|em)?\b)/i.test(styleAttr);
  const hasVisibleBg =
    /background(?:-color)?\s*:\s*(?!transparent\b|inherit\b|initial\b|none\b|#fff(?:fff)?\b|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|rgba\(\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*0(?:\.0+)?\s*\))/i.test(
      styleAttr
    );
  return hasVisibleBorder || hasVisibleBg;
}

/**
 * Unwraps outer wrapper elements inside a page editor container (e.g., .court-memo-document,
 * .pdf-content, .docx-content, .html-imported-content, or a single structural <div> holding blocks)
 * so caret logic, line editing, and cross-page reflow operate on real blocks rather than 1 opaque wrapper.
 */
export function unwrapPageFlowContainer(container: HTMLElement): HTMLElement {
  let root: HTMLElement = container;
  for (let depth = 0; depth < 3; depth++) {
    if (root.children.length !== 1) break;
    const onlyChild = root.firstElementChild as HTMLElement | null;
    if (!onlyChild || onlyChild.tagName !== 'DIV') break;
    if (isFlowWrapperClass(onlyChild)) {
      root = onlyChild;
      continue;
    }
    if (!isProtectedBlockContainer(onlyChild)) {
      const hasBlockChildren = Array.from(onlyChild.children).some((ch) =>
        BLOCK_CHILD_TAGS.has(ch.tagName)
      );
      if (hasBlockChildren) {
        root = onlyChild;
        continue;
      }
    }
    break;
  }
  return root;
}

const ARABIC_SCRIPT_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

function cleanInvisibleTextChars(str: string): string {
  return str
    .replace(/[\u200B\uFEFF\u200E\u200F]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/([0-9\u0660-\u0669])\s*([/\-])\s*(?=[0-9\u0660-\u0669])/g, '$1$2');
}

function inferExplicitDir(text: string | null | undefined, existingDir?: string | null): 'rtl' | 'ltr' {
  if (existingDir === 'rtl' || existingDir === 'ltr') return existingDir;
  const sample = text || '';
  if (ARABIC_SCRIPT_REGEX.test(sample)) return 'rtl';
  if (/[A-Za-z]/.test(sample)) return 'ltr';
  return 'rtl';
}

function clampSafeIndentCm(rawVal: string | undefined): string {
  if (!rawVal) return '';
  const trimmed = rawVal.trim().toLowerCase();
  if (!trimmed || trimmed === '0' || trimmed === 'auto') return '';
  const match = trimmed.match(/^(-?[\d.]+)\s*(cm|mm|pt|px|in|em)?$/);
  if (!match) return '';
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return '';
  const unit = match[2] || 'px';
  let cm = 0;
  if (unit === 'cm') cm = num;
  else if (unit === 'mm') cm = num / 10;
  else if (unit === 'pt') cm = (num * 2.54) / 72;
  else if (unit === 'in') cm = num * 2.54;
  else if (unit === 'em') cm = num * 0.42;
  else cm = (num * 2.54) / 96;

  if (cm < 0.08) return '';
  return `${Math.round(Math.min(3.2, cm) * 100) / 100}cm`;
}

function createCleanImportedParagraph(dir: string = 'rtl', textAlign?: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.setAttribute('dir', dir === 'ltr' ? 'ltr' : 'rtl');
  if (textAlign) {
    p.style.textAlign = textAlign;
  }
  return p;
}

/**
 * Normalizes imported Word/PDF/TXT/HTML document markup into clean, uniform, directly editable
 * paragraph/heading/list/table blocks compatible with unified A4 pagination and reverse reflow.
 */
export function normalizeImportedWordHtml(rawHtml: string): string {
  if (!rawHtml || !rawHtml.trim()) {
    return '<p dir="rtl"><br></p>';
  }

  const sanitizedRaw = rawHtml
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<o:p>\s*<\/o:p>/gi, '')
    .replace(/<\/?o:p>/gi, '');

  if (typeof document === 'undefined' || typeof DOMParser === 'undefined') {
    return cleanInvisibleTextChars(sanitizedRaw);
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(sanitizedRaw, 'text/html');
    const host = doc.body;
    if (!host) return '<p dir="rtl"><br></p>';

    // 1. Remove dangerous or non-document elements
    host
      .querySelectorAll('script, style, meta, link, title, xml, head, noscript, iframe, object, embed, button, input, select, textarea')
      .forEach((n) => n.remove());

    // 2. Remove artificial auto page-breaks generated during raw PDF/Word parsing so A4 pagination flows naturally
    host
      .querySelectorAll<HTMLElement>(
        '[data-page-break="auto"], .word-page-break:not([data-manual="true"]), .page-break:not([data-manual="true"])'
      )
      .forEach((brk) => {
        if (!brk.hasAttribute('data-manual') && brk.getAttribute('data-page-break') !== 'manual') {
          brk.remove();
        }
      });

    // 3. Convert deprecated <font> tags to clean <span>
    host.querySelectorAll('font').forEach((fontEl) => {
      const span = doc.createElement('span');
      const face = fontEl.getAttribute('face');
      const color = fontEl.getAttribute('color');
      if (face) span.style.fontFamily = face;
      if (color && !/^#?f{3,6}$/i.test(color.trim())) span.style.color = color;
      while (fontEl.firstChild) span.appendChild(fontEl.firstChild);
      fontEl.parentNode?.replaceChild(span, fontEl);
    });

    // 4. Strip locked editing attributes & conflicting inline box/line styles
    host.querySelectorAll<HTMLElement>('*').forEach((el) => {
      const isManualBreak = el.hasAttribute('data-manual') || el.getAttribute('data-page-break') === 'manual';
      const isImageWrapper = el.hasAttribute('data-word-image-wrapper') || el.classList.contains('word-image-wrapper');
      const tag = el.tagName.toLowerCase();

      Array.from(el.attributes).forEach((attr) => {
        if (attr.name.toLowerCase().startsWith('on')) {
          el.removeAttribute(attr.name);
        }
      });

      if (!isManualBreak && !isImageWrapper) {
        el.removeAttribute('contenteditable');
      }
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
      el.removeAttribute('data-doc-editor');
      el.removeAttribute('data-word-target');
      el.classList.remove('page-container', 'word-page-editor', 'spellcheck-error');

      if (tag === 'img') {
        el.setAttribute('loading', 'lazy');
        el.setAttribute('decoding', 'async');
      }

      if (el.style && !isManualBreak) {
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

        if (
          tag === 'p' ||
          tag === 'li' ||
          tag === 'div' ||
          tag === 'h1' ||
          tag === 'h2' ||
          tag === 'h3' ||
          tag === 'h4' ||
          tag === 'h5' ||
          tag === 'h6' ||
          tag === 'blockquote' ||
          tag === 'pre'
        ) {
          el.style.lineHeight = '';
          el.style.marginTop = '';
          el.style.marginBottom = '';
          el.style.paddingLeft = '';
          el.style.paddingRight = '';
          if (tag === 'li' || tag === 'div') {
            el.style.marginLeft = '';
            el.style.marginRight = '';
            el.style.textIndent = '';
          } else {
            el.style.marginLeft = clampSafeIndentCm(el.style.marginLeft);
            el.style.marginRight = clampSafeIndentCm(el.style.marginRight);
            el.style.textIndent = clampSafeIndentCm(el.style.textIndent);
          }
          if (tag !== 'div' && ['flex', 'grid', 'inline-block', 'inline-flex', 'inline-grid'].includes(el.style.display)) {
            el.style.display = '';
          }
        } else if (tag === 'span' || tag === 'strong' || tag === 'b' || tag === 'em' || tag === 'i' || tag === 'u') {
          el.style.lineHeight = '';
        }

        if (tag !== 'td' && tag !== 'th' && tag !== 'mark' && !isImageWrapper && !isProtectedBlockContainer(el)) {
          el.style.background = '';
          el.style.backgroundColor = '';
        }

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
        el.style.pageBreakAfter = '';
        el.style.pageBreakBefore = '';
        el.style.breakAfter = '';
        el.style.breakBefore = '';
      }
    });

    // 5. Clean invisible characters from text nodes
    const textWalker = doc.createTreeWalker(host, NodeFilter.SHOW_TEXT, null);
    let tNode: Text | null;
    while ((tNode = textWalker.nextNode() as Text | null)) {
      if (tNode.nodeValue) {
        tNode.nodeValue = cleanInvisibleTextChars(tNode.nodeValue);
      }
    }

    // 6. Unwrap outer structural/importer wrappers (.pdf-content, .docx-content, .html-imported-content, generic <div>s with block children)
    let unwrapped = true;
    let passes = 0;
    while (unwrapped && passes < 6) {
      unwrapped = false;
      passes++;
      const containers = Array.from(
        host.querySelectorAll<HTMLElement>('section, article, main, aside, header, footer, figure, form, fieldset, center, div')
      );
      for (const container of containers) {
        if (!container.parentNode) continue;
        if (isProtectedBlockContainer(container)) continue;
        const tag = container.tagName;
        const isImporterWrapper =
          container.classList.contains('pdf-content') ||
          container.classList.contains('docx-content') ||
          container.classList.contains('html-imported-content');
        const hasBlockChildren = Array.from(container.children).some((ch) =>
          ['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR', 'SECTION', 'ARTICLE'].includes(
            ch.tagName
          )
        );
        if (tag !== 'DIV' || isImporterWrapper || hasBlockChildren) {
          while (container.firstChild) {
            container.parentNode.insertBefore(container.firstChild, container);
          }
          container.remove();
          unwrapped = true;
        }
      }
    }

    // 7. Convert remaining plain leaf <div> and <pre> blocks into clean editable <p> blocks
    Array.from(host.querySelectorAll<HTMLElement>('div, pre')).forEach((blk) => {
      if (!blk.parentNode || isProtectedBlockContainer(blk)) return;
      const p = createCleanImportedParagraph(
        inferExplicitDir(blk.textContent, blk.getAttribute('dir')),
        blk.style?.textAlign || ''
      );
      if (blk.style?.fontFamily) p.style.fontFamily = blk.style.fontFamily;
      if (blk.style?.fontSize) p.style.fontSize = blk.style.fontSize;
      if (blk.style?.color) p.style.color = blk.style.color;
      while (blk.firstChild) p.appendChild(blk.firstChild);
      if (!p.textContent?.trim() && !p.querySelector('img, table, br')) {
        p.innerHTML = '<br>';
      }
      blk.parentNode.replaceChild(p, blk);
    });

    // 8. Split <p> blocks that contain <br> line separators into independent <p> paragraphs for effortless line edit/delete/reflow
    Array.from(host.querySelectorAll('p')).forEach((pEl) => {
      const innerBrs = pEl.querySelectorAll('br');
      if (innerBrs.length === 0) return;
      if (!pEl.textContent?.trim() && innerBrs.length <= 1) return;

      const partsHtml = pEl.innerHTML.split(/<br\s*\/?>/gi);
      const trimmedParts =
        partsHtml.length === 2 && !partsHtml[1].replace(/<[^>]*>/g, '').trim()
          ? [partsHtml[0]]
          : partsHtml;
      if (trimmedParts.length <= 1) return;

      const frag = doc.createDocumentFragment();
      const baseDir = pEl.getAttribute('dir');
      trimmedParts.forEach((partHtml, idx) => {
        const plainPart = partHtml.replace(/<[^>]*>/g, '');
        const np = createCleanImportedParagraph(
          inferExplicitDir(plainPart, baseDir),
          pEl.style.textAlign || ''
        );
        if (pEl.style.fontFamily) np.style.fontFamily = pEl.style.fontFamily;
        if (pEl.style.fontSize) np.style.fontSize = pEl.style.fontSize;
        if (pEl.style.color) np.style.color = pEl.style.color;
        if (pEl.style.marginRight) np.style.marginRight = pEl.style.marginRight;
        if (pEl.style.marginLeft) np.style.marginLeft = pEl.style.marginLeft;
        if (idx === 0 && pEl.style.textIndent) np.style.textIndent = pEl.style.textIndent;
        np.innerHTML = partHtml.trim() ? partHtml : '<br>';
        frag.appendChild(np);
      });
      pEl.parentNode?.replaceChild(frag, pEl);
    });

    // 8b. Guarantee explicit dir ("rtl" | "ltr") on all text blocks so unicode-bidi: isolate behaves reliably
    host.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li, blockquote, ul, ol').forEach((blk) => {
      const explicitDir = inferExplicitDir(blk.textContent, blk.getAttribute('dir'));
      blk.setAttribute('dir', explicitDir);
    });

    // 9. Wrap any direct stray text/inline nodes at body root into <p>
    const rootNodes = Array.from(host.childNodes);
    let inlineAcc: HTMLParagraphElement | null = null;
    for (const node of rootNodes) {
      const isElement = node.nodeType === Node.ELEMENT_NODE;
      const isBlock =
        isElement &&
        ['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR'].includes(
          (node as HTMLElement).tagName
        );
      if (isBlock) {
        inlineAcc = null;
      } else if (
        (node.nodeType === Node.TEXT_NODE && (node.nodeValue || '').trim().length > 0) ||
        (isElement && (node as HTMLElement).tagName !== 'BR')
      ) {
        if (!inlineAcc) {
          inlineAcc = createCleanImportedParagraph(inferExplicitDir(node.textContent, null));
          host.insertBefore(inlineAcc, node);
        }
        inlineAcc.appendChild(node);
      } else if (isElement && (node as HTMLElement).tagName === 'BR') {
        node.remove();
        inlineAcc = null;
      } else if (node.nodeType === Node.TEXT_NODE && !(node.nodeValue || '').trim()) {
        node.remove();
      }
    }

    // 10. Ensure table cells aren't trapped unclickable when empty
    host.querySelectorAll('td, th').forEach((cell) => {
      if (!cell.textContent?.trim() && !cell.querySelector('img, br, p')) {
        cell.innerHTML = '<br>';
      }
    });

    // 11. Remove redundant trailing empty paragraphs so imported pages don't end with phantom blank lines
    while (host.children.length > 1) {
      const tail = host.lastElementChild as HTMLElement | null;
      if (
        tail &&
        (tail.tagName === 'P' || tail.tagName === 'DIV') &&
        !tail.textContent?.trim() &&
        !tail.querySelector('img, table, hr')
      ) {
        tail.remove();
      } else {
        break;
      }
    }

    const resultHtml = host.innerHTML.trim();
    return resultHtml || '<p dir="rtl"><br></p>';
  } catch {
    return cleanInvisibleTextChars(sanitizedRaw);
  }
}
