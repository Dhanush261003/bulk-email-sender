export function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], field = '', quoted = false, ended = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; ended = true; }
      else field += c;
    } else if (c === '"') {
      if (field || ended) throw new Error('Unexpected quote in CSV. Put quotes around the entire field.');
      quoted = true;
    } else if (c === ',') { row.push(field.trim()); field = ''; ended = false; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim()); if (row.some(Boolean)) rows.push(row);
      row = []; field = ''; ended = false;
    } else {
      if (ended && !/\s/.test(c)) throw new Error('Unexpected text after a quoted CSV field.');
      if (!ended) field += c;
    }
  }
  if (quoted) throw new Error('A quoted CSV field is missing its closing quote.');
  row.push(field.trim()); if (row.some(Boolean)) rows.push(row);
  if (rows.length < 2) throw new Error('Include a header row and at least one recipient.');
  const headers = rows.shift().map(h => h.trim().toLowerCase().replace(/\s+/g, '_'));
  if (headers.some(h => !h) || new Set(headers).size !== headers.length) throw new Error('CSV headers must be unique and nonempty.');
  if (rows.some(r => r.length !== headers.length)) throw new Error('Every CSV row must have the same number of columns as the header.');
  if (rows.length > 2000) throw new Error('Please import up to 2,000 rows per campaign.');
  return { headers, rows };
}
export const validEmail = email => /^[^\s@<>,";\r\n]+@[^\s@<>,";\r\n]+\.[^\s@<>,";\r\n]+$/.test(email);
export function inferColumns(headers) {
  const choose = aliases => aliases.find(key => headers.includes(key)) || '';
  return {
    name: choose(['volunteer_name','name','full_name','fullname','first_name']) || headers[0],
    email: choose(['gmail','email','email_address','emailaddress','e-mail']) || headers[1] || headers[0],
    event: choose(['event_name','event','name_of_the_event']),
    location: choose(['event_location','location_of_the_event_happend','location_of_the_event_happened','location_of_the_event','location','venue'])
  };
}
export function buildAudience(csv, nameKey, emailKey, eventKey = inferColumns(csv.headers).event, locationKey = inferColumns(csv.headers).location) {
  const seen = new Set();
  return csv.rows.map((values, i) => {
    const data = Object.fromEntries(csv.headers.map((h, n) => [h, values[n]]));
    const name = (data[nameKey] || '').trim(), email = (data[emailKey] || '').trim();
    let status = !validEmail(email) ? 'Invalid email' : !name ? 'Missing name' : seen.has(email.toLowerCase()) ? 'Duplicate' : 'Ready';
    if (status === 'Ready') seen.add(email.toLowerCase());
    const eventName = (data[eventKey] || '').trim(), eventLocation = (data[locationKey] || '').trim();
    return { id: i, name, email, data: { ...data, name, volunteer_name:name, email, gmail:email, event_name:eventName, event_location:eventLocation }, status };
  });
}
export function mergeTemplate(template, data) {
  return template.replace(/{{\s*([^{}\r\n]+?)\s*}}/g, (all, key) => Object.hasOwn(data, key) ? data[key] : all);
}
export function missingFields(template, data) {
  return [...new Set([...template.matchAll(/{{\s*([^{}\r\n]+?)\s*}}/g)].map(m => m[1]))].filter(k => !Object.hasOwn(data, k) || !data[k]);
}
export function buildRawMessage(to, subject, body, format = 'text', attachments = []) {
  if (!validEmail(to) || /[\r\n]/.test(subject)) throw new Error('Invalid email address or subject.');
  const b64 = str => {
    const bytes = new TextEncoder().encode(str);
    let binary = ''; for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary);
  };
  const encodedBody = b64(body).match(/.{1,76}/g)?.join('\r\n') || '';
  const subjectChunks = []; let chunk = '';
  for (const char of subject) {
    if (new TextEncoder().encode(chunk + char).length > 30) { subjectChunks.push(chunk); chunk = ''; }
    chunk += char;
  }
  if (chunk || !subjectChunks.length) subjectChunks.push(chunk);
  const encodedSubject = subjectChunks.map(s => '=?UTF-8?B?' + b64(s) + '?=').join('\r\n ');
  let content = 'Content-Type: ' + (format === 'html' ? 'text/html' : 'text/plain') + '; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + encodedBody;
  if(attachments.length){
   const boundary='letterly_'+crypto.randomUUID();
   const parts=attachments.map(a=>{
    if(!/^[\w.-]+$/.test(a.contentId)||!/^image\/(png|jpeg|gif|webp)$/.test(a.contentType)||! /^[A-Za-z0-9+/=]+$/.test(a.contentBytes))throw Error('Invalid image attachment.');
    return `Content-Type: ${a.contentType}\r\nContent-ID: <${a.contentId}>\r\nContent-Disposition: inline; filename="image.${a.contentType.split('/')[1]}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${a.contentBytes.match(/.{1,76}/g).join('\r\n')}`;
   });
   content=`Content-Type: multipart/related; boundary="${boundary}"\r\n\r\n--${boundary}\r\n${content}\r\n`+parts.map(p=>`--${boundary}\r\n${p}\r\n`).join('')+`--${boundary}--`;
  }
  const message = 'To: ' + to + '\r\nSubject: ' + encodedSubject + '\r\nMIME-Version: 1.0\r\n'+content;
  return b64(message).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
