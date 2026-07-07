import type { Hex, SignableMessage, TransactionSerializable, TypedData, TypedDataDefinition } from 'viem';
import type { WalletErrorCode } from './errors';

export type WordCount = 12 | 15 | 18 | 21 | 24;

export type KdfParams = {
  name: 'scrypt';
  N: number;
  r: number;
  p: number;
  dkLen: 32;
};

export type EncBlob = {
  alg: 'aes-256-gcm';
  iv: string;
  ct: string;
  tag: string;
};

export type AccountType = 'hd' | 'imported' | 'watch' | 'hardware' | 'agent';

export type PublicAccount = {
  id: string;
  name: string;
  address: `0x${string}`;
  type: AccountType;
  hidden?: boolean;
};

export type HdAccount = {
  id: string;
  name: string;
  address: `0x${string}`;
  type: 'hd';
  hdIndex: number;
  path: string;
  hidden?: boolean;
  createdAt: number;
};

export type ImportedAccount = {
  id: string;
  name: string;
  address: `0x${string}`;
  type: 'imported';
  key: EncBlob;
  hidden?: boolean;
  createdAt: number;
};

export type WatchAccount = {
  id: string;
  name: string;
  address: `0x${string}`;
  type: 'watch';
  hidden?: boolean;
  createdAt: number;
};

export type HardwareAccount = {
  id: string;
  name: string;
  address: `0x${string}`;
  type: 'hardware';
  device: string;
  path?: string;
  xpub?: string;
  hidden?: boolean;
  createdAt: number;
};

export type AgentAccount = {
  id: string;
  name: string;
  address: `0x${string}`;
  type: 'agent';
  agentId: string;
  policyId?: string;
  hidden?: boolean;
  createdAt: number;
};

export type StoredAccount = HdAccount | ImportedAccount | WatchAccount | HardwareAccount | AgentAccount;

export type VaultFileV2 = {
  version: 2;
  kdf: KdfParams;
  salt: string;
  profileSalt: string;
  verifier: EncBlob;
  mnemonic: EncBlob;
  mnemonicPassphrase?: EncBlob;
  activity?: EncBlob;
  mnemonicMeta: {
    wordCount: WordCount;
    hasPassphrase?: boolean;
    backedUp: boolean;
    createdAt: number;
  };
  derivation: {
    standard: 'bip44';
    coinType: 60;
    accountIndex: 0;
    changeIndex: 0;
    nextAddressIndex: number;
  };
  accounts: StoredAccount[];
  selectedAccountId: string | null;
};

export type SetupResult = {
  mnemonic: string;
  account: PublicAccount;
};

export type SetupFromMnemonicResult = {
  account: PublicAccount;
};

export const RESET_DEVICE_CONFIRMATION = 'ERASE LOCAL VAULT' as const;

export type ResetDeviceInput = {
  password: string;
  confirmation: string;
};

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
};

export type PeekMnemonicForBackupInput = {
  password: string;
};

export type WalletSignMessageInput = {
  accountId?: string;
  message: SignableMessage;
  context?: WalletRequestContext;
};

export type WalletSignTypedDataInput<
  typedData extends TypedData | Record<string, unknown> = TypedData,
  primaryType extends keyof typedData | 'EIP712Domain' = keyof typedData,
> = {
  accountId?: string;
  context?: WalletRequestContext;
} & TypedDataDefinition<typedData, primaryType>;

export type WalletSignTransactionInput<transaction extends TransactionSerializable = TransactionSerializable> = {
  accountId?: string;
  transaction: transaction;
  context?: WalletRequestContext;
};

export type WalletHardwareSigner = {
  signMessage(input: { account: PublicAccount; message: SignableMessage }): Promise<Hex>;
  signTypedData<
    typedData extends TypedData | Record<string, unknown>,
    primaryType extends keyof typedData | 'EIP712Domain',
  >(input: { account: PublicAccount } & TypedDataDefinition<typedData, primaryType>): Promise<Hex>;
  signTransaction<transaction extends TransactionSerializable = TransactionSerializable>(
    input: { account: PublicAccount; transaction: transaction }
  ): Promise<Hex>;
};

