export const coins = ['USDC','USDT','USDG'] as const
export type Coin = typeof coins[number]
export type Page = Coin | 'SYRUP'
export type Mode = 'deposit' | 'withdraw' | 'unstake'
export type Choice = { kind:'cancel', id: string } | { kind:'claim' } | { kind:'form' }
export type Market = {
  coin: Coin
  contract: string
  apy7?: string
  apy30?: string
  assets?: string
  rate?: string
  position?: string
  error?: string
}
export interface View {
  page: Page
  mode: Mode
  markets: Market[]
  owner?: string
  wrongChain: boolean
  providers: { id:string, name:string }[]
  connecting: boolean
  refreshing: boolean
  asOf?: string
  ratesError?: string
  failure?: string
  token: string
  amount: string
  balance?: string
  shares?: string
  exitValue?: string
  stakeRate?: string
  stakeContract: string
  quote?: string
  blocked?: string
  needsAccess: boolean
  action: string
  manual: boolean
  requests: {id:string, shares:string, value:string, cancellable:boolean}[]
  claimable?: string
  review?: {title:string, target:string, facts:[string,string][], warning?:string}
  busy?: string
  tx?: {hash:string, message:string, retry:boolean}
  wallet(id?:string):void
  disconnect():void
  switchChain():void
  refresh():void
  select(page: Page):void
  change(mode: 'deposit'|'withdraw'):void
  edit(amount:string):void
  max():void
  preview(action: Choice):void
  close():void
  confirm():void
  check():void
  stopTracking(hash:string):void
}
