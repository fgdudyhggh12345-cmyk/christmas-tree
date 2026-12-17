const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const addCapability = require('./appx-manifest-hook.cjs');

test('AppX manifest hook adds userNotificationListener with the uap3 namespace exactly once', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'voxeltree-appx-'));
  const manifestPath = path.join(directory, 'AppxManifest.xml');
  try {
    fs.writeFileSync(manifestPath, `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" IgnorableNamespaces="desktop">
  <Identity Name="VoxelTree.Desktop" Publisher="CN=VoxelTree Local" Version="1.0.0.0" />
  <Capabilities>
    <Capability Name="internetClientServer" />
  </Capabilities>
</Package>`);

    await addCapability(manifestPath);
    await addCapability(manifestPath);
    const result = fs.readFileSync(manifestPath, 'utf8');

    assert.match(result, /xmlns:uap3="http:\/\/schemas\.microsoft\.com\/appx\/manifest\/uap\/windows10\/3"/);
    assert.match(result, /IgnorableNamespaces="desktop uap3"/);
    assert.match(result, /<uap3:Capability Name="userNotificationListener" \/>/);
    assert.equal((result.match(/Name="userNotificationListener"/g) || []).length, 1);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
