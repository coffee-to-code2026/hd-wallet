import './style.css';

type DocCard = {
  title: string;
  tag: string;
  summary: string;
  bullets: string[];
  path: string;
};

const cards: DocCard[] = [
  {
    title: 'Quickstart',
    tag: 'Start here',
    summary: 'Create a wallet service, mount Vue UI, expose EIP-1193/EIP-6963, and keep chain/token metadata host-owned.',
    bullets: ['wallet-service singleton', 'Vue panel + approval modal', 'provider + registry setup'],
    path: 'docs/10-quickstart.md'
  },
  {
    title: 'Ecosystem connectors',
    tag: 'Integration',
    summary: 'Use the same wallet-service provider through EIP-1193, EIP-6963, wagmi, RainbowKit, and WalletConnect WalletKit.',
    bullets: ['EIP-6963 announce', 'wagmi connector helper', 'WalletConnect session_request bridge'],
    path: 'docs/21-ecosystem-connectors.md'
  },
  {
    title: 'Risk, simulation, policy',
    tag: 'Security',
    summary: 'Add optional transaction simulation, risk enrichment, and policy rules without changing default signing behavior.',
    bullets: ['transactionSimulator', 'transactionRiskAnalyzer', 'policyEngine v1'],
    path: 'docs/22-risk-simulation-policy.md'
  },
  {
    title: 'Chain/token registry',
    tag: 'Assets',
    summary: 'Use productized Ethereum/BSC Testnet metadata and merge host custom chains/tokens outside the encrypted vault.',
    bullets: ['built-in chains', 'custom CRUD stays host-owned', 'logo/price adapter hooks'],
    path: 'docs/23-chain-token-registry.md'
  },
  {
    title: 'Examples',
    tag: 'Copy-paste',
    summary: 'Small example snippets for Vue embedded mode, headless service mode, connectors, and registry usage.',
    bullets: ['examples/vue-embedded', 'examples/headless-service', 'examples/connectors', 'examples/registry'],
    path: 'examples/README.md'
  }
];

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <section class="hero">
    <p class="kicker">Embeddable EVM wallet infrastructure</p>
    <h1>HD Wallet Service Kit Docs</h1>
    <p>
      A local-first, self-hostable wallet service with optional Vue UI, ecosystem connectors,
      host-owned chain/token registry, transaction risk adapters, and policy hooks.
    </p>
    <div class="hero-actions">
      <a href="../../docs/10-quickstart.md">Read quickstart</a>
      <a href="../../examples/README.md" class="secondary">View examples</a>
    </div>
  </section>

  <section class="grid" aria-label="Documentation sections">
    ${cards.map((card) => `
      <article class="card">
        <span>${card.tag}</span>
        <h2>${card.title}</h2>
        <p>${card.summary}</p>
        <ul>
          ${card.bullets.map((bullet) => `<li>${bullet}</li>`).join('')}
        </ul>
        <a href="../../${card.path}">Open ${card.title}</a>
      </article>
    `).join('')}
  </section>

  <section class="boundary">
    <h2>Boundary first</h2>
    <p>
      The docs reinforce the core product rule: wallet secrets stay inside wallet-core/service;
      host apps receive public account state, adapters, and approval surfaces.
    </p>
  </section>
`;
