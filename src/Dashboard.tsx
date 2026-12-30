import { useEffect, useId, useRef, useState } from 'react'
import { AmountInput, AppShell, Button, Card, Chip, Icon, Sheet } from '@cp0x/pi-ui'
import {
  CoinEmblem,
  Fact,
  MarketOverview,
  Notice,
  Quantity,
  SyrupPosition,
  TransactionFeedback,
  TransactionReview,
  WithdrawalQueue,
  WithdrawalTiming,
  mapleApp,
} from './components'
import type { Market, View } from './view'
import { formatUnits } from 'viem'
import { units } from './actions'
import './earn.css'

const footerLinks = [
  { label: 'Maple docs', href: 'https://docs.maple.finance/', newTab: true },
  { label: 'Maple app', href: mapleApp, newTab: true },
]

function shortAddress(address: string) {
  return address.length > 16 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address
}

// Each option is an edit only. Preserve both readings of a possible thousands group.
function amountEdits(raw:string,places:number,token:string):{label:string,value:string}[] {
  if(raw.length>100 || !/^\d*,\d*$/.test(raw))return []
  const [integer,fraction]=raw.split(',')
  if(fraction.length>places)return []
  const normalized=(integer||'0')+'.'+fraction
  if(!fraction || !/[1-9]/.test(raw))return [{label:'Insert decimal point',value:normalized}]
  try{
    // Only the label is formatted. Keep the exact digit sequence for continued typing.
    const decimal=formatUnits(units(normalized,places),places)
    if(fraction.length===3 && /^[1-9]\d{0,2}$/.test(integer)){
      const whole=integer+fraction
      return [{label:'Decimal · '+decimal+' '+token,value:normalized},
        {label:'Thousands · '+whole+' '+token,value:whole}]
    }
    return [{label:'Use '+decimal+' '+token,value:normalized}]
  }catch{return []}
}

