import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sendEmail,sendRequest,microsoftConfig} from './dist/providers.mjs';
const message={to:'priya@example.com',subject:'Thank you, Priya!',body:'<h1>Hello Priya</h1>',format:'html'};
test('Microsoft uses delegated Graph sendMail, HTML, individual recipient and Sent Items',()=>{
 const request=sendRequest('microsoft','fake-token',message),body=JSON.parse(request.options.body);
 assert.equal(request.url,'https://graph.microsoft.com/v1.0/me/sendMail');
 assert.equal(request.options.headers.Authorization,'Bearer fake-token');
 assert.deepEqual(body.message.toRecipients,[{emailAddress:{address:message.to}}]);
 assert.equal(body.message.body.contentType,'HTML');assert.equal(body.saveToSentItems,true);
});
test('Graph 202 is success even with an empty response body',async()=>{
 const result=await sendEmail('microsoft','fake-token',message,async()=>new Response(null,{status:202}));
 assert.deepEqual(result,{accepted:true});
});
test('Gmail sends HTML MIME with Unicode and requires a returned message ID',async()=>{
 const request=sendRequest('gmail','fake-token',{...message,body:'<p>नमस्ते {{name}}</p>'});
 const mime=Buffer.from(JSON.parse(request.options.body).raw,'base64url').toString('utf8');
 assert.match(mime,/Content-Type: text\/html/);
 const result=await sendEmail('gmail','fake-token',message,async()=>Response.json({id:'message-123'}));
 assert.equal(result.accepted,true);
 const unknown=await sendEmail('gmail','fake-token',message,async()=>Response.json({}));assert.equal(unknown.uncertain,true);
});
test('permission and rate-limit errors preserve provider details without replaying',async()=>{
 let calls=0;
 const result=await sendEmail('microsoft','fake-token',message,async()=>{calls++;return Response.json({error:{message:'Too many requests'}},{status:429,headers:{'Retry-After':'60'}});});
 assert.equal(calls,1);assert.equal(result.accepted,false);assert.equal(result.retryAfter,'60');assert.equal(result.status,429);
 await assert.rejects(()=>sendEmail('microsoft','fake-token',message,async()=>{throw Error('Network interrupted');}),/Network interrupted/);
});
test('Microsoft configuration uses SPA redirect, organizational authority, and session cache',()=>{
 const config=microsoftConfig('12345678-1234-1234-1234-123456789abc','organizations','https://example.vercel.app');
 assert.equal(config.auth.redirectUri,'https://example.vercel.app/auth.html');
 assert.equal(config.auth.authority,'https://login.microsoftonline.com/organizations');assert.equal(config.cache.cacheLocation,'sessionStorage');
 assert.throws(()=>microsoftConfig('bad','organizations','https://example.com'));
 assert.throws(()=>microsoftConfig('12345678-1234-1234-1234-123456789abc','evil.com/path','https://example.com'));
});
