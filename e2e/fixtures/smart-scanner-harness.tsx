import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PDFDocument } from 'pdf-lib';
import { PdfDocumentScanner } from '../../src/components/PdfDocumentScanner';
import '../../src/index.css';

const Harness: React.FC = () => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState(false);
  const [scanner, setScanner] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');

  const handleFiles = async (files: File[]) => {
    for (const file of files) {
      try {
        if (file.type === 'application/pdf') {
          const pdf = await PDFDocument.load(await file.arrayBuffer());
          setResult(JSON.stringify({ name: file.name, size: file.size, pages: pdf.getPageCount(), type: file.type }));
        } else {
          setResult(JSON.stringify({ name: file.name, size: file.size, pages: 0, type: file.type }));
        }
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    }
  };

  return (
    <main className="min-h-screen p-4" data-testid="scanner-harness">
      <div className="relative inline-block">
        <button type="button" onClick={() => setMenu((open) => !open)} aria-haspopup="menu" aria-expanded={menu}>
          افزودن فایل یا تصویر
        </button>
        {menu && <div role="menu" className="absolute right-0 top-full z-10 rounded-xl bg-white p-2 shadow-xl">
          <button type="button" role="menuitem" onClick={() => { setMenu(false); inputRef.current?.click(); }}>انتخاب فایل</button>
          <button type="button" role="menuitem" onClick={() => { setMenu(false); setScanner(true); }}>اسکن سند</button>
        </div>}
      </div>
      <input ref={inputRef} type="file" accept="application/pdf,.pdf,image/png,image/jpeg" className="hidden"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files || []);
          event.currentTarget.value = '';
          void handleFiles(files);
        }}/>
      {result && <output data-scan-pdf-result>{result}</output>}
      {error && <output data-scan-error>{error}</output>}
      {scanner && <PdfDocumentScanner
        onCancel={() => setScanner(false)}
        onSelectFile={() => { setScanner(false); inputRef.current?.click(); }}
        onComplete={async (file) => { setScanner(false); await handleFiles([file]); }}
      />}
    </main>
  );
};

createRoot(document.getElementById('root')!).render(<Harness/>);
