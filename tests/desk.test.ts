// @vitest-environment jsdom
import { vi, expect, it, beforeEach } from 'vitest'
import { Desk } from '../src/desk'
import type { Position } from '../src/actions'
import type { Address } from 'viem'
import type { Page } from '../src/view'
import * as live from '../src/network'

vi.mock('../src/network',async importOriginal=>({
  ...await importOriginal<typeof live>(),
  latest:vi.fn(),readPosition:vi.fn(),simulate:vi.fn(),receipt:vi.fn(),getRates:vi.fn()
}))
const account='0x1111111111111111111111111111111111111111' as Address
const other='0x2222222222222222222222222222222222222222' as Address
const hash='0x'+'a'.repeat(64)
let user=account,chain='0x1',allowed=true,limit=3000000n
const request=vi.fn(async ({method}:{method:string})=>{
  if(method==='eth_accounts'||method==='eth_requestAccounts')return [user]
  if(method==='eth_chainId')return chain
  if(method==='wallet_switchEthereumChain'){chain='0x1';return null}
  if(method==='eth_sendTransaction')return hash
  throw Error(method)
})
const sends=()=>request.mock.calls.filter(([c])=>c.method==='eth_sendTransaction').length
beforeEach(()=>{
  localStorage.clear()
  vi.resetAllMocks()
  user=account
  chain='0x1'
  allowed=true
  limit=3000000n
  vi.mocked(live.latest).mockResolvedValue(55n)
  vi.mocked(live.getRates).mockResolvedValue({})
  vi.mocked(live.readPosition).mockImplementation(async(page:Page,owner,block,input=0n):Promise<Position>=>({
    page,owner,block,input,assets:9000000n,shares:6000000n,value:6000000n,balance:9000000n,cap:8000000n,limit,allowed,
    manual:false,redeemable:0n,pending:[],canCancel:true,unitValue:1000000n,toShares:input,toAssets:input,minted:input
  }))
  vi.mocked(live.simulate).mockResolvedValue(2000000n)
  vi.mocked(live.receipt).mockResolvedValue({from:account,transactionHash:hash,status:'success',blockNumber:55n} as Awaited<ReturnType<typeof live.receipt>>)
})
async function connected() {
  const d=new Desk(()=>{})
  d.addProvider('extension','Test',{request,on:vi.fn(),removeListener:vi.fn()})
  await d.connect('extension')
  d.edit('2')
  return d
}
it('previews, re-simulates and sends only once on duplicate clicks',async()=>{
  const d=await connected()
  await d.preview({kind:'form'})
  expect(d.view().review?.title).toMatch(/deposit/i)
  expect(sends()).toBe(0)
  await Promise.all([d.confirm(),d.confirm()])
  expect(sends()).toBe(1)
  expect(live.simulate).toHaveBeenCalledTimes(2)
  expect(d.view().tx?.message).toMatch(/confirmed/i)
  expect(d.view().amount).toBe('')
})
it('never sends when chain, account, access or allowance changes',async()=>{
  for(const change of [()=>{chain='0x89'},()=>{user=other},()=>{allowed=false},()=>{limit=0n}]) {
    chain='0x1'; user=account; allowed=true; limit=3000000n
    const d=await connected()
    await d.preview({kind:'form'})
    expect(d.view().review).toBeDefined()
    change()
    await d.confirm()
    expect(d.view().failure).toBeTruthy()
    expect(sends()).toBe(0)
  }
})
it('rejects a stale wallet change during the second simulation',async()=>{
  const d=await connected()
  await d.preview({kind:'form'})
  vi.mocked(live.simulate).mockImplementationOnce(async()=>{user=other;return 2000000n})
  await d.confirm()
  expect(sends()).toBe(0)
})
it('requires explicit confirmation after approval, refuses a failing simulation',async()=>{
  limit=0n
  const d=await connected()
  await d.preview({kind:'form'})
  expect(d.view().review?.title).toMatch(/Approve/)
  await d.confirm()
  expect(d.view().amount).toBe('2')
  expect(sends()).toBe(1)
  limit=2000000n
  vi.mocked(live.simulate).mockRejectedValueOnce(new Error('revert'))
  await d.preview({kind:'form'})
  expect(d.view().review).toBeUndefined()
  expect(d.view().failure).toBeTruthy()
  expect(sends()).toBe(1)
})
it('recovers the original hash after reload and checks instead of duplicating',async()=>{
  const d=await connected()
  vi.mocked(live.receipt).mockRejectedValueOnce(Error('offline'))
  await d.preview({kind:'form'})
  await d.confirm()
  expect(d.view().tx?.retry).toBe(true)
  const restored=await connected()
  expect(restored.view().tx?.hash).toBe(hash)
  await restored.preview({kind:'form'})
  expect(restored.view().review).toBeUndefined()
  await restored.check()
  expect(restored.view().tx?.retry).toBe(false)
  expect(sends()).toBe(1)
})
it('separates an unsuccessful receipt from wallet rejection',async()=>{
  const d=await connected()
  await d.preview({kind:'form'})
  vi.mocked(live.receipt).mockResolvedValueOnce({from:account,transactionHash:hash,status:'reverted',blockNumber:56n} as Awaited<ReturnType<typeof live.receipt>>)
  await d.confirm()
  expect(d.view().tx?.message).toMatch(/revert/i)
  expect(d.view().tx?.retry).toBe(false)
  expect(d.view().busy).toBeUndefined()
})
it('does not require the APY API to withdraw',async()=>{
  vi.mocked(live.getRates).mockRejectedValue(Error('offline'))
  allowed=false
  const d=await connected()
  expect(d.view().needsAccess).toBe(true)
  d.change('withdraw')
  d.max()
  await d.preview({kind:'form'})
  expect(d.view().review?.title).toMatch(/withdrawal/i)
})
it('does not report a replacement cancellation as a successful deposit',async()=>{
  const d=await connected()
  const replacement=('0x'+'b'.repeat(64)) as `0x${string}`
  vi.mocked(live.receipt).mockResolvedValueOnce({from:account,transactionHash:replacement,status:'success',blockNumber:55n} as Awaited<ReturnType<typeof live.receipt>>)
  await d.preview({kind:'form'})
  await d.confirm()
  expect(d.view().tx?.message).toMatch(/replaced/i)
  expect(d.view().tx?.hash).toBe(replacement)
  expect(d.view().tx?.retry).toBe(false)
})
it('does not lose an updated quote to an older asynchronous snapshot',async()=>{
  const d=await connected()
  let release!:()=>void
  const old=new Promise<void>(r=>{release=r})
  vi.mocked(live.latest).mockImplementationOnce(async()=>{await old;return 54n})
  const loading=d.refresh()
  vi.useFakeTimers()
  try{
    d.edit('1')
    await vi.advanceTimersByTimeAsync(400)
    expect(d.view().quote).toBeTruthy()
    release()
    await loading
    expect(d.view().quote).toBeTruthy()
  }finally{vi.useRealTimers()}
})
it('keeps the reviewed shares through positive rate drift, but rejects loss or insufficient balance',async()=>{
  const normal=vi.mocked(live.readPosition).getMockImplementation()!
  for(const kind of ['gain','loss','spent']){
    request.mockClear()
    vi.mocked(live.readPosition).mockImplementation(normal)
    const d=await connected()
    d.change('withdraw')
    d.edit('2')
    await d.preview({kind:'form'})
    const first=vi.mocked(live.simulate).mock.lastCall![0]
    expect(first.count).toBe(2000000n)
    vi.mocked(live.readPosition).mockImplementation(async(page,owner,block,input,fixed)=>{
      const p=await normal(page,owner,block,input)
      const required=kind==='loss'?2000001n:1999999n
      const shares=fixed??required
      return {...p,shares:kind==='spent'?1999999n:p.shares,toShares:shares,toAssets:shares+(kind==='loss'?-1n:1n)}
    })
    await d.confirm()
    expect(sends()).toBe(kind==='gain'?1:0)
    if(kind==='gain')expect(vi.mocked(live.simulate).mock.lastCall![0].data).toBe(first.data)
    else expect(d.view().failure).toBeTruthy()
  }
})
it('can stop local tracking of a dropped hash without marking success or sending again',async()=>{
  const d=await connected()
  vi.mocked(live.receipt).mockRejectedValue(Error('not found'))
  await d.preview({kind:'form'})
  await d.confirm()
  const restored=await connected()
  expect(restored.view().tx?.retry).toBe(true)
  await restored.view().stopTracking('0x'+'e'.repeat(64))
  expect(restored.view().tx?.retry).toBe(true)
  expect(d.view().amount).toBe('2')
  await d.view().stopTracking(hash)
  expect(d.view().tx?.retry).toBe(false)
  expect(d.view().tx?.message).toMatch(/may still/i)
  expect(d.view().amount).toBe('')
  expect((await connected()).view().tx).toBeUndefined()
  expect(sends()).toBe(1)
})
it('does not claim the result of a relayed transaction from the relayer receipt alone',async()=>{
  const d=await connected()
  vi.mocked(live.receipt).mockResolvedValueOnce({from:other,transactionHash:hash,status:'success',blockNumber:55n} as Awaited<ReturnType<typeof live.receipt>>)
  await d.preview({kind:'form'})
  await d.confirm()
  expect(d.view().tx?.message).toMatch(/relay/i)
  expect(d.view().tx?.retry).toBe(false)
})
it('rejects grouped amounts on every input path including key-by-key entry',async()=>{
  const d=await connected()
  d.edit('')
  for(const char of '1,000')d.edit(d.view().amount+char)
  expect(d.view().amount).toBe('1,000')
  expect(d.view().blocked).toMatch(/1000/)
  await d.preview({kind:'form'})
  expect(d.view().review).toBeUndefined()
  d.edit('1,000')
  expect(d.view().blocked).toMatch(/1000/)
  expect(sends()).toBe(0)
})
it('preserves a fractional amount across a queue review',async()=>{
  const d=await connected()
  d.edit('2.5')
  await d.refresh()
  const quote=d.view().quote
  expect(quote).toBeTruthy()
  const normal=vi.mocked(live.readPosition).getMockImplementation()!
  vi.mocked(live.readPosition).mockImplementation(async(...args)=>({...await normal(...args),pending:[{id:7n,shares:10n,value:12n}]}))
  await d.preview({kind:'cancel',id:'7'})
  expect(d.view().review?.title).toMatch(/Cancel/)
  d.close()
  expect(d.view().quote).toBe(quote)
})
it('reports a failed relayed receipt and clears a resolved clock warning',async()=>{
  const d=await connected()
  vi.mocked(live.latest).mockImplementationOnce(async(_min,display)=>{display?.('device clock');return 55n})
  await d.refresh()
  expect(d.view().failure).toMatch(/clock/)
  await d.preview({kind:'form'})
  expect(d.view().failure).toBeUndefined()
  vi.mocked(live.receipt).mockResolvedValueOnce({from:other,transactionHash:hash,status:'reverted',blockNumber:55n} as Awaited<ReturnType<typeof live.receipt>>)
  await d.confirm()
  expect(d.view().tx?.message).toMatch(/reverted/i)
})
it('permits switching networks while preserving the pending transaction',async()=>{
  const d=await connected()
  vi.mocked(live.receipt).mockRejectedValueOnce(Error('not found'))
  await d.preview({kind:'form'})
  await d.confirm()
  chain='0x89'
  const restored=await connected()
  expect(restored.view().wrongChain).toBe(true)
  await restored.switchChain()
  expect(request.mock.calls.some(([q])=>q.method==='wallet_switchEthereumChain')).toBe(true)
  await vi.waitFor(()=>expect(restored.view().owner).toBe(account))
  expect(restored.view().wrongChain).toBe(false)
  expect(restored.view().tx?.hash).toBe(hash)
  expect(restored.view().tx?.retry).toBe(true)
  await restored.preview({kind:'form'})
  expect(restored.view().review).toBeUndefined()
  expect(sends()).toBe(1)
})
it('does not announce the same stale block warning twice',async()=>{
  const d=await connected()
  const text='Ethereum data may be stale or your device clock may be off. Refresh before transacting.'
  vi.mocked(live.latest).mockImplementationOnce(async(_min,display)=>{display?.(text);return 55n})
  await d.refresh()
  const {Notice}=await import('../src/actions')
  vi.mocked(live.latest).mockRejectedValueOnce(new Notice(text))
  await d.preview({kind:'form'})
  expect(d.view().failure).toBe(text)
  expect(sends()).toBe(0)
})
