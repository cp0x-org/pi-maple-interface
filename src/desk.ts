import { formatUnits, type Address } from 'viem'
import { prepare, requireValue, sameStep, show, units, type Position, type Step, type Intent } from './actions'
import { pools, stake } from './contracts'
import * as live from './network'
import { coins, type Choice, type Mode, type Page, type View } from './view'
import { assertIdentity, clear, identity, pending, save, submit, type Pending, type Provider } from './wallet'

const titles={approve:'Review approval',reset:'Review USDT reset',deposit:'Review deposit',withdraw:'Review withdrawal',
  claim:'Review claim',cancel:'Review cancellation',unstake:'Review unstake'}
const notes={approve:'Approval confirmed. Review the deposit separately.',reset:'Reset confirmed. Review the new approval.',
  deposit:'Deposit confirmed.',withdraw:'Withdrawal request confirmed. Check the queue for processing.',
  claim:'Claim confirmed.',cancel:'Cancellation confirmed.',unstake:'Unstake confirmed.'}
const unknown='Confirmation pending. Check the existing hash before taking another action.'
const pages:Page[]=[...coins,'SYRUP']

export class Desk {
  private page:Page='USDC'
  private mode:Mode='deposit'
  private amount=''
  private all?:bigint
  private owner?:Address
  private ethereum=false
  private providers=new Map<string,{name:string,provider:Provider}>()
  private provider?:Provider
  private failure?:string
  private clockWarning?:string
  private busy?:string
  private connecting=false
  private reviewing?:{step:Step,intent:Intent}
  private tx?:View['tx']
  private outstanding?:Pending
  private tracking=new Map<Address,Pending>()
  private positions:Partial<Record<Page,Position>>={}
  private errors:Partial<Record<Page,string>>={}
  private rates:live.Rates={}
  private ratesError?:string
  private refreshing=false
  private seq=0
  private editSeq=0
  private session=0
  private timer?:ReturnType<typeof setTimeout>
  private rateSeq=0
  private minBlock?:bigint

