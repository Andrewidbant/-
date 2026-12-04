import * as pdfjsLib from 'pdfjs-dist';
import type { PaperSize, WordDocumentState } from '../types';

/**
 * High-precision PDF text & structure extractor tuned for Arabic (RTL), Presentation Forms,
 * PUA ligature glyphs, combining diacritics, mirrored parentheses, explicit narrow spaces,
 * visual-ligature inversion repair, tabular column reconstruction, list/heading hierarchy,
 * and document geometry/margin preservation.
 */

export interface PdfLineSegment {
  text: string;
  minX: number;
  maxX: number;
}

export interface PdfExtractedLine {
  y: number;
  minX: number;
  maxX: number;
  fontSize: number;
  isBold: boolean;
  hasArabic: boolean;
  isHeading: boolean;
  headingLevel: 0 | 1 | 2 | 3;
  isCentered: boolean;
  align: 'right' | 'center' | 'left' | 'justify';
  text: string;
  segments?: PdfLineSegment[];
}

export interface PdfTextQualityAssessment {
  isEmpty: boolean;
  isCorrupted: boolean;
  reason: string;
  score: number;
}

export interface PdfRecoverySession {
  id: string;
  title: string;
  rawBytes: Uint8Array;
  totalPages: number;
  corruptedPageNumbers: number[];
  scannedPageNumbers: number[];
  pendingPageNumbers: number[];
  completedPageNumbers: number[];
  cleanPageCount: number;
  isProcessing: boolean;
  lastError: string | null;
}

export interface RichPdfImportResult {
  html: string;
  totalPages: number;
  cleanPagesCount: number;
  recoveredPagesCount: number;
  pendingOcrPagesCount: number;
  sessionId: string | null;
  ocrError: string | null;
  extractedMetadata?: Partial<WordDocumentState>;
}

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const ARABIC_DIACRITIC_ONLY_REGEX = /^[\u064B-\u065F\u0670\u06D6-\u06ED\uFE70-\uFE7F]+$/;

// Valid 1-2 character Arabic particles/nouns used during OCR-corruption quality checks
const VALID_SHORT_ARABIC_WORDS = new Set([
  'و', 'في', 'من', 'عن', 'على', 'إلى', 'الى', 'أن', 'ان', 'إن', 'أو', 'او', 'لا', 'ما',
  'لم', 'لن', 'قد', 'هل', 'بل', 'ثم', 'مع', 'هو', 'هي', 'هم', 'هن', 'كل', 'أي', 'اي',
  'ذو', 'ذي', 'ذا', 'بن', 'أم', 'ام', 'أب', 'اب', 'أخ', 'اخ', 'يد', 'دم', 'فم', 'غد',
  'جد', 'حق', 'رد', 'ضد', 'نص', 'حد', 'سن', 'صف', 'خط', 'صك', 'له', 'لها', 'لهم', 'به',
  'بها', 'بهم', 'لو', 'كم', 'كي', 'يا', 'اذ', 'إذ', 'عد', 'تم', 'ضن', 'رد', 'سر', 'بر',
  'حج', 'عم', 'خو', 'بي', 'لي', 'في', 'هـ', 'م', 'س', 'ص', 'ق', 'ج', 'د', 'أ', 'ب', 'ت',
]);

// Map PUA + Isolated/Medial Arabic Presentation Form diacritics directly to combining marks BEFORE NFKC
// (Prevents NFKC from turning \uFE76 into " \u064E" or \uFE77 into "ـ\u064E")
const PUA_AND_PRESENTATION_MAP: Record<string, string> = {
  '\uE8D4': '\u0644',
  '\uE86B': '\u064B',
  '\uE827': '\u0651',
  '\uE828': '\u0652',
  '\uE829': '\u064E',
  '\uE82A': '\u064F',
  '\uE82B': '\u0650',
  '\uE82C': '\u064C',
  '\uE82D': '\u064D',
  '\uFE70': '\u064B',
  '\uFE71': '\u064B',
  '\uFE72': '\u064C',
  '\uFE73': '\u064C',
  '\uFE74': '\u064D',
  '\uFE76': '\u064E',
  '\uFE77': '\u064E',
  '\uFE78': '\u064F',
  '\uFE79': '\u064F',
  '\uFE7A': '\u0650',
  '\uFE7B': '\u0650',
  '\uFE7C': '\u0651',
  '\uFE7D': '\u0651',
  '\uFE7E': '\u0652',
  '\uFE7F': '\u0652',
  '\uFEFB': 'لا',
  '\uFEFC': 'لا',
  '\uFEF5': 'لآ',
  '\uFEF6': 'لآ',
  '\uFEF7': 'لأ',
  '\uFEF8': 'لأ',
  '\uFEF9': 'لإ',
  '\uFEFA': 'لإ',
  '\uFDF2': 'الله',
  '\uFDFA': 'صلى الله عليه وسلم',
};

export function escapePdfHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizePdfGlyphText(raw: string): string {
  if (!raw) return '';
  let mapped = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    mapped += PUA_AND_PRESENTATION_MAP[ch] ?? ch;
  }
  return mapped
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .normalize('NFKC');
}

function canonicalizeArabicDiacriticsOrder(str: string): string {
  return str
    .replace(/([\u064B-\u0650\u0652\u0670])\u0651/g, '\u0651$1')
    .replace(/[\u064E-\u0650\u0652]\u064B/g, '\u064B')
    .replace(/\u064B[\u064E-\u0650\u0652]/g, '\u064B');
}

/**
 * Repairs Microsoft Word / Windows PDF / ToUnicode CMap Arabic ligature inversions where
 * two-character ligatures (مح, لح, لا, لم, لإ, ين) are emitted in visual LTR order (حم, حل, ال, مل, إل, ني).
 */
