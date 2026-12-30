import { isAddress, type Address, type Hex } from 'viem'
import { requireValue, type Step } from './actions'

type Method = 'eth_accounts' | 'eth_requestAccounts' | 'eth_chainId' | 'eth_sendTransaction' | 'wallet_switchEthereumChain'
export interface Provider {
  request(q:{method:Method,params?:unknown[]}):Promise<unknown>
  on?(event:string,cb:()=>void):void
  removeListener?(event:string,cb:()=>void):void
}
export function discover(add:(id:string,name:string,provider:Provider)=>void) {
  window.addEventListener('eip6963:announceProvider',event=>{
    const {info,provider}=(event as CustomEvent).detail??{}
    if(typeof info?.uuid==='string' && typeof info?.name==='string' && typeof provider?.request==='function')
      add(info.uuid,info.name.slice(0,60),provider)
  })
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  const legacy=(window as Window & {ethereum?:Provider}).ethereum
  if(legacy?.request)add('injected','Browser wallet',legacy)
}
export async function identity(wallet:Provider,ask=false) {
  const users=await wallet.request({method:ask?'eth_requestAccounts':'eth_accounts'})
  const chain=await wallet.request({method:'eth_chainId'})
  requireValue(Array.isArray(users)&&typeof users[0]==='string'&&isAddress(users[0]),'Connect a wallet to continue.')
  return {owner:users[0].toLowerCase() as Address,ethereum:chain==='0x1'}
}
export async function assertIdentity(wallet:Provider,owner:Address) {
  const live=await identity(wallet)
  requireValue(live.ethereum && live.owner===owner,'Wallet or network changed. Reconnect on Ethereum and review again.')
}
export async function submit(wallet:Provider,step:Step):Promise<Hex> {
  const hash=await wallet.request({method:'eth_sendTransaction',params:[
    {from:step.owner,to:step.to,data:step.data,chainId:'0x1',value:'0x0'}
  ]})
  requireValue(typeof hash==='string'&&/^0x[a-f0-9]{64}$/i.test(hash),'Check your wallet. It did not return a valid transaction hash.')
  return hash as Hex
}
export type Pending={hash:Hex,kind:Step['kind']}
const key=(a:Address)=>'maple:1:pending:'+a
export function pending(owner:Address):Pending|undefined {
  try {
    const raw=localStorage.getItem(key(owner))
    if(!raw)return
    const saved=JSON.parse(raw)
    if(/^0x[a-f0-9]{64}$/i.test(saved.hash)&&['approve','reset','deposit','withdraw','unstake','cancel','claim'].includes(saved.kind))
      return saved
  }catch{/* A restricted browser can still display the in-memory receipt. */}
}
export function save(owner:Address,tx:Pending) {
  try{localStorage.setItem(key(owner),JSON.stringify(tx));return pending(owner)?.hash===tx.hash}
  catch{return false}
}
export function clear(owner:Address,hash:Hex) {
  try{if(pending(owner)?.hash===hash)localStorage.removeItem(key(owner))}
  catch{/* A subsequent check is idempotent. */}
}
