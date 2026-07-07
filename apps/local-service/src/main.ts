import { attachApprovalUiAutoOpen } from './approval-ui';
import { envWithCliArgs, loadLocalServiceConfig, localServiceHelpText, localServicePairingUri } from './config';
import { createRoutes } from './routes';
import { startHttpServer } from './server/http';
import { createLocalWalletRuntime } from './wallet/service';

export async function main(): Promise<void> {
  const env = envWithCliArgs();
  if (env.HD_WALLET_LOCAL_HELP === '1') {
    console.log(localServiceHelpText());
    return;
  }
  const config = await loadLocalServiceConfig(env);
  const runtime = createLocalWalletRuntime(config);
  attachApprovalUiAutoOpen({ config, approval: runtime.approval });
  await startHttpServer({ config, runtime, routes: createRoutes() });

  const baseUrl = `http://${config.host}:${config.port}`;
  console.log(`HD Wallet local-service listening on ${baseUrl}`);
  console.log(`Vault dir: ${config.vaultDir}`);
  if (config.devMode) {
    console.log(`Local token (${config.tokenSource}): ${config.token}`);
    console.log(`Pairing URI: ${localServicePairingUri(config)}`);
    if (config.autoOpenApprovalUi && config.approvalUiUrl) {
      console.log(`Approval UI auto-open: ${config.approvalUiUrl}`);
    }
  } else {
    console.log(`Local token source: ${config.tokenSource}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
