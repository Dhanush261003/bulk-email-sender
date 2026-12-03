import {test} from 'node:test';
import assert from 'node:assert/strict';
import handler,{seal,unseal,performAttempt,getSession} from './server/backend.mjs';
const message={to:'A@example.com',subject:'Hello',body:'Hi',format:'text'};
function ledger(){const rows=new Map();return {rows,repo:async(path,options)=>{
 if(options?.method==='POST'){const row=JSON.parse(options.body);if(rows.has(row.recipient))throw Object.assign(Error('conflict'),{status:409});rows.set(row.recipient,row);return [row];}
 const recipient=decodeURIComponent(path.split('recipient=eq.')[1]);const row=rows.get(recipient);
 if(options?.method==='PATCH'){Object.assign(row,JSON.parse(options.body));return [row];}return row?[row]:[];
 }};}
test('credentials are authenticated encryption; tampering and wrong key fail',()=>{
 const key=Buffer.alloc(32,1).toString('base64'),other=Buffer.alloc(32,2).toString('base64'),secret={refresh_token:'private'};
 const value=seal(secret,key);assert.deepEqual(unseal(value,key),secret);assert.ok(!value.includes('private'));assert.throws(()=>unseal(value,other));
 const changed=Buffer.from(value,'base64url');changed[15]^=1;assert.throws(()=>unseal(changed.toString('base64url'),key));
});
test('database unique claim prevents concurrent sends and replay across sessions',async()=>{
 const {repo,rows}=ledger();let calls=0;const args={owner:'sender@example.com',campaign:'campaign',provider:'gmail',token:'fake',message};
 const send=async()=>{calls++;await new Promise(r=>setTimeout(r,10));return {accepted:true,messageId:'m1'};};
 const results=await Promise.all([performAttempt(args,repo,send),performAttempt(args,repo,send)]);
 assert.equal(calls,1);assert.equal(results.filter(r=>r.duplicate).length,1);assert.equal(rows.get('a@example.com').result.accepted,true);
 const replay=await performAttempt(args,repo,send);assert.equal(replay.duplicate,true);assert.equal(replay.messageId,'m1');assert.equal(calls,1);
});
test('network failure stays uncertain and is never retried automatically',async()=>{
 const {repo}=ledger();let calls=0;const args={owner:'sender',campaign:'c',provider:'microsoft',token:'fake',message};
 const send=async()=>{calls++;throw Error('connection lost');};
 assert.equal((await performAttempt(args,repo,send)).uncertain,true);assert.equal((await performAttempt(args,repo,send)).duplicate,true);assert.equal(calls,1);
});
test('claim failure prevents contacting a provider; recording failure remains uncertain',async()=>{
 let sent=0;const args={owner:'s',campaign:'c',provider:'gmail',token:'fake',message};
 await assert.rejects(performAttempt(args,async()=>{throw Error('database down');},async()=>{sent++;}),/database down/);assert.equal(sent,0);
 const {repo}=ledger();const result=await performAttempt(args,async(p,o)=>{if(o?.method==='PATCH')throw Error('database down');return repo(p,o);},async()=>({accepted:true}));assert.equal(result.uncertain,true);
});
test('expired server session renews credentials and persists rotation without exposing tokens',async()=>{
 const oldFetch=globalThis.fetch,oldEnv={...process.env};
 try{
 Object.assign(process.env,{TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,3).toString('base64'),SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'server-only',GOOGLE_CLIENT_ID:'id',GOOGLE_CLIENT_SECRET:'secret'});
 const row={id:'opaque',provider:'gmail',sender:'a@example.com',expires_at:new Date(Date.now()+100000).toISOString(),credentials:seal({access_token:'old',refresh_token:'refresh-old',expires:0})};let rotation;
 globalThis.fetch=async(url,options)=>{if(url.includes('oauth2.googleapis.com')){assert.equal(options.body.get('refresh_token'),'refresh-old');return Response.json({access_token:'new',refresh_token:'refresh-new',expires_in:3600});}if(options.method==='PATCH'){rotation=unseal(JSON.parse(options.body).credentials);return Response.json([row]);}return Response.json([row]);};
 const session=await getSession({headers:{cookie:'letterly_gmail=opaque'}},'gmail');assert.equal(session.credentials.access_token,'new');assert.equal(rotation.refresh_token,'refresh-new');
 assert.equal(await getSession({headers:{}},'gmail'),null);
 }finally{globalThis.fetch=oldFetch;process.env=oldEnv;}
});
test('OAuth uses PKCE and secure cookies; cross-origin writes and invalid callbacks are rejected',async()=>{
 const oldEnv={...process.env},oldFetch=globalThis.fetch;
 function response(){return {headers:{},setHeader(k,v){this.headers[k]=v;},status(s){this.code=s;return this;},json(value){this.value=value;return this;},redirect(s,u){this.code=s;this.url=u;return this;}};}
 try{
 Object.assign(process.env,{APP_ORIGIN:'https://letterly.test',SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'secret',TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64'),GOOGLE_CLIENT_ID:'id',GOOGLE_CLIENT_SECRET:'private-secret'});
 let calls=0;globalThis.fetch=async()=>{calls++;throw Error('Unexpected network');};
 const denied=response();await handler({url:'/api/mail?action=connect',method:'POST',headers:{origin:'https://evil.test'}},denied);assert.equal(denied.code,403);assert.equal(calls,0);
 const connected=response();await handler({url:'/api/mail?action=connect',method:'POST',headers:{origin:'https://letterly.test'}},connected);assert.equal(connected.code,200);
 const url=new URL(connected.value.url);assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.equal(url.searchParams.get('access_type'),'offline');assert.ok(url.searchParams.get('code_challenge'));assert.ok(!connected.value.url.includes('private-secret'));
 const cookie=connected.headers['Set-Cookie'];assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/);assert.equal(connected.headers['Cache-Control'],'no-store');
 const bad=response();await handler({url:'/api/mail?action=callback&state=wrong&code=fake',method:'GET',headers:{cookie:cookie.split(';')[0]}},bad);assert.equal(bad.code,403);assert.equal(calls,0);
 const noCookie=response();await handler({url:'/api/mail?action=callback&code=fake',method:'GET',headers:{}},noCookie);assert.equal(noCookie.code,403);assert.equal(calls,0);
 }finally{process.env=oldEnv;globalThis.fetch=oldFetch;}
});
test('restored server status exposes mailbox metadata but never credential material',async()=>{
 const oldEnv={...process.env},oldFetch=globalThis.fetch;
 try{
 Object.assign(process.env,{APP_ORIGIN:'https://letterly.test',SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'database-secret',TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64'),GOOGLE_CLIENT_ID:'id',GOOGLE_CLIENT_SECRET:'oauth-secret'});
 const row={id:'opaque',provider:'gmail',sender:'sender@example.com',expires_at:new Date(Date.now()+600000).toISOString(),credentials:seal({access_token:'hidden-access',refresh_token:'hidden-refresh',expires:Date.now()+600000})};
 globalThis.fetch=async()=>Response.json([row]);
 const res={setHeader(){},status(s){this.code=s;return this;},json(v){this.value=v;return this;}};
 await handler({url:'/api/mail?action=status',method:'GET',headers:{cookie:'letterly_gmail=opaque'}},res);
 assert.equal(res.code,200);assert.equal(res.value.configured,true);assert.equal(res.value.sessions.gmail.sender,'sender@example.com');assert.equal(res.value.sessions.gmail.server,true);
 assert.doesNotMatch(JSON.stringify(res.value),/hidden-access|hidden-refresh|database-secret|oauth-secret|credentials/);
 }finally{process.env=oldEnv;globalThis.fetch=oldFetch;}
});
