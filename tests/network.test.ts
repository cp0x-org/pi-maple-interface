import { it,expect,vi } from 'vitest'
import { checkedRequests,checkedRates, matches, validBlock, client, simulate } from '../src/network'
import { type Step } from '../src/actions'
import { pools } from '../src/contracts'
it('keeps the explicit empty USDT approval response distinct from no RPC answer',async()=>{
  const account='0x1111111111111111111111111111111111111111'
  const step:Step={kind:'approve',to:pools.USDT.token,data:'0x095ea7b3',owner:account,count:1n,
    view:{title:'Approve USDT',target:pools.USDT.token,facts:[]}}
  const request=vi.spyOn(client,'request')
  const wrapper=vi.spyOn(client,'call').mockResolvedValue({data:undefined})
  try{
    request.mockResolvedValueOnce('0x')
    await expect(simulate(step,account,55n)).resolves.toBeUndefined()
    expect(request).toHaveBeenCalledWith({method:'eth_call',params:[{from:account,to:step.to,data:step.data},'0x37']})
    request.mockResolvedValueOnce(undefined)
    await expect(simulate(step,account,55n)).rejects.toThrow()
  }finally{request.mockRestore();wrapper.mockRestore()}
})
it('checks escrow sum, positive unique request IDs, ownership list length and partial execution',()=>{
  expect(checkedRequests([[7n,11n],[15n,42n]],57n)).toEqual([{id:7n,shares:15n},{id:11n,shares:42n}])
  expect(checkedRequests([[],[]],0n)).toEqual([])
  expect(()=>checkedRequests([[7n],[15n]],57n)).toThrow()
  expect(()=>checkedRequests([[7n,7n],[15n,42n]],57n)).toThrow()
  expect(()=>checkedRequests([[7n],[]],0n)).toThrow()
})
it('does not use APY by symbol or invent missing values',()=>{
  const item={id:pools.USDC.pool,weeklyApy:'10000000000000000000000000000',monthlyApy:null}
  expect(checkedRates({data:{poolV2S:[item]}}).USDC).toEqual({apy7:'1.00%',apy30:undefined})
  expect(checkedRates({data:{poolV2S:[item]}}).USDT).toBeUndefined()
  expect(()=>checkedRates({data:{poolV2S:[item,item]}})).toThrow()
  expect(()=>checkedRates({errors:[{message:'bad'}]})).toThrow()
})
it('checks the chain, timestamp, contract links and token scale before use',()=>{
  expect(()=>matches([[pools.USDC.token.toUpperCase(),pools.USDC.token],[6,6]])).not.toThrow()
  expect(()=>matches([[pools.USDT.router,pools.USDC.router],[18,6]])).toThrow()
  expect(()=>matches([[18,6]])).toThrow()
  expect(()=>validBlock(1,BigInt(Math.floor(Date.now()/1000)))).not.toThrow()
  expect(()=>validBlock(2,BigInt(Math.floor(Date.now()/1000)))).toThrow()
  expect(()=>validBlock(1,1n)).toThrow()
})
it('warns on a skewed clock for display and still blocks a stale simulation or wrong network',()=>{
  const warn=vi.fn()
  expect(()=>validBlock(1,1n,warn)).not.toThrow()
  expect(warn.mock.lastCall?.[0]).toMatch(/clock/i)
  expect(()=>validBlock(1,1n)).toThrow(/clock/i)
  expect(()=>validBlock(2,1n,warn)).toThrow(/network/i)
})
