import {createPaynowSandbox} from './paynow';
import {applyCommand} from './commands';
import {decodeRelational,relationalCommitArgs,type RelationalSnapshot} from './relational-store';
interface Order {id:string;owner_id:string;kind:'package'|'consultation';target_id:string;amount_grosz:number;validity_seconds:number;provider_id?:string;redirect_url?:string;status:string;settled_at?:string}
type Rpc=<T>(name:string,args:Record<string,unknown>)=>Promise<T>;
export function paymentCheckout(rpc:Rpc,proof:(s:string)=>Promise<string>,hash:(s:string)=>Promise<string>,fetcher:typeof fetch=fetch){
 const gateway=createPaynowSandbox(undefined,fetcher);
 const token=(id:string)=>proof('paynow-return:'+id);
 async function start(owner:string,kind:Order['kind'],target:string){
  let order=await rpc<Order>('aco_paynow_order',{p_actor:owner,p_kind:kind,p_target:target});
  const capability=await token(order.id);
  if(!order.provider_id){const payment=await gateway.create({amount:order.amount_grosz,externalId:order.id,kind,validityTime:order.validity_seconds,continueUrl:'https://acofitness.github.io/demo/panel.html?payment='+order.id});order=await rpc<Order>('aco_paynow_update',{p_id:order.id,p_provider:payment.paymentId,p_status:payment.status,p_redirect:payment.redirectUrl||null});}
  if(!order.redirect_url)throw Error('Nie udało się otworzyć płatności. Spróbuj ponownie.');
  return {id:order.id,token:capability,redirectUrl:order.redirect_url};
 }
 async function status(id:string,capability:string){
  const expected=await token(id);let diff=expected.length^capability.length;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^(capability.charCodeAt(i)||0);if(diff)throw Error('Brak dostępu do płatności.');
  for(let attempt=0;attempt<3;attempt++){
   const {payment:order,snapshot}=await rpc<{payment:Order;snapshot:RelationalSnapshot}>('aco_paynow_load',{p_id:id});
   if(order.settled_at)return {status:'CONFIRMED',settled:true};
   if(!order.provider_id)return {status:'NEW',settled:false};
   const actual=await gateway.status(order.provider_id);if(actual.paymentId!==order.provider_id)throw Error('Nieprawidłowe potwierdzenie płatności.');
   await rpc('aco_paynow_update',{p_id:id,p_provider:actual.paymentId,p_status:actual.status});
   if(actual.status!=='CONFIRMED')return {status:actual.status,settled:false};
   const before=decodeRelational(snapshot),working=structuredClone(before),account=working.accounts.find(a=>a.id===order.owner_id);
   if(!account||account.disabled)throw Error('Wpłata wymaga sprawdzenia przez administratora.');
   account.role='admin';account.mustChangePassword=false;
   let next;
   try{next=applyCommand(working,account.id,order.kind==='package'?{type:'payHold',id:order.target_id}:{type:'confirmConsultation',id:order.target_id},snapshot.now)}catch{return {status:'CONFIRMED',settled:false,review:true};}
   next.accounts=before.accounts;
   const delta=relationalCommitArgs(before,next,account.id,'paynowConfirmed');
   try{await rpc('aco_relational_commit',{...delta,p_role:'admin',p_actor:account.id,p_session:null,p_request:id,p_hash:await hash('paynow:'+id+':'+order.provider_id)});return {status:'CONFIRMED',settled:true};}catch(error){if(['40001','PT409'].includes((error as {code?:string}).code||'')&&attempt<2)continue;throw error;}
  }
  throw Error('Trwa zapis płatności. Sprawdź ponownie za chwilę.');
 }
 return {start,status};
}
