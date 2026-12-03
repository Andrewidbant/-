import React, { useState, useRef, useEffect } from 'react';
import { 
  Shapes, Sigma, Minus, FileText, Stamp, Hash, Link2, ChevronDown 
} from 'lucide-react';

export const InsertTabMergedClean: React.FC = () => {
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // إغلاق القوائم المنسدلة بأمان عند النقر في الخارج
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setActiveDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // دالة الإدراج المباشر في حاوية المحرر النشطة
  const insertContentToEditor = (htmlContent: string) => {
    setActiveDropdown(null);
    const activePage = document.querySelector('.document-page:focus-within, .document-page');
    
    if (activePage) {
      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        const div = document.createElement('div');
        div.innerHTML = htmlContent;
        range.insertNode(div.firstChild!);
      } else {
        activePage.insertAdjacentHTML('beforeend', htmlContent);
      }
    } else {
      console.warn('لم يتم العثور على حاوية المحرر النشطة');
    }
  };

  const toggleDropdown = (name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveDropdown(activeDropdown === name ? null : name);
  };

  return (
    <div 
      ref={containerRef} 
      className="flex items-center gap-1.5 overflow-x-auto px-2 bg-slate-50 border-b border-slate-200 text-xs relative select-none direction-rtl text-right shrink-0 insert-ribbon-container w-full"
      style={{ height: '0.7cm', minHeight: '0.7cm', maxHeight: '0.7cm', scrollbarWidth: 'none' }}
    >
      
      {/* 1. فهرس المحتويات (TOC) */}
      <button
        type="button"
        onClick={() => insertContentToEditor('<div class="toc-block font-bold my-2 p-3 bg-slate-50 border border-slate-200 rounded-md">📑 فهرس المحتويات</div>')}
        className="flex items-center gap-1 px-2 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0 shadow-sm text-slate-700 cursor-pointer font-semibold"
        style={{ height: '0.58cm' }}
        title="إدراج فهرس المحتويات"
      >
        <FileText className="w-3.5 h-3.5 text-blue-600" />
        <span>فهرس (TOC)</span>
      </button>

      {/* 2. أختام وتصاديق */}
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={(e) => toggleDropdown('stamps', e)}
          className="flex items-center gap-1 px-2 bg-white border border-slate-300 rounded hover:bg-slate-100 shadow-sm text-slate-700 cursor-pointer font-semibold"
          style={{ height: '0.58cm' }}
        >
          <Stamp className="w-3.5 h-3.5 text-amber-600" />
          <span>أختام وتصاديق</span>
          <ChevronDown className="w-3 h-3 text-slate-500" />
        </button>
        {activeDropdown === 'stamps' && (
          <div className="absolute top-full right-0 mt-1 bg-white border border-slate-300 rounded-md shadow-xl z-[99999] min-w-[170px] py-1 text-right direction-rtl">
            <div onClick={() => insertContentToEditor('<div style="text-align:center; font-weight:bold; margin:15px; padding:10px; border:2px dashed #b91c1c; border-radius:6px; color:#b91c1c; display:inline-block;">[ختم المحكمة الابتدائي]</div>')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">ختم المحكمة الابتدائي</div>
            <div onClick={() => insertContentToEditor('<div style="text-align:right; font-weight:bold; margin:15px; color:#1d4ed8;">[صورة طبق الأصل]</div>')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">صورة طبق الأصل</div>
            <div onClick={() => insertContentToEditor('<div style="text-align:center; font-weight:bold; margin:15px; padding:8px; border:2px solid #047857; color:#047857;">[تصديق الإدارة القانونية]</div>')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">تصديق الإدارة القانونية</div>
          </div>
        )}
      </div>

      {/* 3. أشكال ورسوم */}
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={(e) => toggleDropdown('shapes', e)}
          className="flex items-center gap-1 px-2 bg-white border border-slate-300 rounded hover:bg-slate-100 shadow-sm text-slate-700 cursor-pointer font-semibold"
          style={{ height: '0.58cm' }}
        >
          <Shapes className="w-3.5 h-3.5 text-blue-600" />
          <span>أشكال ورسوم</span>
          <ChevronDown className="w-3 h-3 text-slate-500" />
        </button>
        {activeDropdown === 'shapes' && (
          <div className="absolute top-full right-0 mt-1 bg-white border border-slate-300 rounded-md shadow-xl z-[99999] min-w-[170px] py-1 text-right direction-rtl">
            <div onClick={() => insertContentToEditor('<hr style="border: 2px solid #2563eb; margin: 10px 0;" />')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">إدراج خط أفقي تفصيلي</div>
            <div onClick={() => insertContentToEditor('<div style="border: 1px dashed #64748b; padding: 10px; margin: 10px 0; border-radius: 4px;">إطار نصي توضيحي</div>')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">إدراج إطار نصي</div>
            <div onClick={() => insertContentToEditor('<div style="background-color: #eff6ff; border-right: 4px solid #2563eb; padding: 10px; margin: 10px 0; border-radius: 4px;"><strong>ملاحظة:</strong> أدخل النص هنا...</div>')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">مربع ملاحظات بارز</div>
          </div>
        )}
      </div>

      {/* 4. رموز خاصة */}
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={(e) => toggleDropdown('symbols', e)}
          className="flex items-center gap-1 px-2 bg-white border border-slate-300 rounded hover:bg-slate-100 shadow-sm text-slate-700 cursor-pointer font-semibold"
          style={{ height: '0.58cm' }}
        >
          <Sigma className="w-3.5 h-3.5 text-indigo-600" />
          <span>رموز خاصة</span>
          <ChevronDown className="w-3 h-3 text-slate-500" />
        </button>
        {activeDropdown === 'symbols' && (
          <div className="absolute top-full right-0 mt-1 bg-white border border-slate-300 rounded-md shadow-xl z-[99999] min-w-[160px] py-1 text-right direction-rtl">
            <div onClick={() => insertContentToEditor(' © ')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">حقوق النشر (©)</div>
            <div onClick={() => insertContentToEditor(' ® ')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">علامة مسجلة (®)</div>
            <div onClick={() => insertContentToEditor(' ™ ')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">علامة تجارية (™)</div>
            <div onClick={() => insertContentToEditor(' § ')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">رمز قانوني (§)</div>
            <div onClick={() => insertContentToEditor(' ⚖️ ')} className="px-3 py-1.5 text-xs hover:bg-slate-100 cursor-pointer text-slate-700">ميزان العدالة (⚖️)</div>
          </div>
        )}
      </div>

      {/* 5. خط فاصل */}
      <button
        type="button"
        onClick={() => insertContentToEditor('<hr style="border: 1px solid #94a3b8; margin: 15px 0;" />')}
        className="flex items-center gap-1 px-2 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0 shadow-sm text-slate-700 cursor-pointer font-semibold"
        style={{ height: '0.58cm' }}
        title="إدراج خط أفقي فاصل"
      >
        <Minus className="w-3.5 h-3.5 text-slate-600" />
        <span>خط فاصل</span>
      </button>

      {/* 6. رأس وتذييل */}
      <button
        type="button"
        onClick={() => insertContentToEditor('<div style="font-size:10px; color:#64748b; border-bottom:1px solid #e2e8f0; margin-bottom:10px; text-align:center;">رأس المستند الرسمي</div>')}
        className="flex items-center gap-1 px-2 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0 shadow-sm text-slate-700 cursor-pointer font-semibold"
        style={{ height: '0.58cm' }}
        title="إدراج رأس وتذييل"
      >
        <FileText className="w-3.5 h-3.5 text-slate-600" />
        <span>رأس وتذييل</span>
      </button>

      {/* 7. ترقيم الصفحات */}
      <button
        type="button"
        onClick={() => insertContentToEditor('<div class="page-footer-number" style="text-align:center; font-size:12px; color:#64748b; margin-top:20px;">صفحة جديدة</div>')}
        className="flex items-center gap-1 px-2 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0 shadow-sm text-slate-700 cursor-pointer font-semibold"
        style={{ height: '0.58cm' }}
        title="إدراج ترقيم تذييل الصفحة"
      >
        <Hash className="w-3.5 h-3.5 text-slate-600" />
        <span>ترقيم</span>
      </button>

      {/* 8. رابط تشعبي */}
      <button
        type="button"
        onClick={() => {
          const url = prompt('أدخل رابط الـ URL:', 'https://');
          if (url) insertContentToEditor(`<a href="${url}" target="_blank" style="color:#2563eb; text-decoration:underline;">رابط مستند</a>`);
        }}
        className="flex items-center gap-1 px-2 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0 shadow-sm text-slate-700 cursor-pointer font-semibold"
        style={{ height: '0.58cm' }}
        title="إدراج رابط تشعبي"
      >
        <Link2 className="w-3.5 h-3.5 text-blue-600" />
        <span>رابط</span>
      </button>

    </div>
  );
};