export type WalletAgentSigner = {
  signMessage(input: { account: PublicAccount; message: SignableMessage }): Promise<Hex>;
  signTypedData<
    typedData extends TypedData | Record<string, unknown>,
    primaryType extends keyof typedData | 'EIP712Domain',
  >(input: { account: PublicAccount } & TypedDataDefinition<typedData, primaryType>): Promise<Hex>;
  signTransaction<transaction extends TransactionSerializable = TransactionSerializable>(
    input: { account: PublicAccount; transaction: transaction }
  ): Promise<Hex>;
};

export type WalletSecureUnlockAdapter = {
  isAvailable?(): Promise<boolean>;
  isEnabled?(): Promise<boolean>;
  storeSecret(input: { password: string }): Promise<void>;
  loadSecret(): Promise<string>;
  removeSecret(): Promise<void>;
};

export type WalletApprovalKind = 'signMessage' | 'signTypedData' | 'signTransaction';

export type WalletTransactionRiskLevel = 'low' | 'medium' | 'high' | 'unknown';

export type WalletTransactionRiskKind =
  | 'nativeTransfer'
  | 'contractCall'
  | 'erc20Transfer'
  | 'erc20Approve'
  | 'erc721Approve'
  | 'erc721SetApprovalForAll'
  | 'erc721Transfer'
  | 'erc1155SetApprovalForAll'
  | 'erc1155Transfer'
  | 'erc1155BatchTransfer'
  | 'unknown';

export type WalletTransactionRisk = {
  level: WalletTransactionRiskLevel;
  kind: WalletTransactionRiskKind;
  summary: string;
  contract?: `0x${string}`;
  spender?: `0x${string}`;
  operator?: `0x${string}`;
  recipient?: `0x${string}`;
  tokenId?: string;
  amount?: string;
  unlimited?: boolean;
  selector?: `0x${string}`;
  warnings: string[];
  simulation?: WalletTransactionSimulationResult;
  policy?: WalletPolicyDecision;
};

export type WalletRequestContext = {
  origin?: string;
  name?: string;
  icon?: string;
};

export type WalletTransactionSimulationBalanceChange = {
  address: `0x${string}`;
  asset: 'native' | 'erc20' | 'erc721' | 'erc1155' | 'unknown';
  direction: 'in' | 'out' | 'neutral';
  amount?: string;
  symbol?: string;
  token?: Erc20Token;
  tokenId?: string;
};

export type WalletTransactionSimulationApproval = {
  owner?: `0x${string}`;
  spender?: `0x${string}`;
  operator?: `0x${string}`;
  token?: Erc20Token;
  tokenId?: string;
  amount?: string;
  unlimited?: boolean;
};

export type WalletTransactionSimulationResult = {
  status: 'ok' | 'failed' | 'unknown';
  summary: string;
  balanceChanges?: WalletTransactionSimulationBalanceChange[];
  approvals?: WalletTransactionSimulationApproval[];
  warnings?: string[];
  raw?: unknown;
};

export type WalletTransactionSimulator = <transaction extends TransactionSerializable = TransactionSerializable>(
  input: {
    account: PublicAccount;
    transaction: transaction;
    chainId?: number;
    localRisk: WalletTransactionRisk;
    context?: WalletRequestContext;
  }
) => Promise<WalletTransactionSimulationResult>;

export type WalletTransactionRiskAnalyzer = <transaction extends TransactionSerializable = TransactionSerializable>(
  input: {
    account: PublicAccount;
    transaction: transaction;
    chainId?: number;
    localRisk: WalletTransactionRisk;
    simulation?: WalletTransactionSimulationResult;
    context?: WalletRequestContext;
  }
) => Promise<WalletTransactionRisk>;

export type WalletPolicyAction =
  | 'signMessage'
  | 'signTypedData'
  | 'signTransaction'
  | 'transferNative'
  | 'transferToken'
  | 'sendTransaction';

export type WalletPolicyDecision = {
  allowed: boolean;
  level: 'allow' | 'warn' | 'deny';
  reason?: string;
  warnings: string[];
  matchedRuleIds: string[];
};

export type WalletPolicyEngineInput<transaction extends TransactionSerializable = TransactionSerializable> = {
  action: WalletPolicyAction;
  account: PublicAccount;
  chainId?: number;
  context?: WalletRequestContext;
  transaction?: transaction;
  token?: Erc20Token;
  amount?: bigint;
  risk?: WalletTransactionRisk;
};

