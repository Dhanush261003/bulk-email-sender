import {escapeHTML,sanitizeHTML} from './template.mjs';
export function newBlock(type='text') {
 return {id:crypto.randomUUID(),type,text:type==='heading'?'Your heading':type==='button'?'Learn more':'Write your message here.',color:'#222222',background:'#ffffff',align:'left',padding:16,size:type==='heading'?28:16,url:'https://example.com',width:240,alt:''};
}
export function blocksHTML(blocks) {
 const rows=blocks.map(b=>{
  const align=['left','center','right'].includes(b.align)?b.align:'left';
  const color=/^#[a-f0-9]{6}$/i.test(b.color)?b.color:'#222222';
  const background=/^#[a-f0-9]{6}$/i.test(b.background)?b.background:'#ffffff';
  const size=Math.min(64,Math.max(10,Number(b.size)||16)),padding=Math.min(80,Math.max(0,Number(b.padding)||0));
  const style=`color:${color};font-family:Arial,sans-serif;font-size:${size}px;line-height:1.5;text-align:${align};padding:${padding}px;background-color:${background}`;
  let text=escapeHTML(b.text).replace(/\n/g,'<br>');
  if(b.bold)text='<strong>'+text+'</strong>';if(b.italic)text='<em>'+text+'</em>';if(b.underline)text='<u>'+text+'</u>';
  const url=escapeHTML(b.url||'');
  if(b.type==='heading')text=`<h2 style="margin:0;font-size:${size}px;color:${color}">${text}</h2>`;
  if(b.type==='link')text=`<a href="${url}" style="color:${color}">${text}</a>`;
  if(b.type==='button')text=`<table role="presentation" align="${align}" cellspacing="0" cellpadding="0"><tr><td bgcolor="${color}" style="padding:12px 24px"><a href="${url}" style="color:#ffffff;text-decoration:none;display:inline-block">${text}</a></td></tr></table>`;
  if(b.type==='image')text=`<img src="cid:${escapeHTML(b.assetId||'missing')}" width="${Math.min(600,Math.max(24,Number(b.width)||240))}" alt="${escapeHTML(b.alt)}" style="display:block;width:${Math.min(600,Math.max(24,Number(b.width)||240))}px;max-width:100%;height:auto;margin:${align==='center'?'0 auto':align==='right'?'0 0 0 auto':'0'}">`;
  if(b.type==='spacer')text='&nbsp;';
  return `<tr><td align="${align}" style="${style}">${text}</td></tr>`;
 }).join('');
 return sanitizeHTML(`<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px">${rows}</table></td></tr></table>`);
}
export function referencedAssets(html,assets){
 const ids=[...html.matchAll(/\bsrc=["']cid:([^"']+)["']/gi)].map(m=>m[1]);
 return [...new Set(ids)].map(id=>{const a=assets.find(a=>a.id===id);if(!a)throw Error('Missing image '+id+'. Replace it before sending.');return {contentId:a.id,name:a.name,contentType:a.type,contentBytes:a.base64};});
}
export function previewAssets(html,assets){
 return html.replace(/\bsrc=(["'])cid:([^"']+)\1/gi,(all,q,id)=>{const a=assets.find(a=>a.id===id);return a?`src=${q}data:${a.type};base64,${a.base64}${q}`:all;});
}
export function importEmbeddedImages(html,assets){
 // Self-contained HTML exports can be imported again without sending data URLs.
 return html.replace(/\bsrc=(["'])data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)\1/gi,(all,q,type,base64)=>{
  if(base64.length>666668)throw Error('An embedded image exceeds 500 KB. Resize it before importing.');
  const id=crypto.randomUUID();assets.push({id,name:'Imported image.'+type.split('/')[1],type:type.toLowerCase(),base64});return `src=${q}cid:${id}${q}`;
 });
}
