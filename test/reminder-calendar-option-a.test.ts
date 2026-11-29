import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('Reminder calendar Cloudflare migration boundary',()=>{
 it('uses the Jalali picker with the D1-backed reminder form and no legacy events',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx');
  expect(page).toContain('cloudflareRemindersApi.create');
  expect(page).toContain('JalaliDateTimePicker');
  expect(page).toContain('setPicker(true)');
  expect(page).not.toContain('reminders-calendar-cell-gregorian');
  expect(page).not.toContain('customs-os:reminder-compose');
  expect(page).not.toContain('supabase');
 });
 it('retains the independent Jalali date picker for future D1-backed screens',()=>{
  const picker=read('src/features/reminders/JalaliDateTimePicker.tsx');
  expect(picker).toContain('getIranCalendarDayInfo');
  expect(picker).toContain('reminders-calendar-picker-day-gregorian');
  expect(picker).toContain('holiday');
 });
 it('keeps annual holiday data bundled locally instead of fetching a runtime API',()=>{
  const holidays=read('src/features/reminders/iranCalendar.ts');
  expect(holidays).toContain('IRAN_OFFICIAL_HOLIDAYS_1405');
  expect(holidays).not.toMatch(/\bfetch\s*\(/);
  expect(holidays).not.toMatch(/axios\./);
 });
});
