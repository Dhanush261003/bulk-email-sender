import {randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
import {sendEmail,sendRequest} from '../dist/mail-payload.mjs';
import {validEmail} from '../dist/core.mjs';
const random=()=>randomBytes(32).toString('base64url');
export function seal(value,key=process.env.TOKEN_ENCRYPTION_KEY){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'base64'),iv);
 return Buffer.concat([iv,cipher.update(JSON.stringify(value)),cipher.final(),cipher.getAuthTag()]).toString('base64url');
}
export function unseal(value,key=process.env.TOKEN_ENCRYPTION_KEY){
 const b=Buffer.from(value,'base64url'),cipher=createDecipheriv('aes-256-gcm',Buffer.from(key,'base64'),b.subarray(0,12));cipher.setAuthTag(b.subarray(-16));
 return JSON.parse(Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]));
}
export async function db(path,options={}){
 const response=await fetch(process.env.SUPABASE_URL+'/rest/v1/'+path,{...options,signal:AbortSignal.timeout(10000),headers:{apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:'Bearer '+process.env.SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json',Prefer:'return=representation',...options.headers}});
 if(!response.ok){const e=Error('Database operation failed.');e.status=response.status;throw e;}return response.status===204?null:response.json();
}
export function config(provider){
 if(!['gmail','microsoft'].includes(provider))throw Error('Unknown provider');
 const google=provider==='gmail',tenant=process.env.MICROSOFT_TENANT_ID||'organizations';
 if(!/^[\w.-]+$/.test(tenant))throw Error('Invalid Microsoft tenant');
 const base='https://login.microsoftonline.com/'+tenant+'/oauth2/v2.0';
 return {id:process.env[google?'GOOGLE_CLIENT_ID':'MICROSOFT_CLIENT_ID'],secret:process.env[google?'GOOGLE_CLIENT_SECRET':'MICROSOFT_CLIENT_SECRET'],authorize:google?'https://accounts.google.com/o/oauth2/v2/auth':base+'/authorize',token:google?'https://oauth2.googleapis.com/token':base+'/token',scope:google?'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email':'offline_access https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.Send'};
}
const cookie=(name,value,age)=>`${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const readCookie=(req,name)=>req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1);
const fail=(message,status=400)=>Object.assign(Error(message),{status});
export async function exchange(c,values){
 const response=await fetch(c.token,{method:'POST',signal:AbortSignal.timeout(15000),body:new URLSearchParams({client_id:c.id,client_secret:c.secret,...values})});
 const data=await response.json();if(!response.ok)throw fail('Your provider requires another sign-in. Consent may have expired, been revoked, or an organization policy may require authentication.',401);return data;
}
export async function getSession(req,provider){
 const id=readCookie(req,'letterly_'+provider);if(!id)return null;
 const [session]=await db('letterly_sessions?id=eq.'+encodeURIComponent(id));
 if(!session||session.provider!==provider||Date.parse(session.expires_at)<Date.now())return null;
 let credentials=unseal(session.credentials);
 if(credentials.expires<Date.now()+60000){
  if(!credentials.refresh_token)throw fail('Reconnect to grant offline access.',401);
  const renewed=await exchange(config(provider),{grant_type:'refresh_token',refresh_token:credentials.refresh_token});
  credentials={...credentials,...renewed,expires:Date.now()+renewed.expires_in*1000};
  await db('letterly_sessions?id=eq.'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({credentials:seal(credentials)})});
 }
 return {...session,credentials};
}
export async function performAttempt({owner,campaign,message,provider,token},repository=db,send=sendEmail){
 const recipient=message.to.toLowerCase();
 // Validate the payload before making a durable claim. The unique key serializes tabs/retries.
 sendRequest(provider,token,message);
 const initial={accepted:false,uncertain:true,detail:'Request may have started. Check Sent before taking any manual action.'};
 try{await repository('letterly_attempts',{method:'POST',body:JSON.stringify({owner,campaign,recipient,result:initial})});}
 catch(e){if(e.status===409){const [prior]=await repository(`letterly_attempts?owner=eq.${encodeURIComponent(owner)}&campaign=eq.${encodeURIComponent(campaign)}&recipient=eq.${encodeURIComponent(recipient)}`);return {...(prior?.result||initial),duplicate:true};}throw e;}
 let result;
 try{result=await send(provider,token,message);}catch{result=initial;}
 try{await repository(`letterly_attempts?owner=eq.${encodeURIComponent(owner)}&campaign=eq.${encodeURIComponent(campaign)}&recipient=eq.${encodeURIComponent(recipient)}`,{method:'PATCH',body:JSON.stringify({result})});}
 catch{return {...initial,detail:'Provider result could not be recorded. Check Sent. This attempt will never be replayed automatically.'};}
 return result;
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 const json=(status,value)=>res.status(status).json(value);
 try{
 const url=new URL(req.url,process.env.APP_ORIGIN||'https://localhost');const action=url.searchParams.get('action')||'status',provider=url.searchParams.get('provider')||'gmail';
 const configured=Boolean(process.env.APP_ORIGIN&&process.env.SUPABASE_URL&&process.env.SUPABASE_SERVICE_ROLE_KEY&&process.env.TOKEN_ENCRYPTION_KEY);
 if(action==='status'){
  if(!configured)return json(200,{configured:false});
  const sessions={},enabled={};for(const p of ['gmail','microsoft']){const c=config(p);enabled[p]=Boolean(c.id&&c.secret);try{const s=await getSession(req,p);sessions[p]=s?{sender:s.sender,server:true,tokenExpiry:Date.now()+300000}:null;}catch(e){sessions[p]=null;}}
  return json(200,{configured:true,sessions,enabled});
 }
 if(!configured)throw fail('Complete server setup before connecting.',503);
 const c=config(provider),origin=new URL(process.env.APP_ORIGIN).origin,redirect=origin+'/api/mail?action=callback&provider='+provider;
 if(action==='connect'){
  if(req.method!=='POST'||req.headers.origin!==origin)throw fail('Invalid request origin.',403);
  if(!c.id||!c.secret)throw fail('Configure this provider on the server first.',503);
  const state=random(),verifier=random();
  res.setHeader('Set-Cookie',cookie('letterly_oauth',seal({state,verifier,provider,expires:Date.now()+600000}),600));
  const target=new URL(c.authorize);target.search=new URLSearchParams({client_id:c.id,redirect_uri:redirect,response_type:'code',scope:c.scope,state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',...(provider==='gmail'?{access_type:'offline',prompt:'consent'}:{prompt:'select_account'})}).toString();
  return json(200,{url:target.href});
 }
 if(action==='callback'){
  let state;try{state=unseal(readCookie(req,'letterly_oauth')||'');}catch{throw fail('Sign-in state expired or invalid. Please reconnect.',403);}
  if(state.expires<Date.now()||state.state!==url.searchParams.get('state')||state.provider!==provider)throw fail('Sign-in state expired or invalid. Please reconnect.',403);
  const code=url.searchParams.get('code');if(!code)throw fail('Sign-in was cancelled or permission was denied.');
  const tokens=await exchange(c,{grant_type:'authorization_code',code,code_verifier:state.verifier,redirect_uri:redirect});
  const profileResponse=await fetch(provider==='gmail'?'https://www.googleapis.com/oauth2/v2/userinfo':'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',{signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+tokens.access_token}});
  if(!profileResponse.ok)throw fail('Could not identify mailbox.',401);
  const profile=await profileResponse.json(),sender=profile.email||profile.mail||profile.userPrincipalName;
  if(!validEmail(sender)||!tokens.refresh_token)throw fail('No mailbox or offline access returned. Reconnect and grant the requested permissions.',401);
  const id=random();await db('letterly_sessions',{method:'POST',body:JSON.stringify({id,provider,sender,credentials:seal({...tokens,expires:Date.now()+tokens.expires_in*1000}),expires_at:new Date(Date.now()+30*86400000).toISOString()})});
  res.setHeader('Set-Cookie',[cookie('letterly_'+provider,id,30*86400),cookie('letterly_oauth','',0)]);res.setHeader('Referrer-Policy','no-referrer');return res.redirect(303,origin+'/');
 }
 if(req.method!=='POST'||req.headers.origin!==origin)throw fail('Invalid request origin.',403);
 if(action==='disconnect'){
  const id=readCookie(req,'letterly_'+provider);if(id)await db('letterly_sessions?id=eq.'+encodeURIComponent(id),{method:'DELETE'});
  res.setHeader('Set-Cookie',cookie('letterly_'+provider,'',0));return json(200,{disconnected:true});
 }
 const session=await getSession(req,provider);if(!session)throw fail('Reconnect your email account.',401);
 const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
 if(action==='history'){
  if(!/^[\w-]{1,80}$/.test(body.campaign))throw fail('Invalid campaign');
  return json(200,await db(`letterly_attempts?owner=eq.${encodeURIComponent(session.sender.toLowerCase())}&campaign=eq.${encodeURIComponent(body.campaign)}`));
 }
 if(action!=='send')throw fail('Unknown action');
 if(!body?.message||!validEmail(body.message.to)||!body.message.subject?.trim()||!body.message.body?.trim()||/[\r\n]/.test(body.message.subject)||!/^[\w-]{1,80}$/.test(body.campaign)||JSON.stringify(body).length>3000000)throw fail('Invalid message or campaign. Limit each message to 3 MB.');
 if(/{{[^{}]+}}/.test(body.message.subject+'\n'+body.message.body))throw fail('Unresolved personalization fields.');
 for(const a of body.message.attachments||[])if(!/^[\w.-]+$/.test(a.contentId)||!/^image\/(png|jpeg|gif|webp)$/.test(a.contentType)||!/^[A-Za-z0-9+/=]+$/.test(a.contentBytes)||/[\r\n]/.test(a.name))throw fail('Invalid attachment');
 return json(200,await performAttempt({owner:session.sender.toLowerCase(),campaign:body.campaign,message:body.message,provider,token:session.credentials.access_token}));
 }catch(e){return json(e.status||500,{error:e.status?e.message:'Letterly could not complete the request. Check server configuration and retry sign-in; sending is never automatically replayed.'});}
}
