import {describe,expect,it} from 'vitest';
import {isoToJalali,jalaliToIso} from '../components/JalaliDateField';

describe('registration license Jalali dates',()=>{
 it('converts Gregorian issuance dates to Jalali for stage 2',()=>{
  expect(isoToJalali('2026-06-15')).toBe('1405/03/25');
 });
 it('converts Jalali dates to ISO dates for D1 storage',()=>{
  expect(jalaliToIso('۱۴۰۵/۰۳/۲۵')).toBe('2026-06-15');
 });
 it('preserves legacy Jalali values without shifting them',()=>{
  expect(isoToJalali('1405/03/25')).toBe('1405/03/25');
 });
 it('rejects invalid Jalali calendar dates',()=>{
  expect(jalaliToIso('1405/12/31')).toBeNull();
 });
});
