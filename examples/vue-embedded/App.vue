<script setup lang="ts">
import { HdWalletPanel, WalletApprovalModal } from '@hd-wallet/wallet-vue';
import { approval } from './wallet';
</script>

<template>
  <HdWalletPanel />
  <WalletApprovalModal :controller="approval" />
</template>
