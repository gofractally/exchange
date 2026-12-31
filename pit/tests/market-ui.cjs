const { chromium }=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const base=process.env.PIT_URL||'http://127.0.0.1:4180'
const shots=process.env.PIT_SHOTS||'screens'
fs.mkdirSync(shots,{recursive:true})
;(async()=>{
 const browser=await chromium.launch({headless:true,channel:'chrome'})
 const errors=[],pages=[]
 async function user(){
   const page=await browser.newPage({viewport:{width:1392,height:884}})
   pages.push(page);page.setDefaultTimeout(7000)
   page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
   page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
   await page.goto(base+'/')
   await page.waitForSelector('.pair')
   return page
 }
 const shot=(page,name)=>page.screenshot({path:shots+'/'+name+'.png'})
 const btn=(p,name)=>p.getByRole('button',{name,exact:true})
 const click=(p,name)=>btn(p,name).click()
 const see=(p,t)=>p.getByText(t,{exact:false}).first().waitFor()
 const open=(p,route)=>p.goto(base+'/'+route)
 const fund=async(p,token,n)=>{
   await click(p,'Enable trading')
   await p.check('#read');await p.check('#write');await click(p,'Continue')
   await p.selectOption('#fundToken',String(token));await p.fill('#fundAmount',n)
   await click(p,'Review deposit')
   await click(p,'Allow once')
   await p.waitForSelector('#postOrder')
 }
 async function place(p,price='97000',size='0.01'){
   await p.fill('#orderPrice',price)
   await p.fill('#orderSize',size)
   await p.locator('#postOrder button').click()
   await click(p,'Sign and publish')
   await see(p,'Refreshing for up to')
 }
 const privateSetup=async p=>{
   await click(p,'Open private balances');await p.check('#allowPrivate')
   await click(p,'Open balances')
   await btn(p,'Offer private quotes').waitFor()
 }
 const mine=async(p,num)=>{
    for(let i=0;i<num;i++){
      const before=await p.locator('#last small').innerText()
      await click(p,'Mine 1 block')
      await p.waitForFunction(t=>document.querySelector('#last small').innerText!==t,before)
    }
 }
 try{
   const a=await user()
   await shot(a,'Public')
   const b=await user()
   await a.waitForFunction(()=>document.querySelector('#network').innerText.includes('1 WebRTC'))
   await a.fill('#message','Who can quote harbor.btc today?')
   await click(a,'Send message')
   await see(b,'Who can quote')
   for(const p of [a,b]){
     await p.locator('a[href="#public/18-42"]').click()
     await p.waitForSelector('#ticketBox')
   }
   await fund(a,42,'0.1')
   await fund(b,18,'4000')
   await place(a)
   await b.locator('#book [data-act=take]').waitFor()
   await shot(b,'OrderBook')
   await b.locator('#book [data-act=take]').click()
   await click(b,'Sign and fill')
   await see(a,'Recent trades')
   await a.locator('#lower .activity').waitFor()
   await click(b,'Balances')
   await see(b,'0.01')
   await click(b,'Close')
   console.log('Two test accounts placed and filled an order through the UI.')
   for(const p of [a,b]){
     await p.getByRole('link',{name:'Private',exact:true}).click()
     await privateSetup(p)
   }
   await click(a,'Offer private quotes')
   await click(b,'Request quote')
   await b.fill('#askSize','0.01')
   await click(b,'Send private request')
   await click(a,'Quote')
   await a.fill('#quotePrice','97000')
   await a.fill('#minimum','0.001')
   await click(a,'Send signed quote')
   await click(b,'Choose size')
   await b.fill('#selected','0.004')
   await shot(b,'PrivateQuote')
   await click(b,'Authorize selected size')
   await click(a,'Review fill')
   await shot(a,'PrivateReview')
   await click(a,'Sign exchange')
   for(const p of [a,b])await see(p,'Settled')
   await shot(b,'Private')
   await b.reload()
   await b.waitForSelector('#privateFunds')
   await b.waitForFunction(()=>document.querySelector('#network').innerText.includes('1 WebRTC'))
   console.log('Partial private RFQ, both wallet signatures and reload recovery passed.')
   for(const p of [a,b])await p.getByRole('link',{name:'BTC ↔ PSI'}).click()
   if(process.env.PIT_BTC_TEST){
      await click(b,'Deposit')
      await b.selectOption('#fundToken','1')
      await b.fill('#fundAmount','1500')
      await click(b,'Review deposit')
      await click(b,'Allow once')
      await b.locator('#sheet').waitFor({state:'hidden'})

      for(const cancel of [false,true]){
         await place(a,'50000','0.01')
         await b.locator('#book [data-act=take]').click()
         await click(b,'Sign and lock PSI')
         await see(a,'PSI locked')
         if(cancel){
           await mine(b,6)
           await click(b,'Broadcast refund')
           await click(b,'Broadcast cancellation')
         }else{
           await shot(a,'Regtest')
           await click(a,'Send BTC')
           await click(a,'Sign and send BTC')
         }
         await see(a,'0 confirmations')
         await mine(a,2)
         await click(b,'Submit proof')
         await see(a,cancel?'PSI refunded':'PSI released')
      }
      await shot(b,'BitcoinSettled')
      console.log('Regtest payout and timelocked return both passed from the market UI.')
   }
   for(const route of ['#public','#public/26-86','#private/26-86','#btc']){
      await open(a,route)
      await a.waitForTimeout(110)
      for(const width of [320,375,430,570,768,850,1024,1190,1400]){
        await a.setViewportSize({width,height:805})
        const bad=await a.evaluate(()=>[document.documentElement,...document.querySelectorAll('main, .workspace,.level,.price,.live-nav,.field,.primary,.grid,.marketbar,.settlement')].filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.className+' '+e.scrollWidth+'/'+e.clientWidth))
        assert.deepEqual(bad,[],route+' '+width+' '+bad)
        if(width===375&&route==='#public')await shot(a,'MobileLive')
      }
   }
   assert.deepEqual(errors,[])
   console.log('Responsive layout passed including the long issuer label.')
 }catch(e){
   for(const [i,p] of pages.entries()){
    await shot(p,'Problem'+i)
    console.log((await p.locator('body').innerText()).slice(-610))
   }
   throw e
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
