#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const rootPackage = readJson('package.json');

const publishable = [
  'packages/shared',
  'packages/wallet-core',
  'packages/wallet-service',
  'packages/wallet-vue',
  'packages/wallet-local-client',
  'packages/ethers-adapter',
  'packages/connectors',
  'packages/registry',
  'apps/local-service'
];

const expectedReleasePacked = [
  '@hd-wallet/shared',
  '@hd-wallet/wallet-core',
  '@hd-wallet/wallet-service',
  '@hd-wallet/wallet-vue',
  '@hd-wallet/wallet-local-client',
  '@hd-wallet/ethers-adapter',
  '@hd-wallet/connectors',
  '@hd-wallet/registry',
  '@hd-wallet/local-service'
];

const errors = [];
const warnings = [];

function readJson(relativePath) {
  return JSON.parse(readFileSync(resolve(root, relativePath), 'utf8'));
}

function requireField(pkg, field, packagePath) {
  if (pkg[field] === undefined || pkg[field] === '') {
    errors.push(`${packagePath}/package.json missing ${field}`);
  }
}

function checkFile(packagePath, relativePath, reason = relativePath) {
  if (!existsSync(resolve(root, packagePath, relativePath))) {
    errors.push(`${packagePath} missing ${reason}: ${relativePath}`);
  }
}

function checkDistTarget(packagePath, relativePath, reason = relativePath) {
  if (!existsSync(resolve(root, packagePath, relativePath))) {
    errors.push(`${packagePath} missing built artifact for ${reason}: ${relativePath}. Run yarn build:packages / yarn build first.`);
  }
}

function checkExports(packagePath, pkg) {
  if (!pkg.exports) {
    errors.push(`${packagePath}/package.json missing exports map`);
    return;
  }
  for (const [subpath, target] of Object.entries(pkg.exports)) {
    if (typeof target === 'string') {
      checkDistTarget(packagePath, target, `exports[${subpath}]`);
      continue;
    }
    if (target?.types) checkDistTarget(packagePath, target.types, `exports[${subpath}].types`);
    if (target?.import) checkDistTarget(packagePath, target.import, `exports[${subpath}].import`);
  }
}

function checkInternalDependencyVersions(packagePath, pkg) {
  const deps = { ...pkg.dependencies, ...pkg.peerDependencies };
  for (const [name, version] of Object.entries(deps)) {
    if (!name.startsWith('@hd-wallet/')) continue;
    if (version !== rootPackage.version) {
      errors.push(`${packagePath}/package.json uses ${name}@${version}; expected exact ${rootPackage.version}`);
    }
  }
}

for (const packagePath of publishable) {
  const pkg = readJson(`${packagePath}/package.json`);
  requireField(pkg, 'name', packagePath);
  requireField(pkg, 'version', packagePath);
  requireField(pkg, 'description', packagePath);
  requireField(pkg, 'license', packagePath);
  if (pkg.private) errors.push(`${packagePath}/package.json is private but is in publishable release set`);
  if (pkg.version !== rootPackage.version) {
    errors.push(`${packagePath}/package.json version ${pkg.version} does not match root ${rootPackage.version}`);
  }
  if (!pkg.publishConfig || pkg.publishConfig.access !== 'public') {
    errors.push(`${packagePath}/package.json missing publishConfig.access=public`);
  }
  if (!Array.isArray(pkg.files) || !pkg.files.includes('dist') || !pkg.files.includes('README.md')) {
    errors.push(`${packagePath}/package.json files should include dist and README.md`);
  }
  checkFile(packagePath, 'README.md', 'README');
  if (pkg.bin) {
    for (const [binName, binPath] of Object.entries(pkg.bin)) {
      checkDistTarget(packagePath, binPath, `bin ${binName}`);
    }
  } else {
    requireField(pkg, 'main', packagePath);
    requireField(pkg, 'types', packagePath);
    checkExports(packagePath, pkg);
  }
  checkInternalDependencyVersions(packagePath, pkg);
}

const releaseWorkflow = readFileSync(resolve(root, '.github/workflows/release.yml'), 'utf8');
for (const workspaceName of expectedReleasePacked) {
  if (!releaseWorkflow.includes(`workspace ${workspaceName} pack`) && !releaseWorkflow.includes('yarn release:pack')) {
    errors.push(`release workflow does not pack ${workspaceName}`);
  }
}

const ciWorkflow = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8');
if (!ciWorkflow.includes('yarn release:audit')) {
  warnings.push('ci workflow does not run yarn release:audit; release workflow still covers it via release:check');
}

if (!existsSync(resolve(root, 'docs/64-release-readiness.md'))) {
  errors.push('missing docs/64-release-readiness.md');
}
if (!existsSync(resolve(root, 'docs/65-compatibility-matrix.md'))) {
  errors.push('missing docs/65-compatibility-matrix.md');
}

if (warnings.length) {
  console.log('Release audit warnings:');
  for (const warning of warnings) console.log(`- ${warning}`);
}

if (errors.length) {
  console.error('Release audit failed:');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`Release audit passed for ${publishable.length} publishable workspaces.`);
