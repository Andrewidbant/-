/**
 * Utility for WordEditor formatting actions
 */

/**
 * Strips all inline formatting (bold, italic, underline, strike, custom fonts, sizes, colors, highlights)
 * and transforms selected or active blocks (headings H1-H6, lists LI/UL/OL, blockquotes, divs)
 * into plain standard <p> elements with default document formatting.
 */
export function clearFormattingInParagraphs(defaultLineSpacing: string | number = 1.6): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;

  const range = sel.getRangeAt(0);

  // Find the editor container
  let container: Node | null = range.commonAncestorContainer;
  if (container.nodeType === Node.TEXT_NODE) {
    container = container.parentElement;
  }
  
  const editorEl = ((container as HTMLElement)?.closest?.('[data-doc-editor="true"]') as HTMLElement)
    || (document.querySelector('[data-doc-editor="true"]:focus') as HTMLElement)
    || (document.querySelector('[data-doc-editor="true"]') as HTMLElement)
    || document.getElementById('word-body-editable');

  if (!editorEl) return false;

  // Execute standard browser removeFormat and unlink as first pass
  try {
    document.execCommand('removeFormat', false);
    document.execCommand('unlink', false);
  } catch {}

  const cleanInlineFormatting = (el: HTMLElement) => {
    // 1. Remove inline wrapper tags (b, strong, i, em, u, s, strike, del, mark, font, sub, sup)
    const wrappers = el.querySelectorAll('b, strong, i, em, u, s, strike, del, mark, font, sub, sup, a');
    wrappers.forEach((w) => {
      const parent = w.parentNode;
      if (parent) {
        while (w.firstChild) {
          parent.insertBefore(w.firstChild, w);
        }
        parent.removeChild(w);
      }
    });

    // 2. Strip styles and formatting attributes from spans
    const spans = el.querySelectorAll('span');
    spans.forEach((span) => {
      span.removeAttribute('style');
      span.removeAttribute('class');
      span.removeAttribute('color');
      span.removeAttribute('face');
      span.removeAttribute('size');
      // If span has no attributes left, unwrap it
      if (!span.hasAttributes()) {
        const parent = span.parentNode;
        if (parent) {
          while (span.firstChild) {
            parent.insertBefore(span.firstChild, span);
          }
          parent.removeChild(span);
        }
      }
    });

    // 3. Remove inline styles and attributes from the block element itself
    el.removeAttribute('class');
    el.removeAttribute('color');
    el.removeAttribute('face');
    el.removeAttribute('size');
    
    el.style.fontWeight = '';
    el.style.fontStyle = '';
    el.style.textDecoration = '';
    el.style.fontSize = '';
    el.style.fontFamily = '';
    el.style.color = '';
    el.style.backgroundColor = '';
    el.style.background = '';
    el.style.textIndent = '';
    el.style.border = '';
    el.style.borderTop = '';
    el.style.borderBottom = '';
    el.style.borderLeft = '';
    el.style.borderRight = '';
    el.style.padding = '';

    // Apply standard default paragraph layout
    el.style.marginBottom = '8px';
    el.style.lineHeight = defaultLineSpacing.toString();
  };

  const convertBlockToParagraph = (block: HTMLElement): HTMLParagraphElement => {
    const p = document.createElement('p');
    p.style.marginBottom = '8px';
    p.style.lineHeight = defaultLineSpacing.toString();

    // Preserve innerHTML text while stripping inline formatting tags
    const temp = document.createElement('div');
    temp.innerHTML = block.innerHTML;

    // Remove all formatting tags inside
    const formatTags = temp.querySelectorAll('b, strong, i, em, u, s, strike, del, mark, font, sub, sup, span, a');
    formatTags.forEach((t) => {
      const parent = t.parentNode;
      if (parent) {
        while (t.firstChild) {
          parent.insertBefore(t.firstChild, t);
        }
        parent.removeChild(t);
      }
    });

    p.innerHTML = temp.innerHTML.trim() || '<br>';

    if (block.parentNode) {
      block.parentNode.replaceChild(p, block);
    }
    return p;
  };

  if (range.collapsed) {
    // Case 1: Cursor in paragraph without active highlight
    const activeBlock = (container as HTMLElement)?.closest('p, h1, h2, h3, h4, h5, h6, li, div, blockquote, pre') as HTMLElement | null;

    if (activeBlock && editorEl.contains(activeBlock)) {
      if (activeBlock.tagName === 'P') {
        cleanInlineFormatting(activeBlock);
      } else {
        const newP = convertBlockToParagraph(activeBlock);
        // Place caret inside newP
        const newRange = document.createRange();
        newRange.selectNodeContents(newP);
        newRange.collapse(false);
        sel.removeAllRanges();
        sel.addRange(newRange);
      }
    }
  } else {
    // Case 2: Range selection across text or multiple blocks
    const blocks = Array.from(
      editorEl.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, div, blockquote, pre')
    ).filter((b) => sel.containsNode(b, true)) as HTMLElement[];

    if (blocks.length > 0) {
      blocks.forEach((block) => {
        if (['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DIV', 'BLOCKQUOTE', 'PRE', 'LI'].includes(block.tagName)) {
          convertBlockToParagraph(block);
        } else if (block.tagName === 'P') {
          cleanInlineFormatting(block);
        }
      });
    } else {
      const parentBlock = (container as HTMLElement)?.closest('p, h1, h2, h3, h4, h5, h6, li, div, blockquote') as HTMLElement | null;
      if (parentBlock && editorEl.contains(parentBlock)) {
        if (parentBlock.tagName !== 'P') {
          convertBlockToParagraph(parentBlock);
        } else {
          cleanInlineFormatting(parentBlock);
        }
      }
    }
  }

  // Trigger input event to update document state
  editorEl.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

export {
  type WordAlignmentType,
  type KashidaLevel,
  type AlignmentOptions,
  type KashidaApplyOptions,
  applyArabicKashida,
  applyArabicKashidaToText,
  applyWordParagraphAlignment,
  getActiveParagraphAlignment,
} from './paragraphAlignmentEngine';






