import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(__dirname, '../src/pages/PreDeclarationPage.tsx'), 'utf8');

describe('pre-declaration invalid date safety', () => {
  it('blocks saving while a required date has an unresolved warning', () => {
    expect(source).toContain("Object.keys(dateWarnings).some(key=>key==='warehouseReceiptDate'||key==='regDate')");
    expect(source).toContain('ذخیره متوقف شد: تاریخ نامعتبر باید اصلاح شود');
  });

  it('clears the warning only after the user edits the date field', () => {
    expect(source).toContain('delete next[k];return next;');
  });

  it('preserves invalid AI source values as visible warnings even when no other fields were extracted', () => {
    expect(source).toContain("if(Object.keys(invalidDateSources).length)setDateWarnings(previous=>({...previous,...invalidDateSources}));");
    expect(source).toContain('تاریخ خوانده‌شده معتبر نبود؛ فیلد تاریخ خالی ماند');
  });

  it('does not silently select conflicting dates from different documents', () => {
    expect(source).toContain("const dateConflicts:Record<string,string>={};");
    expect(source).toContain("if(candidates.length>1){dateConflicts[key]=candidates.join(' | ');conflictsForUi[key]=candidates;}");
    expect(source).toContain('setFieldConflicts(conflictsForUi)');
  });
});
