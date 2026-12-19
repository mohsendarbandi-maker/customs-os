import {describe,expect,it} from 'vitest';
import {formatJalali,jalaliMonthLength,parseJalali,toJalaliDateValue} from './jalaliDate';

describe('Jalali date handling for pre-declaration',()=>{
 it('converts Gregorian registration-order issue dates to Jalali',()=>{
  expect(toJalaliDateValue('2026-06-15')).toBe('1405/03/25');
 });
 it('preserves and normalizes already-Jalali D1 dates',()=>{
  expect(toJalaliDateValue('۱۴۰۵-۰۹-۱۳')).toBe('1405/09/13');
  expect(toJalaliDateValue('1405/9/13')).toBe('1405/09/13');
 });
 it('supports ISO timestamps without shifting the issue date by timezone',()=>{
  expect(toJalaliDateValue('2026-06-15T00:00:00.000Z')).toBe('1405/03/25');
 });
 it('rejects invalid Jalali calendar dates including day 31 in Esfand',()=>{
  expect(parseJalali('1405/12/31')).toBeNull();
  expect(parseJalali('1405/01/31')).toEqual({year:1405,month:1,day:31});
  expect(jalaliMonthLength(1405,1)).toBe(31);
 });
 it('formats the Jalali date consistently',()=>{
  expect(formatJalali({year:1405,month:3,day:25})).toBe('1405/03/25');
 });
});
