// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Dashboard } from '../src/Dashboard'
import { coins, type View } from '../src/view'
afterEach(cleanup)
Object.defineProperty(window,'matchMedia',{value:()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})})
vi.stubGlobal('ResizeObserver',class {observe(){} unobserve(){} disconnect(){}})
const contract='0x'+'1'.repeat(40)
function mount(extra: Partial<View>={}) {
  const props:View={
    page:'USDC',mode:'deposit',markets:coins.map(coin=>({coin,contract,apy7:'4.25%',apy30:'4.11%',assets:'1,234,567',rate:'1.20'})),
    wrongChain:false,providers:[],connecting:false,refreshing:false,token:'USDC',amount:'',stakeContract:contract,needsAccess:false,
    action:'Review deposit',manual:false,requests:[],wallet:vi.fn(),disconnect:vi.fn(),switchChain:vi.fn(),refresh:vi.fn(),
    select:vi.fn(),change:vi.fn(),edit:vi.fn(),max:vi.fn(),preview:vi.fn(),close:vi.fn(),confirm:vi.fn(),check:vi.fn(),stopTracking:vi.fn(),...extra
  }
  render(<Dashboard {...props}/>)
  return props
}
it('lets visitors inspect each asset and find their wallet',()=>{
  const v=mount()
  expect(screen.getAllByText(/4\.25%/).length).toBeGreaterThan(0)
  fireEvent.click(screen.getByTestId('pool-USDT'))
  expect(v.select).toHaveBeenCalledWith('USDT')
  expect(screen.getAllByRole('button',{name:/connect wallet/i}).length).toBeGreaterThan(0)
})
it('shows permission requirement without hiding exits',()=>{
  const v=mount({owner:contract,needsAccess:true,blocked:'Maple authorization required'})
  expect(document.body.textContent).toContain('Maple authorization required')
  expect(document.querySelector('a[href^="https://app.maple.finance"]')).toBeTruthy()
  fireEvent.click(screen.getByTestId('withdraw'))
  expect(v.change).toHaveBeenCalledWith('withdraw')
  expect(v.preview).not.toHaveBeenCalled()
})
it('keeps queued amounts separate and allows cancel by id',()=>{
  const v=mount({owner:contract,mode:'withdraw',action:'Review withdrawal',requests:[{id:'103',shares:'11.55',value:'12.90',cancellable:true},{id:'104',shares:'5.75',value:'6.20',cancellable:false}],claimable:'9.87'})
  expect(document.body.textContent).toContain('5.75')
  expect(document.querySelector('.maple-claim')?.textContent).toContain('9.87 syrupUSDC')
  fireEvent.click(screen.getByTestId('cancel-103'))
  expect(v.preview).toHaveBeenCalledWith({kind:'cancel',id:'103'})
  fireEvent.click(screen.getByTestId('claim'))
  expect(v.preview).toHaveBeenCalledWith({kind:'claim'})
  expect(v.confirm).not.toHaveBeenCalled()
})
it('distinguishes manual redemption from automatic sending',()=>{
  mount({owner:contract,manual:true,mode:'withdraw',action:'Review withdrawal'})
  expect(document.querySelector('.maple-ticket')?.textContent).toMatch(/claim.*after processing/i)
})
it('presents a redemption only, never a new stake',()=>{
  const v=mount({owner:contract,mode:'unstake',page:'SYRUP',token:'stSYRUP',stakeRate:'1.051',balance:'2',action:'Review unstake',amount:'1'})
  expect(document.body.textContent).toContain('MIP-019')
  expect(document.body.textContent).toContain('1.051')
  expect(screen.queryByRole('button',{name:/^stake$/i})).toBeNull()
  fireEvent.click(screen.getByTestId('max'))
  expect(v.max).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByTestId('primary'))
  expect(v.preview).toHaveBeenCalledWith({kind:'form'})
})
it('only confirms inside a review and locks while signing',()=>{
  const review={title:'Deposit USDC',target:contract,facts:[['You pay','10 USDC']] as [string,string][]}
  const v=mount({owner:contract,review,busy:'Waiting for wallet'})
  expect(document.body.textContent).toContain('10 USDC')
  fireEvent.click(screen.getByTestId('confirm'))
  expect(v.confirm).not.toHaveBeenCalled()
})
it('checks a pending transaction instead of sending it again',()=>{
  const v=mount({owner:contract,tx:{hash:'0x'+'b'.repeat(64),message:'Status unknown',retry:true}})
  fireEvent.click(screen.getByTestId('check'))
  expect(v.check).toHaveBeenCalledOnce()
  expect(v.confirm).not.toHaveBeenCalled()
})
it('requires a separate explicit decision to dismiss an unresolved hash',()=>{
  const hash='0x'+'b'.repeat(64)
  const v=mount({owner:contract,tx:{hash,message:'Status unknown',retry:true},stopTracking:vi.fn()})
  fireEvent.click(screen.getByRole('button',{name:'Stop tracking'}))
  expect(v.stopTracking).not.toHaveBeenCalled()
  expect(document.body.textContent).toMatch(/does not cancel/i)
  expect(document.activeElement?.textContent).toContain('Keep tracking')
  expect(screen.getByRole('alert').textContent).toMatch(/does not cancel/i)
  fireEvent.click(screen.getByRole('button',{name:'I checked my wallet'}))
  expect(v.stopTracking).toHaveBeenCalledWith(hash)
  expect(v.confirm).not.toHaveBeenCalled()
})
it('provides an explicit mobile decimal key without reinterpreting comma-grouped numbers',()=>{
  const v=mount({owner:contract,amount:'2,',blocked:'Use a decimal point'})
  fireEvent.click(screen.getByRole('button',{name:'Insert decimal point'}))
  expect(v.edit).toHaveBeenCalledWith('2.')
  expect(v.preview).not.toHaveBeenCalled()
})
it.each([['2,5','2.5'],['0,001','0.001'],[',25','0.25']])('offers a visible explicit correction for %s', (amount, result)=>{
  const v=mount({owner:contract,amount,blocked:'Use a decimal point'})
  expect(v.edit).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'Use '+result+' USDC'}))
  expect(v.edit).toHaveBeenCalledWith(result)
  expect(v.preview).not.toHaveBeenCalled()
})
it.each([['1,000','1','1000'],['1,500','1.5','1500'],['12,345','12.345','12345']])('requires an explicit choice between the two interpretations of %s', (amount,decimal,whole)=>{
  const v=mount({owner:contract,amount,blocked:'Check the separator'})
  const a=screen.getByRole('button',{name:'Decimal · '+decimal+' USDC'})
  const b=screen.getByRole('button',{name:'Thousands · '+whole+' USDC'})
  expect(a.className).toEqual(b.className)
  expect(v.edit).not.toHaveBeenCalled()
  expect(screen.getByTestId('primary').hasAttribute('disabled')).toBe(true)
  fireEvent.click(a)
  expect(v.edit).toHaveBeenLastCalledWith(amount.replace(',','.'))
  fireEvent.click(b)
  expect(v.edit).toHaveBeenLastCalledWith(whole)
  expect(v.preview).not.toHaveBeenCalled()
  expect(v.confirm).not.toHaveBeenCalled()
})
it.each(['0,','0,0','0,00'])('keeps a decimal-key edit available when typing %s', amount=>{
  const v=mount({owner:contract,amount,blocked:'Enter an amount.'})
  fireEvent.click(screen.getByRole('button',{name:'Insert decimal point'}))
  expect(v.edit).toHaveBeenCalledWith(amount.replace(',','.'))
})
it.each(['1,2,3','1.2,3','1,1234567','-2,5'])('does not propose rounding or guessing %s',amount=>{
  mount({owner:contract,amount,blocked:'Invalid format'})
  expect(screen.queryByTestId('decimal-correction')).toBeNull()
})
it.each([['2,0','2'],['10,00','10'],['1234,567','1234.567'],['01,000','1'],['10000,000','10000']])('preserves the fractional digits while editing %s',(amount,label)=>{
  const v=mount({owner:contract,amount,blocked:'Invalid format'})
  expect(screen.queryByRole('button',{name:/Thousands/})).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Use '+label+' USDC'}))
  expect(v.edit).toHaveBeenCalledWith(amount.replace(',','.'))
  expect(v.preview).not.toHaveBeenCalled()
})
