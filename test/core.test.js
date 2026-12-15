
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {selectedPages,quote,canTransition,entitled,passwordHash,passwordValid,signatureValid} from '../server/core.js';
test('page selection deduplicates ranges',()=>assert.equal(selectedPages('1-3,2,5',5),4));
test('invalid page selections',()=>{for(const r of ['0','2-1','6','1-x'])assert.throws(()=>selectedPages(r,5))});
test('integer pricing and copies',()=>assert.deepEqual(quote({range:'1-3',copies:2,mode:'colour'},5,{bw:200,colour:1000}),{pages:6,amount:6000}));
test('order lifecycle',()=>{assert.equal(canTransition('Pending','Accepted'),true);assert.equal(canTransition('Completed','Printing'),false)});
test('trial and expiry',()=>{assert.equal(entitled({page_limit:10,used_pages:8},3),false);assert.equal(entitled({page_limit:10,used_pages:8},2),true);assert.equal(entitled({expires_at:'2000-01-01'},1),false)});
test('password hashing',async()=>{const h=await passwordHash('a-long-password');assert.equal(await passwordValid('a-long-password',h),true);assert.equal(await passwordValid('wrong',h),false)});
test('payment signatures',()=>{const body='payload',secret='test-secret',sig=createHmac('sha256',secret).update(body).digest('hex');assert.equal(signatureValid(body,secret,sig),true);assert.equal(signatureValid('altered',secret,sig),false)});
