import type { ReactNode } from 'react'
import { useEffect, useId, useRef, useState } from 'react'
import { Button, Card, Icon, Sheet, Spinner } from '@cp0x/pi-ui'
import { coins, type Coin, type Market, type View } from './view'

export const mapleApp = 'https://app.maple.finance/'

const coinNames: Record<Coin, string> = {
  USDC: 'USD Coin',
  USDT: 'Tether',
  USDG: 'Global Dollar',
}

export function CoinEmblem({ coin }: { coin: Coin }) {
  return (
    <span className="maple-emblem" data-coin={coin}>
      <img src={`/${coin.toLowerCase()}.svg`} alt="" />
    </span>
  )
}

export function Quantity({ value, unit }: { value?: string; unit: string }) {
  if (!value) return <span className="maple-missing">—</span>
  const [whole, fraction] = value.split('.')
  const short = fraction?.length > 6 && /[1-9]/.test(whole + fraction.slice(0, 6))
  return (
    <span className="maple-quantity" title={short ? value + ' ' + unit : undefined}>
      {short ? '≈' + whole + '.' + fraction.slice(0,6) : value}{' '}<span className="maple-unit">{unit}</span>
    </span>
  )
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="maple-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warning' | 'error' }) {
  return (
    <div className={`maple-notice maple-notice-${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      <Icon name="info" size={16} />
      <div>{children}</div>
    </div>
  )
}

function Snapshot({ asOf }: Pick<View, 'asOf'>) {
  return (
    <p className="maple-snapshot">
      <Icon name="activity" size={15} />
      <span>{asOf || 'Snapshot —'}</span>
    </p>
  )
}

function MarketRow({ coin, market, selected, locked, select }: {
  coin: Coin
  market?: Market
  selected: boolean
  locked: boolean
  select: View['select']
}) {
  const id = useId()
  const position = market?.position
  const description = [
    `${id}-7d`, `${id}-30d`, `${id}-deposits`,
    position ? `${id}-position` : '', market?.error ? `${id}-error` : '',
  ].filter(Boolean).join(' ')

  return (
    <li>
      <button
        type="button"
        className="maple-market-row"
        data-testid={`pool-${coin}`}
        aria-pressed={selected}
        aria-labelledby={`${id}-asset`}
        aria-describedby={description}
        disabled={locked}
        onClick={() => select(coin)}
      >
        <span className="maple-asset">
          <CoinEmblem coin={coin} />
          <span className="maple-asset-text">
            <span className="maple-asset-symbol">
              <strong id={`${id}-asset`}>{coin}</strong>
              {selected && <Icon name="check" size={13} className="maple-selected" />}
            </span>
            <span className="maple-asset-name">{coinNames[coin]}</span>
          </span>
        </span>
        <span className="maple-market-stat maple-market-apy" id={`${id}-7d`}>
          <span className="maple-market-label">7d base APY</span>
          <strong>{market?.apy7 || '—'}</strong>
        </span>
        <span className="maple-market-stat maple-market-apy" id={`${id}-30d`}>
          <span className="maple-market-label">30d base APY</span>
          <strong>{market?.apy30 || '—'}</strong>
        </span>
        <span className="maple-market-stat maple-market-total" id={`${id}-deposits`}>
          <span className="maple-market-label">Total deposits</span>
          <Quantity value={market?.assets} unit={coin} />
        </span>
        {position && (
          <span className="maple-market-position" id={`${id}-position`}>
            <span>Free share value</span>
            <Quantity value={position} unit={coin} />
          </span>
        )}
      </button>
      {market?.error && <p id={`${id}-error`} className="maple-market-error">{market.error}</p>}
    </li>
  )
}

export function MarketOverview({ markets, page, select, asOf, ratesError, locked }:
  Pick<View, 'markets' | 'page' | 'select' | 'asOf' | 'ratesError'> & { locked: boolean }) {
  return (
    <Card className="maple-overview maple-panel" padding="var(--maple-panel-padding)">
      <section aria-labelledby="maple-markets-title">
        <div className="maple-market-heading">
          <h2 id="maple-markets-title">Markets</h2>
          <p>Base APY reported by Maple</p>
        </div>
        <div className="maple-market-columns" aria-hidden="true">
          <span>Asset</span>
          <span>7d base APY</span>
          <span>30d base APY</span>
          <span>Total deposits</span>
        </div>
        <ul className="maple-market-list">
          {coins.map(coin => (
            <MarketRow
              key={coin}
              coin={coin}
              market={markets.find(market => market.coin === coin)}
              selected={page === coin}
              locked={locked}
              select={select}
            />
          ))}
        </ul>
        {ratesError && <Notice tone="warning">{ratesError}</Notice>}
        <Snapshot asOf={asOf} />
      </section>
    </Card>
  )
}

export function SyrupPosition({ balance, shares, exitValue, asOf }: Pick<View, 'balance' | 'shares' | 'exitValue' | 'asOf'>) {
  return (
    <Card className="maple-overview maple-panel" padding="var(--maple-panel-padding)">
      <section aria-labelledby="maple-syrup-title">
        <div className="maple-syrup-heading">
          <h2 id="maple-syrup-title">Your stSYRUP position</h2>
          <p>Staking rewards ended under MIP-019.</p>
        </div>
        <dl className="maple-position-tiles">
          <Fact label="Available to unstake"><Quantity value={shares} unit="stSYRUP" /></Fact>
          <Fact label="Redemption value"><Quantity value={exitValue} unit="SYRUP" /></Fact>
        </dl>
        <dl className="maple-syrup-balance maple-facts">
          <Fact label="Wallet balance"><Quantity value={balance} unit="SYRUP" /></Fact>
        </dl>
        <Snapshot asOf={asOf} />
      </section>
    </Card>
  )
}

export function WithdrawalTiming({manual=false}:{manual?:boolean}) {
  return (
    <Notice>
      Withdrawals enter a queue and settle at the share price when processed. Processing can take up to 30 days.
      {manual && ' Claim your tokens after processing.'}
    </Notice>
  )
}

export function WithdrawalQueue({ coin, requests, claimable, preview, disabled, explain }:
  Pick<View, 'requests' | 'claimable' | 'preview'> & { coin: Coin; disabled: boolean; explain: boolean }) {
  const canClaim = Boolean(claimable && /[1-9]/.test(claimable))
  if (!canClaim && !requests.length) return null

  return (
    <Card className="maple-queue maple-panel" padding="var(--maple-panel-padding)">
      <section aria-labelledby="maple-queue-title">
        <h2 id="maple-queue-title">Withdrawal queue</h2>
        {explain && <WithdrawalTiming />}
        {canClaim && (
          <div className="maple-claim">
            <div><span>Ready to claim</span><strong><Quantity value={claimable} unit={'syrup'+coin} /></strong></div>
            <Button title="Claim" height={40} kind="secondary" data-testid="claim" disabled={disabled}
              onClick={() => preview({ kind: 'claim' })} />
          </div>
        )}
        {requests.length > 0 && (
          <ul className="maple-requests">
            {requests.map(request => (
              <li key={request.id} className="maple-request">
                <div className="maple-request-heading">
                  <h3>Request #{request.id}</h3>
                  {request.cancellable && (
                    <Button title="Cancel" height={40} kind="secondary" aria-label={`Cancel request ${request.id}`}
                      data-testid={`cancel-${request.id}`} disabled={disabled}
                      onClick={() => preview({ kind: 'cancel', id: request.id })} />
                  )}
                </div>
                <dl className="maple-request-facts">
                  <Fact label="Queued shares"><Quantity value={request.shares} unit={'syrup'+coin} /></Fact>
                  <Fact label="Estimated value"><Quantity value={request.value} unit={coin} /></Fact>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  )
}

export function TransactionFeedback({ busy, failure, tx, check, stopTracking }:
  Pick<View, 'busy' | 'failure' | 'tx' | 'check'> & Partial<Pick<View,'stopTracking'>>) {
  const [dismiss,setDismiss]=useState<string>()
  const panel=useRef<HTMLDivElement>(null)
  const warned=useRef(false)
  const warningOpen=Boolean(tx?.retry && stopTracking && dismiss===tx.hash)
  useEffect(()=>{
    if(warningOpen)panel.current?.querySelector<HTMLButtonElement>('[role="alert"] button')?.focus()
    else if(warned.current)panel.current?.querySelector<HTMLAnchorElement>('a')?.focus()
    warned.current=warningOpen
  },[warningOpen])
  if (!busy && !failure && !tx) return null

  return (
    <div className="maple-feedback">
      {failure && <Notice tone="error">{failure}</Notice>}
      {busy && <p className="maple-busy" role="status"><Spinner size={16} /><span>{busy}</span></p>}
      {tx && (
        <div className="maple-tx" ref={panel}>
          <p role="status">{tx.message}</p>
          <div className="maple-tx-actions">
            <a href={`https://etherscan.io/tx/${tx.hash}`} target="_blank" rel="noopener noreferrer">
              View on Etherscan <Icon name="external" size={14} />
            </a>
            {tx.retry && (
              <Button title="Check status" height={40} kind="secondary" data-testid="check"
                disabled={Boolean(busy)} onClick={() => {setDismiss(undefined);check()}} />
            )}
            {tx.retry && stopTracking && dismiss!==tx.hash && (
              <Button title="Stop tracking" height={40} kind="ghost" disabled={Boolean(busy)}
                onClick={()=>setDismiss(tx.hash)} />
            )}
          </div>
          {warningOpen && stopTracking && (
            <div role="alert"><Notice tone="warning">
              <p>Stopping local tracking does not cancel the transaction. It could still execute. Check your wallet for a replacement or cancellation to avoid paying twice.</p>
              <div className="maple-tx-actions">
                <Button title="Keep tracking" height={40} kind="ghost" disabled={Boolean(busy)} onClick={()=>setDismiss(undefined)} />
                <Button title="I checked my wallet" height={40} kind="secondary" disabled={Boolean(busy)}
                  onClick={()=>{setDismiss(undefined);stopTracking(tx.hash)}} />
              </div>
            </Notice></div>
          )}
        </div>
      )}
    </div>
  )
}

