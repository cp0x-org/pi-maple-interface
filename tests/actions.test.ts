import { expect, it } from 'vitest'
import { decodeAbiParameters, encodeAbiParameters, type Hex } from 'viem'
import { units, rate, show, prepare, checkResult, sameStep, type Intent, type Position } from '../src/actions'
import { pools, stake } from '../src/contracts'

const owner = '0x1111111111111111111111111111111111111111'
const sample: Position = {
  page:'USDT', owner, block:40n, assets:8000000n, shares:5000000n, value:6000000n, balance:9100000n,
  cap:10000000n, limit:0n, allowed:true, manual:false, redeemable:0n, pending:[], canCancel:true,
  unitValue:1200000n, input:2000000n, toShares:1666667n, toAssets:2000000n, minted:1666666n
}
const form:Intent={page:'USDT',owner,mode:'deposit',amount:'2',choice:{kind:'form'}}
const plan=(p:Partial<Position>={},i:Partial<Intent>={})=>prepare({...sample,...p},{...form,...i})
const word=(n:bigint)=>encodeAbiParameters([{type:'uint256'}],[n])
const args=(data:Hex)=>('0x'+data.slice(10)) as Hex
it('validates the entire input down to one raw unit',()=>{
  for(const bad of ['','-1','0','1e6',' 2','1.0000001','1,2','00.000000','1'.repeat(80)]) expect(()=>units(bad,6)).toThrow()
  expect(units('0.000001',6)).toBe(1n)
  expect(units('0.000000000000000001',18)).toBe(1n)
  expect(show(9007199254740993000001n,6)).toBe('9,007,199,254,740,993.000001')
  expect(rate('47163289890000000000000000000')).toBe('4.72%')
  expect(rate('0')).toBe('0.00%')
  for(const bad of [null,undefined,0,'','NaN','-20']) expect(rate(bad)).toBeUndefined()
})
it('refuses unauthorized, mismatched, depleted or stale deposits before approval',()=>{
  for(const bad of [{allowed:false},{balance:1999999n},{cap:1999999n},{input:5n},{minted:0n},{page:'USDC' as const},{owner:stake.token}]) expect(()=>plan(bad)).toThrow()
})
it('approves exactly the target router, using zero first for USDT, never unlimited',()=>{
  const reset=plan({limit:1n})
  expect(reset.to).toBe(pools.USDT.token)
  expect(reset.data.slice(0,10)).toBe('0x095ea7b3')
  for (const [step,n] of [[reset,0n],[plan(),2000000n]] as const) {
    const [spender,amount]=decodeAbiParameters([{type:'address'},{type:'uint256'}],args(step.data))
    expect(spender.toLowerCase()).toEqual(pools.USDT.router)
    expect(amount).toBe(n)
    expect(()=>checkResult(step,'0x')).not.toThrow()
    expect(()=>checkResult(step,word(0n))).toThrow()
  }
  const usdc=plan({limit:1n,page:'USDC'},{page:'USDC'})
  expect(()=>checkResult(usdc,'0x')).toThrow()
  expect(()=>checkResult(usdc,word(1n))).not.toThrow()
  expect(sameStep(reset,plan())).toBe(false)
})
it('uses deposit on the router only after allowance refresh and handles all pools',()=>{
  for(const page of ['USDC','USDT','USDG'] as const) {
    const step=plan({limit:2000000n,page},{page})
    expect(step.to).toBe(pools[page].router)
    expect(step.data.slice(0,10)).toBe('0xc9630cb0')
    expect(decodeAbiParameters([{type:'uint256'},{type:'bytes32'}],args(step.data))).toEqual([2000000n,'0x303a63703078'+'00'.repeat(26)])
    expect(()=>checkResult(step,word(0n))).toThrow()
    expect(()=>checkResult(step,word(1666666n))).not.toThrow()
  }
})
it('requests exit shares even without deposit access, and Max uses all free shares',()=>{
  for(const [max,n] of [[undefined,1666667n],[5000000n,5000000n]] as const) {
    const step=plan({allowed:false},{mode:'withdraw',max})
    expect(step.to).toBe(pools.USDT.pool)
    expect(step.data.slice(0,10)).toBe('0x107703ab')
    expect(decodeAbiParameters([{type:'uint256'},{type:'address'}],args(step.data))).toEqual([n,owner])
    expect(()=>checkResult(step,word(n))).not.toThrow()
    expect(()=>checkResult(step,word(0n))).toThrow()
  }
  expect(()=>plan({shares:5n},{mode:'withdraw',max:5000000n})).toThrow()
  expect(()=>plan({value:1n},{mode:'withdraw'})).toThrow()
})
it('cancels only the selected outstanding request, detects partial processing and treats manual claims separately',()=>{
  const pos={pending:[{id:3n,shares:90n,value:109n},{id:7n,shares:80n,value:96n}]}
  const cancel={choice:{kind:'cancel',id:'7'} as const,amount:''}
  const step=plan(pos,cancel)
  expect(step.to).toBe(pools.USDT.queue)
  expect(step.data.slice(0,10)).toBe('0x4ec898aa')
  expect(decodeAbiParameters([{type:'uint256'},{type:'uint256'}],args(step.data))).toEqual([7n,80n])
  expect(sameStep(step,plan({pending:[{id:7n,shares:30n,value:36n}]},cancel))).toBe(false)
  expect(()=>plan({},cancel)).toThrow()
  expect(()=>plan({...pos,canCancel:false},cancel)).toThrow()
  const claim={choice:{kind:'claim'} as const,amount:''}
  expect(()=>plan({},claim)).toThrow()
  const c=plan({redeemable:44n},claim)
  expect(c.to).toBe(pools.USDT.pool)
  expect(c.data.slice(0,10)).toBe('0xba087652')
  expect(decodeAbiParameters([{type:'uint256'},{type:'address'},{type:'address'}],args(c.data))).toEqual([44n,owner,owner])
})
it('only redeems stSYRUP and limits by both shares and maxRedeem',()=>{
  const p={page:'SYRUP' as const,shares:9n,redeemable:8n,input:2n,toAssets:2n}
  const i={page:'SYRUP' as const,amount:'0.000000000000000002'}
  expect(()=>plan(p,i)).toThrow()
  expect(()=>plan(p,{...i,mode:'withdraw'})).toThrow()
  expect(()=>plan({...p,redeemable:1n},{...i,mode:'unstake'})).toThrow()
  const step=plan(p,{...i,mode:'unstake'})
  expect(step.to).toBe(stake.vault)
  expect(step.data.slice(0,10)).toBe('0xba087652')
  expect(decodeAbiParameters([{type:'uint256'},{type:'address'},{type:'address'}],args(step.data))).toEqual([2n,owner,owner])
})