  constructor(private render:()=>void) {}
  private get locked(){return Boolean(this.busy||this.reviewing||this.outstanding||this.connecting)}
  addProvider=(id:string,name:string,provider:Provider)=>{
    if(!this.providers.has(id)&&![...this.providers.values()].some(w=>w.provider===provider)) {
      this.providers.set(id,{name,provider})
      this.render()
    }
  }
  private clearInput(){
    clearTimeout(this.timer)
    this.editSeq++
    this.amount=''
    this.all=undefined
    this.reviewing=undefined
    this.failure=undefined
  }
  private unsubscribe(){
    for(const event of ['accountsChanged','chainChanged','disconnect'])
      this.provider?.removeListener?.(event,this.onWalletEvent)
    this.provider=undefined
  }
  private resetAccount(){
    this.session++
    this.seq++
    this.owner=undefined
    this.ethereum=false
    this.clearInput()
    this.positions={}
    this.errors={}
    this.clockWarning=undefined
    this.busy=undefined
    this.tx=undefined
    this.outstanding=undefined
    this.connecting=false
    this.refreshing=false
    this.render()
  }
  disconnect=()=>{
    this.unsubscribe()
    this.resetAccount()
    void this.refresh()
  }
  private restore(){
    if(!this.owner)return
    this.outstanding=this.tracking.get(this.owner)??pending(this.owner)
    if(this.outstanding)this.tx={hash:this.outstanding.hash,retry:true,message:unknown}
  }
  private onWalletEvent=()=>{
    this.resetAccount()
    void this.sync(false)
  }
  private async sync(ask:boolean){
    const wallet=this.provider
    if(!wallet)return
    const epoch=this.session
    this.connecting=true
    this.render()
    try{
      const state=await identity(wallet,ask)
      if(epoch!==this.session)return
      this.owner=state.owner
      this.ethereum=state.ethereum
      this.restore()
    } catch(e) {
      if(epoch!==this.session)return
      this.unsubscribe()
      this.failure=live.message(e,'Wallet connection failed. Unlock the wallet and try again.')
    }
    if(epoch!==this.session)return
    this.connecting=false
    await this.refresh()
  }
  connect=async(id?:string)=>{
    if(this.locked)return
    const selected=id?this.providers.get(id):this.providers.values().next().value
    if(!selected) {
      this.failure='No wallet detected. Open the app in a browser with an Ethereum wallet.'
      this.render()
      return
    }
    this.unsubscribe()
    this.resetAccount()
    this.provider=selected.provider
    for(const event of ['accountsChanged','chainChanged','disconnect'])this.provider.on?.(event,this.onWalletEvent)
    await this.sync(true)
  }
  switchChain=async()=>{
    if(!this.provider||this.busy||this.reviewing||this.connecting)return
    const epoch=this.session
    this.busy='Switching to Ethereum…'
    this.render()
    try{
      await this.provider.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x1'}]})
      if(epoch===this.session)this.onWalletEvent()
    }catch(e){
      if(epoch===this.session){this.busy=undefined;this.failure=live.message(e,'Switch to Ethereum in your wallet.');this.render()}
    }
  }
  private async loadRates(){
    const id=++this.rateSeq
    const rates=await live.getRates().catch(()=>({} as live.Rates))
    if(id!==this.rateSeq)return
    this.rates=rates
    this.ratesError=coins.some(c=>!rates[c]?.apy7||!rates[c]?.apy30)?'Some Maple rates are unavailable. Positions use Ethereum data.':undefined
    this.render()
  }
  private readInput(){
    try{return units(this.amount,this.page==='SYRUP'?18:6)}catch{return 0n}
  }
  private async load(min?:bigint) {
    clearTimeout(this.timer)
    const seq=++this.seq
    const edit=this.editSeq
    const page=this.page
    const stale=(key:Page)=>seq!==this.seq || (key===page && edit!==this.editSeq && this.readInput()>0n && !!this.owner && this.ethereum)
    const input=this.readInput()
    const owner=this.owner
    this.refreshing=true
    this.render()
    try {
      const block=await live.latest(min??this.minBlock,warning=>{if(seq===this.seq)this.clockWarning=warning})
      if(seq!==this.seq)return
      await Promise.all(pages.map(async key=>{
        try{
          const p=await live.readPosition(key,owner,block,key===page?input:0n)
          if(stale(key))return
          this.positions[key]=p
          delete this.errors[key]
        }catch(e){
          if(stale(key))return
          delete this.positions[key]
          this.errors[key]=live.message(e)
        }
        this.render()
      }))
    }catch(e){
      if(seq!==this.seq)return
      for(const key of pages)if(!stale(key)){
        delete this.positions[key]
        this.errors[key]=live.message(e)
      }
    }finally{
      if(seq===this.seq){this.refreshing=false;this.render()}
    }
  }
  refresh=async()=>{
    if(this.reviewing||this.busy||this.connecting)return
    void this.loadRates()
    await this.load()
  }
  select=(page:Page)=>{
    if(this.busy||this.reviewing||page===this.page)return
    this.clearInput()
    this.page=page
    this.mode=page==='SYRUP'?'unstake':'deposit'
    void this.refresh()
  }
  change=(mode:'deposit'|'withdraw')=>{
    if(this.locked||this.page==='SYRUP'||this.mode===mode)return
    this.clearInput()
    this.mode=mode
    this.render()
  }
  edit=(value:string)=>{
    if(this.locked)return
    const edit=++this.editSeq
    this.failure=undefined
    this.all=undefined
    this.amount=value
    clearTimeout(this.timer)
    const input=this.readInput()
    const page=this.page,owner=this.owner
    const seq=this.seq
    if(input&&owner&&this.ethereum)this.timer=setTimeout(async()=>{
      try {
        const block=await live.latest(this.minBlock,warning=>{if(seq===this.seq&&edit===this.editSeq)this.clockWarning=warning})
        const next=await live.readPosition(page,owner,block,input)
        if(seq===this.seq&&edit===this.editSeq&&page===this.page&&value===this.amount&&!this.locked){
          this.positions[page]=next
          delete this.errors[page]
          this.render()
        }
      }catch(e){
        if(seq===this.seq&&edit===this.editSeq&&page===this.page&&value===this.amount&&!this.locked){
          this.errors[page]=live.message(e)
          delete this.positions[page]
          this.render()
        }
      }
    },350)
    this.render()
  }
  max=()=>{
    const p=this.positions[this.page]
    if(!p||this.locked||!this.owner)return
    const n=this.mode==='withdraw'?p.value:this.mode==='unstake'?
      (p.shares<p.redeemable?p.shares:p.redeemable):(p.balance<p.cap?p.balance:p.cap)
    this.edit(formatUnits(n,this.mode==='unstake'?18:6))
    if(this.mode==='withdraw')this.all=p.shares
    this.render()
  }
  private intent(owner:Address,choice:Choice):Intent {
    return {page:this.page,mode:this.mode,amount:this.amount,max:this.all,owner,choice}
  }
  private async quote(i:Intent,epoch:number,reviewed?:Step) {
    const input=i.choice.kind==='form'?units(i.amount,i.mode==='unstake'?18:6):0n
    const block=await live.latest(this.minBlock)
    if(epoch===this.session)this.clockWarning=undefined
    const fixed=reviewed?.kind==='withdraw'?reviewed.count:undefined
    const p=await live.readPosition(i.page,i.owner,block,input,fixed)
    const step=prepare(p,i)
    const returned=await live.simulate(step,i.owner,block)
    requireValue(epoch===this.session && this.page===i.page,'Wallet or selection changed.')
    if(i.choice.kind==='form'&&fixed===undefined)this.positions[i.page]=p
    if(step.kind==='claim'&&returned)step.view.facts.push(['Estimated return',show(returned)+' '+i.page])
    return step
  }
  preview=async(choice:Choice)=>{
    const {owner,provider,session}=this
    if(this.locked||!owner||!provider||!this.ethereum)return
    this.restore()
    if(this.outstanding){this.render();return}
    this.busy='Simulating on Ethereum…'
    this.failure=undefined
    this.tx=undefined
    this.render()
    try{
      const intent=this.intent(owner,choice)
      await assertIdentity(provider,owner)
      const step=await this.quote(intent,session)
      if(session===this.session)this.reviewing={step,intent}
    }catch(e){
      if(session===this.session)this.failure=live.message(e,'Simulation failed. Refresh before reviewing again.')
    }finally{if(session===this.session){this.busy=undefined;this.render()}}
  }
  close=()=>{
    if(!this.busy){this.reviewing=undefined;this.failure=undefined;this.render()}
  }
  confirm=async()=>{
    const {provider,owner,session,reviewing}=this
    if(!reviewing||!provider||!owner||this.busy||this.outstanding)return
    this.busy='Checking the latest state…'
    this.failure=undefined
    this.render()
    try{
      const step=await this.quote(reviewing.intent,session,reviewing.step)
      requireValue(sameStep(step,reviewing.step),'The amount or required step changed. Review again.')
      await assertIdentity(provider,owner)
      requireValue(session===this.session&&provider===this.provider,'Wallet changed. Review again.')
      this.restore()
      requireValue(!this.outstanding,'A transaction is already awaiting confirmation.')
      this.reviewing={step,intent:reviewing.intent}
      this.busy='Confirm in your wallet…'
      this.render()
      const hash=await submit(provider,step)
      const item={hash,kind:step.kind}
      this.tracking.set(owner,item)
      const saved=save(owner,item)
      if(session!==this.session){
        if(this.owner===owner){this.restore();this.render()}
        return
      }
      this.reviewing=undefined
      this.outstanding=item
      if(!saved)this.failure='Keep this tab open. The browser could not save the pending hash.'
      await this.follow(item,owner,session)
    }catch(e){
      if(session===this.session){
        this.reviewing=undefined
        this.failure=live.message(e,'Unable to confirm. Check your wallet activity before retrying.')
      }
    }finally{if(session===this.session){this.busy=undefined;this.render()}}
  }
  private async follow(item:Pending,owner:Address,session:number) {
    this.busy='Waiting for confirmation…'
    this.tx={hash:item.hash,message:'Sent to Ethereum.',retry:false}
    this.render()
    try {
      const result=await live.receipt(item.hash)
      if(session!==this.session)return
      this.minBlock=result.blockNumber
      this.tracking.delete(owner)
      clear(owner,item.hash)
      this.outstanding=undefined
      const replaced=result.transactionHash.toLowerCase()!==item.hash.toLowerCase()
      const relayed=result.from.toLowerCase()!==owner.toLowerCase()
      const ok=result.status==='success'
      if(replaced||(ok&&item.kind!=='approve'&&item.kind!=='reset'))this.clearInput()
      const message=replaced?'Transaction replaced. Check the final transaction and updated balances.':
        relayed?(ok?'Relay transaction mined. Verify the action in your wallet.':'Relay transaction reverted on Ethereum.'):
        ok?notes[item.kind]:'Transaction reverted on Ethereum.'
      this.tx={hash:result.transactionHash,message,retry:false}
      this.busy='Refreshing balances…'
      this.positions={}
      await this.load(result.blockNumber)
    }catch{
      if(session===this.session)this.tx={hash:item.hash,message:unknown,retry:true}
    }
  }
  check=async()=>{
    if(this.busy||!this.outstanding||!this.owner)return
    const session=this.session
    try{await this.follow(this.outstanding,this.owner,session)}
    finally{if(session===this.session){this.busy=undefined;this.render()}}
  }
  stopTracking=async(hash:string)=>{
    const {outstanding:item,owner}=this
    if(this.busy||!owner||!item||item.hash!==hash||!this.tx?.retry)return
    this.tracking.delete(owner)
    clear(owner,item.hash)
    this.outstanding=undefined
    this.clearInput()
    this.positions={}
    this.tx={hash,message:'Tracking stopped. The transaction may still execute. Verify your wallet before starting another action.',retry:false}
    this.restore()
    await this.load()
  }

