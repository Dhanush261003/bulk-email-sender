import {DOMPurify} from './vendor.mjs';
import {mergeTemplate} from './core.mjs';
export function escapeHTML(value) {
 return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
export function sanitizeHTML(html) {
 // Body attributes disappear when an email document becomes a fragment. Preserve
 // its presentation on a sanitized wrapper instead of silently losing backgrounds.
 if(/<body(?:\s|>)/i.test(html)){
  const original=new window.DOMParser().parseFromString(html,'text/html'),body=original.body;
  let style=body.getAttribute('style')||'';
  for(const [attribute,property] of [['bgcolor','background-color'],['text','color']]){const value=body.getAttribute(attribute);if(value&&/^(#[a-f0-9]{3,8}|[a-z]+)$/i.test(value))style+=`;${property}:${value}`;}
  html=[...original.head.querySelectorAll('style')].map(s=>s.outerHTML).join('')+`<div class="${escapeHTML(body.className)}" style="${escapeHTML(style)}">${body.innerHTML}</div>`;
 }
 const clean=DOMPurify.sanitize(html,{
  USE_PROFILES:{html:true},FORCE_BODY:true,
  FORBID_TAGS:['script','iframe','object','embed','form','input','button','textarea','select','video','audio','link','meta','base'],
  FORBID_ATTR:['srcset','action','formaction','autofocus','contenteditable'],
  ALLOW_DATA_ATTR:false
 });
 const doc=new window.DOMParser().parseFromString(clean,'text/html');
 for(const el of doc.querySelectorAll('*')){
  for(const attr of ['src','href','background'])if(el.hasAttribute(attr)){
   const value=el.getAttribute(attr).trim();
   const allowed=attr==='href'?/^(https?:|mailto:|tel:|#|{{)/i:/^(https:|cid:|data:image\/(png|jpeg|gif|webp);base64,|{{)/i;
   if(!allowed.test(value))el.removeAttribute(attr);
  }
  if(el.hasAttribute('style'))el.setAttribute('style',el.getAttribute('style').replace(/(?:url\s*\([^)]*\)|expression\s*\([^)]*\)|@import[^;]*;?)/gi,''));
 }
 for(const style of doc.querySelectorAll('style'))style.textContent=style.textContent.replace(/@import[^;]*;?|url\s*\([^)]*\)|expression\s*\([^)]*\)/gi,'');
 return [...doc.head.querySelectorAll('style')].map(s=>s.outerHTML).join('')+doc.body.innerHTML;
}
export function renderMessage(template,data) {
 if(template.format!=='html')return mergeTemplate(template.body,data);
 const safeData=Object.fromEntries(Object.entries(data).map(([key,value])=>[key,escapeHTML(value)]));
 return sanitizeHTML(mergeTemplate(template.body,safeData));
}
export function previewDocument(html) {
 return '<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src https: data:; font-src \'none\'; form-action \'none\'; base-uri \'none\'"><meta name="referrer" content="no-referrer"><style>body{margin:0;padding:0;font:16px/1.5 Arial,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>'+html+'</body></html>';
}
