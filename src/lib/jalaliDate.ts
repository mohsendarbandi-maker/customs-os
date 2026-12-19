export type JalaliParts={year:number;month:number;day:number};

const formatter=new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{
 year:'numeric',month:'numeric',day:'numeric',
});

const normalizeDigits=(value:string)=>String(value)
 .replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
 .replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export const jalaliParts=(date:Date):JalaliParts=>{
 const parts=formatter.formatToParts(date);
 const get=(key:string)=>Number(parts.find(part=>part.type===key)?.value||0);
 return{year:get('year'),month:get('month'),day:get('day')};
};

export const formatJalali=(parts:JalaliParts):string=>
 String(parts.year)+'/'+String(parts.month).padStart(2,'0')+'/'+String(parts.day).padStart(2,'0');

export const findJalaliMonthStart=(year:number,month:number):Date|null=>{
 if(!Number.isInteger(year)||!Number.isInteger(month)||month<1||month>12)return null;
 const date=new Date(year+621,2,1,12);
 for(let i=0;i<370;i++){
  const parts=jalaliParts(date);
  if(parts.year===year&&parts.month===month&&parts.day===1)return date;
  date.setDate(date.getDate()+1);
 }
 return null;
};

export const jalaliMonthLength=(year:number,month:number):number=>{
 const start=findJalaliMonthStart(year,month);
 if(!start)return 0;
 const next=findJalaliMonthStart(month===12?year+1:year,month===12?1:month+1);
 if(!next)return 0;
 return Math.round((next.getTime()-start.getTime())/86_400_000);
};

export const parseJalali=(value:string):JalaliParts|null=>{
 const match=normalizeDigits(value).trim().match(/^(\d{3,4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);
 if(!match)return null;
 const parts={year:Number(match[1]),month:Number(match[2]),day:Number(match[3])};
 if(parts.year<1200||parts.year>1600||parts.month<1||parts.month>12)return null;
 const maxDay=jalaliMonthLength(parts.year,parts.month);
 return parts.day>=1&&maxDay>0&&parts.day<=maxDay?parts:null;
};

/**
 * Converts the registration-order issuance date to the Solar Hijri date used
 * by the customs declaration form. Existing Jalali values are preserved and
 * normalized; ISO/Gregorian dates are converted without a UTC-midnight shift.
 */
export const toJalaliDateValue=(value:string|null|undefined):string=>{
 const raw=String(value||'').trim();
 if(!raw)return'';
 const normalized=normalizeDigits(raw);
 const jalali=parseJalali(normalized);
 if(jalali)return formatJalali(jalali);

 const dateParts=normalized.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T\s])/);
 if(dateParts){
  const year=Number(dateParts[1]),month=Number(dateParts[2]),day=Number(dateParts[3]);
  if(year>=1200&&year<=1600){
   const parts={year,month,day};
   return month>=1&&month<=12&&day>=1&&day<=jalaliMonthLength(year,month)?formatJalali(parts):raw;
  }
  if(year>=1700&&year<=2500&&month>=1&&month<=12&&day>=1&&day<=31){
   const date=new Date(year,month-1,day,12,0,0,0);
   if(date.getFullYear()===year&&date.getMonth()===month-1&&date.getDate()===day)return formatJalali(jalaliParts(date));
  }
  return raw;
 }

 const parsed=new Date(raw);
 return Number.isNaN(parsed.getTime())?raw:formatJalali(jalaliParts(parsed));
};
