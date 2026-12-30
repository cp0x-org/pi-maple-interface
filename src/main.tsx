import '@cp0x/pi-ui/style.css'
import {createRoot} from 'react-dom/client'
import {Dashboard} from './Dashboard'
import {Desk} from './desk'
import {discover} from './wallet'

const root=createRoot(document.getElementById('root')!)
const desk=new Desk(()=>root.render(<Dashboard {...desk.view()}/>))
discover(desk.addProvider)
function route(){
  const view=desk.view()
  const next=location.hash==='#syrup'?'SYRUP':'USDC'
  if(view.busy||view.review){
    history.replaceState(null,'',view.page==='SYRUP'?'#syrup':'#earn')
    return
  }
  if(next!==view.page)desk.select(next)
  else void desk.refresh()
}
window.addEventListener('hashchange',route)
window.addEventListener('pageshow',e=>{if(e.persisted)void desk.refresh()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void desk.refresh()})
setInterval(()=>{if(!document.hidden&&!desk.view().refreshing)void desk.refresh()},30000)
route()
