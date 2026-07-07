import { describe, expect, it, vi } from 'vitest';
import {
  announceEip6963Provider,
  bridgeWalletConnectWalletKit,
  createWalletConnectEip155Namespaces,
  createWalletConnectWalletKitPairingController,
  createMemoryWalletConnectPairingController,
  createHdWalletProvider,
  createHdWalletViemTransport,
  handleWalletConnectSessionRequest
} from './index';
import type { WalletProviderApi } from '@hd-wallet/shared';

describe('@hd-wallet/connectors', () => {
  it('wraps wallet-service provider requests with context', async () => {
    const request = vi.fn(async (input) => input);
    const provider = createHdWalletProvider({
      provider: {
        request,
        on: vi.fn(),
        removeListener: vi.fn()
      },
      context: { origin: 'https://demo.example' }
    });

    await expect(provider.request({ method: 'eth_accounts' })).resolves.toMatchObject({
      method: 'eth_accounts',
      context: { origin: 'https://demo.example' }
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('announces EIP-6963 provider and re-announces on request event', () => {
    const listeners = new Map<string, EventListener>();
    const events: Event[] = [];
    const target = {
      addEventListener: vi.fn((event: string, listener: EventListener) => listeners.set(event, listener)),
      removeEventListener: vi.fn((event: string) => listeners.delete(event)),
      dispatchEvent: vi.fn((event: Event) => {
        events.push(event);
        return true;
      })
    };
    const provider = createHdWalletProvider({
      provider: { request: vi.fn(), on: vi.fn(), removeListener: vi.fn() }
    });

    const dispose = announceEip6963Provider({ provider, target: target as never });
    expect(target.dispatchEvent).toHaveBeenCalledTimes(1);
    listeners.get('eip6963:requestProvider')?.(new Event('eip6963:requestProvider'));
    expect(target.dispatchEvent).toHaveBeenCalledTimes(2);
    expect((events[0] as CustomEvent).detail.info.name).toBe('HD Wallet Service Kit');
    dispose();
    expect(target.removeEventListener).toHaveBeenCalledWith('eip6963:requestProvider', expect.any(Function));
  });

  it('creates a viem custom transport over the same EIP-1193 provider', async () => {
    const request = vi.fn(async () => '0x1');
    const provider = createHdWalletProvider({
      provider: {
        request: request as unknown as WalletProviderApi['request'],
        on: vi.fn(),
        removeListener: vi.fn()
      }
    });

    const transport = createHdWalletViemTransport({ provider, config: { key: 'host-hd-wallet' } });
    const instance = transport({ retryCount: 0 } as never);
    await expect(instance.request({ method: 'eth_chainId' })).resolves.toBe('0x1');
    expect(instance.config.key).toBe('host-hd-wallet');
    expect(request).toHaveBeenCalledWith({ method: 'eth_chainId', context: undefined });
  });

  it('maps WalletConnect session requests to provider responses', async () => {
    const provider = createHdWalletProvider({
      provider: {
        request: vi.fn(async () => ['0x0000000000000000000000000000000000000001']) as unknown as WalletProviderApi['request'],
        on: vi.fn(),
        removeListener: vi.fn()
      }
    });

    await expect(handleWalletConnectSessionRequest({
      id: 7,
      topic: 'topic',
      params: {
        request: { method: 'eth_accounts' }
      }
    }, provider, { origin: 'wc:demo' })).resolves.toEqual({
      id: 7,
      jsonrpc: '2.0',
      result: ['0x0000000000000000000000000000000000000001']
    });
  });

  it('bridges WalletConnect WalletKit session_request events', async () => {
    let listener: ((event: Parameters<typeof handleWalletConnectSessionRequest>[0]) => void) | null = null;
    const walletKit = {
      on: vi.fn((_event, next) => { listener = next; }),
      off: vi.fn(),
      respondSessionRequest: vi.fn(async () => undefined)
    };
    const provider = createHdWalletProvider({
      provider: {
        request: vi.fn(async () => '0x1') as unknown as WalletProviderApi['request'],
        on: vi.fn(),
        removeListener: vi.fn()
      }
    });

    const dispose = bridgeWalletConnectWalletKit({ walletKit, provider });
    const capturedListener = listener as ((event: Parameters<typeof handleWalletConnectSessionRequest>[0]) => void) | null;
    if (!capturedListener) throw new Error('WalletConnect listener was not registered.');
    capturedListener({
      id: 1,
      topic: 'topic',
      params: { request: { method: 'eth_chainId' } }
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(walletKit.respondSessionRequest).toHaveBeenCalledWith({
      topic: 'topic',
      response: { id: 1, jsonrpc: '2.0', result: '0x1' }
    });
    dispose();
    expect(walletKit.off).toHaveBeenCalledWith('session_request', expect.any(Function));
  });

  it('manages WalletConnect pairing proposals and sessions through a controller', async () => {
    let id = 0;
    const controller = createMemoryWalletConnectPairingController({
      now: () => 1_700_000_000_000,
      createId: (prefix) => `${prefix}-${++id}`,
      defaultMetadata: {
        name: 'Demo dApp',
        url: 'https://demo.example'
      }
    });
    const snapshots: string[] = [];
    const unsubscribe = controller.subscribe((state) => {
      snapshots.push(`${state.status}:${state.proposals.length}:${state.sessions.length}`);
    });

    const proposal = await controller.pair('wc:abc123@2?relay-protocol=irn&symKey=xyz');
    expect(proposal).toMatchObject({
      id: 'proposal-1',
      pairingTopic: 'abc123',
      name: 'Demo dApp',
      origin: 'https://demo.example',
      chains: ['eip155:1', 'eip155:97']
    });

    const session = await controller.approve(proposal.id);
    expect(session).toMatchObject({
      topic: 'abc123',
      proposalId: proposal.id,
      name: 'Demo dApp'
    });
    expect(controller.getState().proposals).toHaveLength(0);
    expect(controller.getState().sessions).toHaveLength(1);

    controller.recordRequest({
      id: 9,
      topic: session.topic,
      method: 'eth_chainId',
      chainId: 'eip155:1'
    });
    controller.updateRequest({
      id: 9,
      topic: session.topic,
      status: 'responded'
    });
    expect(controller.getState().requests[0]).toMatchObject({
      id: 9,
      method: 'eth_chainId',
      status: 'responded'
    });

    await controller.disconnect(session.topic);
    expect(controller.getState().sessions).toHaveLength(0);
    expect(snapshots).toContain('proposal:1:0');
    expect(snapshots).toContain('approved:0:1');
    unsubscribe();
  });

  it('rejects invalid WalletConnect pairing URIs before creating proposals', async () => {
    const controller = createMemoryWalletConnectPairingController();
    await expect(controller.pair('not-a-wc-uri')).rejects.toThrow('WalletConnect URI');
    expect(controller.getState()).toMatchObject({
      status: 'failed',
      proposals: []
    });
  });

  it('adapts real WalletKit-style pairing events into the pairing controller contract', async () => {
    const listeners = new Map<string, Function>();
    const walletKit = {
      on: vi.fn((event: string, listener: Function) => { listeners.set(event, listener); }),
      off: vi.fn(),
      pair: vi.fn(async () => {
        queueMicrotask(() => listeners.get('session_proposal')?.({
          id: 11,
          params: {
            proposer: { metadata: { name: 'Real dApp', url: 'https://dapp.example' } },
            requiredNamespaces: {
              eip155: {
                chains: ['eip155:1'],
                methods: ['personal_sign'],
                events: ['accountsChanged']
              }
            }
          }
        }));
      }),
      approveSession: vi.fn(async () => ({
        topic: 'topic-11',
        peer: { metadata: { name: 'Real dApp', url: 'https://dapp.example' } },
        namespaces: {
          eip155: {
            chains: ['eip155:1'],
            methods: ['personal_sign'],
            events: ['accountsChanged'],
            accounts: ['eip155:1:0x0000000000000000000000000000000000000001']
          }
        }
      })),
      rejectSession: vi.fn(async () => undefined),
      disconnectSession: vi.fn(async () => undefined),
      respondSessionRequest: vi.fn(async () => undefined),
      getActiveSessions: vi.fn(() => ({}))
    };

    const controller = createWalletConnectWalletKitPairingController({
      walletKit: walletKit as never,
      now: () => 123,
      pairTimeoutMs: 50,
      buildNamespaces: (proposal) => createWalletConnectEip155Namespaces({
        proposal,
        accounts: ['0x0000000000000000000000000000000000000001']
      })
    });

    const proposal = await controller.pair('wc:real-topic@2?relay-protocol=irn&symKey=abc');
    expect(proposal).toMatchObject({
      id: '11',
      name: 'Real dApp',
      origin: 'https://dapp.example',
      chains: ['eip155:1'],
      methods: ['personal_sign']
    });

    const session = await controller.approve(proposal.id);
    expect(walletKit.approveSession).toHaveBeenCalledWith({
      id: 11,
      namespaces: {
        eip155: {
          chains: ['eip155:1'],
          methods: ['personal_sign'],
          events: ['accountsChanged'],
          accounts: ['eip155:1:0x0000000000000000000000000000000000000001']
        }
      }
    });
    expect(session).toMatchObject({ topic: 'topic-11', name: 'Real dApp' });
    await controller.disconnect(session.topic);
    expect(walletKit.disconnectSession).toHaveBeenCalledWith({
      topic: 'topic-11',
      reason: { code: 6000, message: 'User disconnected session.' }
    });
    controller.dispose();
    expect(walletKit.off).toHaveBeenCalledWith('session_proposal', expect.any(Function));
  });

  it('records WalletKit session_request status when a provider is attached', async () => {
    const listeners = new Map<string, Function>();
    const walletKit = {
      on: vi.fn((event: string, listener: Function) => { listeners.set(event, listener); }),
      off: vi.fn(),
      pair: vi.fn(),
      approveSession: vi.fn(),
      rejectSession: vi.fn(),
      disconnectSession: vi.fn(),
      respondSessionRequest: vi.fn(async () => undefined),
      getActiveSessions: vi.fn(() => ({}))
    };
    const provider = createHdWalletProvider({
      provider: {
        request: vi.fn(async () => '0x1') as unknown as WalletProviderApi['request'],
        on: vi.fn(),
        removeListener: vi.fn()
      }
    });

    const controller = createWalletConnectWalletKitPairingController({
      walletKit: walletKit as never,
      provider,
      buildNamespaces: () => ({})
    });
    listeners.get('session_request')?.({
      id: 22,
      topic: 'topic',
      params: { chainId: 'eip155:1', request: { method: 'eth_chainId' } }
    });
    await vi.waitFor(() => {
      expect(walletKit.respondSessionRequest).toHaveBeenCalledWith({
        topic: 'topic',
        response: { id: 22, jsonrpc: '2.0', result: '0x1' }
      });
      expect(controller.getState().requests[0]).toMatchObject({
        id: 22,
        method: 'eth_chainId',
        status: 'responded'
      });
    });
  });
});
