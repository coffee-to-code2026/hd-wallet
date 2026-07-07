# BarkX Assistant Preview V1.8 — HD 钱包模块逆向资料

> 逆向来源：`BarkX Assistant Preview.app/Contents/Resources/app.asar`，已解包到 `/tmp/barkx_source/out/`。
> 重点源文件：`/tmp/barkx_source/out/main/index.js`、`/tmp/barkx_source/out/preload/index.js`、`/tmp/barkx_source/out/renderer/assets/index-CPvAfq2_.js`。

下面是按源码逻辑重构的伪代码，变量名尽量保留原项目语义，但去掉了 bundle 噪音。

## 1. KDF 与加密

```ts
const VERIFIER_PLAINTEXT = "barkx-wallet-ok";
const SCRYPT_N = 131072;

function deriveKey(password: string, salt: Buffer, N = SCRYPT_N): Buffer {
  return crypto.scryptSync(password, salt, 32, {
    N,
    r: 8,
    p: 1,
    maxmem: 256 * 1024 * 1024,
  });
}

function enc(key: Buffer, plaintext: string): EncBlob {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return {
    iv: iv.toString("hex"),
    ct: ct.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
  };
}

function dec(key: Buffer, blob: EncBlob): string {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(blob.iv, "hex"),
  );
  decipher.setAuthTag(Buffer.from(blob.tag, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(blob.ct, "hex")),
    decipher.final(),
  ]).toString("utf8");
}
```

## 2. HD 派生

```ts
function hdKeyToAccount(
  hdKey: HDKey,
  opts: {
    accountIndex?: number;
    addressIndex?: number;
    changeIndex?: number;
    path?: string;
  } = {},
) {
  const accountIndex = opts.accountIndex ?? 0;
  const addressIndex = opts.addressIndex ?? 0;
  const changeIndex = opts.changeIndex ?? 0;
  const path = opts.path ?? `m/44'/60'/${accountIndex}'/${changeIndex}/${addressIndex}`;

  const child = hdKey.derive(path);
  const account = privateKeyToAccount(toHex(child.privateKey));

  return {
    ...account,
    getHdKey: () => child,
    source: "hd",
  };
}

function mnemonicToAccount(mnemonic: string, opts = {}) {
  const seed = mnemonicToSeedSync(mnemonic, opts.passphrase);
  return hdKeyToAccount(HDKey.fromMasterSeed(seed), opts);
}
```

## 3. `WalletVault` 重构

```ts
class WalletVault {
  storagePath: string;
  file: VaultFileV2 | null = null;
  dkey: Buffer | null = null;
  pkey: Buffer | null = null;
  mnemonic: string | null = null;
  signers = new Map<string, LocalAccount>();
  _setupInProgress = false;

  constructor(storagePath: string) {
    this.storagePath = storagePath;
    this._public = createPublicClient({ chain: AGENT_CHAIN, transport: http(getRpc()) });
    this._humanChain = AGENT_CHAIN;
    this._humanRpc = getRpc();
    this._humanPublic = createPublicClient({ chain: AGENT_CHAIN, transport: http(getRpc()) });
  }

  isInitialized() {
    return fs.existsSync(this.storagePath);
  }

  get isUnlocked() {
    return this.dkey !== null && this.file !== null;
  }

  get isBackedUp() {
    return this.file?.hdBackedUp ?? false;
  }

  setup(password: string) {
    if (this.isInitialized() || this._setupInProgress) {
      throw new Error("vault already initialized");
    }
    this._setupInProgress = true;
    try {
      const salt = crypto.randomBytes(16);
      const profileSalt = crypto.randomBytes(16);
      const dkey = deriveKey(password, salt);
      const pkey = deriveKey(password, profileSalt);
      const mnemonic = generateMnemonic(wordlist); // default 128-bit, 12 words

      this.file = {
        version: 2,
        salt: salt.toString("hex"),
        verifier: enc(dkey, VERIFIER_PLAINTEXT),
        mnemonic: enc(dkey, mnemonic),
        nextHdIndex: 0,
        hdBackedUp: false,
        accounts: [],
        selected: null,
        scryptN: SCRYPT_N,
        profileSalt: profileSalt.toString("hex"),
      };
      this.dkey = dkey;
      this.pkey = pkey;
      this.mnemonic = mnemonic;

      const account = this.createAccount();
      return { mnemonic, account };
    } finally {
      this._setupInProgress = false;
    }
  }

  setupFromMnemonic(password: string, mnemonicInput: string) {
    if (this.isInitialized() || this._setupInProgress) {
      throw new Error("vault already initialized");
    }
    this._setupInProgress = true;
    try {
      const phrase = mnemonicInput.trim().toLowerCase().replace(/\s+/g, " ");
      try {
        mnemonicToAccount(phrase, { addressIndex: 0 });
      } catch {
        throw new Error("INVALID_MNEMONIC");
      }

      const salt = crypto.randomBytes(16);
      const profileSalt = crypto.randomBytes(16);
      const dkey = deriveKey(password, salt);

      this.file = {
        version: 2,
        salt: salt.toString("hex"),
        verifier: enc(dkey, VERIFIER_PLAINTEXT),
        mnemonic: enc(dkey, phrase),
        nextHdIndex: 0,
        hdBackedUp: true,
        accounts: [],
        selected: null,
        scryptN: SCRYPT_N,
        profileSalt: profileSalt.toString("hex"),
      };
      this.dkey = dkey;
      this.pkey = deriveKey(password, profileSalt);
      this.mnemonic = phrase;

      const account = this.createAccount();
      return { account };
    } finally {
      this._setupInProgress = false;
    }
  }

