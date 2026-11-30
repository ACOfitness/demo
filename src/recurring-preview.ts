import {dayAdd,dayIndex} from './domain';
export interface AnchoredSlot {day:number;hour:number;firstDate:string}
export function previewMeetings(slots:AnchoredSlot[],weeks:number){return slots.flatMap(slot=>Array.from({length:weeks},(_,index)=>({date:dayAdd(slot.firstDate,index*7),hour:slot.hour,day:slot.day,index}))).sort((a,b)=>a.date.localeCompare(b.date)||a.hour-b.hour)}
export function retainHours(slots:{day:number;hour:number}[],start:string):AnchoredSlot[]{return slots.map(slot=>({...slot,firstDate:dayAdd(start,(slot.day-dayIndex(start)+7)%7)}))}
export function toggleRecurring(slots:AnchoredSlot[],date:string,hour:number):AnchoredSlot[]{const day=dayIndex(date),existing=slots.find(s=>s.day===day&&s.hour===hour);if(existing&&date>=existing.firstDate)return slots.filter(s=>s!==existing);return [...slots.filter(s=>s!==existing),{day,hour,firstDate:date}];}
