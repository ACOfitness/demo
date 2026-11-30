import test from 'node:test';import assert from 'node:assert/strict';
import {previewMeetings,toggleRecurring,retainHours} from './recurring-preview';
test('Thursday then next Tuesday does not select preceding Tuesday',()=>{let s=toggleRecurring([],'2026-12-03',10);s=toggleRecurring(s,'2026-12-08',10);assert.deepEqual(previewMeetings(s,2).map(x=>x.date),['2026-12-03','2026-12-08','2026-12-10','2026-12-15'])});
test('earlier click orders by actual date, not click order',()=>{let s=toggleRecurring([],'2026-12-03',10);s=toggleRecurring(s,'2026-12-01',10);assert.deepEqual(previewMeetings(s,1).map(x=>x.date),['2026-12-01','2026-12-03'])});
test('retaining hours starts at or after next cycle',()=>assert.deepEqual(previewMeetings(retainHours([{day:1,hour:10},{day:3,hour:10}],'2026-12-04'),1).map(x=>x.date),['2026-12-08','2026-12-10']));