function TransactionTicket({ view, market, locked, connect }: {
  view: View
  market?: Market
  locked: boolean
  connect: () => void
}) {
  const id = useId()
  const amountInput = useRef<HTMLInputElement>(null)
  const { page, mode, token, owner, wrongChain, needsAccess, quote } = view
  const syrup = page === 'SYRUP'
  const corrections = amountEdits(view.amount,syrup?18:6,token)
  const deposit = !syrup && mode !== 'withdraw'
  const withdraw = !syrup && !deposit
  const authorize = deposit && needsAccess
  const blocked = owner && !wrongChain ? view.blocked : undefined
  const rate = syrup ? view.stakeRate : market?.rate

  let primary = view.action
  let primaryIcon: 'arrowRight' | 'wallet' | 'swap' = 'arrowRight'
  let primaryClick = () => view.preview({ kind: 'form' })
  let primaryDisabled = locked || Boolean(blocked) || authorize
  if (!owner) {
    primary = 'Connect wallet'
    primaryIcon = 'wallet'
    primaryClick = connect
    primaryDisabled = locked
  } else if (wrongChain) {
    primary = 'Switch to Ethereum'
    primaryIcon = 'swap'
    primaryClick = () => view.switchChain()
    primaryDisabled = Boolean(view.busy || view.review || view.connecting)
  }

  return (
    <Card className="maple-ticket maple-panel" padding="var(--maple-panel-padding)">
      <section className="maple-ticket-body" aria-labelledby={`${id}-heading`}>
        <div className="maple-ticket-heading">
          {page !== 'SYRUP' && <CoinEmblem coin={page} />}
          <h2 id={`${id}-heading`}>{syrup ? 'Unstake stSYRUP' : `Manage ${page}`}</h2>
        </div>

        {!syrup && (
          <div className="maple-modes" role="group" aria-label="Transaction type">
            <Button title="Deposit" data-testid="deposit" height={40} kind={deposit ? 'secondary' : 'ghost'}
              aria-pressed={deposit} disabled={locked} onClick={() => view.change('deposit')} />
            <Button title="Withdraw" data-testid="withdraw" height={40} kind={withdraw ? 'secondary' : 'ghost'}
              aria-pressed={withdraw} disabled={locked} onClick={() => view.change('withdraw')} />
          </div>
        )}

        <div className="maple-amount">
          <div className="maple-amount-caption">
            <label htmlFor={`${id}-amount`}>Amount</label>
            <p id={`${id}-available`}>
              {deposit ? 'Wallet balance' : syrup ? 'Available to unstake' : 'Free shares'}{' '}
              <Quantity value={deposit ? view.balance : view.shares} unit={deposit ? page : syrup ? 'stSYRUP' : 'syrup'+page} />
            </p>
          </div>
          <div className="maple-input-frame" data-long={view.amount.length>11}>
            <AmountInput ref={amountInput} id={`${id}-amount`} data-testid="amount" aria-label="Amount"
              aria-describedby={`${id}-token ${id}-available`} className="maple-amount-input"
              value={view.amount} disabled={locked} placeholder="0.00"
              onChange={event => { if (!locked) view.edit(event.currentTarget.value) }} />
            <span className="maple-input-token" id={`${id}-token`}>{token || '—'}</span>
            <Chip label="MAX" aria-label="Use maximum amount" data-testid="max" className="maple-max"
              disabled={locked || !owner || wrongChain} onClick={() => view.max()} />
          </div>
          {corrections.length>0 && (
            <div className="maple-edits" role="group" aria-label="Choose the amount" data-testid="decimal-correction">
            {corrections.map(({label,value})=><button key={label} type="button" className="maple-decimal" disabled={locked}
              onClick={() => {
                view.edit(value)
                amountInput.current?.focus()
              }}>
              {label}
            </button>)}
            </div>
          )}
        </div>

        <dl className="maple-facts">
          <Fact label={syrup ? 'Exchange rate' : 'Share price'}>
            {rate ? <>1 {syrup ? 'stSYRUP' : 'share'} = <Quantity value={rate} unit={page} /></> : '—'}
          </Fact>
          {!syrup && owner && (
            <Fact label="Free share value"><Quantity value={view.exitValue} unit={page} /></Fact>
          )}
        </dl>

        {quote && <p className="maple-quote">{quote}</p>}
        {withdraw && <WithdrawalTiming manual={view.manual} />}
        {authorize ? (
          <Notice tone="warning">
            <p>{blocked || 'This wallet requires Maple authorization to deposit.'}</p>
            <a href={mapleApp} target="_blank" rel="noopener noreferrer">
              Authorize in Maple <Icon name="external" size={14} />
            </a>
          </Notice>
        ) : blocked && <p className="maple-blocked">{blocked}</p>}

        <Button title={primary} icon={primaryIcon} height={54} block data-testid="primary"
          aria-haspopup={!owner && view.providers.length > 1 ? 'dialog' : undefined}
          disabled={primaryDisabled} loading={!owner && view.connecting} onClick={primaryClick} />

        {!view.review && <TransactionFeedback busy={view.busy} failure={view.failure} tx={view.tx}
          check={view.check} stopTracking={view.stopTracking} />}
      </section>
    </Card>
  )
}

