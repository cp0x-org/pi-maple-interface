import { encodeFunctionData, formatUnits, maxUint256, parseUnits, type Address, type Hex } from 'viem'
import { abi, attribution, pools, stake } from './contracts'
import type { Choice, Mode, Page, View } from './view'

export type Position = {
  page: Page, owner?: Address, block: bigint, assets: bigint, shares: bigint, value: bigint, balance: bigint,
  cap: bigint, limit: bigint, allowed: boolean, manual: boolean, redeemable: bigint,
  pending: {id:bigint,shares:bigint,value:bigint}[], canCancel: boolean, unitValue: bigint,
  input: bigint, toShares: bigint, toAssets: bigint, minted: bigint,
  depositError?: string, queueError?: string
}
export type Intent = {page:Page,owner:Address,mode:Mode,amount:string,max?:bigint,choice:Choice}
export type Step = {
  to:Address, data:Hex, kind:'reset'|'approve'|'deposit'|'withdraw'|'claim'|'cancel'|'unstake',
  view:NonNullable<View['review']>, owner:Address, count:bigint, expected?:bigint
}
export class Notice extends Error {}
export function requireValue(test:unknown, message:string):asserts test {
  if(!test) throw new Notice(message)
}
export function units(text:string,places:number) {
  requireValue(text.length > 0,'Enter an amount.')
  requireValue(!text.includes(','),'Use a decimal point, as in 1.25. Enter thousands without a separator, as in 1000.')
  requireValue(text.length<=100 && /^\d+(?:\.\d*)?$/.test(text) && (text.split('.')[1]?.length??0)<=places,
    'Enter a number with up to '+places+' decimal places.')
  const result=parseUnits(text,places)
  requireValue(result>0n && result<=maxUint256,'Enter a positive amount within range.')
  return result
}
export function show(value:bigint,places=6) {
  const [whole,frac]=formatUnits(value,places).split('.')
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(frac?'.'+frac:'')
}
export function rate(raw:unknown) {
  if(typeof raw!=='string'||!/^\d{1,78}$/.test(raw))return
  const bp=(BigInt(raw)+5n*10n**25n)/(10n**26n)
  return String(bp/100n)+'.'+String(bp%100n).padStart(2,'0')+'%'
}
export function prepare(p:Position, i:Intent):Step {
  const {owner,page,mode,amount,choice}=i
  requireValue(p.owner===owner&&page===p.page,'The wallet or pool changed. Refresh to continue.')
  function make(kind:Step['kind'],to:Address,data:Hex,count:bigint,title:string,facts:[string,string][],warning?:string,expected?:bigint):Step {
    return {to,data,kind,count,expected,owner,view:{title,target:to,facts:[['Network','Ethereum'],['Account',owner],...facts],warning}}
  }
  const redeem=(vault:Address,n:bigint)=>encodeFunctionData({abi,functionName:'redeem',args:[n,owner,owner]})
  if(page==='SYRUP') {
    requireValue(mode==='unstake' && choice.kind==='form','Only unstaking is available.')
    const n=units(amount,18)
    requireValue(n===p.input && n<=p.redeemable && n<=p.shares && p.toAssets>0n,'Check your available stSYRUP and refresh.')
    return make('unstake',stake.vault,redeem(stake.vault,n),n,'Unstake SYRUP',
      [['Redeem',show(n,18)+' stSYRUP'],['Estimated return',show(p.toAssets,18)+' SYRUP']],undefined,p.toAssets)
  }
  const {pool,queue,router,token}=pools[page]
  const coin=(n:bigint)=>show(n)+' '+page
  const syrup=(n:bigint)=>show(n)+' syrup'+page
  if(choice.kind==='cancel') {
    const req=p.pending.find(row=>row.id.toString()===choice.id)
    requireValue(req && req.shares>0n && p.canCancel && !p.queueError,'Request changed or cancellation unavailable. Refresh your position.')
    return make('cancel',queue,encodeFunctionData({abi,functionName:'removeSharesById',args:[req.id,req.shares]}),req.shares,
      'Cancel withdrawal',[['Request','#'+choice.id],['Shares returned',syrup(req.shares)]],'This removes the remaining shares from the queue.')
  }
  if(choice.kind==='claim') {
    requireValue(!p.queueError && p.redeemable>0n,'No processed shares are ready to claim.')
    return make('claim',pool,redeem(pool,p.redeemable),p.redeemable,'Claim '+page,[['Redeem',syrup(p.redeemable)]])
  }
  requireValue(mode==='deposit'||mode==='withdraw','Choose a pool action.')
  if(mode==='deposit') {
    requireValue(!p.depositError,p.depositError??'Deposit information unavailable.')
    requireValue(p.allowed,'Maple authorization required for this wallet.')
  }
  const n=units(amount,6)
  requireValue(n===p.input,'Updating quote. Try again shortly.')
  if(mode==='withdraw') {
    const exiting=i.max??p.toShares
    requireValue(!p.queueError,p.queueError??'Queue unavailable.')
    requireValue(i.max===undefined||i.max===p.shares,'Your free share balance changed. Select Max again.')
    requireValue(n<=p.value&&exiting>0n&&exiting<=p.shares,'Amount exceeds your free position.')
    const out=i.max!==undefined?p.value:p.toAssets
    requireValue(out>=n,'The reviewed shares no longer cover the requested amount. Review again.')
    return make('withdraw',pool,encodeFunctionData({abi,functionName:'requestRedeem',args:[exiting,owner]}),exiting,
      'Request withdrawal',[['Enter queue',syrup(exiting)],['Current estimate',coin(out)]],
      'The final amount depends on the processing rate. '+(p.manual?'Claim after processing.':'Maple sends the assets to your wallet automatically.'))
  }
  requireValue(n<=p.balance,'Insufficient '+page+' balance.')
  requireValue(n<=p.cap,'Amount exceeds the available pool capacity.')
  requireValue(p.minted>0n,'Amount too small to receive shares.')
  if(p.limit<n) {
    const reset=page==='USDT' && p.limit!==0n
    const grant=reset?0n:n
    return make(reset?'reset':'approve',token,encodeFunctionData({abi,functionName:'approve',args:[router,grant]}),grant,
      reset?'Reset USDT allowance':'Approve '+page,[['Spender',router],['New allowance',coin(grant)]],
      reset?'USDT requires clearing your old allowance first.':'This allows the Maple router to spend the specified amount. Review the deposit separately.')
  }
  return make('deposit',router,encodeFunctionData({abi,functionName:'deposit',args:[n,attribution]}),n,
    'Deposit '+page,[['Deposit',coin(n)],['Estimated shares',syrup(p.minted)]],
    'The rate may change before inclusion. This contract has no minimum share parameter.',p.minted)
}
export function checkResult(step:Step,result?:Hex) {
  if((step.kind==='reset'||step.kind==='approve')&&step.to===pools.USDT.token&&result==='0x')return
  const fail='Unexpected simulation result. Refresh before continuing.'
  requireValue(result && result.length===(step.kind==='cancel'?130:66),fail)
  const n=BigInt(result.slice(0,66))
  if(step.kind==='approve'||step.kind==='reset')requireValue(n===1n,fail)
  else if(step.kind==='withdraw'||step.kind==='cancel') {
    requireValue(n===step.count && (step.kind!=='cancel'||BigInt('0x'+result.slice(66))===0n),fail)
  } else requireValue(n>0n && (step.expected===undefined||n===step.expected),fail)
  return n
}
export function sameStep(a:Step,b:Step) {
  return a.kind===b.kind && a.data===b.data && a.to===b.to && a.owner===b.owner && a.view.warning===b.view.warning
}
