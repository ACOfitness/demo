import {API_VERSION} from './api-version';
import {createClient,type Session} from '@supabase/supabase-js';
import type {Database,TrainerInput} from './auth';
import type {Command} from './domain';
interface Configuration {url:string;publishableKey:string}
interface Payment {id:string;token:string;redirectUrl:string}
export interface OnlineState {cacheTag?:string;notice?:string;db:Database;accountId:string;revision:number}
class OnlineError extends Error {constructor(public status:number,message:string){super(message)}}
export function createOnlineClient(config:Configuration){
 const auth=createClient(config.url,config.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storage:sessionStorage,storageKey:'aco-auth-session',flowType:'implicit'}});
 let cached:OnlineState|undefined;
 async function request<T>(body:unknown,session:Session|null,signal?:AbortSignal):Promise<T>{
  const response=await fetch(config.url+'/functions/v1/aco-api',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey,...(session?{Authorization:'Bearer '+session.access_token}:{})},body:JSON.stringify(body),signal});
  const data=await response.json();
  if(!response.ok)throw new OnlineError(response.status,data.error||'Nie udało się połączyć z ACO!. Spróbuj ponownie.');
  if(data.apiVersion!==API_VERSION)throw Error('Wersja panelu i serwera różni się. Odśwież stronę. Jeśli komunikat pozostaje, administrator musi dokończyć aktualizację systemu.');
  if(data.db&&data.accountId){cached=data}
  return data as T;
 }
 function redirectPayment(payment:Payment,consultation?:{date:string;hour:number;trainer:string;place:string}){const url=new URL(payment.redirectUrl);if(url.protocol!=='https:'||url.hostname!=='paywall.sandbox.paynow.pl')throw Error('Nieprawidłowy adres płatności.');sessionStorage.setItem('aco-payment-return',JSON.stringify({id:payment.id,token:payment.token,consultation}));location.assign(url.href)}
 async function session(){const {data,error}=await auth.auth.getSession();if(error)throw error;return data.session}
 return {
  auth,
  async packageReport(at:string){return request<{rows:{table:string;key:string;data:Record<string,any>}[];availableFrom:string|null;at:string}>({action:'packageReport',at},await session())},
  async checkout(id:string){const result=await request<{payment:Payment}>({action:'checkout',id},await session());redirectPayment(result.payment)},
  async resumePayment(){let saved;try{saved=JSON.parse(sessionStorage.getItem('aco-payment-return')||'null')}catch{}if(!saved)return null;const result=await request<{status:string;settled:boolean;review?:boolean}>({action:'paymentStatus',id:saved.id,token:saved.token},null);if(result.settled||result.review||['REJECTED','ERROR','EXPIRED','ABANDONED'].includes(result.status))sessionStorage.removeItem('aco-payment-return');return {...result,consultation:saved.consultation}},
  async load(signal?:AbortSignal,force=false){const current=await session();try{if(!current||cached?.accountId!==current.user.id)cached=undefined;const result=await request<OnlineState&{unchanged?:boolean;now?:string}>({action:current?'state':'publicState',...(current&&!force&&cached?.cacheTag?{cacheTag:cached.cacheTag}:{})},current,signal);if(result.unchanged&&cached){cached={...cached,db:{...cached.db,now:result.now!}};return cached}return result}catch(error){if(current&&error instanceof OnlineError&&[401,403].includes(error.status)){await auth.auth.signOut({scope:'local'});return request<OnlineState>({action:'publicState'},null,signal)}throw error}},
  async login(email:string,password:string){const {error}=await auth.auth.signInWithPassword({email:email.trim().toLowerCase(),password});if(error)throw Error('Nieprawidłowy e-mail lub hasło.');try{const result=await request<OnlineState>({action:'state'},await session());return result}catch(error){await auth.auth.signOut({scope:'local'});throw error}},
  async logout(){cached=undefined;const {error}=await auth.auth.signOut({scope:'local'});if(error)throw error},
  async command(command:Command){const current=await session();if(!current)throw Error('Zaloguj się ponownie.');const envelope={action:'command',requestId:crypto.randomUUID(),command};
   // Retry only uncertain network failures, preserving the same idempotency key.
   try{return await request<OnlineState>(envelope,current)}catch(error){if(!(error instanceof TypeError))throw error;return request<OnlineState>(envelope,current)}
  },
  async adminTool(action:'accountLifecycle'|'testClock'|'adminEmail'|'adminClient',input:Record<string,unknown>){const envelope={action,requestId:crypto.randomUUID(),...input},current=await session();try{return await request<OnlineState>(envelope,current)}catch(error){if(!(error instanceof TypeError))throw error;return request<OnlineState>(envelope,current)}},
  async quote(id:string,code:string){return request<{base:number;total:number;percent:number}>({action:'quote',id,code},await session())},
  async register(command:Extract<Command,{type:'register'}>,consultation?:{date:string;hour:number;trainer:string;place:string}){const key='aco-registration-attempt',signature=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(command)))),b=>b.toString(16).padStart(2,'0')).join('');let saved;try{saved=JSON.parse(sessionStorage.getItem(key)||'null')}catch{}const requestId=saved?.signature===signature?saved.id:crypto.randomUUID();sessionStorage.setItem(key,JSON.stringify({id:requestId,signature}));const envelope={action:'register',requestId,command};let result;try{result=await request<{ok:boolean;payment?:Payment}>(envelope,null)}catch(error){if(!(error instanceof TypeError))throw error;result=await request<{ok:boolean;payment?:Payment}>(envelope,null)}if(result.payment)redirectPayment(result.payment,consultation);return result},
  async activation(email:string,birthDate:string,password?:string){return request<{ok:boolean}>({action:'activation',email:email.trim().toLowerCase(),birthDate,...(password!==undefined?{password,requestId:crypto.randomUUID()}:{})},null)},
  async trainer(input:TrainerInput){return request<OnlineState>({action:'trainer',requestId:crypto.randomUUID(),input},await session())},
  async resetPassword(accountId:string){return request<{temporary:string}>({action:'resetPassword',requestId:crypto.randomUUID(),accountId},await session())},
  async changePassword(oldPassword:string,password:string){return request<OnlineState>({action:'changePassword',requestId:crypto.randomUUID(),oldPassword,password},await session())}
 };
}
