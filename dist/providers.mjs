import {PublicClientApplication} from './vendor.mjs';
import {validEmail} from './core.mjs';
export const providerNames={gmail:'Gmail',microsoft:'Microsoft 365'};
export function microsoftConfig(clientId,tenant,origin) {
 if(!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(clientId))throw Error('Enter the Application (client) ID from your Microsoft app registration.');
 if(!/^(organizations|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}|[a-z\d][a-z\d.-]*\.[a-z]{2,})$/i.test(tenant))throw Error('Use your Directory (tenant) ID, verified tenant domain, or organizations.');
 return {auth:{clientId,authority:'https://login.microsoftonline.com/'+tenant,redirectUri:origin+'/auth.html',navigateToLoginRequestUrl:false},cache:{cacheLocation:'sessionStorage',temporaryCacheLocation:'sessionStorage'},system:{loggerOptions:{piiLoggingEnabled:false,loggerCallback:()=>{}}}};
}
let microsoftApp;
export async function connectMicrosoft(clientId,tenant,origin) {
 microsoftApp=new PublicClientApplication(microsoftConfig(clientId,tenant,origin));
 await microsoftApp.initialize();
 const result=await microsoftApp.loginPopup({scopes:['User.Read','Mail.Send'],prompt:'select_account'});
 if(!result.accessToken||!result.account)throw Error('Microsoft did not return a mailbox session. Please try again.');
 microsoftApp.setActiveAccount(result.account);
 if(!result.scopes.some(scope=>/(?:^|\/)mail\.send$/i.test(scope)))throw Error('Allow Mail.Send permission to send from this mailbox. Your Microsoft administrator may need to approve it.');
 const res=await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',{headers:{Authorization:'Bearer '+result.accessToken}});
 const profile=await res.json();
 if(!res.ok)throw Error(profile.error?.message||'Could not identify your Microsoft mailbox.');
 const email=profile.mail||profile.userPrincipalName;
 if(!validEmail(email))throw Error('This account does not have a usable Microsoft mailbox address.');
 return {accessToken:result.accessToken,tokenExpiry:result.expiresOn?.getTime()-30000||Date.now()+3000000,sender:email};
}
export async function clearMicrosoftSession(){if(microsoftApp)await microsoftApp.clearCache();microsoftApp=undefined;}
export async function restoreMicrosoft(clientId,tenant,origin){
 if(!microsoftApp){microsoftApp=new PublicClientApplication(microsoftConfig(clientId,tenant,origin));await microsoftApp.initialize();}
 const accounts=microsoftApp.getAllAccounts();if(!accounts.length)return null;
 const result=await microsoftApp.acquireTokenSilent({account:microsoftApp.getActiveAccount()||accounts[0],scopes:['User.Read','Mail.Send']});
 const res=await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',{headers:{Authorization:'Bearer '+result.accessToken}});
 const profile=await res.json(),sender=profile.mail||profile.userPrincipalName;
 if(!res.ok||!validEmail(sender))throw Error('Could not restore Microsoft mailbox. Reconnect.');
 return {accessToken:result.accessToken,tokenExpiry:result.expiresOn.getTime()-30000,sender};
}
export {sendRequest,sendEmail} from './mail-payload.mjs';
