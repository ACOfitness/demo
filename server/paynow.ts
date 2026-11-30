// Sandbox only. This provider cannot send requests to the production gateway.
export const SANDBOX_API='https://api.sandbox.paynow.pl';
export const DEMO_KEYS={apiKey:'97a55694-5478-43b5-b406-fb49ebfdd2b5',signatureKey:'b305b996-bca5-4404-a0b7-2ccea3d2b64b'};
export interface PaynowKeys {apiKey:string;signatureKey:string}
export async function signPaynow(keys:PaynowKeys,idempotencyKey:string,body:string){
 const message=JSON.stringify({headers:{'Api-Key':keys.apiKey,'Idempotency-Key':idempotencyKey},parameters:{},body});
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(keys.signatureKey),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(message)));
 return btoa(String.fromCharCode(...bytes));
}
export interface GatewayPayment {paymentId:string;status:string;redirectUrl?:string}
const statuses=new Set(['NEW','PENDING','CONFIRMED','REJECTED','ERROR','EXPIRED','ABANDONED']);
export function sandboxRedirect(url:string){const parsed=new URL(url);if(parsed.protocol!=='https:'||parsed.hostname!=='paywall.sandbox.paynow.pl'||parsed.username||parsed.password)throw Error('Nieprawidłowy adres bramki testowej.');return parsed.href}
export function createPaynowSandbox(keys:PaynowKeys=DEMO_KEYS,fetcher:typeof fetch=fetch){
 async function request(path:string,method:string,idempotencyKey:string,payload?:unknown):Promise<GatewayPayment>{
  const body=payload===undefined?'':JSON.stringify(payload);
  const response=await fetcher(SANDBOX_API+path,{method,redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Api-Key':keys.apiKey,'Idempotency-Key':idempotencyKey,Signature:await signPaynow(keys,idempotencyKey,body),'Content-Type':'application/json',Accept:'application/json','User-Agent':'ACO-Sandbox/1.0'},...(body?{body}:{})});
  if(!response.ok)throw Error(`Paynow Sandbox nie przyjęło żądania (${response.status}). Spróbuj ponownie.`);
  const result=await response.json();if(typeof result.paymentId!=='string'||!statuses.has(result.status))throw Error('Nieprawidłowa odpowiedź Paynow.');
  if(result.redirectUrl)result.redirectUrl=sandboxRedirect(result.redirectUrl);
  return {paymentId:result.paymentId,status:result.status,...(result.redirectUrl?{redirectUrl:result.redirectUrl}:{})};
 }
 return {
  create(input:{amount:number;externalId:string;continueUrl:string;validityTime:number;kind:'package'|'consultation'}){
   if(!Number.isSafeInteger(input.amount)||input.amount<100||input.amount>100000000)throw Error('Paynow obsługuje kwoty od 1 zł. Kwotę 0 zł rozliczamy bez bramki.');
   return request('/v3/payments','POST',input.externalId,{amount:input.amount,currency:'PLN',externalId:input.externalId,description:input.kind==='package'?'ACO! - zakup pakietu':'ACO! - konsultacja',buyer:{email:'aco-sandbox@example.com'},continueUrl:input.continueUrl,validityTime:input.validityTime});
  },
  status(paymentId:string){if(!/^[A-Za-z0-9-]{5,100}$/.test(paymentId))throw Error('Nieprawidłowy identyfikator płatności.');return request('/v3/payments/'+encodeURIComponent(paymentId)+'/status','GET',crypto.randomUUID())}
 };
}
