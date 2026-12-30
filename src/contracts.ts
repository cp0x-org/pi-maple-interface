import { parseAbi, stringToHex, type Address } from 'viem'
import type { Coin } from './view'

// https://github.com/maple-labs/address-registry/blob/main/MapleAddressRegistryETH.md
export const permissionManager='0xbe10adce8b6e3e02db384e7fada5395dd113d8b3'
export const pools = {
  USDC: {
    token:'0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', pool:'0x80ac24aa929eaf5013f6436cda2a7ba190f5cc0b',
    router:'0x134ccaaa4f1e4552ec8aecb9e4a2360ddcf8df76', manager:'0x7ad5ffa5fdf509e30186f4609c2f6269f4b6158f',
    queue:'0x1bc47a0dd0fdab96e9ef982fdf1f34dc6207cfe3'
  },
  USDT: {
    token:'0xdac17f958d2ee523a2206206994597c13d831ec7', pool:'0x356b8d89c1e1239cbbb9de4815c39a1474d5ba7d',
    router:'0xf007476bb27430795138c511f18f821e8d1e5ee2', manager:'0x0cda32e08b48bfddbc7ee96b44b09cf286f9e21a',
    queue:'0x86ebdf902d800f2a82038290b6dbb2a5ee29eb8c'
  },
  USDG: {
    token:'0xe343167631d89b6ffc58b88d6b7fb0228795491d', pool:'0x87b65c4aaffa76881f9e96f3e7ed945ddfc3cd7a',
    router:'0x191ac16255f49f7c6cb2e3b2502064a805943849', manager:'0x6c48cd22086f3db3f23e7ceedd5c429d93ff3327',
    queue:'0xaf63c06970086d535f338565d77c5fa3bdc5fd79'
  }
} as const satisfies Record<Coin,Record<'token'|'pool'|'router'|'manager'|'queue',Address>>
export const stake = {
  token:'0x643c4e15d7d62ad0abec4a9bd4b001aa3ef52d66',
  vault:'0xc7e8b36e0766d9b04c93de68a9d47dd11f260b45'
} as const

// Allocation tag only. Access is granted independently by Maple.
export const attribution=stringToHex('0:cp0x',{size:32})
export const abi=parseAbi([
  'function asset() view returns (address)',
  'function manager() view returns (address)',
  'function poolManager() view returns (address)',
  'function pool() view returns (address)',
  'function poolPermissionManager() view returns (address)',
  'function withdrawalManager() view returns (address)',
  'function hasPermission(address,address,bytes32) view returns (bool)',
  'function decimals() view returns (uint8)',
  'function totalAssets() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function maxDeposit(address) view returns (uint256)',
  'function previewDeposit(uint256) view returns (uint256)',
  'function convertToExitAssets(uint256) view returns (uint256)',
  'function convertToExitShares(uint256) view returns (uint256)',
  'function requestsByOwner(address) view returns (uint256[],uint256[])',
  'function userEscrowedShares(address) view returns (uint256)',
  'function manualSharesAvailable(address) view returns (uint256)',
  'function isManualWithdrawal(address) view returns (bool)',
  'function maxRedeem(address) view returns (uint256)',
  'function previewRedeem(uint256) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
  'function deposit(uint256,bytes32) returns (uint256)',
  'function requestRedeem(uint256,address) returns (uint256)',
  'function removeSharesById(uint256,uint256) returns (uint256,uint256)',
  'function redeem(uint256,address,address) returns (uint256)'
])
