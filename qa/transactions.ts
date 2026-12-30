import assert from 'node:assert/strict'
import { defineScenario } from '@uilint/cli'
import { defineLayoutSpec, gte, inside } from '@uilint/core'
import { createReplay } from './replay'
import { pools, stake } from '../src/contracts'

const spec = defineLayoutSpec(ctx => {
  ctx.must(inside(ctx.el('.maple-ticket','ticket'),ctx.view,{left:gte(0),right:gte(0)},'ticket fits'))
})

// The provider is only installed in this isolated Playwright page. There is no signer.
export default defineScenario('transactions',async runtime=>{
  const page=runtime.page
  const chain=createReplay()
  const submitted:{to:string,data:string,hash:string}[]=[]
  const seen=new Set<string>()
  const errors:string[]=[]
  let revertNext=false
  const account='0x'+'1'.repeat(40)
  page.setDefaultTimeout(12000)
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin==='http://127.0.0.1:4333')return route.continue()
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'}
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers})
    if(url.hostname==='api.maple.finance')return route.fulfill({status:503,headers,body:'Unavailable'})
    try{
      assert.ok(['https://ethereum-rpc.publicnode.com','https://eth.drpc.org'].includes(url.origin))
      const reply=(request:Parameters<typeof chain.rpc>[0])=>{
        assert.notEqual(request.method,'eth_sendTransaction')
        const result=chain.rpc(request)
        if(request.method==='eth_getTransactionReceipt'&&result.result)seen.add(String(request.params[0]))
        return result
      }
      const input=req.postDataJSON()
      await route.fulfill({json:Array.isArray(input)?input.map(reply):reply(input),headers})
    }catch(e){errors.push(String(e));await route.abort()}
  })
  type Tx=Parameters<typeof chain.send>[0]
  await page.exposeFunction('submitFixture',(tx:Tx)=>{
    try{
      const hash=chain.send(tx,revertNext)
      revertNext=false
      submitted.push({to:tx.to.toLowerCase(),data:tx.data,hash})
      return hash
    }catch(e){errors.push('Wallet: '+String(e));throw e}
  })
  await page.addInitScript(owner=>{
    const wallet:Window & {submitFixture?:(tx:Tx)=>Promise<string>}=window
    Object.defineProperty(wallet,'ethereum',{value:{request:async({method,params}:{method:string,params?:Tx[]})=>{
      if(method==='eth_chainId')return '0x1'
      if(method==='eth_requestAccounts'||method==='eth_accounts')return [owner]
      if(method==='eth_sendTransaction'&&params?.length===1&&wallet.submitFixture)return wallet.submitFixture(params[0])
      throw Error('Unexpected wallet method '+method)
    }}})
  },account)
  const btn=(id:string)=>page.getByTestId(id)
  const walletBalance=(value:string)=>page.locator('.maple-amount-caption').getByText(value,{exact:true}).waitFor()
  const contains=(selector:string,value:string)=>page.locator(selector).filter({hasText:value}).first().waitFor()
  const doStep=async(id:string,title:string,to:string,selector:string,status:string)=>{
    const before=submitted.length
    const input=await btn('amount').inputValue()
    const retain=selector==='0x095ea7b3'||revertNext
    await btn(id).click()
    await page.getByRole('dialog',{name:title,exact:true}).locator('.maple-dialog h2').waitFor()
    assert.equal(submitted.length,before,'review must not send')
    await btn('confirm').click()
    await contains('.maple-tx',status)
    await page.locator('.maple-busy').waitFor({state:'hidden'})
    assert.equal(await btn('amount').inputValue(),retain?input:'',title+' amount after receipt')
    assert.equal(submitted.length,before+1)
    const result=submitted[before]
    assert.equal(result.to,to)
    assert.equal(result.data.slice(0,10),selector)
    assert.ok(seen.has(result.hash),'receipt must have been read for the exact hash')
    assert.equal(await page.locator('.maple-tx a').getAttribute('href'),'https://etherscan.io/tx/'+result.hash)
    assert.equal(await page.evaluate(a=>localStorage.getItem('maple:1:pending:'+a),account),null)
  }
  const step=(title:string,to:string,sig:string,status:string)=>doStep('primary',title,to,sig,status)
  async function exercise(){
    await runtime.goto('index.html')
    await page.getByText(/Some Maple rates are unavailable/).waitFor()
    await btn('primary').click()
    await walletBalance('100 USDC')
    await btn('amount').fill('12.00439')
    await step('Approve USDC',pools.USDC.token,'0x095ea7b3','Approval confirmed')
    await walletBalance('100 USDC')
    await step('Deposit USDC',pools.USDC.router,'0xc9630cb0','Deposit confirmed')
    await walletBalance('87.99561 USDC')
    await contains('.maple-ticket .maple-facts','12.00439 USDC')
    await btn('withdraw').click()
    await walletBalance('10 syrupUSDC')
    await btn('amount').fill('4.801756')
    await step('Request withdrawal',pools.USDC.pool,'0x107703ab','Withdrawal request confirmed')
    await walletBalance('6 syrupUSDC')
    await contains('.maple-queue','4 syrupUSDC')
    await runtime.snapshot('queued',spec)
    await btn('amount').fill('1')
    const cancelId=await page.locator('[data-testid^="cancel-"]').getAttribute('data-testid')
    assert.ok(cancelId)
    await doStep(cancelId,'Cancel withdrawal',pools.USDC.queue,'0x4ec898aa','Cancellation confirmed')
    await walletBalance('10 syrupUSDC')
    assert.equal(await page.locator('.maple-queue').count(),0)
    await btn('pool-USDT').click()
    await walletBalance('100 USDT')
    await btn('amount').fill('11.59414')
    await step('Reset USDT allowance',pools.USDT.token,'0x095ea7b3','Reset confirmed')
    await step('Approve USDT',pools.USDT.token,'0x095ea7b3','Approval confirmed')
    revertNext=true
    await step('Deposit USDT',pools.USDT.router,'0xc9630cb0','reverted')
    await walletBalance('100 USDT')
    assert.equal(await btn('amount').inputValue(),'11.59414')
    await step('Deposit USDT',pools.USDT.router,'0xc9630cb0','Deposit confirmed')
    await walletBalance('88.40586 USDT')
    await btn('pool-USDG').click()
    await page.getByText(/Maple authorization required/).waitFor()
    assert.equal(await btn('primary').isEnabled(),false)
    await btn('amount').fill('1')
    await doStep('claim','Claim USDG',pools.USDG.pool,'0xba087652','Claim confirmed')
    await walletBalance('101.0251 USDG')
    assert.equal(await btn('claim').count(),0)
    await page.evaluate(()=>{location.hash='syrup'})
    await walletBalance('10 stSYRUP')
    await btn('amount').fill('2')
    await step('Unstake SYRUP',stake.vault,'0xba087652','Unstake confirmed')
    await walletBalance('8 stSYRUP')
    await contains('.maple-syrup-balance','2.102043')
    await runtime.snapshot('unstaked',spec)
    assert.equal(submitted.length,10)
    assert.equal(seen.size,submitted.length)
  }
  try{await exercise()}catch(e){
    if(errors.length)throw new Error(errors.join(' | '),{cause:e})
    throw e
  }
  assert.deepEqual(errors,[])
  console.log('Synthetic wallet: 10 receipts, including one revert. Balances and queue verified without the APY feed.')
})