export function TransactionReview({ review, busy, tx, failure, check, close, confirm, owner, wrongChain }:
  Pick<View, 'review' | 'busy' | 'tx' | 'failure' | 'check' | 'close' | 'confirm' | 'owner' | 'wrongChain'>) {
  const title = useRef<HTMLHeadingElement>(null)

  return (
    <Sheet open={Boolean(review)} label={review?.title || 'Review transaction'} locked={Boolean(busy)}
      width={480} initialFocus={title} onClose={() => close()}>
      {review && (
        <div className="maple-dialog">
          <h2 ref={title} tabIndex={-1}>{review.title}</h2>
          <dl className="maple-target">
            <Fact label="Target contract"><span className="maple-address">{review.target || '—'}</span></Fact>
          </dl>
          {review.facts.length > 0 && (
            <dl className="maple-facts">
              {review.facts.map(([label, value], index) => (
                <Fact key={`${label}-${index}`} label={label}>{value || '—'}</Fact>
              ))}
            </dl>
          )}
          {review.warning && <Notice tone="warning">{review.warning}</Notice>}
          <TransactionFeedback busy={busy} failure={failure} tx={tx} check={check} />
          <div className="maple-review-actions">
            <Button title="Close" kind="secondary" disabled={Boolean(busy)} onClick={() => close()} />
            <Button title="Confirm" data-testid="confirm" loading={Boolean(busy)}
              disabled={!owner || wrongChain || Boolean(tx?.retry)} onClick={() => confirm()} />
          </div>
        </div>
      )}
    </Sheet>
  )
}