export type WalletPolicyEngine = <transaction extends TransactionSerializable = TransactionSerializable>(
  input: WalletPolicyEngineInput<transaction>
) => Promise<WalletPolicyDecision | undefined>;

export type WalletApprovalRequestBase = {
  id: string;
  kind: WalletApprovalKind;
  account: PublicAccount;
  createdAt: number;
  expiresAt: number;
  context?: WalletRequestContext;
  policy?: WalletPolicyDecision;
};

export type SignMessageApprovalRequest = WalletApprovalRequestBase & {
  kind: 'signMessage';
  payload: {
    message: SignableMessage;
  };
};

export type SignTypedDataApprovalRequest = WalletApprovalRequestBase & {
  kind: 'signTypedData';
  payload: {
    domain?: Record<string, unknown>;
    primaryType: string;
    types: TypedData | Record<string, unknown>;
    message?: Record<string, unknown>;
  };
};

export type SignTransactionApprovalRequest = WalletApprovalRequestBase & {
  kind: 'signTransaction';
  payload: {
    transaction: TransactionSerializable;
    risk?: WalletTransactionRisk;
  };
};

export type ApprovalRequest =
  | SignMessageApprovalRequest
  | SignTypedDataApprovalRequest
  | SignTransactionApprovalRequest;

export type ApprovalResult =
  | { approved: true }
  | { approved: false; reason: 'rejected' | 'timeout' };

export type WalletApprovalListener = (request: ApprovalRequest | null) => void;

export type WalletApprovalRequester = {
  request(request: ApprovalRequest): Promise<ApprovalResult>;
};

export type WalletApprovalController = WalletApprovalRequester & {
  getCurrentRequest(): ApprovalRequest | null;
  subscribe(listener: WalletApprovalListener): () => void;
  approve(requestId: string): boolean;
  reject(requestId: string): boolean;
};

export type WalletChainClient = {
  chainId?: number;
  getBalance(input: { address: `0x${string}` }): Promise<bigint>;
  getTransactionCount(input: { address: `0x${string}` }): Promise<number>;
  estimateGas(input: { account: `0x${string}`; to: `0x${string}`; value: bigint; data?: Hex }): Promise<bigint>;
  estimateFees(): Promise<{
    gasPrice?: bigint;
    maxFeePerGas?: bigint;
    maxPriorityFeePerGas?: bigint;
  }>;
  sendRawTransaction(input: { serializedTransaction: Hex }): Promise<Hex>;
  request?(input: WalletProviderRequest): Promise<unknown>;
};

export type WalletChainInfo = {
  chainId: number;
  name?: string;
  nativeCurrency?: {
    name: string;
    symbol: string;
    decimals: number;
  };
  rpcUrl?: string;
};

export type WalletChainConfig = WalletChainInfo & {
  client: WalletChainClient;
};

export type WalletChainClientFactory = (chain: WalletChainInfo) => WalletChainClient | Promise<WalletChainClient>;

export type WalletBalanceResult = {
  account: PublicAccount;
  balance: bigint;
  chainId?: number;
};

export type WalletNativeTransferInput = {
  accountId?: string;
  to: `0x${string}`;
  value: bigint;
  data?: Hex;
  chainId?: number;
  context?: WalletRequestContext;
  nonce?: number;
  gas?: bigint;
  gasPrice?: bigint;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
};

export type WalletTransferResult = {
  hash: Hex;
  serializedTransaction: Hex;
};

export type Erc20Token = {
  chainId?: number;
  address: `0x${string}`;
  symbol: string;
  decimals: number;
  name?: string;
};

export type WalletTokenClient = {
  getBalance(input: { token: Erc20Token; owner: `0x${string}` }): Promise<bigint>;
};

export type WalletTokenBalanceInput = {
  accountId?: string;
  token: Erc20Token;
};

export type WalletTokenBalanceResult = {
  account: PublicAccount;
  token: Erc20Token;
  balance: bigint;
};

export type WalletTokenTransferInput = {
  accountId?: string;
  token: Erc20Token;
  to: `0x${string}`;
  amount: bigint;
  chainId?: number;
  context?: WalletRequestContext;
  nonce?: number;
  gas?: bigint;
  gasPrice?: bigint;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
};

