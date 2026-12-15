
import { randomBytes, createHash, scrypt as rawScrypt, timingSafeEqual, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt=promisify(rawScrypt);
export const hash=v=>createHash('sha256').update(v).digest('hex');
export const token=()=>randomBytes(32).toString('hex');
export async function passwordHash(p){const salt=token();return salt+':'+(await scrypt(p,salt,64)).toString('hex')}
export async function passwordValid(p,encoded){if(!encoded)return false;const [salt,hex]=encoded.split(':');const a=Buffer.from(hex,'hex');const b=await scrypt(p,salt,64);return a.length===b.length&&timingSafeEqual(a,b)}
export function signatureValid(body,secret,signature){if(!secret||!signature||!/^[a-f0-9]{64}$/i.test(signature))return false;return timingSafeEqual(createHmac('sha256',secret).update(body).digest(),Buffer.from(signature,'hex'))}
export function selectedPages(range,total){
 if(!Number.isSafeInteger(total)||total<1||total>5000)throw Error('Unsupported page count');
 if(!range||range.trim().toLowerCase()==='all')return total;
 const chosen=new Set();
 for(const segment of range.split(',')){const m=segment.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);if(!m)throw Error('Invalid page range');
 const a=Number(m[1]),b=Number(m[2]||m[1]);if(a<1||b<a||b>total)throw Error('Page range exceeds document');for(let n=a;n<=b;n++)chosen.add(n)}
 return chosen.size;
}
export function quote(settings,total,rates){const count=selectedPages(settings.range,total);if(!Number.isSafeInteger(settings.copies)||settings.copies<1||settings.copies>100)throw Error('Invalid copies');const pages=count*settings.copies;const rate=settings.mode==='colour'?rates.colour:rates.bw;const amount=pages*rate;if(!Number.isSafeInteger(amount)||amount>2147483647||pages>50000)throw Error('Order exceeds limit');return {pages,amount}}
export const transitions={Pending:['Accepted','Cancelled'],Accepted:['Printing','Cancelled'],Printing:['Ready for Collection','Cancelled'],'Ready for Collection':['Completed','Cancelled'],Completed:[],Cancelled:[]};
export const canTransition=(from,to)=>transitions[from]?.includes(to)??false;
export const entitled=(sub,pages,now=Date.now())=>!!sub&&(!sub.expires_at||new Date(sub.expires_at).getTime()>now)&&(sub.page_limit==null||sub.used_pages+pages<=sub.page_limit);