export function Dashboard(view: View) {
  const { page, markets, owner, providers, connecting, wrongChain, busy, review, tx } = view
  const syrup = page === 'SYRUP'
  const locked = Boolean(busy || review || tx?.retry)
  const [walletPanel, setWalletPanel] = useState<'providers' | 'account' | null>(null)
  const walletOpen = !busy && !review && (walletPanel === 'providers'
    ? !owner && !connecting && providers.length > 1
    : walletPanel === 'account' && Boolean(owner))

  useEffect(() => {
    if (!walletOpen) setWalletPanel(null)
  }, [walletOpen])

  function connect() {
    if (providers.length > 1) {
      setWalletPanel('providers')
    } else if (providers.length === 1) {
      view.wallet(providers[0].id)
    } else {
      view.wallet()
    }
  }

  return (
    <div className="maple-shell">
      <AppShell
        product="Maple"
        homeHref="#earn"
        nav={[
          { label: 'Earn', href: '#earn', active: !syrup },
          { label: 'SYRUP', href: '#syrup', active: syrup },
        ]}
        footerLinks={footerLinks}
        actions={owner ? (
          <Button title={shortAddress(owner)} aria-label="Wallet details" aria-haspopup="dialog"
            className="maple-wallet-button" kind="secondary" height={40}
              icon="wallet" iconPosition="left" disabled={Boolean(busy||review)} onClick={() => setWalletPanel('account')} />
        ) : (
          <Button title="Connect wallet" className="maple-wallet-button" kind="secondary" height={40}
            aria-haspopup={providers.length > 1 ? 'dialog' : undefined} icon="wallet" iconPosition="left"
            loading={connecting} disabled={locked} onClick={connect} />
        )}
      >
        <div className="maple-dashboard">
          <div className="maple-pagebar">
            <h1>{syrup ? 'SYRUP' : 'Earn'}</h1>
            <div className="maple-page-tools">
              <span className="maple-network">Ethereum</span>
              <Button title="Refresh" aria-label="Refresh data" kind="ghost" height={40}
                icon="refresh" iconPosition="left" loading={view.refreshing}
                disabled={Boolean(busy || review)} onClick={() => view.refresh()} />
            </div>
          </div>

          <div className="maple-grid">
            {syrup ? (
              <SyrupPosition balance={view.balance} shares={view.shares} exitValue={view.exitValue} asOf={view.asOf} />
            ) : (
              <MarketOverview markets={markets} page={page} select={view.select}
                asOf={view.asOf} ratesError={view.ratesError} locked={locked} />
            )}

            <TransactionTicket view={view} market={markets.find(market => market.coin === page)} locked={locked} connect={connect} />

            {!syrup && (
              <WithdrawalQueue coin={page} requests={view.requests} claimable={view.claimable} preview={view.preview}
                disabled={locked || !owner || wrongChain} explain={view.mode !== 'withdraw'} />
            )}
          </div>
        </div>
      </AppShell>

      <Sheet open={walletOpen} label={walletPanel === 'account' ? 'Wallet details' : 'Choose a wallet'}
        onClose={() => setWalletPanel(null)} width={420}>
        {walletOpen && (
          <div className="maple-dialog">
            <h2>{walletPanel === 'account' ? 'Wallet details' : 'Choose a wallet'}</h2>
            {walletPanel === 'account' ? (
              <>
                <dl className="maple-target"><Fact label="Connected address"><span className="maple-address">{owner}</span></Fact></dl>
                {wrongChain && (
                  <Button title="Switch to Ethereum" icon="swap" block
                    onClick={() => {
                      setWalletPanel(null)
                      view.switchChain()
                    }} />
                )}
                <Button title="Disconnect wallet" icon="power" kind="secondary" block
                  onClick={() => {
                    setWalletPanel(null)
                    view.disconnect()
                  }} />
              </>
            ) : (
              <div className="maple-provider-list">
                {providers.map(provider => (
                  <Button key={provider.id} title={provider.name} icon="wallet" iconPosition="left"
                    kind="secondary" block className="maple-provider"
                    onClick={() => {
                      setWalletPanel(null)
                      view.wallet(provider.id)
                    }} />
                ))}
              </div>
            )}
            <Button title="Close" kind="ghost" block onClick={() => setWalletPanel(null)} />
          </div>
        )}
      </Sheet>

      <TransactionReview review={review} busy={busy} tx={tx} failure={view.failure} check={view.check}
        close={view.close} confirm={view.confirm} owner={owner} wrongChain={wrongChain} />
    </div>
  )
}