export type WalletTokenTransferResult = WalletTransferResult & {
  token: Erc20Token;
  amount: bigint;
};

export type WalletActivityKind =
  | 'signMessage'
  | 'signTypedData'
  | 'signTransaction'
  | 'transferNative'
  | 'transferToken'
  | 'sendTransaction';

export type WalletActivityStatus = 'signed' | 'submitted' | 'failed';

export type WalletActivityRecord = {
  id: string;
  kind: WalletActivityKind;
  status: WalletActivityStatus;
  account: PublicAccount;
  createdAt: number;
  updatedAt?: number;
  chainId?: number;
  hash?: Hex;
  summary: string;
  error?: {
    code?: WalletErrorCode;
    message: string;
  };
  risk?: WalletTransactionRisk;
  transaction?: {
    to?: `0x${string}`;
    value?: string;
    dataSelector?: `0x${string}`;
    nonce?: number;
  };
  token?: Erc20Token;
  amount?: string;
};

export type WalletActivityListInput = {
  accountId?: string;
  chainId?: number;
  kind?: WalletActivityKind;
  status?: WalletActivityStatus;
  limit?: number;
};

export type WalletActivityApi = {
  list(input?: WalletActivityListInput): Promise<WalletActivityRecord[]>;
  clear(input?: { accountId?: string; chainId?: number }): Promise<{ ok: true }>;
};

export type HdDiscoveryCandidate = {
  hdIndex: number;
  path: string;
  address: `0x${string}`;
  alreadyAdded: boolean;
  balance: bigint;
  transactionCount: number;
  used: boolean;
};

export type HdDiscoveryResult = {
  chainId?: number;
  startIndex: number;
  scannedCount: number;
  gapLimit: number;
  maxScan: number;
  stoppedBy: 'gapLimit' | 'maxScan';
  candidates: HdDiscoveryCandidate[];
};

export type WalletAuthApi = {
  isInitialized(): Promise<boolean>;
  isUnlocked(): Promise<boolean>;
  setup(input: { password: string; wordCount?: WordCount; passphrase?: string }): Promise<SetupResult>;
  setupFromMnemonic(input: { password: string; mnemonic: string; passphrase?: string }): Promise<SetupFromMnemonicResult>;
  unlock(input: { password: string }): Promise<{ ok: true }>;
  unlockWithSecureUnlock(): Promise<{ ok: true }>;
  lock(): Promise<{ ok: true }>;
  changePassword(input: ChangePasswordInput): Promise<{ ok: true }>;
  resetDevice(input: ResetDeviceInput): Promise<{ ok: true }>;
  isSecureUnlockEnabled(): Promise<boolean>;
  enableSecureUnlock(input: { password: string }): Promise<{ ok: true }>;
  disableSecureUnlock(): Promise<{ ok: true }>;
  isBackedUp(): Promise<boolean>;
  peekMnemonicForBackup(input: PeekMnemonicForBackupInput): Promise<string>;
  confirmBackup(input?: { checkedAt: number }): Promise<{ ok: true }>;
};

export type WalletAccountApi = {
  listAccounts(input?: { includeHidden?: boolean }): Promise<PublicAccount[]>;
  selectedAccount(): Promise<PublicAccount | null>;
  selectAccount(input: { accountId: string }): Promise<PublicAccount>;
  createHdAccount(input?: { name?: string }): Promise<PublicAccount>;
  discoverHdAccounts(input?: { startIndex?: number; gapLimit?: number; maxScan?: number; chainId?: number }): Promise<HdDiscoveryResult>;
  recoverHdAccounts(input: { hdIndexes: number[] }): Promise<PublicAccount[]>;
  importPrivateKey(input: { privateKey: string; name?: string }): Promise<PublicAccount>;
  addWatchAccount(input: { address: `0x${string}`; name?: string }): Promise<PublicAccount>;
  addHardwareAccount(input: { address: `0x${string}`; name?: string; device: string; path?: string; xpub?: string }): Promise<PublicAccount>;
  addAgentAccount(input: { address: `0x${string}`; name?: string; agentId: string; policyId?: string }): Promise<PublicAccount>;
  renameAccount(input: { accountId: string; name: string }): Promise<PublicAccount>;
  hideAccount(input: { accountId: string; hidden: boolean }): Promise<PublicAccount>;
  removeImportedAccount(input: { accountId: string; password: string }): Promise<{ ok: true }>;
  removeWatchAccount(input: { accountId: string }): Promise<{ ok: true }>;
  removeHardwareAccount(input: { accountId: string }): Promise<{ ok: true }>;
  removeAgentAccount(input: { accountId: string }): Promise<{ ok: true }>;
  exportPrivateKey(input: { accountId: string; password: string }): Promise<{ privateKey: `0x${string}` }>;
};