  unlock(password: string) {
    if (!this.isInitialized()) throw new Error("vault not initialized");

    const file = JSON.parse(fs.readFileSync(this.storagePath, "utf8"));
    if (file.version !== 2 || !file.scryptN || !file.profileSalt) {
      throw new Error("UNSUPPORTED_VAULT");
    }

    const dkey = deriveKey(password, Buffer.from(file.salt, "hex"), file.scryptN);
    try {
      if (dec(dkey, file.verifier) !== VERIFIER_PLAINTEXT) {
        throw new Error("BAD_PASSWORD");
      }
    } catch {
      throw new Error("BAD_PASSWORD");
    }

    this.file = file;
    this.dkey = dkey;
    this.mnemonic = file.mnemonic ? dec(dkey, file.mnemonic) : null;
    this.pkey = deriveKey(password, Buffer.from(file.profileSalt, "hex"));

    this.signers.clear();
    for (const account of file.accounts) {
      this.signers.set(account.address.toLowerCase(), this.buildSigner(account, dkey));
    }
  }

  buildSigner(account: StoredAccount, dkey: Buffer) {
    if (account.type === "hd") {
      if (!this.mnemonic) throw new Error("NO_HD_SEED");
      return mnemonicToAccount(this.mnemonic, { addressIndex: account.hdIndex });
    }
    return privateKeyToAccount(dec(dkey, account.key));
  }

  createAccount() {
    const { file } = this.requireUnlocked();
    if (!this.mnemonic) throw new Error("NO_HD_SEED");

    const hdIndex = file.nextHdIndex;
    const signer = mnemonicToAccount(this.mnemonic, { addressIndex: hdIndex });

    if (file.accounts.some(a => a.address.toLowerCase() === signer.address.toLowerCase())) {
      throw new Error("ACCOUNT_EXISTS");
    }

    const name = `Account ${file.accounts.length + 1}`;
    file.nextHdIndex = hdIndex + 1;

    return this.finishAdd(
      { name, address: signer.address, type: "hd", hdIndex },
      signer,
    );
  }

  importPrivateKey(pk: string) {
    const { file, dkey } = this.requireUnlocked();
    const norm = pk.startsWith("0x") ? pk : `0x${pk}`;
    if (!/^0x[0-9a-fA-F]{64}$/.test(norm)) {
      throw new Error("INVALID_PRIVATE_KEY");
    }

    const signer = privateKeyToAccount(norm);
    if (file.accounts.some(a => a.address.toLowerCase() === signer.address.toLowerCase())) {
      throw new Error("ACCOUNT_EXISTS");
    }

    const name = `Account ${file.accounts.length + 1}`;
    return this.finishAdd(
      { name, address: signer.address, type: "imported", key: enc(dkey, norm) },
      signer,
    );
  }

  exportPrivateKey(address: string, password: string) {
    const { file } = this.requireUnlocked();
    const dkey = deriveKey(password, Buffer.from(file.salt, "hex"), file.scryptN ?? SCRYPT_N);

    try {
      if (dec(dkey, file.verifier) !== VERIFIER_PLAINTEXT) {
        throw new Error("BAD_PASSWORD");
      }
    } catch {
      throw new Error("BAD_PASSWORD");
    }

    const account = file.accounts.find(a => a.address.toLowerCase() === address.toLowerCase());
    if (!account) throw new Error("NO_SUCH_ACCOUNT");

    if (account.type === "hd") {
      const mnemonic = file.mnemonic ? dec(dkey, file.mnemonic) : null;
      if (!mnemonic) throw new Error("NO_HD_SEED");
      const hd = mnemonicToAccount(mnemonic, { addressIndex: account.hdIndex });
      const pk = hd.getHdKey().privateKey;
      if (!pk) throw new Error("NO_PRIVATE_KEY");
      return toHex(pk);
    }

    return dec(dkey, account.key);
  }
}
```

## 4. IPC 重构

```ts
ipcMain.handle("auth:setup", (_e, password) => {
  if (vault.isInitialized()) throw new Error("VAULT_EXISTS");
  return vault.setup(password);
});

ipcMain.handle("auth:setupFromMnemonic", (_e, password, mnemonic) => {
  if (vault.isInitialized()) throw new Error("VAULT_EXISTS");
  return vault.setupFromMnemonic(password, mnemonic);
});

ipcMain.handle("auth:unlock", (_e, password) => {
  const lockMs = loginGuard.lockedForMs();
  if (lockMs > 0) throw new Error(`LOCKED_OUT:${Math.ceil(lockMs / 1000)}`);
  try {
    vault.unlock(password);
  } catch (e) {
    loginGuard.recordFailure();
    throw e;
  }
  loginGuard.recordSuccess();
  applyEffectiveRpc();
  resetCurrentChain();
  void selectLineAtLogin();
  return true;
});

ipcMain.handle("wallet:create", () => vault.createAccount());
ipcMain.handle("wallet:import", (_e, pk) => vault.importPrivateKey(pk));
ipcMain.handle("wallet:exportPrivateKey", (_e, addr, password) => {
  return vault.exportPrivateKey(addr, password);
});
```
