import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCSV,buildAudience,inferColumns,mergeTemplate,missingFields,buildRawMessage} from './dist/core.mjs';
test('CSV supports BOM, CRLF, quoted commas, escaped quotes and multiline fields',()=>{
 const csv=parseCSV('\uFEFFname,gmail,note\r\n"Sharma, Priya",priya@example.com,"Hello ""friend""\nThanks"\r\n');
 assert.deepEqual(csv.headers,['name','gmail','note']);
 assert.equal(csv.rows[0][0],'Sharma, Priya');assert.equal(csv.rows[0][2],'Hello "friend"\nThanks');
});
test('rejects malformed, ambiguous and empty CSV input',()=>{
 for(const text of ['name,email\n"Alex,a@example.com','name,name\nA,B','name,email\nAlex,a@example.com,extra','name,email','name,email\n"Alex"oops,a@example.com'])assert.throws(()=>parseCSV(text));
});
test('maps Gmail column, excludes duplicates, invalid email and missing name',()=>{
 const people=buildAudience(parseCSV('name,gmail\nPriya,p@example.com\nAlex,P@example.com\nJames,bad\n,x@example.com'),'name','gmail');
 assert.deepEqual(people.map(p=>p.status),['Ready','Duplicate','Invalid email','Missing name']);
 assert.equal(people[0].data.email,'p@example.com');
});
test('merges literal recipient text without reprocessing placeholders',()=>{
 assert.equal(mergeTemplate('Dear {{ name }}, {{event}}',{name:'<Alex> {{event}}',event:'Meetup'}),'Dear <Alex> {{event}}, Meetup');
 assert.deepEqual(missingFields('{{name}} {{event}} {{event}}',{name:'Priya'}),['event']);
});
test('MIME encodes Unicode names and body and rejects header injection',()=>{
 const raw=buildRawMessage('p@example.com','Thank you, प्रिया!','Hello 👋\nThank you!');
 const msg=Buffer.from(raw,'base64url').toString('utf8');
 assert.match(msg,/To: p@example.com\r\n/);
 const body=msg.split('\r\n\r\n')[1];assert.equal(Buffer.from(body,'base64').toString('utf8'),'Hello 👋\nThank you!');
 assert.throws(()=>buildRawMessage('p@example.com','Hi\r\nBcc: x@example.com','x'));
 assert.throws(()=>buildRawMessage('p@example.com\r\nBcc:x@example.com','Hi','x'));
});

test('recognizes volunteer CSV columns in any order and creates short event aliases',()=>{
 const csv=parseCSV('gmail,Event name,Volunteer Name,Location of the event happend\npriya@example.com,Beach Cleanup,Priya,Chennai');
 const mapped=inferColumns(csv.headers);
 assert.deepEqual(mapped,{name:'volunteer_name',email:'gmail',event:'event_name',location:'location_of_the_event_happend'});
 const [person]=buildAudience(csv,mapped.name,mapped.email,mapped.event,mapped.location);
 assert.equal(person.status,'Ready');
 assert.equal(mergeTemplate('Dear {{volunteer_name}}, thank you for {{event_name}} at {{event_location}}. Email: {{gmail}}',person.data),'Dear Priya, thank you for Beach Cleanup at Chennai. Email: priya@example.com');
 assert.equal(person.data.location_of_the_event_happend,'Chennai');
});
test('supports manual event mappings and detects blank event values',()=>{
 const csv=parseCSV('Person,Address,Activity,Place\nPriya,p@example.com,Cleanup,Chennai\nArun,a@example.com,Planting,');
 const people=buildAudience(csv,'person','address','activity','place');
 assert.equal(people[0].data.event_name,'Cleanup');assert.equal(people[0].data.event_location,'Chennai');
 assert.deepEqual(missingFields('{{volunteer_name}} {{event_name}} {{event_location}}',people[1].data),['event_location']);
});