export type WalletSignApi = {
  signMessage(input: WalletSignMessageInput): Promise<Hex>;
  signTypedData<
    typedData extends TypedData | Record<string, unknown>,
    primaryType extends keyof typedData | 'EIP712Domain',
  >(input: WalletSignTypedDataInput<typedData, primaryType>): Promise<Hex>;
  signTransaction<transaction extends TransactionSerializable = TransactionSerializable>(
    input: WalletSignTransactionInput<transaction>
  ): Promise<Hex>;
};

export type WalletChainApi = {
  listChains(): Promise<WalletChainInfo[]>;
  selectedChain(): Promise<WalletChainInfo | null>;
  addChain(input: WalletChainConfig): Promise<WalletChainInfo>;
  removeChain(input: { chainId: number }): Promise<{ ok: true; selected: WalletChainInfo | null }>;
  selectChain(input: { chainId: number }): Promise<WalletChainInfo>;
  getBalance(input?: { accountId?: string; chainId?: number }): Promise<WalletBalanceResult>;
  transferNative(input: WalletNativeTransferInput): Promise<WalletTransferResult>;
};

export type WalletTokenApi = {
  getBalance(input: WalletTokenBalanceInput): Promise<WalletTokenBalanceResult>;
  transfer(input: WalletTokenTransferInput): Promise<WalletTokenTransferResult>;
};

export type WalletProviderRequest = {
  method: string;
  params?: unknown[] | Record<string, unknown>;
  context?: WalletRequestContext;
};

export type WalletProviderEventName = 'accountsChanged' | 'chainChanged' | 'connect' | 'disconnect';

export type WalletProviderEventListener = (payload: unknown) => void;

export type WalletProviderApi = {
  request<Result = unknown>(request: WalletProviderRequest): Promise<Result>;
  on(event: WalletProviderEventName, listener: WalletProviderEventListener): void;
  removeListener(event: WalletProviderEventName, listener: WalletProviderEventListener): void;
};

export type WalletServiceEventMap = {
  unlocked: {
    accounts: PublicAccount[];
    selected: PublicAccount | null;
    backedUp: boolean;
  };
  locked: {};
  reset: {};
  accountsChanged: {
    accounts: PublicAccount[];
    selected: PublicAccount | null;
  };
  selectedAccountChanged: {
    account: PublicAccount | null;
  };
  backupChanged: {
    backedUp: boolean;
  };
  chainChanged: {
    chain: WalletChainInfo | null;
  };
  activityChanged: {
    records: WalletActivityRecord[];
    latest?: WalletActivityRecord;
  };
};

export type WalletServiceEventName = keyof WalletServiceEventMap;

export type WalletServiceEvent<Name extends WalletServiceEventName = WalletServiceEventName> = {
  [EventName in Name]: {
    type: EventName;
    at: number;
  } & WalletServiceEventMap[EventName];
}[Name];

export type WalletServiceEventListener<Name extends WalletServiceEventName = WalletServiceEventName> = (
  event: WalletServiceEvent<Name>
) => void;

export type WalletServiceEventsApi = {
  on<Name extends WalletServiceEventName>(type: Name, listener: WalletServiceEventListener<Name>): () => void;
  subscribe(listener: WalletServiceEventListener): () => void;
};

export type WalletService = {
  auth: WalletAuthApi;
  accounts: WalletAccountApi;
  sign: WalletSignApi;
  chain: WalletChainApi;
  tokens: WalletTokenApi;
  activity: WalletActivityApi;
  provider: WalletProviderApi;
  events: WalletServiceEventsApi;
  touch(): void;
  setAutoLockMinutes(minutes: number): void;
};
