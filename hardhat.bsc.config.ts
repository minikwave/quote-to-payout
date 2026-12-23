import '@nomicfoundation/hardhat-ethers';
import type { HardhatUserConfig } from 'hardhat/config';

const url = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';

/**
 * BNB Smart Chain testnet. By default a local copy of it, where nothing leaves this computer. `--network bscTestnet`
 * is the real one and needs DEPLOYER_KEY in the environment: a test account, never one that holds anything.
 */
const config: HardhatUserConfig = {
  solidity: {
    version: '0.8.28',
    // The hash of the sources stays in the code, so a source registry can tell an exact match from a similar one.
    settings: { optimizer: { enabled: true, runs: 800 }, evmVersion: 'cancun' },
  },
  networks: {
    hardhat: { chainId: 97, forking: { url }, chains: { 97: { hardforkHistory: { cancun: 0 } } } },
    bscTestnet: { chainId: 97, url, accounts: process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : [] },
  },
  // Its own output: the test plugin compiles the same contracts with the addresses of its mock network.
  paths: { cache: './cache-bsc', artifacts: './artifacts-bsc' },
};

export default config;
