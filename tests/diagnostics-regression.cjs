// Diagnostic logs: [TWP-DIAG] lines must appear for rejected or unchanged
// Google results and stay silent for healthy ones. Controlled provider,
// Node VM, no network, no benchmark.
const assert=require('node:assert/strict');
const {make,settle,source}=require('./google-page-fixture.cjs');
let passed=0;async function test(name,fn){await fn();passed++;console.log('PASS',name);}
function capture(f){const logs=[];f.context.console.warn=(...a)=>logs.push(a.join(' '));return logs;}
(async()=>{
 await test('healthy Google translations write no diagnostic line',async()=>{
  const f=make('github.com','success',{rows:[[source]]});const logs=capture(f);f.run();await settle();await f.advance(9000);
  assert.equal(logs.filter(l=>l.includes('[TWP-DIAG]')).length,0);
  assert.equal(f.context.piecesToTranslate[0].isTranslated,true);
 });
 await test('unchanged text with a known language is reported as rejected and the retry budget is logged',async()=>{
  const f=make('github.com','unchanged',{rows:[[source]]});const logs=capture(f);f.run();await settle();await f.advance(9000);
  const diag=logs.filter(l=>l.startsWith('[TWP-DIAG] google {'));
  assert.ok(diag.length>=1);assert.ok(diag.every(l=>l.includes('"outcome":"rejected"')&&l.includes('"sameAsSource":1')));
  assert.equal(logs.filter(l=>l.includes('[TWP-DIAG] nuovo tentativo')).length,2);
  assert.equal(logs.filter(l=>l.includes('[TWP-DIAG] blocco lasciato in originale dopo 3 tentativi')).length,1);
  assert.equal(f.context.piecesToTranslate[0].failed,true);
 });
 await test('unchanged text without a detected language is reported as complete, not hidden',async()=>{
  const f=make('github.com','unchanged',{rows:[[source]],detected:'und'});const logs=capture(f);f.run();await settle();await f.advance(9000);
  const diag=logs.filter(l=>l.startsWith('[TWP-DIAG] google {'));
  assert.ok(diag.length>=1);assert.ok(diag[0].includes('"outcome":"complete"')&&diag[0].includes('"lang":"und"')&&diag[0].includes('"sameAsSource":1'));
 });
 await test('a throwing console cannot change the translation result',async()=>{
  const f=make('github.com','success',{rows:[[source]]});f.context.console.warn=()=>{throw new Error('console failure');};f.run();await settle();await f.advance(9000);
  assert.equal(f.context.piecesToTranslate[0].isTranslated,true);
 });
 await test('text already in the target language returned unchanged stays silent',async()=>{
  const f=make('github.com','unchanged',{rows:[[source]],detected:'it'});const logs=capture(f);f.run();await settle();await f.advance(9000);
  assert.equal(logs.filter(l=>l.startsWith('[TWP-DIAG] google {')).length,0);
  assert.equal(f.context.piecesToTranslate[0].isTranslated,true);
 });
 await test('a partial Google answer is reported as rejected and the page logs the missing text',async()=>{
  const f=make('github.com','partialOnce');const logs=capture(f);f.run();await settle();await f.advance(9000);
  assert.ok(logs.some(l=>l.startsWith('[TWP-DIAG] google {')&&l.includes('"outcome":"rejected"')&&l.includes('"missing":1')));
  assert.ok(logs.some(l=>l.includes('[TWP-DIAG] scarto pagina:')&&l.includes('testo mancante')));
 });
 await test('a transport failure is reported as an empty answer to the page',async()=>{
  const f=make('github.com','failOnce');const logs=capture(f);f.run();await settle();await f.advance(9000);
  assert.ok(logs.some(l=>l.includes('[TWP-DIAG] google risposta vuota alla pagina')&&l.includes('"status":"error"')));
  assert.ok(logs.some(l=>l.includes('[TWP-DIAG] scarto pagina:')&&l.includes('testo mancante')));
 });
 console.log(JSON.stringify({passed,environment:'production Google adapter and page routines; controlled provider, Node VM, no network',benchmark:false}));
})().catch(e=>{console.error(e);process.exitCode=1;});
