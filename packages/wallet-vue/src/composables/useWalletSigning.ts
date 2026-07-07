import type { TransactionSerializable, TypedData } from 'viem';
import type { WalletSignMessageInput, WalletSignTransactionInput, WalletSignTypedDataInput } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';

export function useWalletSigning() {
  const service = useWalletService();

  function signMessage(input: WalletSignMessageInput) {
    return service.sign.signMessage(input);
  }

  function signTypedData<
    typedData extends TypedData | Record<string, unknown>,
    primaryType extends keyof typedData | 'EIP712Domain',
  >(input: WalletSignTypedDataInput<typedData, primaryType>) {
    return service.sign.signTypedData(input);
  }

  function signTransaction<transaction extends TransactionSerializable = TransactionSerializable>(
    input: WalletSignTransactionInput<transaction>
  ) {
    return service.sign.signTransaction(input);
  }

  return {
    service,
    signMessage,
    signTypedData,
    signTransaction
  };
}
