import { decodeFunctionData, encodeFunctionResult, isHex, parseAbi, stringToHex, toHex, type Address, type Hex, type RpcTransactionReceipt } from 'viem'
import { abi, attribution, pools, stake, permissionManager } from '../src/contracts'
import { coins, type Coin } from '../src/view'

// Public per-share observations at Ethereum block 26740428. All personal balances and queue entries are fictional.
const rates={USDC:1200439n,USDT:1159414n,USDG:1025100n}
const assets={USDC:640535890882616n,USDT:224799916642877n,USDG:348952537075854n}
const apys=[['48890654870000000000000000000','49878539600000000000000000000'],['47163289890000000000000000000','46713467350000000000000000000'],['50132901200000000000000000000','49460328390000000000000000000']]
export const feed={data:{poolV2S:coins.map((c,index)=>({id:pools[c].pool,weeklyApy:apys[index][0],monthlyApy:apys[index][1]}))}}
const batch=parseAbi(['function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])'])
const aggregateSelector = '0x82ad56cb'
const initialHeight = 26740428n
const chain = '0x1'
const stableUnit = 1_000_000n
const stakeUnit = 10n ** 18n
const depositCap = 100_000_000_000_000n
const timestamp = () => toHex(Math.floor(Date.now() / 1000))
const marketFor = (addr: string) => coins.find(c => Object.values(pools[c]).some(a => a === addr))
const depositShares = (coin: Coin, amount: bigint) => amount * stableUnit / rates[coin]
const exitAssets = (coin: Coin | 'SYRUP', shares: bigint) => coin === 'SYRUP'
  ? shares * 1051021549027651647n / stakeUnit : shares * rates[coin] / stableUnit
const decode = (data: Hex) => decodeFunctionData({ abi, data })
type Decoded = ReturnType<typeof decode>
type Request = { method: string; params: unknown[]; id: number | string | null }
type Call = { to: string; data: Hex; from?: string; value?: string; chainId?: string }

function aggregate(data: Hex, read: (to: string, data: Hex) => Hex, tolerateFailure = false): Hex {
  const { args } = decodeFunctionData({ abi: batch, data })
  return encodeFunctionResult({ abi: batch, functionName: 'aggregate3', result: args[0].map(call => {
    try {
      return { success: true, returnData: read(call.target, call.callData) }
    } catch (error) {
      if (!tolerateFailure || !call.allowFailure) throw error
      return { success: false, returnData: '0x' as const }
    }
  }) })
}

function encode(addr: string, fn: Decoded['functionName'], result: unknown): Hex {
  if (fn === 'approve' && addr === pools.USDT.token) return '0x'
  return encodeFunctionResult({ abi, functionName: fn, result } as Parameters<typeof encodeFunctionResult>[0])
}

function fixtureAnswer(addr: string, { functionName: fn, args }: Decoded): Hex {
  const syr=addr===stake.vault||addr===stake.token
  const key=marketFor(addr)??'USDC'
  const pool=pools[key]
  const n=BigInt(String(args?.[0]??0))
  function result(){
    switch(fn) {
      case 'asset':return syr?stake.token:pool.token
      case 'decimals':return syr?18:6
      case 'manager':case 'poolManager':return pool.manager
      case 'pool':return pool.pool
      case 'poolPermissionManager':return permissionManager
      case 'withdrawalManager':return pool.queue
      case 'hasPermission':return String(args?.[0]).toLowerCase()!==pools.USDG.manager
      case 'balanceOf':return syr?1234567890123456789012345n:addr===pool.token?10000000000000n:123456789123n
      case 'totalAssets':return assets[key]
      case 'convertToExitAssets':return exitAssets(key,n)
      case 'convertToExitShares':return (n*stableUnit+rates[key]-1n)/rates[key]
      case 'previewDeposit':return depositShares(key,n)
      case 'maxDeposit':return depositCap
      case 'previewRedeem':case 'redeem':return exitAssets(syr?'SYRUP':key,n)
      case 'maxRedeem':return 1234567890123456789012345n
      case 'requestsByOwner':return [[10043n,10049n],[23000000n,1000n]]
      case 'userEscrowedShares':return 23001000n
      case 'manualSharesAvailable':return 0n
      case 'isManualWithdrawal':return false
      case 'allowance':return 0n
      case 'approve':return true
      case 'requestRedeem':return n
      case 'removeSharesById':return [args?.[1],0n]
      default:throw new Error('No fixture for '+fn)
    }
  }
  return encode(addr,fn,result())
}

function answer(to: string, data: Hex): Hex {
  if (data.startsWith(aggregateSelector)) return aggregate(data, answer)
  return fixtureAnswer(to.toLowerCase(), decode(data))
}

