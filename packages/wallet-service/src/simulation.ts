import type {
  WalletTransactionSimulationResult,
  WalletTransactionSimulator
} from '@hd-wallet/shared';

export type StaticSimulationInput = WalletTransactionSimulationResult | ((
  input: Parameters<WalletTransactionSimulator>[0]
) => WalletTransactionSimulationResult | Promise<WalletTransactionSimulationResult>);

export function createStaticTransactionSimulator(result: StaticSimulationInput): WalletTransactionSimulator {
  return async (input) => {
    if (typeof result === 'function') return result(input);
    return result;
  };
}

export function simulationRiskSummary(simulation: WalletTransactionSimulationResult | undefined): string | null {
  if (!simulation) return null;
  const warnings = simulation.warnings?.length ? ` ${simulation.warnings.join(' ')}` : '';
  return `${simulation.summary}${warnings}`.trim();
}
