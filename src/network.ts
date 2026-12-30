import { createPublicClient, fallback, http, numberToHex, stringToHex, type Address, type Hex } from 'viem'
import { mainnet } from 'viem/chains'
import { abi, pools, permissionManager, stake } from './contracts'
import { checkResult, Notice, rate, requireValue, type Position, type Step } from './actions'
import { coins, type Page, type Coin } from './view'

const endpoints=['https://ethereum-rpc.publicnode.com','https://eth.drpc.org']
export const client=createPublicClient({
  chain:mainnet, cacheTime:0, batch:{multicall:{batchSize:8192,wait:6}},
  transport:fallback(endpoints.map(url=>http(url,{timeout:8500,retryCount:0})),{retryCount:0})
})
type DisplayWarning=(warning?:string)=>void
export function validBlock(chain:number,time:bigint,display?:DisplayWarning) {
  requireValue(chain===1,'Wrong network. Ethereum mainnet is required.')
  const age=Date.now()/1000-Number(time)
  const warning=age>=-30&&age<=90?undefined:'Ethereum data may be stale or your device clock may be off. Refresh before transacting.'
  if(display)display(warning)
  else if(warning)throw new Notice(warning)
}
export async function latest(min?:bigint,display?:DisplayWarning) {
  const [id,b]=await Promise.all([client.getChainId(),client.getBlock({blockTag:'latest'})])
  validBlock(id,b.timestamp,display)
  requireValue(min===undefined||b.number>=min,'Waiting for the Ethereum node to reach the confirmed block.')
  return b.number
}
export function matches(pairs: [string|number,string|number][]) {
  for(const [a,b] of pairs) requireValue(typeof a===typeof b && String(a).toLowerCase()===String(b).toLowerCase(),
    'Maple contract configuration has changed. Actions are unavailable.')
}
export function checkedRequests([ids,shares]:readonly [readonly bigint[],readonly bigint[]],total:bigint) {
  requireValue(ids.length===shares.length && new Set(ids).size===ids.length && shares.reduce((a,b)=>a+b,0n)===total &&
    shares.every(x=>x>0n) && ids.every(x=>x>0n),'Queue amounts are inconsistent. Refresh your position.')
  return ids.map((id,index)=>({id,shares:shares[index]}))
}
export function message(error:unknown, fallbackText='Unable to read Ethereum. Refresh to try again.') {
  if(error instanceof Notice)return error.message
  const reason=String((error as {code?:number})?.code)+' '+String(error)
  if(/4001|user rejected|user denied/i.test(reason))return 'Request declined in the wallet.'
  if(/NOT_AUTHORIZED|NOT_ALLOWED/.test(reason))return 'Maple did not authorize this action.'
  if(/revert|TRANSFER_FROM_FAIL/i.test(reason))return 'The contract declined this step. Check the balance, approval and queue, then refresh.'
  return fallbackText
}
function reader(blockNumber:bigint) {
  const at=(address:Address)=>({address,abi,blockNumber})
  const balance=(address:Address,user?:Address)=>user?client.readContract({...at(address),functionName:'balanceOf',args:[user]}):0n
  const decimals=(address:Address)=>client.readContract({...at(address),functionName:'decimals'})
  const asset=(address:Address)=>client.readContract({...at(address),functionName:'asset'})
  return {at,balance,decimals,asset}
}
type Context={owner?:Address,block:bigint,page:Page,input:bigint}
async function readStake(ctx:Context):Promise<Position> {
  const {at,balance,decimals,asset}=reader(ctx.block)
  const {owner,input}=ctx
  const {vault,token}=stake
  const quote=(n:bigint)=>n?client.readContract({...at(vault),functionName:'previewRedeem',args:[n]}):0n
  const [underlying,sd,td,shares,wallet,max,unitValue]=await Promise.all([
    asset(vault),decimals(vault),decimals(token),balance(vault,owner),balance(token,owner),
    owner?client.readContract({...at(vault),functionName:'maxRedeem',args:[owner]}):0n,quote(10n**18n)
  ])
  matches([[underlying,token],[sd,18],[td,18]])
  const [value,toAssets]=await Promise.all([quote(shares),quote(input<=shares?input:0n)])
  return {...ctx,balance:wallet,shares,value,unitValue,toAssets,redeemable:max,assets:0n,cap:0n,limit:0n,
    allowed:false,manual:false,pending:[],canCancel:false,toShares:0n,minted:0n}
}
async function readPool(ctx:Context,page:Coin,reviewedShares?:bigint):Promise<Position> {
  const {at,balance,decimals,asset}=reader(ctx.block)
  const {owner,input}=ctx
  const {token,pool,router,manager,queue}=pools[page]
  const exit=(n:bigint)=>n?client.readContract({...at(pool),functionName:'convertToExitAssets',args:[n]}):0n
  const permission=(who:Address,key:string)=>client.readContract({...at(permissionManager),functionName:'hasPermission',
    args:[manager,who,stringToHex(key,{size:32})]})
  // Failure of a router read must not suppress the exit path.
  async function deposit() {
    const [rt,rp,rm,rpm,ppm,cap,allowed,limit]=await Promise.all([
      asset(router),client.readContract({...at(router),functionName:'pool'}),client.readContract({...at(router),functionName:'poolManager'}),
      client.readContract({...at(router),functionName:'poolPermissionManager'}),
      client.readContract({...at(manager),functionName:'poolPermissionManager'}),
      client.readContract({...at(pool),functionName:'maxDeposit',args:[router]}),
      owner?permission(owner,'P:deposit'):false,
      owner?client.readContract({...at(token),functionName:'allowance',args:[owner,router]}):0n
    ])
    matches([[rt,token],[rp,pool],[rm,manager],[rpm,permissionManager],[ppm,permissionManager]])
    return {cap,allowed,limit,depositError:undefined}
  }
  async function outstanding(user:Address) {
    const [reqs,escrow,manual,redeemable,canCancel]=await Promise.all([
      client.readContract({...at(queue),functionName:'requestsByOwner',args:[user]}),
      client.readContract({...at(queue),functionName:'userEscrowedShares',args:[user]}),
      client.readContract({...at(queue),functionName:'isManualWithdrawal',args:[user]}),
      client.readContract({...at(queue),functionName:'manualSharesAvailable',args:[user]}),
      permission(user,'WM:removeSharesById').catch(()=>false)
    ])
    const pending=await Promise.all(checkedRequests(reqs,escrow).map(async item=>({...item,value:await exit(item.shares)})))
    return {pending,manual,redeemable,canCancel,queueError:undefined}
  }
  const empty={pending:[],manual:false,redeemable:0n,canCancel:false,queueError:undefined}
  const [underlying,sd,td,mgr,wm,shares,wallet,assets,unitValue,access,queueData]=await Promise.all([
    asset(pool),decimals(pool),decimals(token),client.readContract({...at(pool),functionName:'manager'}),
    client.readContract({...at(manager),functionName:'withdrawalManager'}),balance(pool,owner),balance(token,owner),
    client.readContract({...at(pool),functionName:'totalAssets'}),exit(1000000n),
    owner?deposit().catch(e=>({cap:0n,allowed:false,limit:0n,depositError:message(e,'Cannot check deposit access. Refresh to try again.')})):
      {cap:0n,allowed:false,limit:0n,depositError:undefined},
    owner?outstanding(owner).catch(e=>({...empty,queueError:message(e,'Cannot load withdrawal requests. Refresh to check your queue.')})):empty
  ])
  matches([[underlying,token],[mgr,manager],[wm,queue],[sd,6],[td,6]])
  const value=await exit(shares)
  const [minted,toShares]=await Promise.all([
    input>0n && input<=wallet && input<=access.cap?client.readContract({...at(pool),functionName:'previewDeposit',args:[input]}):0n,
    reviewedShares??(input>0n && input<=value?client.readContract({...at(pool),functionName:'convertToExitShares',args:[input]}):0n)
  ])
  return {...ctx,...access,...queueData,balance:wallet,shares,value,unitValue,assets,toShares,minted,toAssets:await exit(toShares)}
}
export async function readPosition(page:Page,owner:Address|undefined,block:bigint,input=0n,reviewedShares?:bigint) {
  const ctx={page,owner,block,input}
  return page==='SYRUP'?readStake(ctx):readPool(ctx,page,reviewedShares)
}
export async function simulate(step:Step,account:Address,blockNumber:bigint) {
  // The higher-level call wrapper maps USDT's valid empty return to undefined.
  const data=await client.request({method:'eth_call',params:[{from:account,to:step.to,data:step.data},numberToHex(blockNumber)]})
  return checkResult(step,data)
}
export type Rates=Partial<Record<Coin,{apy7?:string,apy30?:string}>>
export function checkedRates(input:unknown):Rates {
  const data=input as {errors?:unknown[],data?:{poolV2S?:unknown[]}}
  const rows=data?.data?.poolV2S
  requireValue(!data?.errors?.length&&Array.isArray(rows),'Rates unavailable.')
  const out:Rates={}
  for(const value of rows) {
    if(!value||typeof value!=='object')continue
    const row=value as Record<string,unknown>
    if(typeof row.id!=='string')continue
    const id=row.id.toLowerCase()
    const key=coins.find(c=>pools[c].pool===id)
    if(!key)continue
    requireValue(!out[key],'Inconsistent rates.')
    out[key]={apy7:rate(row.weeklyApy),apy30:rate(row.monthlyApy)}
  }
  return out
}
export async function getRates() {
  const response=await fetch('https://api.maple.finance/v2/graphql',{
    method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),
    body:JSON.stringify({query:'query { poolV2S(where: { syrupRouter_not: null }) { id weeklyApy monthlyApy } }'})
  })
  if(!response.ok)throw new Notice('Rates unavailable.')
  return checkedRates(await response.json())
}
export async function receipt(hash:Hex) {
  return client.waitForTransactionReceipt({hash,timeout:90000,pollingInterval:4000,checkReplacement:true})
}