export function rpc({method,params,id}: Request) {
  let result
  switch(method){
    case 'eth_getBlockByNumber':
      result={number:toHex(initialHeight),timestamp:timestamp(),transactions:[],uncles:[],hash:'0x'+'9'.repeat(64)}
      break
    case 'eth_chainId':result=chain;break
    case 'eth_blockNumber':result=toHex(initialHeight);break
    case 'eth_call': {
      const {to,data}=params[0] as Call
      result=answer(to,data)
      break
    }
    default:throw new Error('Unexpected RPC method '+method)
  }
  return {jsonrpc:'2.0',id,result}
}

const owner = '0x1111111111111111111111111111111111111111'
const isOwner = (account: unknown) => typeof account === 'string' && account.toLowerCase() === owner
const depositPermission = stringToHex('P:deposit', { size: 32 })
const cancelPermission = stringToHex('WM:removeSharesById', { size: 32 })
const hashAt = (prefix: 'a' | 'b', height: bigint): Hex => `0x${prefix}${height.toString(16).padStart(63, '0')}`
const emptyBloom: Hex = `0x${'0'.repeat(512)}`
type Effect = { result: bigint | boolean | [bigint, bigint]; apply: () => void }

function validate(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('Replay reverted: ' + message)
}

// Local QA state for the synthetic account and fake provider.
export function createReplay() {
  const position = (allowance = 0n, manual = 0n) => ({
    balance: 100n * stableUnit, shares: 0n, allowance, manual, requests: new Map<bigint, bigint>(),
  })
  const positions = { USDC: position(), USDT: position(1n), USDG: position(0n, stableUnit) }
  const staking = { balance: 0n, shares: 10n * stakeUnit }
  const receipts = new Map<string, RpcTransactionReceipt>()
  let height = initialHeight
  let nextId = 1n

  function action(addr: string, { functionName: fn, args }: Decoded, from?: string): Effect {
    validate(isOwner(from), 'Invalid synthetic sender')
    const coin = marketFor(addr)
    if (fn === 'redeem') {
      const [shares, receiver, holder] = args
      validate(shares > 0n && isOwner(receiver) && isOwner(holder), 'Invalid redemption amount, receiver or owner')
      if (addr === stake.vault) {
        validate(shares <= staking.shares, 'Insufficient stSYRUP shares')
        const amount = exitAssets('SYRUP', shares)
        return { result: amount, apply() { staking.shares -= shares; staking.balance += amount } }
      }
      validate(coin && addr === pools[coin].pool, 'Invalid claim target')
      const state = positions[coin]
      validate(shares <= state.manual, 'Insufficient claimable shares')
      const amount = exitAssets(coin, shares)
      return { result: amount, apply() { state.manual -= shares; state.balance += amount } }
    }

    validate(coin, 'Invalid pool target')
    const { token, router, pool, queue } = pools[coin]
    const state = positions[coin]
    switch (fn) {
      case 'approve': {
        const [spender, amount] = args
        validate(coin !== 'USDG' && addr === token && spender.toLowerCase() === router, 'Invalid approval target or spender')
        validate(amount <= state.balance && amount <= depositCap, 'Approval exceeds balance or deposit cap')
        validate(coin === 'USDT' ? amount === 0n || state.allowance === 0n : amount > 0n, 'Invalid approval amount or missing USDT reset')
        return { result: true, apply() { state.allowance = amount } }
      }
      case 'deposit': {
        const [amount, tag] = args
        validate(coin !== 'USDG' && addr === router && tag.toLowerCase() === attribution, 'Invalid deposit router, asset or tag')
        validate(amount > 0n && amount <= state.balance && amount <= state.allowance && amount <= depositCap, 'Invalid deposit amount, balance or allowance')
        const shares = depositShares(coin, amount)
        validate(shares > 0n, 'Deposit rounds to zero shares')
        return { result: shares, apply() {
          state.balance -= amount
          state.allowance -= amount
          state.shares += shares
        } }
      }
      case 'requestRedeem': {
        const [shares, holder] = args
        validate(addr === pool && isOwner(holder) && shares > 0n && shares <= state.shares, 'Invalid request target, owner or shares')
        return { result: shares, apply() { state.shares -= shares; state.requests.set(nextId++, shares) } }
      }
      case 'removeSharesById': {
        const [id, shares] = args
        const queued = state.requests.get(id) ?? 0n
        validate(addr === queue && shares > 0n && shares <= queued, 'Invalid cancellation target, request or shares')
        const remaining = queued - shares
        return { result: [shares, remaining], apply() {
          if (remaining > 0n) state.requests.set(id, remaining)
          else state.requests.delete(id)
          state.shares += shares
        } }
      }
      default: throw new Error('Unsupported replay transaction ' + fn)
    }
  }

  function read(to: string, data: Hex, from?: string): Hex {
    if (data.startsWith(aggregateSelector)) return aggregate(data, read, true)
    const addr = to.toLowerCase()
    const call = decode(data)
    const { functionName: fn, args } = call
    const coin = marketFor(addr)
    const market = coin && pools[coin]
    const state = coin && positions[coin]
    validate(market || addr === permissionManager || addr === stake.vault || addr === stake.token, 'Invalid call target')
    const mine = isOwner(args?.[0])
    const ownQueue = mine && addr === market?.queue
    const requests = ownQueue ? state?.requests : undefined
    const result = (value: unknown) => encode(addr, fn, value)
    switch (fn) {
      case 'approve': case 'deposit': case 'requestRedeem': case 'removeSharesById': case 'redeem':
        return result(action(addr, call, from).result)
      case 'balanceOf':
        if (!mine) return result(0n)
        if (addr === stake.token) return result(staking.balance)
        if (addr === stake.vault) return result(staking.shares)
        if (addr === market?.token) return result(state?.balance ?? 0n)
        return result(addr === market?.pool ? state?.shares ?? 0n : 0n)
      case 'allowance':
        return result(mine && addr === market?.token && args[1].toLowerCase() === market.router ? state?.allowance ?? 0n : 0n)
      case 'requestsByOwner': return result([[...requests?.keys() ?? []], [...requests?.values() ?? []]])
      case 'userEscrowedShares': return result([...requests?.values() ?? []].reduce((sum, shares) => sum + shares, 0n))
      case 'manualSharesAvailable': return result(ownQueue ? state?.manual ?? 0n : 0n)
      case 'isManualWithdrawal': return result(ownQueue && coin === 'USDG')
      case 'maxDeposit':
        return result(coin !== 'USDG' && addr === market?.pool && (mine || args[0].toLowerCase() === market.router) ? depositCap : 0n)
      case 'maxRedeem':
        if (mine && addr === stake.vault) return result(staking.shares)
        return result(mine && addr === market?.pool ? state?.manual ?? 0n : 0n)
      case 'hasPermission': {
        const [manager, account, permission] = args
        const key = coins.find(c => pools[c].manager === manager.toLowerCase())
        const tag = permission.toLowerCase()
        return result(addr === permissionManager && key !== undefined && isOwner(account) &&
          (tag === cancelPermission || (tag === depositPermission && key !== 'USDG')))
      }
      default: return fixtureAnswer(addr, call)
    }
  }

  function send({ from, to, data, value, chainId }: Required<Call>, revert = false): Hex {
    validate(chainId === chain && value === '0x0', 'Expected Ethereum and zero native value')
    const addr = to.toLowerCase() as Address
    const effect = action(addr, decode(data), from)
    if (!revert) effect.apply()
    const hash = hashAt('a', ++height)
    const gasUsed = '0x186a0'
    receipts.set(hash, {
      transactionHash: hash, transactionIndex: '0x0', blockHash: hashAt('b', height), blockNumber: toHex(height),
      from: owner, to: addr, status: revert ? '0x0' : '0x1', type: '0x2', contractAddress: null,
      logs: [], logsBloom: emptyBloom, gasUsed, cumulativeGasUsed: gasUsed, effectiveGasPrice: '0x3b9aca00',
    })
    return hash
  }

  function rpc({ method, params, id }: Request) {
    let result
    switch (method) {
      case 'eth_chainId': result = chain; break
      case 'eth_blockNumber': result = toHex(height); break
      case 'eth_getBlockByNumber':
        result = { number: toHex(height), timestamp: timestamp(), hash: hashAt('b', height),
          transactions: height === initialHeight ? [] : [hashAt('a', height)], uncles: [] }
        break
      case 'eth_getTransactionReceipt':
        result = typeof params[0] === 'string' ? receipts.get(params[0].toLowerCase()) ?? null : null
        break
      case 'eth_call': {
        const call = params[0] as Call | undefined
        validate(call && typeof call.to === 'string' && isHex(call.data), 'Invalid eth_call')
        validate((call.chainId === undefined || call.chainId === chain) && (call.value === undefined || call.value === '0x0'),
          'Expected Ethereum and zero native value')
        result = read(call.to, call.data, call.from)
        break
      }
      default: throw new Error('Unexpected RPC method ' + method)
    }
    return { jsonrpc: '2.0' as const, id, result }
  }

  return { send, rpc }
}
