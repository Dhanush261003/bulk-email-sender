import {PublicClientApplication} from './vendor.mjs';
import {buildRawMessage,validEmail} from './core.mjs';
export const providerNames={gmail:'Gmail',microsoft:'Microsoft 365'};
export function microsoftConfig(clientId,tenant,origin) {
 if(!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(clientId))throw Error('Enter the Application (client) ID from your Microsoft app registration.');
 if(!/^(organizations|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}|[a-z\d][a-z\d.-]*\.[a-z]{2,})$/i.test(tenant))throw Error('Use your Directory (tenant) ID, verified tenant domain, or organizations.');
 return {auth:{clientId,authority:'https://login.microsoftonline.com/'+tenant,redirectUri:origin+'/auth.html',navigateToLoginRequestUrl:false},cache:{cacheLocation:'memoryStorage',temporaryCacheLocation:'memoryStorage'},system:{loggerOptions:{piiLoggingEnabled:false,loggerCallback:()=>{}}}};
}
let microsoftApp;
export async function connectMicrosoft(clientId,tenant,origin) {
 microsoftApp=new PublicClientApplication(microsoftConfig(clientId,tenant,origin));
 await microsoftApp.initialize();
 const result=await microsoftApp.loginPopup({scopes:['User.Read','Mail.Send'],prompt:'select_account'});
 if(!result.accessToken||!result.account)throw Error('Microsoft did not return a mailbox session. Please try again.');
 if(!result.scopes.some(scope=>/(?:^|\/)mail\.send$/i.test(scope)))throw Error('Allow Mail.Send permission to send from this mailbox. Your Microsoft administrator may need to approve it.');
 const res=await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',{headers:{Authorization:'Bearer '+result.accessToken}});
 const profile=await res.json();
 if(!res.ok)throw Error(profile.error?.message||'Could not identify your Microsoft mailbox.');
 const email=profile.mail||profile.userPrincipalName;
 if(!validEmail(email))throw Error('This account does not have a usable Microsoft mailbox address.');
 return {accessToken:result.accessToken,tokenExpiry:result.expiresOn?.getTime()-30000||Date.now()+3000000,sender:email};
}
export async function clearMicrosoftSession(){if(microsoftApp)await microsoftApp.clearCache();microsoftApp=undefined;}
export function sendRequest(provider,token,message) {
 if(!validEmail(message.to)||/[\r\n]/.test(message.subject))throw Error('Invalid recipient or subject.');
 const options={method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}};
 if(provider==='gmail')return {url:'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',options:{...options,body:JSON.stringify({raw:buildRawMessage(message.to,message.subject,message.body,message.format)})}};
 if(provider==='microsoft')return {url:'https://graph.microsoft.com/v1.0/me/sendMail',options:{...options,body:JSON.stringify({message:{subject:message.subject,body:{contentType:message.format==='html'?'HTML':'Text',content:message.body},toRecipients:[{emailAddress:{address:message.to}}]},saveToSentItems:true})}};
 throw Error('Choose Gmail or Microsoft 365.');
}
export async function sendEmail(provider,token,message,fetcher=fetch) {
 const {url,options}=sendRequest(provider,token,message);
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),30000);
 try {
  const response=await fetcher(url,{...options,signal:controller.signal});
  // Microsoft Graph accepts mail asynchronously and returns 202 with no response body.
  if(provider==='microsoft'&&response.status===202)return {accepted:true};
  let result;try{result=await response.json();}catch{return {accepted:false,uncertain:true,detail:'The provider returned an unreadable result. Check Sent before retrying.'};}
  if(!response.ok)return {accepted:false,status:response.status,detail:result.error?.message||providerNames[provider]+' rejected the request.',retryAfter:response.headers.get('Retry-After')};
  if(provider==='gmail'&&result.id)return {accepted:true,messageId:result.id};
  return {accepted:false,uncertain:true,detail:'The provider did not confirm acceptance. Check Sent before retrying.'};
 }finally{clearTimeout(timer);}
}
