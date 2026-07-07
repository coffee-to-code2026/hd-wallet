import { createApp } from 'vue';
import { createHdWalletPlugin } from '@hd-wallet/wallet-vue';
import '@hd-wallet/wallet-vue/style.css';
import './style.css';
import App from './App.vue';
import { service } from './wallet';

createApp(App)
  .use(createHdWalletPlugin({ service }))
  .mount('#app');
