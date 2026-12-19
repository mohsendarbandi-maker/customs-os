export type PreDeclarationExtractedValues = Record<string,string>;
type Rule = { key:string; labels:RegExp[] };
const rules:Rule[]=[
 {key:'vesselType',labels:[/نوع\s*کشتی/i,/vessel\s*type/i]},
 {key:'regNumber',labels:[/شماره\s*ثبت\s*سفارش/i,/registration\s*order(?:\s*(?:no|number))?/i]},
 {key:'regDate',labels:[/تاریخ\s*ثبت\s*سفارش/i,/registration\s*date/i]},
 {key:'packageCount',labels:[/تعداد\s*(?:بسته|کالا|کل)?/i,/quantity/i,/packages?/i,/package\s*count/i,/qty/i]},
 {key:'warehouseReceiptNo',labels:[/شماره\s*قبض\s*انبار/i,/warehouse\s*receipt(?:\s*(?:no|number))?/i]},
 {key:'warehouseReceiptDate',labels:[/تاریخ\s*قبض\s*انبار/i,/warehouse\s*receipt\s*date/i]},
 {key:'cargoDescription',labels:[/شرح\s*کالا/i,/شرح\s*محموله/i,/goods\s*description/i,/cargo\s*description/i]},
 {key:'originCountry',labels:[/کشور\s*مبدأ/i,/کشور\s*مبدا/i,/country\s*of\s*origin/i,/origin\s*country/i]},
 {key:'transactionCountry',labels:[/کشور\s*طرف\s*معامله/i,/کشور\s*ذینفع/i,/country\s*of\s*transaction/i,/transaction\s*country/i]},
 {key:'deliveryTerm',labels:[/شرایط\s*تحویل/i,/delivery\s*terms?/i,/incoterms?/i]},
 {key:'invoiceAmount',labels:[/مبلغ\s*کل\s*فاکتور/i,/مبلغ\s*فاکتور/i,/invoice\s*amount/i,/total\s*invoice/i]},
 {key:'invoiceCurrency',labels:[/ارز\s*فاکتور/i,/نوع\s*ارز/i,/currency/i]},
 {key:'bankBranchCode',labels:[/کد\s*شعبه/i,/branch\s*code/i]},
 {key:'bankName',labels:[/نام\s*بانک/i,/bank\s*name/i]},
 {key:'bankBranch',labels:[/^\s*شعبه\s*[:：]/i,/bank\s*branch/i]},
 {key:'lcNumber',labels:[/شماره\s*اعتبار\s*اسنادی/i,/شماره\s*اعتبار/i,/lc\s*(?:number|no)/i,/letter\s*of\s*credit/i]},
 {key:'dutyRate',labels:[/ماخذ\s*حقوق\s*ورودی/i,/نرخ\s*حقوق\s*ورودی/i,/duty\s*rate/i]},
 {key:'tariffCode',labels:[/کد\s*تعرفه(?:\s*کالا)?/i,/تعرفه\s*گمرکی/i,/hs\s*code/i,/tariff\s*code/i]},
 {key:'netWeight',labels:[/وزن\s*خالص/i,/net\s*weight/i]},
 {key:'grossWeight',labels:[/وزن\s*ناخالص/i,/gross\s*weight/i]},
 {key:'billOfLading',labels:[/شماره\s*بارنامه/i,/bill\s*of\s*lading/i,/\bB\s*\/\s*L\b/i]},
 {key:'sataCode',labels:[/کد\s*ساتا/i,/sata\s*code/i]},
 {key:'insuranceIrr',labels:[/مبلغ\s*بیمه/i,/بیمه\s*\(?(?:ریال)?\)?/i,/insurance\s*(?:amount|irr)/i]},
];
const normalizeDigits=(value:string)=>value.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const clean=(value:string)=>normalizeDigits(value).replace(/^[\s:：=\-–]+|[\s|;،]+$/g,'').trim().slice(0,500);
const valueAfter=(line:string,match:RegExpExecArray,lines:string[],index:number)=>{
 const rest=line.slice(match.index+match[0].length);
 let end=rest.length;
 for(const rule of rules)for(const label of rule.labels){
  const next=label.exec(rest);
  if(next&&next.index>0)end=Math.min(end,next.index);
 }
 const tail=clean(rest.slice(0,end));
 if(tail)return tail;
 for(let offset=1;offset<=2&&index+offset<lines.length;offset++){
  const candidate=clean(lines[index+offset]);
  if(candidate&&!rules.some(rule=>rule.labels.some(label=>label.test(candidate))))return candidate;
 }
 return '';
};
export function parsePreDeclarationDocumentText(input:string):PreDeclarationExtractedValues{
 const lines=String(input||'').normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e]/g,'').split(/\r?\n|\s{2,}/).map(line=>line.trim()).filter(Boolean);
 const output:PreDeclarationExtractedValues={};
 for(const rule of rules){
  for(let i=0;i<lines.length&&!output[rule.key];i++){
   for(const label of rule.labels){
    const match=label.exec(lines[i]);
    if(!match)continue;
    const value=valueAfter(lines[i],match,lines,i);
    if(value)output[rule.key]=value;
    break;
   }
  }
 }
 if(output.vesselType){
  if(/ایران|iran|داخلی|national/i.test(output.vesselType))output.vesselType='ایرانی';
  else if(/خارج|foreign|international/i.test(output.vesselType))output.vesselType='خارجی';
 }
 return output;
}
export function toPreDeclarationExtractionRows(values:PreDeclarationExtractedValues,page=1){
 return Object.entries(values).filter(([,value])=>Boolean(value.trim())).map(([key,value])=>({
  key,value,label:key,page,confidence:0.55,method:'local-pdf-ocr',
 }));
}
