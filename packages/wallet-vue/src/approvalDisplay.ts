import type {
  ApprovalRequest,
  WalletTransactionRisk,
  WalletTransactionRiskKind,
  WalletTransactionRiskLevel,
  WalletTransactionSimulationApproval,
  WalletTransactionSimulationBalanceChange
} from '@hd-wallet/shared';

export type ApprovalDisplayRow = {
  label: string;
  value: string;
  title?: string;
  mono?: boolean;
};

type RecordLike = Record<string, unknown>;

function stringField(record: RecordLike, field: string): string | undefined {
  const value = record[field];
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return value.toString();
  return undefined;
}

export function shortAddress(value?: string): string {
  if (!value) return '';
  if (!/^0x[a-fA-F0-9]{40}$/.test(value)) return value;
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

export function riskLevelLabel(level: WalletTransactionRiskLevel): string {
  if (level === 'low') return 'Low risk';
  if (level === 'medium') return 'Review carefully';
  if (level === 'high') return 'High risk';
  return 'Unknown risk';
}

export function riskKindLabel(kind: WalletTransactionRiskKind): string {
  const labels: Record<WalletTransactionRiskKind, string> = {
    nativeTransfer: 'Native transfer',
    contractCall: 'Contract call',
    erc20Transfer: 'ERC20 transfer',
    erc20Approve: 'ERC20 approval',
    erc721Approve: 'NFT approval',
    erc721SetApprovalForAll: 'NFT approval for all',
    erc721Transfer: 'NFT transfer',
    erc1155SetApprovalForAll: 'ERC1155 approval for all',
    erc1155Transfer: 'ERC1155 transfer',
    erc1155BatchTransfer: 'ERC1155 batch transfer',
    unknown: 'Unknown contract call'
  };
  return labels[kind];
}

export function formatRiskAmount(risk: WalletTransactionRisk): string {
  if (risk.unlimited) return 'Unlimited';
  if (!risk.amount) return '';
  if (risk.kind === 'nativeTransfer') return `${risk.amount} wei`;
  return `${risk.amount} raw units`;
}

export function uniqueWarnings(input: Array<string | undefined>): string[] {
  return Array.from(new Set(input.map((warning) => warning?.trim()).filter((warning): warning is string => Boolean(warning))));
}

export function buildTransactionReviewRows(request: ApprovalRequest | null): ApprovalDisplayRow[] {
  if (!request || request.kind !== 'signTransaction') return [];

  const rows: ApprovalDisplayRow[] = [];
  const risk = request.payload.risk;
  const transaction = request.payload.transaction as RecordLike;

  if (request.context?.name) rows.push({ label: 'App', value: request.context.name });
  if (request.context?.origin) rows.push({ label: 'Origin', value: request.context.origin });

  if (risk) {
    rows.push({ label: 'Action', value: riskKindLabel(risk.kind) });
    const amount = formatRiskAmount(risk);
    if (amount) rows.push({ label: risk.unlimited ? 'Permission' : 'Amount', value: amount });
    if (risk.recipient) rows.push({ label: 'Recipient', value: shortAddress(risk.recipient), title: risk.recipient, mono: true });
    if (risk.spender) rows.push({ label: 'Spender', value: shortAddress(risk.spender), title: risk.spender, mono: true });
    if (risk.operator) rows.push({ label: 'Operator', value: shortAddress(risk.operator), title: risk.operator, mono: true });
    if (risk.contract) rows.push({ label: 'Contract', value: shortAddress(risk.contract), title: risk.contract, mono: true });
    if (risk.tokenId) rows.push({ label: 'Token ID', value: risk.tokenId, mono: true });
    if (risk.selector) rows.push({ label: 'Method selector', value: risk.selector, mono: true });
  }

  const chainId = stringField(transaction, 'chainId');
  const to = stringField(transaction, 'to');
  const value = stringField(transaction, 'value');
  const gas = stringField(transaction, 'gas');
  const data = stringField(transaction, 'data');

  if (chainId) rows.push({ label: 'Chain ID', value: chainId, mono: true });
  if (!risk?.contract && to) rows.push({ label: 'To', value: shortAddress(to), title: to, mono: true });
  if (!risk?.amount && value && value !== '0') rows.push({ label: 'Value', value: `${value} wei`, mono: true });
  if (gas) rows.push({ label: 'Gas limit', value: gas, mono: true });
  if (!risk?.selector && data && data !== '0x') rows.push({ label: 'Call data', value: `${Math.max(0, data.length - 2) / 2} bytes`, mono: true });

  return rows;
}

export function formatBalanceChange(change: WalletTransactionSimulationBalanceChange): string {
  const direction = change.direction === 'out' ? '-' : change.direction === 'in' ? '+' : '';
  const amount = change.amount ?? 'unknown';
  const symbol = change.symbol ?? change.token?.symbol ?? change.asset;
  const tokenId = change.tokenId ? ` #${change.tokenId}` : '';
  return `${direction}${amount} ${symbol}${tokenId}`;
}

export function balanceChangeDirectionLabel(direction: WalletTransactionSimulationBalanceChange['direction']): string {
  if (direction === 'out') return 'Outgoing';
  if (direction === 'in') return 'Incoming';
  return 'No balance change';
}

export function formatPermissionApproval(approval: WalletTransactionSimulationApproval): string {
  const amount = approval.unlimited ? 'Unlimited' : approval.amount ?? 'Unknown amount';
  const symbol = approval.token?.symbol ?? 'token';
  const target = approval.spender ?? approval.operator;
  const tokenId = approval.tokenId ? ` #${approval.tokenId}` : '';
  return target ? `${amount} ${symbol}${tokenId} to ${shortAddress(target)}` : `${amount} ${symbol}${tokenId}`;
}

