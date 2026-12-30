import {defineUilintConfig} from '@uilint/cli'
const widths=[320,360,390,768,820,1024,1280,1540,1920,2574]
const viewports=Object.fromEntries(widths.map(width=>['w'+width,{width,height:width===2574?1300:width<600?844:900}]))
export default defineUilintConfig({layout:{
  distDir:'dist',build:'true',server:{host:'127.0.0.1',port:4333},viewports,
  scenarios:{
    maple:{module:'./qa/maple.ts',viewports:Object.keys(viewports)},
    transactions:{module:'./qa/transactions.ts',viewports:['w390','w1280']}
  }
}})
