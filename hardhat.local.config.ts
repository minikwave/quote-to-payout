import type { HardhatUserConfig } from 'hardhat/config';
import bsc from './hardhat.bsc.config';

/** An empty chain on this computer with the id of BNB Smart Chain testnet. scripts/local-chain.mjs fills it. */
const config: HardhatUserConfig = { ...bsc, networks: { hardhat: { chainId: 97 } } };

export default config;
