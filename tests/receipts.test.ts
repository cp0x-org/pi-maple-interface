import {it,expect} from 'vitest'
import {decodeFunctionResult,encodeFunctionData,parseAbi,stringToHex,type Address,type Hex} from 'viem'
import {createReplay, rpc} from '../qa/replay'
import {pools,stake,permissionManager} from '../src/contracts'

const from='0x1111111111111111111111111111111111111111' as const
const other='0x2222222222222222222222222222222222222222' as const
const abi=parseAbi([
 'function approve(address,uint256) returns (bool)',
 'function deposit(uint256,bytes32) returns (uint256)',
 'function allowance(address,address) view returns (uint256)',
 'function balanceOf(address) view returns (uint256)',
 'function requestRedeem(uint256,address) returns (uint256)',
 'function removeSharesById(uint256,uint256) returns (uint256,uint256)',
 'function userEscrowedShares(address) view returns (uint256)',
 'function requestsByOwner(address) view returns (uint256[],uint256[])',
 'function manualSharesAvailable(address) view returns (uint256)',
 'function redeem(uint256,address,address) returns (uint256)',
 'function hasPermission(address,address,bytes32) view returns (bool)'
])
const tx=(to:Address,data:Hex)=>({from,to,data,value:'0x0',chainId:'0x1'})
const meta=stringToHex('0:cp0x',{size:32})
const fixture=()=>{
 const replay=createReplay()
 let id=0
 const query=(method:string,...params:unknown[])=>replay.rpc({method,params,id:++id}).result
 const call=(to:Address,data:Hex)=>query('eth_call',{from,to,data},'latest') as Hex
 const balance=(to:Address)=>BigInt(call(to,encodeFunctionData({abi,functionName:'balanceOf',args:[from]})))
 const send=(to:Address,data:Hex,revert=false)=>{
   const before=BigInt(query('eth_blockNumber') as string)
   const hash=replay.send(tx(to,data),revert)
   expect(hash).toMatch(/^0x[0-9a-f]{64}$/)
   const receipt=query('eth_getTransactionReceipt',hash)
   expect(receipt).toMatchObject({transactionHash:hash,from,to,status:revert?'0x0':'0x1'})
   expect(BigInt(query('eth_blockNumber') as string)).toBe(before+1n)
   expect(query('eth_getTransactionReceipt',hash)).toEqual(receipt)
   return hash
 }
 return {replay,query,call,balance,send}
}
it('tracks approval, deposit, queue and cancellation through separate receipts',()=>{
 const {token,pool,router,queue}=pools.USDC
 const {send,call,query,balance}=fixture()
 const paid=12004390n,shares=10000000n
 const approve=encodeFunctionData({abi,functionName:'approve',args:[router,paid]})
 const deposit=encodeFunctionData({abi,functionName:'deposit',args:[paid,meta]})
 const allowance=()=>BigInt(call(token,encodeFunctionData({abi,functionName:'allowance',args:[from,router]})))
 expect(balance(token)).toBe(100000000n)
 expect(balance(pool)).toBe(0n)
 expect(()=>call(router,deposit)).toThrow()
 expect(BigInt(call(token,approve))).toBe(1n)
 expect(allowance()).toBe(0n)
 const first=send(token,approve)
 expect(allowance()).toBe(paid)
 expect(BigInt(call(router,deposit))).toBe(shares)
 expect(balance(token)).toBe(100000000n)
 expect(send(router,deposit)).not.toBe(first)
 expect(balance(token)).toBe(87995610n)
 expect(balance(pool)).toBe(shares)
 expect(allowance()).toBe(0n)
 const queued=()=>BigInt(call(queue,encodeFunctionData({abi,functionName:'userEscrowedShares',args:[from]})))
 send(pool,encodeFunctionData({abi,functionName:'requestRedeem',args:[4000000n,from]}))
 expect(queued()).toBe(4000000n)
 expect(balance(pool)).toBe(6000000n)
 const [ids,amounts]=decodeFunctionResult({abi,functionName:'requestsByOwner',data:call(queue,encodeFunctionData({abi,functionName:'requestsByOwner',args:[from]}))})
 expect(amounts).toEqual([4000000n])
 const cancel=encodeFunctionData({abi,functionName:'removeSharesById',args:[ids[0],4000000n]})
 expect(decodeFunctionResult({abi,functionName:'removeSharesById',data:call(queue,cancel)})).toEqual([4000000n,0n])
 send(queue,cancel)
 expect(balance(pool)).toBe(shares)
 expect(queued()).toBe(0n)
 expect(query('eth_getTransactionReceipt',first)).toMatchObject({status:'0x1'})
 expect(query('eth_getTransactionReceipt','0x'+'f'.repeat(64))).toBeNull()
 expect(fixture().balance(pool)).toBe(0n)
})
it('models zero-first USDT, denied deposits and reverted effects',()=>{
 const {token,router}=pools.USDT
 const {send,call,balance,replay}=fixture()
 const approval=(n:bigint)=>encodeFunctionData({abi,functionName:'approve',args:[router,n]})
 expect(()=>call(token,approval(11594140n))).toThrow()
 expect(call(token,approval(0n))).toBe('0x')
 send(token,approval(0n))
 send(token,approval(11594140n))
 const deposit=encodeFunctionData({abi,functionName:'deposit',args:[11594140n,meta]})
 send(router,deposit,true)
 expect(balance(token)).toBe(100000000n)
 send(router,deposit)
 expect(balance(pools.USDT.pool)).toBe(10000000n)
 expect(BigInt(call(permissionManager,encodeFunctionData({abi,functionName:'hasPermission',args:[pools.USDG.manager,from,stringToHex('P:deposit',{size:32})]})))).toBe(0n)
 expect(()=>replay.send({...tx(token,approval(0n)),from:other})).toThrow()
 expect(()=>replay.send({...tx(token,approval(0n)),chainId:'0x5'})).toThrow()
 expect(()=>replay.send({...tx(token,approval(0n)),value:'0x1'})).toThrow()
 expect(()=>replay.send(tx(token,encodeFunctionData({abi,functionName:'approve',args:[other,0n]})))).toThrow()
 expect(()=>replay.send(tx(other,approval(0n)))).toThrow()
 expect(()=>replay.send(tx(pools.USDG.router,deposit))).toThrow()
 expect(()=>rpc({method:'eth_sendTransaction',params:[tx(token,approval(0n))],id:3})).toThrow()
})
it('handles manual claims and stSYRUP redemption with different decimals',()=>{
 const {send,call,balance}=fixture()
 const redeem=(n:bigint)=>encodeFunctionData({abi,functionName:'redeem',args:[n,from,from]})
 const manual=()=>BigInt(call(pools.USDG.queue,encodeFunctionData({abi,functionName:'manualSharesAvailable',args:[from]})))
 expect(manual()).toBe(1000000n)
 send(pools.USDG.pool,redeem(1000000n))
 expect(manual()).toBe(0n)
 expect(balance(pools.USDG.token)).toBe(101025100n)
 expect(balance(stake.vault)).toBe(10n**19n)
 send(stake.vault,redeem(2n*10n**18n))
 expect(balance(stake.vault)).toBe(8n*10n**18n)
 expect(balance(stake.token)).toBe(2102043098055303294n)
})
