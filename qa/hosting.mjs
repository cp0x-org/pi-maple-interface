import assert from 'node:assert/strict'

// Run against the local container, never against a production host.
async function request(path, method='GET') {
  return fetch('http://127.0.0.1:4173'+path,{method,redirect:'error',signal:AbortSignal.timeout(5000)})
}
const entry=await request('/')
assert.equal(entry.status,200)
assert.equal(entry.headers.get('cache-control'),'no-cache')
const html=await entry.text()
for(const ext of ['js','css']){
  const asset=[...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m=>m[1]).find(s=>s.endsWith('.'+ext))
  assert.ok(asset,'Missing '+ext+' reference')
  for(const method of ['GET','HEAD']){
    const ok=await request(asset,method)
    assert.equal(ok.status,200)
    assert.match(ok.headers.get('cache-control')??'',/immutable/)
    if(method==='GET')assert.ok((await ok.arrayBuffer()).byteLength>0)
    const absent=await request('/assets/index-not-shipped.'+ext,method)
    assert.equal(absent.status,404)
    assert.match(absent.headers.get('cache-control')??'',/no-cache|no-store/,'Never cache a missing '+ext+' as immutable')
    assert.doesNotMatch(absent.headers.get('cache-control')??'',/immutable|max-age=[1-9]/)
    await absent.arrayBuffer()
  }
}
console.log('HTML, JS and CSS hosting checks passed for GET and HEAD')
