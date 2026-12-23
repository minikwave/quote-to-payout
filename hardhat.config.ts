import '@fhevm/hardhat-plugin';
import '@nomicfoundation/hardhat-chai-matchers';
import '@nomicfoundation/hardhat-ethers';
import type { HardhatUserConfig } from 'hardhat/config';

const config: HardhatUserConfig = {
  solidity: {
    version: '0.8.28',
    settings: { optimizer: { enabled: true, runs: 800 }, evmVersion: 'cancun', metadata: { bytecodeHash: 'none' } },
  },
  networks: { hardhat: { chainId: 31337 }, localhost: { chainId: 31337, url: 'http://127.0.0.1:8545' } },
  mocha: { timeout: 120_000 },
};

export default config;