export function repairArabicVisualLigatureSwaps(text: string): string {
  if (!text) return text;
  const hasSwapMarker =
    /حمكم|احملكم|عبدالسالم|اإلسالم|االسالم|الإلبتدائي|احلنظل|أمني\s+السر|املدع|املوضوع|املذكور|املحكم|احلكم|احلقوق/.test(
      text
    );

  let out = text
    .replace(/حمكم/g, 'محكم')
    .replace(/احملكم/g, 'المحكم')
    .replace(/باحملكم/g, 'بالمحكم')
    .replace(/عبد\s*السالم/g, 'عبدالسلام')
    .replace(/الإلبتدائي/g, 'الابتدائي')
    .replace(/اإلسالم/g, 'الإسلام')
    .replace(/االسالم/g, 'الاسلام')
    .replace(/أمني\s+السر/g, 'أمين السر')
    .replace(/أميني\s+السر/g, 'أمين السر')
    .replace(/احلنظل/g, 'الحنظل');

  if (hasSwapMarker) {
    out = out
      .replace(/(^|[\s(\[وبلكف])امل(دع|وضوع|ذكور|طلوب|حكم|قر|شار|ستند|ستأنف|ورث|ال|بلغ|كان|سأل|جني|توف|نقول|نازع|عترض|قيد|رفوع|وقر)/g, '$1الم$2')
      .replace(/(^|[\s(\[وبلكف])احل(ق|كم|مد|ال|ضر|ضور|صر|جز|دود|ماية|نظل|اصل|قيقي|ياة)/g, '$1الح$2')
      .replace(/(^|[\s(\[وبلكف])السالم(?=\s|$|[،.:\)])/g, '$1السلام');
  }

  return out;
}

/**
 * Cleans false intra-word spaces caused by negative font kerning on right-side Arabic letters
 * (notably Amiri PDF TJ spacing before 'ي') and restores RTL conjunction prefixes attached visually
 * to the right side of numeric dates (e.g. "2026/10/4و" -> "و2026/10/4").
 */
function repairRtlTokenArtifacts(text: string): string {
  let out = text
    // Collapse giant decorative Kashida / tatweel lines (> 8) so mobile editors don't overflow
    .replace(/\u0640{9,}/g, 'ــــــــ')
    // Collapse stray spaces around numeric date slashes/hyphens (e.g. "1445 / 08 / 15" -> "1445/08/15")
    .replace(/([0-9\u0660-\u0669])\s*([\/\-])\s*(?=[0-9\u0660-\u0669])/g, '$1$2')
    // Fix conjunction "و" serialized at right end of date/number inside a single PDF token
    .replace(/(^|[\s(\[])(\d{1,4}(?:[\/\-\.]\d{1,4})+)(و)(?=\s|$|[مهمـ،.:\)])/g, '$1$3$2')
    // Tighten spaces before Arabic punctuation and inside parenthesis pairs
    .replace(/\s+([،؛.!؟:])/g, '$1')
    .replace(/([(\[«])\s+/g, '$1')
    .replace(/\s+([)\]»])/g, '$1')
    // Repair well-known Arabic Amiri TJ kerning splits right before medial/final 'ي'
    .replace(/(^|[\s(\[])ر\s+يال(?=\s|$|[،.:\)])/g, '$1ريال')
    .replace(/(^|[\s(\[وبلكف])عر\s+(يض(?:ة|تين|ةً)?)(?=\s|$|[،.:\)])/g, '$1عر$2')
    .replace(/(^|[\s(\[وبلكف])صر\s+(يح(?:اً|ا)?)(?=\s|$|[،.:\)])/g, '$1صر$2')
    .replace(/(^|[\s(\[وبلكف])مصار\s+(يف(?:هم|ها|ه)?)(?=\s|$|[،.:\)])/g, '$1مصار$2')
    .replace(/(^|[\s(\[وبلكف])تعو\s+(يض(?:اً|ا)?)(?=\s|$|[،.:\)])/g, '$1تعو$2')
    .replace(/(^|[\s(\[وبلكف])طو\s+(يل(?:ة|اً|ا)?)(?=\s|$|[،.:\)])/g, '$1طو$2')
    .replace(/(^|[\s(\[وبلكف])الرعو\s+(ية)(?=\s|$|[،.:\)])/g, '$1الرعو$2')
    .replace(/(^|[\s(\[وبلكف])(ال)?ر\s+(يع)(?=\s|$|[،.:\)])/g, '$1$2ر$3')
    .replace(/(^|[\s(\[وبلكف])نور\s+(ية)(?=\s|$|[،.:\)])/g, '$1نور$2')
    .replace(/(^|[\s(\[وبلكف])ير\s+(يم)(?=\s|$|[،.:\)])/g, '$1ير$2')
    .replace(/(^|[\s(\[وبلكف])تغر\s+(يم(?:ه|هم|ها)?)(?=\s|$|[،.:\)])/g, '$1تغر$2')
    .replace(/(^|[\s(\[وبلكف])(ال)?جر\s+(ياني)(?=\s|$|[،.:\)])/g, '$1$2جر$3');

  out = repairArabicVisualLigatureSwaps(out);
  return out;
}

function swapMirroredBrackets(text: string): string {
  return text.replace(/[()[\]{}«»]/g, (ch) => {
    switch (ch) {
      case '(':
        return ')';
      case ')':
        return '(';
      case '[':
        return ']';
      case ']':
        return '[';
      case '{':
        return '}';
      case '}':
        return '{';
      case '«':
        return '»';
      case '»':
        return '«';
      default:
        return ch;
    }
  });
}

function measureLineBracketStats(text: string): {
  normalPairs: number;
  invertedPairs: number;
  negBalance: number;
  isListMarkerOnly: boolean;
} {
  const normMatches = text.match(/\([^()]*\)|\[[^\[\]]*\]|«[^«»]*»/g);
  const invMatches = text.match(/\)[^()]*\(|\]\[|»[^«»]*«/g);
  const isListMarkerOnly =
    /^\s*(?:\d{1,2}|[\u0660-\u0669]{1,2}|[أ-ي]|[a-zA-Z])\)\s/.test(text) &&
    !text.includes('(');

  let bal = 0;
  let negBalance = 0;
  for (const ch of text) {
    if (ch === '(' || ch === '[' || ch === '«') bal++;
    else if (ch === ')' || ch === ']' || ch === '»') {
      bal--;
      if (bal < 0) negBalance++;
    }
  }
  return {
    normalPairs: normMatches ? normMatches.length : 0,
    invertedPairs: invMatches ? invMatches.length : 0,
    negBalance: isListMarkerOnly ? 0 : negBalance,
    isListMarkerOnly,
  };
}

function fixArabicParenthesisBalance(lines: PdfExtractedLine[]): void {
  let pageNormalPairs = 0;
  let pageInvertedPairs = 0;
  let pageUnclosedFlipScore = 0;

  for (const line of lines) {
    if (!line.hasArabic) continue;
    const stats = measureLineBracketStats(line.text);
    pageNormalPairs += stats.normalPairs;
    pageInvertedPairs += stats.invertedPairs;
    if (stats.normalPairs === 0 && stats.invertedPairs === 0) {
      pageUnclosedFlipScore += stats.negBalance;
    }
  }

  const mirrorEntirePage = pageInvertedPairs > pageNormalPairs || (pageNormalPairs === 0 && pageUnclosedFlipScore > 0);

  for (const line of lines) {
    if (!line.hasArabic) continue;
    if (mirrorEntirePage) {
      line.text = swapMirroredBrackets(line.text);
      continue;
    }
    const stats = measureLineBracketStats(line.text);
    if (!stats.isListMarkerOnly && (stats.invertedPairs > stats.normalPairs || (stats.normalPairs === 0 && stats.negBalance > 0))) {
      line.text = swapMirroredBrackets(line.text);
    }
  }
}

interface RawGlyphItem {
  text: string;
  x: number;
  y: number;
  w: number;
  fontSize: number;
  isBold: boolean;
  isDiacriticOnly: boolean;
  isSpaceOnly: boolean;
}

interface LineCluster {
  baseY: number;
  y: number;
  items: RawGlyphItem[];
}

function shouldInsertGapSpace(prevText: string, currText: string, gapPx: number, fontSize: number): boolean {
  if (!prevText || !currText) return false;
  if (/\s$/.test(prevText) || /^\s/.test(currText)) return false;
  if (ARABIC_DIACRITIC_ONLY_REGEX.test(currText.trim())) return false;

  const spaceThreshold = Math.max(1.8, fontSize * 0.17);
  if (gapPx <= spaceThreshold) return false;

  if (/^[0-9\u0660-\u0669]$/.test(prevText.slice(-1)) && /^[0-9\u0660-\u0669]$/.test(currText[0]) && gapPx < fontSize * 0.25) {
    return false;
  }

  return true;
}

const STRONG_LTR_ITEM_REGEX = /[A-Za-z0-9\u0660-\u0669]/;
const DATE_OR_NUM_BRIDGE_REGEX = /^[/\-.,:%]+$/;

function classifyGlyphScript(text: string): 'rtl' | 'ltr' | 'neutral' {
  const hasAr = ARABIC_CHAR_REGEX.test(text);
  const hasLtrOrNum = STRONG_LTR_ITEM_REGEX.test(text);
  if (hasAr && !hasLtrOrNum) return 'rtl';
  if (hasLtrOrNum && !hasAr) return 'ltr';
  if (hasAr) return 'rtl';
  return 'neutral';
}

interface OrderedRunUnit {
  x: number;
  w: number;
  fontSize: number;
  isBold: boolean;
  text: string;
  isSpaceOnly: boolean;
}

function groupRtlVisualUnits(visibleOrSpaceItems: RawGlyphItem[]): OrderedRunUnit[] {
  // Sort left-to-right first so contiguous visual LTR glyph tokens (Latin words, numbers, Hijri/Gregorian dates)
  // are fused left-to-right before arranging all units Right-to-Left on the Arabic line.
  const ltrSorted = visibleOrSpaceItems.map((it) => ({ ...it })).sort((a, b) => a.x - b.x);
  const units: OrderedRunUnit[] = [];

  let i = 0;
  while (i < ltrSorted.length) {
    const cur = ltrSorted[i];
    if (cur.isSpaceOnly) {
      units.push({
        x: cur.x,
        w: cur.w,
        fontSize: cur.fontSize,
        isBold: cur.isBold,
        text: cur.text,
        isSpaceOnly: true,
      });
      i++;
      continue;
    }

    const curScript = classifyGlyphScript(cur.text);
    if (curScript !== 'ltr') {
      units.push({
        x: cur.x,
        w: cur.w,
        fontSize: cur.fontSize,
        isBold: cur.isBold,
        text: cur.text,
        isSpaceOnly: false,
      });
      i++;
      continue;
    }

    // Group contiguous visual LTR tokens + small numeric bridge separators (/ - . : , %)
    let combinedText = cur.text;
    let groupMinX = cur.x;
    let groupMaxX = cur.x + cur.w;
    let maxFont = cur.fontSize;
    let allBold = cur.isBold;
    let j = i + 1;

    while (j < ltrSorted.length) {
      const next = ltrSorted[j];
      if (next.isSpaceOnly) {
        // Peek ahead past space to see if another strong LTR token continues an English phrase/date
        const peek = ltrSorted[j + 1];
        if (peek && !peek.isSpaceOnly && classifyGlyphScript(peek.text) === 'ltr') {
          const gapAcrossSpace = peek.x - groupMaxX;
          if (gapAcrossSpace <= Math.max(maxFont, peek.fontSize) * 1.45) {
            combinedText += ' ' + peek.text;
            groupMaxX = Math.max(groupMaxX, peek.x + peek.w);
            maxFont = Math.max(maxFont, peek.fontSize);
            allBold = allBold && peek.isBold;
            j += 2;
            continue;
          }
        }
        break;
      }

      const nextScript = classifyGlyphScript(next.text);
      const gap = next.x - groupMaxX;
      if (gap > Math.max(maxFont, next.fontSize) * 1.35) {
        break;
      }

      if (nextScript === 'ltr') {
        const needsSpace =
          shouldInsertGapSpace(combinedText, next.text, gap, Math.max(maxFont, next.fontSize));
        combinedText += (needsSpace ? ' ' : '') + next.text;
        groupMaxX = Math.max(groupMaxX, next.x + next.w);
        maxFont = Math.max(maxFont, next.fontSize);
        allBold = allBold && next.isBold;
        j++;
        continue;
      }

      if (nextScript === 'neutral' && DATE_OR_NUM_BRIDGE_REGEX.test(next.text.trim())) {
        const after = ltrSorted[j + 1];
        if (after && !after.isSpaceOnly && classifyGlyphScript(after.text) === 'ltr' && after.x - (next.x + next.w) <= Math.max(maxFont, after.fontSize) * 1.1) {
          combinedText += next.text.trim() + after.text;
          groupMaxX = Math.max(groupMaxX, after.x + after.w);
          maxFont = Math.max(maxFont, after.fontSize);
          allBold = allBold && after.isBold;
          j += 2;
          continue;
        }
      }

      break;
    }

    units.push({
      x: groupMinX,
      w: Math.max(0, groupMaxX - groupMinX),
      fontSize: maxFont,
      isBold: allBold,
      text: combinedText,
      isSpaceOnly: false,
    });
    i = j;
  }

  // Sort units Right-to-Left by right edge for Arabic lines
  units.sort((a, b) => (b.x + b.w) - (a.x + a.w));
  return units;
}

function assembleLineItems(cluster: LineCluster, pageWidth: number, medianSize: number): PdfExtractedLine | null {
  const rawItems = cluster.items;
  if (rawItems.length === 0) return null;

  const combinedProbe = rawItems.map((it) => it.text).join('');
  const hasArabic = ARABIC_CHAR_REGEX.test(combinedProbe);

  const visibleOrSpaceItems = rawItems.filter((it) => !it.isDiacriticOnly);
  const glyphItems = visibleOrSpaceItems.filter((it) => !it.isSpaceOnly);
  const diacriticItems = rawItems.filter((it) => it.isDiacriticOnly);

  if (glyphItems.length === 0) return null;

  const baseCopy = visibleOrSpaceItems.map((it) => ({ ...it }));
  const glyphsForDiacritics = baseCopy.filter((it) => !it.isSpaceOnly);

  if (diacriticItems.length > 0 && glyphsForDiacritics.length > 0) {
    for (const d of diacriticItems) {
      const diacStr = d.text.trim();
      const dCenter = d.x + d.w / 2;
      let bestTarget: RawGlyphItem | null = null;
      let bestScore = Infinity;

      if (hasArabic && diacStr === '\u064B') {
        for (const b of glyphsForDiacritics) {
          const bRightEdge = b.x + b.w;
          const tailChar = b.text.trim().slice(-1);
          const isTanwinHost = /[اأإآىةء]/.test(tailChar);
          if (isTanwinHost && b.x >= d.x - 1.5 && b.x - d.x <= Math.max(5.5, b.fontSize * 0.36)) {
            const dist = Math.abs(b.x - d.x);
            if (dist < bestScore) {
              bestScore = dist;
              bestTarget = b;
            }
          }
          if (isTanwinHost && dCenter >= b.x - 1.5 && dCenter <= bRightEdge + 1.5) {
            bestTarget = b;
            bestScore = 0;
            break;
          }
        }
      }

      if (!bestTarget) {
        bestScore = Infinity;
        for (const b of glyphsForDiacritics) {
          const left = b.x - 1.2;
          const right = b.x + Math.max(b.w, 1) + 1.2;
          if (dCenter >= left && dCenter <= right) {
            const dist = Math.abs(dCenter - (b.x + b.w / 2));
            if (dist < bestScore) {
              bestScore = dist;
              bestTarget = b;
            }
          }
        }
      }

      if (!bestTarget) {
        bestScore = Infinity;
        for (const b of glyphsForDiacritics) {
          const dist = Math.min(
            Math.abs(dCenter - b.x),
            Math.abs(dCenter - (b.x + b.w)),
            Math.abs(dCenter - (b.x + b.w / 2))
          );
          if (dist < bestScore && dist <= Math.max(6, b.fontSize * 0.65)) {
            bestScore = dist;
            bestTarget = b;
          }
        }
      }

      if (bestTarget) {
        bestTarget.text = canonicalizeArabicDiacriticsOrder(`${bestTarget.text}${diacStr}`);
      }
    }
  }

  const orderedUnits: OrderedRunUnit[] = hasArabic
    ? groupRtlVisualUnits(baseCopy)
    : baseCopy
        .map((it) => ({
          x: it.x,
          w: it.w,
          fontSize: it.fontSize,
          isBold: it.isBold,
          text: it.text,
          isSpaceOnly: it.isSpaceOnly,
        }))
        .sort((a, b) => a.x - b.x);

  const nonSpaceUnits = orderedUnits.filter((it) => !it.isSpaceOnly);
  if (nonSpaceUnits.length === 0) return null;

  let assembled = '';
  let minX = Infinity;
  let maxX = -Infinity;
  let lastGlyph: OrderedRunUnit | null = null;
  let pendingExplicitSpace = false;

  // Track horizontal column segments for PDF table reconstruction
  const segments: PdfLineSegment[] = [];
  let segText = '';
  let segMinX = Infinity;
  let segMaxX = -Infinity;

  for (const item of orderedUnits) {
    if (item.isSpaceOnly) {
      if (lastGlyph) {
        pendingExplicitSpace = true;
      }
      continue;
    }

    if (item.x < minX) minX = item.x;
    if (item.x + item.w > maxX) maxX = item.x + item.w;

    if (!lastGlyph) {
      assembled = item.text;
      segText = item.text;
      segMinX = item.x;
      segMaxX = item.x + item.w;
      lastGlyph = item;
      pendingExplicitSpace = false;
      continue;
    }

    const gap = hasArabic
      ? lastGlyph.x - (item.x + item.w)
      : item.x - (lastGlyph.x + lastGlyph.w);

    const maxItemFont = Math.max(lastGlyph.fontSize, item.fontSize);
    const isWideColumnGap = gap > maxItemFont * 2.75;
    const needsSpace =
      pendingExplicitSpace ||
      shouldInsertGapSpace(assembled, item.text, gap, maxItemFont);

    if (isWideColumnGap) {
      if (segText.trim()) {
        segments.push({ text: segText.trim(), minX: segMinX, maxX: segMaxX });
      }
      segText = item.text;
      segMinX = item.x;
      segMaxX = item.x + item.w;
    } else {
      segText += (needsSpace && !/\s$/.test(segText) && !/^\s/.test(item.text) ? ' ' : '') + item.text;
      segMinX = Math.min(segMinX, item.x);
      segMaxX = Math.max(segMaxX, item.x + item.w);
    }

    if (isWideColumnGap && !/\s$/.test(assembled) && !/^\s/.test(item.text)) {
      assembled += ' \u00A0\u00A0 ' + item.text;
    } else if (needsSpace && !/\s$/.test(assembled) && !/^\s/.test(item.text)) {
      assembled += ' ' + item.text;
    } else {
      assembled += item.text;
    }

    lastGlyph = item;
    pendingExplicitSpace = false;
  }

  if (segText.trim()) {
    segments.push({ text: segText.trim(), minX: segMinX, maxX: segMaxX });
  }

  let cleaned = canonicalizeArabicDiacriticsOrder(assembled)
    .replace(/\s+([\u064B-\u065F\u0670])/g, '$1')
    .replace(/[^\S\u00A0]{2,}/g, ' ')
    .trim();

  if (hasArabic) {
    cleaned = repairRtlTokenArtifacts(cleaned);
    for (const s of segments) {
      s.text = repairRtlTokenArtifacts(canonicalizeArabicDiacriticsOrder(s.text)).trim();
    }
  }

  if (!cleaned) return null;

  const maxItemSize = Math.max(...nonSpaceUnits.map((it) => it.fontSize));
  const boldWeightChars = nonSpaceUnits.reduce((sum, it) => sum + (it.isBold ? it.text.trim().length : 0), 0);
  const totalTextChars = nonSpaceUnits.reduce((sum, it) => sum + it.text.trim().length, 0);
  const allBold = totalTextChars > 0 && boldWeightChars / totalTextChars >= 0.72;

  const lineCenterX = (minX + maxX) / 2;
  const lineWidth = Math.max(0, maxX - minX);
  const isCentered =
    pageWidth > 0 &&
    lineWidth < pageWidth * 0.68 &&
    Math.abs(lineCenterX - pageWidth / 2) <= pageWidth * 0.095;

  let align: 'right' | 'center' | 'left' | 'justify' = hasArabic ? 'right' : 'left';
  if (isCentered) {
    align = 'center';
  } else if (hasArabic && pageWidth > 0 && lineWidth < pageWidth * 0.5 && maxX < pageWidth * 0.56) {
    align = 'left';
  } else if (!hasArabic && pageWidth > 0 && lineWidth < pageWidth * 0.5 && minX > pageWidth * 0.44) {
    align = 'right';
  }

  let headingLevel: 0 | 1 | 2 | 3 = 0;
  if (maxItemSize >= medianSize + 5.2 && cleaned.length <= 150) {
    headingLevel = 1;
  } else if (maxItemSize >= medianSize + 2.6 && cleaned.length <= 150) {
    headingLevel = 2;
  } else if (allBold && (isCentered || lineWidth < pageWidth * 0.62 || /:\s*$/.test(cleaned)) && cleaned.length <= 95 && segments.length <= 1) {
    headingLevel = 3;
  }

  const isHeading = headingLevel > 0;

  return {
    y: cluster.y,
    minX: Number.isFinite(minX) ? minX : 0,
    maxX: Number.isFinite(maxX) ? maxX : 0,
    fontSize: maxItemSize,
    isBold: allBold,
    hasArabic,
    isHeading,
    headingLevel,
    isCentered,
    align,
    text: cleaned,
    segments: segments.length > 1 ? segments : undefined,
  };
}

function shouldStartNewParagraph(prev: PdfExtractedLine, curr: PdfExtractedLine, contentMaxWidth: number): boolean {
  if (prev.hasArabic !== curr.hasArabic) return true;
  if (prev.isHeading || curr.isHeading) return true;
  if (prev.isCentered || curr.isCentered) return true;
  if (prev.align !== curr.align) return true;
  if (Math.abs(prev.fontSize - curr.fontSize) >= 2.2) return true;
  if (prev.isBold !== curr.isBold) return true;

  // Keep standalone page footer/header lines isolated so they never merge into adjacent paragraphs
  if (/^(?:الصفحة|صفحة|Page)\s+\d+/i.test(curr.text.trim()) || /^(?:الصفحة|صفحة|Page)\s+\d+/i.test(prev.text.trim())) {
    return true;
  }

  const dy = prev.y - curr.y;
  const expectedLineStep = Math.max(prev.fontSize, curr.fontSize) * 1.95;
  if (dy > expectedLineStep) return true;

  const prevTrim = prev.text.trim();
  const currTrim = curr.text.trim();

  if (
    /^(?:\d{1,2}[\.\-\)](?:\s|$)|[\u0660-\u0669]{1,2}[\.\-\)](?:\s|$)|[\u2022\u25CF\u25CB\u25AA\u25AB\u2756\u25C4\u2713\-\*•○]|(?:أولاً|ثانياً|ثالثاً|رابعاً|خامساً|سادساً|سابعاً|ثامناً|تاسعاً|عاشراً|المادة|البند|الموضوع|الخلاصة|الطلبات|بناءً\s+على)\s*[:\-]?)/i.test(
      currTrim
    )
  ) {
    return true;
  }

  if (/:\s*$/.test(prevTrim)) return true;

  const prevWidth = Math.max(0, prev.maxX - prev.minX);
  const looksVisuallyShort = contentMaxWidth > 0 && prevWidth < contentMaxWidth * 0.64;
  if (looksVisuallyShort && /[.!؟؛:\)]$/.test(prevTrim)) {
    return true;
  }

  return false;
}

export function extractLinesFromPdfTextContent(
  textContent: { items: any[] },
  pageWidth: number = 595
): { lines: PdfExtractedLine[]; totalChars: number; medianSize: number; rawCombined: string } {
  const rawGlyphs: RawGlyphItem[] = [];
  const fontSizes: number[] = [];
  let totalChars = 0;
  let rawCombined = '';

  for (const item of textContent.items || []) {
    if (!item || typeof item.str !== 'string') continue;
    const normalized = normalizePdfGlyphText(item.str);
    const w = Math.abs(Number(item.width) || 0);
    const isSpaceOnly = !normalized.trim();

    if (isSpaceOnly && w <= 0.15) continue;

    const x = Number(item.transform?.[4]) || 0;
    const y = Number(item.transform?.[5]) || 0;
    const fontSize = Math.max(7, Math.round(Math.abs(item.transform?.[0] || item.height || 12) * 10) / 10);
    const fontName = String(item.fontName || '').toLowerCase();
    const isBold = /bold|black|heavy|semibold|medi|demi/.test(fontName);
    const trimmed = normalized.trim();
    const isDiacriticOnly = !isSpaceOnly && ARABIC_DIACRITIC_ONLY_REGEX.test(trimmed);

    if (!isSpaceOnly) {
      totalChars += trimmed.length;
      fontSizes.push(fontSize);
      rawCombined += trimmed + ' ';
    }

    rawGlyphs.push({
      text: isSpaceOnly ? ' ' : normalized,
      x,
      y,
      w,
      fontSize,
      isBold,
      isDiacriticOnly,
      isSpaceOnly,
    });
  }

  if (rawGlyphs.length === 0) {
    return { lines: [], totalChars: 0, medianSize: 12, rawCombined: '' };
  }

  fontSizes.sort((a, b) => a - b);
  const medianSize = fontSizes[Math.floor(fontSizes.length / 2)] || 12;

  rawGlyphs.sort((a, b) => b.y - a.y);
  const clusters: LineCluster[] = [];

  for (const glyph of rawGlyphs) {
    // Tighter tolerance anchored on baseY so adjacent vertical lines (e.g. footer vs signature) never merge
    const tol = glyph.isDiacriticOnly
      ? Math.max(3.2, glyph.fontSize * 0.42)
      : Math.max(1.6, glyph.fontSize * 0.22);

    let matchedCluster: LineCluster | null = null;
    for (let idx = clusters.length - 1; idx >= Math.max(0, clusters.length - 8); idx--) {
      if (Math.abs(clusters[idx].baseY - glyph.y) <= tol) {
        matchedCluster = clusters[idx];
        break;
      }
    }
    if (matchedCluster) {
      matchedCluster.items.push(glyph);
      if (!glyph.isDiacriticOnly) {
        const nonDiacCount = matchedCluster.items.filter((i) => !i.isDiacriticOnly).length;
        matchedCluster.y = (matchedCluster.y * (nonDiacCount - 1) + glyph.y) / nonDiacCount;
      }
    } else {
      clusters.push({
        baseY: glyph.y,
        y: glyph.y,
        items: [glyph],
      });
    }
  }

  clusters.sort((a, b) => b.y - a.y);

  const lines: PdfExtractedLine[] = [];
  for (const cluster of clusters) {
    const assembled = assembleLineItems(cluster, pageWidth, medianSize);
    if (assembled) {
      lines.push(assembled);
    }
  }

  fixArabicParenthesisBalance(lines);
  return { lines, totalChars, medianSize, rawCombined };
}

/**
 * Assesses whether extracted PDF text is clean digital text, empty (scanned image),
 * or corrupted due to a bad OCR layer / damaged ToUnicode font CMap.
 */
export function assessPdfPageTextQuality(
  lines: PdfExtractedLine[],
  totalChars: number,
  rawCombined: string = ''
): PdfTextQualityAssessment {
  if (totalChars < 5 || lines.length === 0) {
    return {
      isEmpty: true,
      isCorrupted: false,
      reason: 'صفحة ممسوحة ضوئياً لا تحتوي على نص مباشر',
      score: 0,
    };
  }

  const joined = lines.map((l) => l.text).join(' ');
  let penalty = 0;
  const reasons: string[] = [];

  // 1. Replacement characters or unmapped PUA symbols
  if (/\uFFFD|[\uE000-\uF8FF]/.test(joined) || /\uFFFD/.test(rawCombined)) {
    penalty += 45;
    reasons.push('رموز ترميز غير مقروءة');
  }

  // 2. Impossible repeated Arabic consonant runs (e.g. "حيثثثثت الثثثثن" from bad OCR/ToUnicode)
  const impossibleRepeatMatches = joined.match(
    /([ثشصضطظعغجحخقكزذئؤ])\1{2,}|([\u0621-\u063F\u0641-\u064A])\2{3,}/g
  );
  if (impossibleRepeatMatches && impossibleRepeatMatches.length > 0) {
    penalty += Math.min(80, impossibleRepeatMatches.length * 32);
    reasons.push('تكرارات حروف غير صالحة من طبقة OCR أو خط معطوب');
  }

  // 3. Fragmented 1-2 letter isolated Arabic noise tokens (e.g. "ا دعئثثثثت ع دثثثثع ن")
  const tokens = joined
    .split(/\s+/)
    .map((t) => t.replace(/^[\(\)\[\]«»"':،؛.!?\-]+|[\(\)\[\]«»"':،؛.!?\-]+$/g, ''))
    .filter((t) => t.length > 0);

  if (tokens.length >= 10) {
    const arabicTokens = tokens.filter((t) => ARABIC_CHAR_REGEX.test(t));
    if (arabicTokens.length >= 8) {
      let brokenShortCount = 0;
      for (const tok of arabicTokens) {
        const bare = tok.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
        if (bare.length > 0 && bare.length <= 2 && !VALID_SHORT_ARABIC_WORDS.has(bare)) {
          brokenShortCount++;
        }
      }
      const brokenRatio = brokenShortCount / arabicTokens.length;
      if (brokenRatio >= 0.22) {
        penalty += Math.round(brokenRatio * 140);
        reasons.push('تقطع وتجزؤ شديد في الكلمات العربية');
      }
    }
  }

  // 4. Severe known OCR garbling combinations
  const severeOcrPatterns = joined.match(/املذل|تاتع\s+ح\s+م|مسعذ|تشأن\s+دلي|حيثث|الثث|ثثثث/g);
  if (severeOcrPatterns && severeOcrPatterns.length >= 2) {
    penalty += Math.min(60, severeOcrPatterns.length * 20);
    reasons.push('أخطاء تعرف ضوئي (OCR) متكررة في النص');
  }

  const score = Math.max(0, 100 - penalty);
  return {
    isEmpty: false,
    isCorrupted: penalty >= 40,
    reason: reasons.join('، '),
    score,
  };
}

const BULLET_LIST_PREFIX_REGEX = /^([\u2022\u25CF\u25CB\u25AA\u25AB\u2756\u25C4\u2713•○●▪▫❖►]|[-*])\s+(.+)$/;
const NUMBERED_LIST_PREFIX_REGEX = /^([0-9\u0660-\u0669]{1,3})([.)])\s+(.+)$/;

function parseArabicOrWesternInt(numStr: string): number {
  const western = numStr.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  const parsed = parseInt(western, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export function buildEditableHtmlFromPdfLines(lines: PdfExtractedLine[]): string {
  if (lines.length === 0) return '';

  const lineWidths = lines.map((l) => Math.max(0, l.maxX - l.minX)).sort((a, b) => a - b);
  const contentMaxWidth = lineWidths.length > 0 ? lineWidths[Math.floor(lineWidths.length * 0.9)] : 450;

  const htmlBlocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const startLine = lines[i];

    // 1. Multi-column tabular rows detection (>= 2 consecutive lines with multiple separated columns)
    if (startLine.segments && startLine.segments.length >= 2) {
      let tableEnd = i + 1;
      const baseCols = startLine.segments.length;
      while (tableEnd < lines.length) {
        const nextRow = lines[tableEnd];
        const dy = lines[tableEnd - 1].y - nextRow.y;
        if (
          nextRow.segments &&
          nextRow.segments.length >= 2 &&
          Math.abs(nextRow.segments.length - baseCols) <= 1 &&
          dy <= Math.max(lines[tableEnd - 1].fontSize, nextRow.fontSize) * 3.4
        ) {
          tableEnd++;
        } else {
          break;
        }
      }

      if (tableEnd - i >= 2) {
        const tableRows = lines.slice(i, tableEnd);
        const colCount = Math.max(...tableRows.map((r) => r.segments?.length || 1));
        const isRtl = startLine.hasArabic;
        const dirAttr = isRtl ? 'rtl' : 'ltr';
        let tableHtml = `<table dir="${dirAttr}" style="border-collapse: collapse; width: 100%; margin: 10px 0;"><tbody>`;
        tableRows.forEach((row, rIdx) => {
          const segs = row.segments || [{ text: row.text, minX: row.minX, maxX: row.maxX }];
          tableHtml += '<tr>';
          for (let c = 0; c < colCount; c++) {
            const cellText = escapePdfHtmlText(segs[c]?.text || '');
            const isHdr = rIdx === 0 && row.isBold;
            const bg = isHdr ? ' background-color: #f1f5f9; font-weight: bold;' : '';
            tableHtml += `<td dir="${dirAttr}" style="border: 1px solid #cbd5e1; padding: 6px 8px; text-align: ${isRtl ? 'right' : 'left'};${bg}">${cellText || '<br>'}</td>`;
          }
          tableHtml += '</tr>';
        });
        tableHtml += '</tbody></table>';
        htmlBlocks.push(tableHtml);
        i = tableEnd;
        continue;
      }
    }

    // 2. Headings hierarchy (H1 / H2 / H3)
    if (startLine.isHeading) {
      const safe = escapePdfHtmlText(startLine.text);
      const tag = startLine.headingLevel === 1 ? 'h1' : startLine.headingLevel === 3 ? 'h3' : 'h2';
      const dir = startLine.hasArabic ? 'rtl' : 'ltr';
      const alignStyle =
        startLine.align !== (startLine.hasArabic ? 'right' : 'left')
          ? ` style="text-align: ${startLine.align};"`
          : '';
      htmlBlocks.push(`<${tag} dir="${dir}"${alignStyle}><strong>${safe}</strong></${tag}>`);
      i++;
      continue;
    }

    // 3. Bullet List (<ul>)
    const bulletMatch = startLine.text.trim().match(BULLET_LIST_PREFIX_REGEX);
    if (bulletMatch) {
      const listItems: string[] = [];
      const dir = startLine.hasArabic ? 'rtl' : 'ltr';
      let j = i;
      while (j < lines.length) {
        const curLine = lines[j];
        const m = curLine.text.trim().match(BULLET_LIST_PREFIX_REGEX);
        if (!m) break;
        let itemText = m[2].trim();
        let k = j + 1;
        while (k < lines.length) {
          const contLine = lines[k];
          if (
            contLine.isHeading ||
            contLine.segments?.length ||
            BULLET_LIST_PREFIX_REGEX.test(contLine.text.trim()) ||
            NUMBERED_LIST_PREFIX_REGEX.test(contLine.text.trim()) ||
            shouldStartNewParagraph(lines[k - 1], contLine, contentMaxWidth)
          ) {
            break;
          }
          itemText += ' ' + contLine.text.trim();
          k++;
        }
        const cleanedItem = itemText
          .replace(/[^\S\u00A0]+/g, ' ')
          .replace(/([0-9\u0660-\u0669])\s*([\/\-])\s*(?=[0-9\u0660-\u0669])/g, '$1$2')
          .trim();
        listItems.push(`<li dir="${dir}">${escapePdfHtmlText(cleanedItem)}</li>`);
        j = k;
      }
      htmlBlocks.push(`<ul dir="${dir}">${listItems.join('')}</ul>`);
      i = j;
      continue;
    }

    // 4. Numbered List (<ol>) when >= 2 sequential numbered lines or dot-numbered item
    const numMatch = startLine.text.trim().match(NUMBERED_LIST_PREFIX_REGEX);
    const nextNumLineMatch = lines[i + 1]?.text.trim().match(NUMBERED_LIST_PREFIX_REGEX);
    if (numMatch && (numMatch[2] === '.' || Boolean(nextNumLineMatch))) {
      const listItems: string[] = [];
      const dir = startLine.hasArabic ? 'rtl' : 'ltr';
      const startNum = parseArabicOrWesternInt(numMatch[1]);
      let j = i;
      while (j < lines.length) {
        const curLine = lines[j];
        const m = curLine.text.trim().match(NUMBERED_LIST_PREFIX_REGEX);
        if (!m) break;
        let itemText = m[3].trim();
        let k = j + 1;
        while (k < lines.length) {
          const contLine = lines[k];
          if (
            contLine.isHeading ||
            contLine.segments?.length ||
            BULLET_LIST_PREFIX_REGEX.test(contLine.text.trim()) ||
            NUMBERED_LIST_PREFIX_REGEX.test(contLine.text.trim()) ||
            shouldStartNewParagraph(lines[k - 1], contLine, contentMaxWidth)
          ) {
            break;
          }
          itemText += ' ' + contLine.text.trim();
          k++;
        }
        const cleanedItem = itemText
          .replace(/[^\S\u00A0]+/g, ' ')
          .replace(/([0-9\u0660-\u0669])\s*([\/\-])\s*(?=[0-9\u0660-\u0669])/g, '$1$2')
          .trim();
        listItems.push(`<li dir="${dir}">${escapePdfHtmlText(cleanedItem)}</li>`);
        j = k;
      }
      const startAttr = startNum > 1 ? ` start="${startNum}"` : '';
      htmlBlocks.push(`<ol dir="${dir}"${startAttr}>${listItems.join('')}</ol>`);
      i = j;
      continue;
    }

    // 5. Standard Paragraph grouping
    const groupTexts: string[] = [startLine.text];
    let prevLine = startLine;
    let j = i + 1;

    while (j < lines.length) {
      const nextLine = lines[j];
      if (nextLine.segments && nextLine.segments.length >= 2) break;
      if (shouldStartNewParagraph(prevLine, nextLine, contentMaxWidth)) {
        break;
      }
      groupTexts.push(nextLine.text);
      prevLine = nextLine;
      j++;
    }

    const joinedText = groupTexts
      .join(' ')
      .replace(/[^\S\u00A0]+/g, ' ')
      .replace(/([0-9\u0660-\u0669])\s*([\/\-])\s*(?=[0-9\u0660-\u0669])/g, '$1$2')
      .trim();

    if (joinedText) {
      const safe = escapePdfHtmlText(joinedText);
      const dir = startLine.hasArabic ? 'rtl' : 'ltr';
      const defaultAlign = dir === 'rtl' ? 'right' : 'left';
      const isMultiLineBody = groupTexts.length >= 3 && startLine.align === defaultAlign && joinedText.length > 140;
      const effectiveAlign = isMultiLineBody ? 'justify' : startLine.align;
      const alignStyle = effectiveAlign !== defaultAlign ? ` style="text-align: ${effectiveAlign};"` : '';
      const inner = startLine.isBold ? `<strong>${safe}</strong>` : safe;
      htmlBlocks.push(`<p dir="${dir}"${alignStyle}>${inner}</p>`);
    }

    i = j;
  }

  return htmlBlocks.join('');
}

async function renderPdfPageToJpeg(page: any, maxWidthPx = 1400): Promise<{ dataUrl: string; base64: string }> {
  const baseViewport = page.getViewport({ scale: 1 });
  const targetScale = baseViewport.width > 0 ? Math.min(1.85, Math.max(1.25, maxWidthPx / baseViewport.width)) : 1.5;
  const hiViewport = page.getViewport({ scale: targetScale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(hiViewport.width);
  canvas.height = Math.round(hiViewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة لوحة الرسم لصفحة PDF.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: hiViewport }).promise;
  const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  return { dataUrl, base64 };
}

async function checkServerAiAvailability(): Promise<boolean> {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
    const resp = await fetch('/api/health', {
      method: 'GET',
      signal: controller?.signal,
    });
    if (timer) clearTimeout(timer);
    if (!resp.ok) {
      return true;
    }
    const data = await resp.json().catch(() => null);
    if (typeof data?.aiAvailable === 'boolean') {
      return data.aiAvailable;
    }
    return true;
  } catch {
    return true;
  }
}

async function requestBatchPdfOcr(
  batch: Array<{ pageNumber: number; imageBase64: string; mimeType: string }>
): Promise<Map<number, string>> {
  const resp = await fetch('/api/pdf-ocr', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pages: batch }),
  });

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(payload?.error || `فشل استخراج نص PDF (${resp.status})`);
  }

  const resultMap = new Map<number, string>();
  const pages = Array.isArray(payload?.pages) ? payload.pages : [];
  for (const item of pages) {
    const pNum = Number(item?.pageNumber);
    const html = String(item?.html || '').trim();
    if (pNum > 0 && html) {
      resultMap.set(pNum, html);
    }
  }
  return resultMap;
}

class PdfImportSessionManager {
  private sessions = new Map<string, PdfRecoverySession>();
  private listeners = new Set<() => void>();

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  }

  public getSession(sessionId: string | null | undefined): PdfRecoverySession | null {
    if (!sessionId) return null;
    return this.sessions.get(sessionId) || null;
  }

  public createSession(data: Omit<PdfRecoverySession, 'id' | 'isProcessing'>): PdfRecoverySession {
    // Keep only the latest 3 sessions to prevent excessive memory retention on mobile
    if (this.sessions.size >= 3) {
      const oldestKey = this.sessions.keys().next().value;
      if (oldestKey) this.sessions.delete(oldestKey);
    }
    const id = `pdf_rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const session: PdfRecoverySession = {
      ...data,
      id,
      isProcessing: false,
    };
    this.sessions.set(id, session);
    this.notify();
    return session;
  }

  public dismissSession(sessionId: string): void {
    this.sessions.delete(sessionId);
    this.notify();
  }

  public async processNextOcrBatch(
    sessionId: string,
    count = 6
  ): Promise<{ html: string; processedCount: number; error: string | null }> {
    const session = this.sessions.get(sessionId);
    if (!session || session.pendingPageNumbers.length === 0) {
      return { html: '', processedCount: 0, error: null };
    }

    session.isProcessing = true;
    session.lastError = null;
    this.notify();

    const targetPages = session.pendingPageNumbers.slice(0, count);
    const collectedHtml: string[] = [];
    const succeededPages: number[] = [];
    let batchError: string | null = null;
    let pdfDoc: any = null;

    try {
      const aiAvailable = await checkServerAiAvailability();
      if (!aiAvailable) {
        batchError = 'مفتاح Gemini API غير مهيأ في الخادم لقراءة صفحات PDF بالذكاء الاصطناعي. أضف GEMINI_API_KEY من Settings > Secrets، أو استخدم زر عرض الصفحات كصور.';
        session.lastError = batchError;
        return { html: '', processedCount: 0, error: batchError };
      }

      const loadingTask = pdfjsLib.getDocument({ data: session.rawBytes.slice() } as any);
      pdfDoc = await loadingTask.promise;

      for (let i = 0; i < targetPages.length; i += 3) {
        const subPages = targetPages.slice(i, i + 3);
        const ocrInput: Array<{ pageNumber: number; imageBase64: string; mimeType: string }> = [];

        for (const pNum of subPages) {
          const page = await pdfDoc.getPage(pNum);
          const rendered = await renderPdfPageToJpeg(page, 1400);
          ocrInput.push({
            pageNumber: pNum,
            imageBase64: rendered.base64,
            mimeType: 'image/jpeg',
          });
          if (typeof page.cleanup === 'function') page.cleanup();
        }

        const ocrMap = await requestBatchPdfOcr(ocrInput);
        for (const pNum of subPages) {
          const pageHtml = ocrMap.get(pNum);
          if (pageHtml) {
            collectedHtml.push(pageHtml);
            succeededPages.push(pNum);
          }
        }
      }
    } catch (err: any) {
      batchError = err?.message || 'تعذر قراءة الدفعة الحالية من PDF عبر الذكاء الاصطناعي.';
      session.lastError = batchError;
    } finally {
      if (pdfDoc && typeof pdfDoc.destroy === 'function') {
        await pdfDoc.destroy().catch(() => {});
      }
      if (succeededPages.length > 0) {
        const doneSet = new Set(succeededPages);
        session.completedPageNumbers = [...session.completedPageNumbers, ...succeededPages];
        session.pendingPageNumbers = session.pendingPageNumbers.filter((p) => !doneSet.has(p));
      }
      session.isProcessing = false;
      this.notify();
    }

    return {
      html: collectedHtml.join(''),
      processedCount: succeededPages.length,
      error: batchError,
    };
  }

  public async renderRemainingBatchAsImages(
    sessionId: string,
    count = 10
  ): Promise<{ html: string; processedCount: number; error: string | null }> {
    const session = this.sessions.get(sessionId);
    if (!session || session.pendingPageNumbers.length === 0) {
      return { html: '', processedCount: 0, error: null };
    }

    session.isProcessing = true;
    session.lastError = null;
    this.notify();

    const targetPages = session.pendingPageNumbers.slice(0, count);
    const imgBlocks: string[] = [];
    const renderedPages: number[] = [];
    let renderError: string | null = null;
    let pdfDoc: any = null;

    try {
      const loadingTask = pdfjsLib.getDocument({ data: session.rawBytes.slice() } as any);
      pdfDoc = await loadingTask.promise;

      for (const pNum of targetPages) {
        const page = await pdfDoc.getPage(pNum);
        const rendered = await renderPdfPageToJpeg(page, 1300);
        imgBlocks.push(
          `<p dir="rtl" style="text-align: center;"><img src="${rendered.dataUrl}" alt="صفحة PDF ${pNum}" style="max-width: 100%; height: auto; border: 1px solid #cbd5e1; border-radius: 4px;" /></p>`
        );
        renderedPages.push(pNum);
        if (typeof page.cleanup === 'function') page.cleanup();
      }
    } catch (err: any) {
      renderError = err?.message || 'تعذر تحويل صفحات PDF المتبقية إلى صور.';
      session.lastError = renderError;
    } finally {
      if (pdfDoc && typeof pdfDoc.destroy === 'function') {
        await pdfDoc.destroy().catch(() => {});
      }
      if (renderedPages.length > 0) {
        const doneSet = new Set(renderedPages);
        session.completedPageNumbers = [...session.completedPageNumbers, ...renderedPages];
        session.pendingPageNumbers = session.pendingPageNumbers.filter((p) => !doneSet.has(p));
      }
      session.isProcessing = false;
      this.notify();
    }

    return {
      html: imgBlocks.join(''),
      processedCount: renderedPages.length,
      error: renderError,
    };
  }
}

export const pdfImportSessionManager = new PdfImportSessionManager();

function detectPdfPaperSize(widthPt: number, heightPt: number): {
  paperSize: PaperSize;
  orientation: 'portrait' | 'landscape';
} {
  const orientation: 'portrait' | 'landscape' = widthPt > heightPt + 5 ? 'landscape' : 'portrait';
  const shortMm = (Math.min(widthPt, heightPt) * 25.4) / 72;
  const longMm = (Math.max(widthPt, heightPt) * 25.4) / 72;

  const presets: Array<{ id: PaperSize; w: number; h: number }> = [
    { id: 'A4', w: 210, h: 297 },
    { id: 'Letter', w: 215.9, h: 279.4 },
    { id: 'A5', w: 148, h: 210 },
    { id: 'A3', w: 297, h: 420 },
    { id: 'Legal', w: 215.9, h: 355.6 },
    { id: 'Executive', w: 184.15, h: 266.7 },
    { id: 'B4', w: 250, h: 353 },
    { id: 'B5', w: 176, h: 250 },
    { id: 'A6', w: 105, h: 148 },
  ];

  let bestId: PaperSize = 'A4';
  let bestDiff = Infinity;
  for (const p of presets) {
    const diff = Math.abs(shortMm - p.w) + Math.abs(longMm - p.h);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestId = p.id;
    }
  }
  return {
    paperSize: bestDiff <= 20 ? bestId : 'A4',
    orientation,
  };
}

export async function extractRichPdfImportResult(
  pdfDocument: any,
  options?: {
    renderScannedFallback?: boolean;
    enableSmartOcr?: boolean;
    autoOcrLimit?: number;
    sourceArrayBuffer?: ArrayBuffer;
    title?: string;
  }
): Promise<RichPdfImportResult> {
  const renderScannedFallback = options?.renderScannedFallback !== false;
  const enableSmartOcr = options?.enableSmartOcr !== false && typeof window !== 'undefined' && typeof document !== 'undefined';
  const autoOcrLimit = options?.autoOcrLimit ?? 6;
  const numPages = pdfDocument?.numPages || 0;

  interface AnalyzedPage {
    pageNumber: number;
    html: string;
    quality: PdfTextQualityAssessment;
  }

  const analyzedPages: AnalyzedPage[] = [];
  const recoveryPageNums: number[] = [];
  const corruptedPageNums: number[] = [];
  const scannedPageNums: number[] = [];
  let cleanPagesCount = 0;

  // Geometry & typography telemetry across clean digital pages
  let firstViewportWidth = 595;
  let firstViewportHeight = 842;
  let rtlLineCount = 0;
  let ltrLineCount = 0;
  const bodyFontSizes: number[] = [];
  const leftMarginSamplesCm: number[] = [];
  const rightMarginSamplesCm: number[] = [];
  const topMarginSamplesCm: number[] = [];
  const bottomMarginSamplesCm: number[] = [];

  for (let p = 1; p <= numPages; p++) {
    const page = await pdfDocument.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    if (p === 1) {
      firstViewportWidth = viewport.width || 595;
      firstViewportHeight = viewport.height || 842;
    }
    const textContent = await page.getTextContent();
    const { lines, totalChars, rawCombined, medianSize } = extractLinesFromPdfTextContent(textContent, viewport.width || 595);
    const quality = assessPdfPageTextQuality(lines, totalChars, rawCombined);

    if (!quality.isEmpty && !quality.isCorrupted && lines.length > 0) {
      bodyFontSizes.push(medianSize);
      const nonSingleMargins = lines.filter((l) => l.maxX > l.minX);
      if (nonSingleMargins.length > 0) {
        const minPageX = Math.min(...nonSingleMargins.map((l) => l.minX));
        const maxPageX = Math.max(...nonSingleMargins.map((l) => l.maxX));
        const topLineY = Math.max(...nonSingleMargins.map((l) => l.y + l.fontSize));
        const bottomLineY = Math.min(...nonSingleMargins.map((l) => l.y));
        const ptToCm = 2.54 / 72;
        leftMarginSamplesCm.push(Math.max(0.5, Math.min(3.8, minPageX * ptToCm)));
        rightMarginSamplesCm.push(Math.max(0.5, Math.min(3.8, Math.max(0, (viewport.width || 595) - maxPageX) * ptToCm)));
        topMarginSamplesCm.push(Math.max(0.5, Math.min(3.8, Math.max(0, (viewport.height || 842) - topLineY) * ptToCm)));
        bottomMarginSamplesCm.push(Math.max(0.5, Math.min(3.8, Math.max(0, bottomLineY) * ptToCm)));
      }
      for (const l of lines) {
        if (l.hasArabic) rtlLineCount++;
        else ltrLineCount++;
      }
    }

    if (quality.isEmpty) {
      scannedPageNums.push(p);
      recoveryPageNums.push(p);
      analyzedPages.push({ pageNumber: p, html: '', quality });
    } else if (quality.isCorrupted) {
      corruptedPageNums.push(p);
      recoveryPageNums.push(p);
      analyzedPages.push({
        pageNumber: p,
        html: buildEditableHtmlFromPdfLines(lines),
        quality,
      });
    } else {
      cleanPagesCount++;
      analyzedPages.push({
        pageNumber: p,
        html: buildEditableHtmlFromPdfLines(lines),
        quality,
      });
    }

    if (typeof page.cleanup === 'function') {
      page.cleanup();
    }
  }

  let recoveredPagesCount = 0;
  let ocrError: string | null = null;
  const completedOcrSet = new Set<number>();

  if (recoveryPageNums.length > 0 && enableSmartOcr) {
    const aiAvailable = await checkServerAiAvailability();
    if (!aiAvailable) {
      ocrError = 'مفتاح Gemini API غير مهيأ في الخادم لقراءة صفحات PDF بالذكاء الاصطناعي. أضف GEMINI_API_KEY من Settings > Secrets لإتاحة القراءة الذكية، أو اعرض الصفحات كصور.';
    } else {
      const autoBatchPages = recoveryPageNums.slice(0, autoOcrLimit);
      try {
        for (let i = 0; i < autoBatchPages.length; i += 3) {
          const subPages = autoBatchPages.slice(i, i + 3);
          const ocrInput: Array<{ pageNumber: number; imageBase64: string; mimeType: string }> = [];

          for (const pNum of subPages) {
            const page = await pdfDocument.getPage(pNum);
            const rendered = await renderPdfPageToJpeg(page, 1400);
            ocrInput.push({
              pageNumber: pNum,
              imageBase64: rendered.base64,
              mimeType: 'image/jpeg',
            });
            if (typeof page.cleanup === 'function') page.cleanup();
          }

          const ocrMap = await requestBatchPdfOcr(ocrInput);
          for (const pNum of subPages) {
            const ocrHtml = ocrMap.get(pNum);
            if (ocrHtml) {
              const target = analyzedPages[pNum - 1];
              if (target) {
                target.html = ocrHtml;
                completedOcrSet.add(pNum);
                recoveredPagesCount++;
              }
            }
          }
        }
      } catch (err: any) {
        ocrError = err?.message || 'تعذر تشغيل القراءة الذكية التلقائية لصفحات PDF.';
        console.warn('Smart PDF OCR notice:', ocrError);
      }
    }
  }

  // Visual scanned fallback for un-OCR'd empty pages (up to first 10 so DOM stays responsive)
  if (renderScannedFallback && typeof document !== 'undefined') {
    let fallbackImagesCount = 0;
    for (const item of analyzedPages) {
      if (item.quality.isEmpty && !completedOcrSet.has(item.pageNumber) && fallbackImagesCount < 10) {
        try {
          const page = await pdfDocument.getPage(item.pageNumber);
          const rendered = await renderPdfPageToJpeg(page, 1200);
          item.html = `<p dir="rtl" style="text-align: center;"><img src="${rendered.dataUrl}" alt="صفحة PDF ${item.pageNumber}" style="max-width: 100%; height: auto; border: 1px solid #cbd5e1; border-radius: 4px;" /></p>`;
          fallbackImagesCount++;
          if (typeof page.cleanup === 'function') page.cleanup();
        } catch (renderErr) {
          console.warn('Scanned PDF page render notice:', renderErr);
        }
      }
    }
  }

  const remainingPendingPages = recoveryPageNums.filter((p) => !completedOcrSet.has(p));
  const finalSections: string[] = [];

  for (const item of analyzedPages) {
    const wasRecovered = completedOcrSet.has(item.pageNumber);
    // Avoid flooding the editor with raw gibberish for remaining corrupted pages when a recovery session is active
    if (item.quality.isCorrupted && !wasRecovered && options?.sourceArrayBuffer && remainingPendingPages.length > 0) {
      continue;
    }
    if (item.html && item.html.trim()) {
      finalSections.push(item.html);
    }
  }

  let sessionId: string | null = null;
  if (remainingPendingPages.length > 0 && typeof window !== 'undefined') {
    let safeRawBytes: Uint8Array | null = null;
    if (options?.sourceArrayBuffer) {
      try {
        if (options.sourceArrayBuffer.byteLength > 0) {
          safeRawBytes = new Uint8Array(options.sourceArrayBuffer).slice();
        }
      } catch {
        safeRawBytes = null;
      }
    }
    if (!safeRawBytes && typeof pdfDocument?.getData === 'function') {
      try {
        const docData = await pdfDocument.getData();
        if (docData && docData.byteLength > 0) {
          safeRawBytes = new Uint8Array(docData).slice();
        }
      } catch {
        safeRawBytes = null;
      }
    }

    if (safeRawBytes && safeRawBytes.byteLength > 0) {
      const session = pdfImportSessionManager.createSession({
        title: options?.title || 'مستند PDF',
        rawBytes: safeRawBytes,
        totalPages: numPages,
        corruptedPageNumbers: corruptedPageNums,
        scannedPageNumbers: scannedPageNums,
        pendingPageNumbers: remainingPendingPages,
        completedPageNumbers: Array.from(completedOcrSet),
        cleanPageCount: cleanPagesCount,
        lastError: ocrError,
      });
      sessionId = session.id;
    }
  }

  // Fallback if all pages were skipped and no clean/recovered text was produced yet
  let finalHtml = finalSections.join('');
  if (!finalHtml.trim() && analyzedPages.length > 0) {
    finalHtml = analyzedPages
      .slice(0, 6)
      .map((p) => p.html)
      .filter(Boolean)
      .join('');
  }

  const { paperSize, orientation } = detectPdfPaperSize(firstViewportWidth, firstViewportHeight);
  const detectedDirection: 'rtl' | 'ltr' = rtlLineCount >= ltrLineCount ? 'rtl' : 'ltr';
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const minOrDefault = (arr: number[], fallback: number) =>
    arr.length > 0 ? round2(Math.min(...arr)) : fallback;
  const extractedMargins =
    leftMarginSamplesCm.length > 0
      ? {
          top: minOrDefault(topMarginSamplesCm, 1.27),
          bottom: minOrDefault(bottomMarginSamplesCm, 1.27),
          left: minOrDefault(leftMarginSamplesCm, 1.27),
          right: minOrDefault(rightMarginSamplesCm, 1.27),
        }
      : undefined;

  const avgBodyPt =
    bodyFontSizes.length > 0
      ? Math.max(10, Math.min(20, Math.round(bodyFontSizes.reduce((a, b) => a + b, 0) / bodyFontSizes.length)))
      : undefined;

  const extractedMetadata: Partial<WordDocumentState> = {
    paperSize,
    orientation,
    direction: detectedDirection,
    textAlign: detectedDirection === 'rtl' ? 'right' : 'left',
    ...(extractedMargins ? { margins: 'custom', customMargins: extractedMargins } : {}),
    ...(avgBodyPt ? { fontSize: avgBodyPt } : {}),
  };

  return {
    html: finalHtml,
    totalPages: numPages,
    cleanPagesCount,
    recoveredPagesCount,
    pendingOcrPagesCount: remainingPendingPages.length,
    sessionId,
    ocrError,
    extractedMetadata,
  };
}

export async function extractFormattedHtmlFromPdfDocument(
  pdfDocument: any,
  options?: { renderScannedFallback?: boolean; enableSmartOcr?: boolean }
): Promise<string> {
  const res = await extractRichPdfImportResult(pdfDocument, options);
  return res.html;
}
