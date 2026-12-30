import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import portable from '@sparticuz/chromium'

// Use a per-run browser cache in isolated Linux jobs. Never overwrite a user's browser.
if(process.platform==='linux'&&process.arch==='x64'){
  process.env.PLAYWRIGHT_BROWSERS_PATH=mkdtempSync(path.join(tmpdir(),'layout-maple-'))
  const {chromium}=await import('playwright')
  const browser=await portable.executablePath()
  const revision=path.basename(path.dirname(path.dirname(chromium.executablePath()))).split('-').at(-1)
  const wrapper=path.join(process.env.PLAYWRIGHT_BROWSERS_PATH,'chromium_headless_shell-'+revision,'chrome-headless-shell-linux64','chrome-headless-shell')
  mkdirSync(path.dirname(wrapper),{recursive:true})
  process.env.MAPLE_QA_BROWSER=browser
  writeFileSync(wrapper,'#!/bin/sh\nexec "$MAPLE_QA_BROWSER" --single-process --no-zygote --disable-gpu "$@"\n',{mode:0o700})
}
const job=spawnSync('node_modules/.bin/uilint',['layout','--workers','1','--format','compact',...process.argv.slice(2)],{stdio:'inherit'})
if(job.error)throw job.error
process.exitCode=job.status??1