  view():View {
    const {owner,page,mode,amount,ethereum,refreshing,busy,tx,connecting}=this
    const p=this.positions[page]
    const digits=page==='SYRUP'?18:6
    let blocked=this.errors[page]??(!p?'Loading Ethereum data…':undefined)
    let action=mode==='unstake'?titles.unstake:mode==='withdraw'?titles.withdraw:titles.deposit
    let quote:string|undefined
    if(p&&owner&&ethereum){
      try{
        const step=prepare(p,this.intent(owner,{kind:'form'}))
        action=titles[step.kind]
        if(mode==='unstake')quote='Estimated return · '+show(p.toAssets,18)+' SYRUP'
        else if(mode==='withdraw')quote='Queue '+show(this.all??p.toShares)+' syrup'+page
        else quote='Estimated shares · '+show(p.minted)+' syrup'+page
      }catch(e){blocked=live.message(e,'Check your amount.')}
    }
    return {
      page,mode,owner,amount,connecting,refreshing,action,blocked,quote,busy,tx,
      providers:[...this.providers].map(([id,{name}])=>({id,name})),
      wrongChain:Boolean(owner&&!ethereum),review:this.reviewing?.step.view,
      asOf:p?'Ethereum block '+p.block.toLocaleString('en-US'):undefined,
      failure:[...new Set([this.failure??this.errors[page],p?.queueError,this.clockWarning].filter(Boolean))].join(' ')||undefined,
      ratesError:this.ratesError,
      token:page==='SYRUP'?'stSYRUP':page,stakeContract:stake.vault,
      balance:p&&owner?show(p.balance,digits):undefined,shares:p&&owner?show(p.shares,digits):undefined,
      exitValue:p&&owner?show(p.value,digits):undefined,stakeRate:p&&page==='SYRUP'?show(p.unitValue,18):undefined,
      needsAccess:!!(owner&&p&&mode==='deposit'&&!p.allowed&&!p.depositError),manual:p?.manual??false,
      requests:p?.pending.map(req=>({id:String(req.id),shares:show(req.shares),value:show(req.value),cancellable:p.canCancel}))??[],
      claimable:p&&p.redeemable>0n&&page!=='SYRUP'?show(p.redeemable):undefined,
      markets:coins.map(coin=>{
        const data=this.positions[coin]
        return {coin,contract:pools[coin].pool,...this.rates[coin],error:this.errors[coin],
          assets:data?show(data.assets/1000000n,0):undefined,rate:data?show(data.unitValue):undefined,
          position:data&&owner?show(data.value):undefined}
      }),
      wallet:this.connect,disconnect:this.disconnect,switchChain:this.switchChain,select:this.select,change:this.change,
      refresh:this.refresh,edit:this.edit,max:this.max,preview:this.preview,close:this.close,confirm:this.confirm,check:this.check,
      stopTracking:this.stopTracking
    }
  }
}
