import {defineScenario} from '@uilint/cli'
import {defineLayoutSpec,inside,gte} from '@uilint/core'
import {mkdirSync} from 'node:fs'
import {feed,rpc} from './replay'
const spec=defineLayoutSpec(ctx=>{
  for(const node of ['header','.maple-overview','.maple-ticket','footer']){
    ctx.must(inside(ctx.el(node,node),ctx.view,{left:gte(0),right:gte(0)},node+' fits horizontally'))
  }
})
export default defineScenario('maple',async runtime=>{
  const page=runtime.page
  const width=page.viewportSize()!.width
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(7500)
  mkdirSync('shots',{recursive:true})
  await page.route('https://**/*',async route=>{
    const req=route.request()
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'}
    if(req.method()==='OPTIONS')return route.fulfill({status:200,headers,body:''})
    try{
      const body=req.postDataJSON()
      const json=req.url().includes('api.maple.finance')?feed:Array.isArray(body)?body.map(rpc):rpc(body)
      await route.fulfill({headers,json})
    }catch(e){errors.push(String(e));await route.abort()}
  })
  await page.addInitScript(()=>{
    const wallet={request:async({method}:{method:string})=>{
      if(method==='eth_chainId')return '0x1'
      if(['eth_requestAccounts','eth_accounts'].includes(method))return ['0x'+'1'.repeat(40)]
      throw new Error('Read-only scenario. Unexpected '+method)
    }}
    Object.defineProperty(window,'ethereum',{value:wallet})
  })
  async function snap(name:string) {
    await page.evaluate(()=>document.fonts.ready.then(()=>true))
    await runtime.snapshot(name,spec)
    const overflow=await page.evaluate(()=>{
      // pi-ui extends touch targets with ::after. Measure rendered text and children, including clipped product names.
      const bad:string[]=[]
      if(document.documentElement.scrollWidth>innerWidth+1)bad.push('page')
      const brand=document.querySelector('header > div:first-child')
      const product=brand?.querySelector('span')
      const logo=brand?.querySelector('svg')
      if(!product || !logo || product.textContent!=='Maple' || !product.getBoundingClientRect().width)
        throw Error('The cp0x and Maple names must be visible together')
      const size=parseFloat(getComputedStyle(product).fontSize)
      if(size < (innerWidth<380 ? 18 : 22))throw Error('Maple label too small: '+size+'px at '+innerWidth+'px')
      const amount=document.querySelector<HTMLInputElement>('[data-testid=amount]')
      if(amount&&amount.scrollWidth>amount.clientWidth+2)bad.push('amount truncated')
      for(const el of document.querySelectorAll('.maple-position-tiles .maple-quantity,.maple-market-total .maple-quantity')){
        if(!el.firstChild)continue
        const text=document.createRange()
        text.selectNodeContents(el.firstChild)
        if([...text.getClientRects()].filter(rect=>rect.width>2).length>1)bad.push('split number '+el.textContent)
      }
      for(const el of document.querySelectorAll('header,header span,footer,.maple-dashboard,button,.maple-panel,.maple-dialog,.maple-fact,.maple-quantity')){
        const bounds=el.getBoundingClientRect()
        if(!bounds.width)continue
        const range=document.createRange()
        range.selectNodeContents(el)
        const rectangles=[...range.getClientRects(),...[...el.children].map(x=>x.getBoundingClientRect())]
        if(rectangles.some(r=>r.width>1 && (r.left<bounds.left-2 || r.right>bounds.right+2)))bad.push(el.className+' '+el.textContent?.slice(0,24))
      }
      return bad
    })
    if(overflow.length)throw new Error(name+' horizontal overflow '+JSON.stringify(overflow))
    if([320,390,820,1280,2574].includes(width))await page.screenshot({path:'shots/'+width+'-'+name+'.png',fullPage:true})
  }
  const button=(id:string)=>page.getByTestId(id)
  await runtime.goto('index.html')
  // Playwright's page routing treats /favicon.ico specially. Fetch its exact URL via the request context.
  for(const [rel,path] of [['icon','/favicon.ico'],['icon','/favicon.svg'],['apple-touch-icon','/apple-touch-icon.png']]){
    const link=page.locator('head link[rel="'+rel+'"][href="'+path+'"]')
    if(await link.count()!==1)throw Error('Missing or duplicate cp0x icon '+path)
    const res=await page.request.get(new URL(path,page.url()).href)
    const mime=res.headers()['content-type']?.split(';')[0]
    if(!res.ok()||!mime?.startsWith('image/'))throw Error('Invalid icon response '+path)
    await page.evaluate(async src=>{
      const image=new Image()
      image.src=src
      await image.decode()
      if(!image.naturalWidth||image.naturalWidth!==image.naturalHeight)throw Error('Expected a square icon')
    },'data:'+mime+';base64,'+(await res.body()).toString('base64'))
  }
  await page.getByText('4.89%').first().waitFor()
  await page.getByText(/Ethereum block/).waitFor()
  await snap('markets')
  await button('primary').click()
  await button('cancel-10043').waitFor()
  await button('amount').pressSequentially('1,000')
  await page.getByText(/Enter thousands without/).waitFor()
  if(await button('amount').inputValue()!=='1,000'||await button('primary').isEnabled())throw Error('Ambiguous amount was accepted')
  await page.getByRole('button',{name:'Decimal · 1 USDC'}).waitFor()
  const grouped=page.getByRole('button',{name:'Thousands · 1000 USDC'})
  await grouped.waitFor()
  await snap('separator')
  await grouped.click()
  if(await button('amount').inputValue()!=='1000')throw Error('Thousands edited incorrectly')
  await button('amount').fill('2,0')
  await page.getByRole('button',{name:'Use 2 USDC'}).click()
  await page.keyboard.type('5')
  if(await button('amount').inputValue()!=='2.05')throw Error('Fractional zero was lost')
  await button('amount').fill('2,')
  await page.getByRole('button',{name:'Insert decimal point'}).click()
  await button('amount').pressSequentially('5')
  if(await button('amount').inputValue()!=='2.5')throw Error('Decimal input changed')
  await button('amount').fill('')
  await button('amount').pressSequentially('2,5')
  const fix=page.getByRole('button',{name:'Use 2.5 USDC'})
  await fix.waitFor()
  if(await button('primary').isEnabled())throw Error('Unconfirmed conversion')
  await snap('decimal')
  await fix.click()
  if(await button('amount').inputValue()!=='2.5')throw Error('Comma correction failed')
  await button('amount').fill('9999999')
  await page.locator('.maple-quote').waitFor()
  await snap('connected')
  await button('primary').click()
  await button('confirm').waitFor()
  await snap('approval')
  await page.getByRole('button',{name:'Close',exact:true}).last().click()
  await page.locator('[role=dialog]').waitFor({state:'hidden'})
  await button('pool-USDG').click()
  await page.getByText(/Maple authorization required/).waitFor()
  await snap('gated')
  await button('withdraw').click()
  await button('max').click()
  await page.locator('.maple-quote').waitFor()
  await snap('withdraw')
  await page.evaluate(()=>{location.hash='syrup'})
  await page.getByText(/MIP-019/).waitFor()
  await button('max').click()
  await page.locator('.maple-quote').waitFor()
  await snap('unstake')
  await page.evaluate(()=>localStorage.setItem('maple:1:pending:0x'+'1'.repeat(40),
    JSON.stringify({hash:'0x'+'b'.repeat(64),kind:'withdraw'})))
  await runtime.goto('index.html')
  await page.reload({waitUntil:'domcontentloaded'})
  await button('primary').click()
  await page.getByRole('button',{name:'Stop tracking'}).click()
  await button('cancel-10043').waitFor()
  await snap('recovery')
  await page.getByRole('button',{name:'I checked my wallet'}).click()
  await page.getByText(/may still execute/).waitFor()
  if(await button('amount').inputValue())throw Error('A dismissed transaction left a prefilled amount')
  if(errors.length)throw Error(errors.join(' | '))
})
