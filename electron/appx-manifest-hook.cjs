const fs = require('node:fs');

module.exports = async function addUserNotificationListenerCapability(manifestPath) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  if (!manifest.includes('xmlns:uap=')) {
    manifest = manifest.replace(
      /<Package\\b/,
      '<Package xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"',
    );
  }

  const ignorable = manifest.match(/IgnorableNamespaces="([^"]*)"/);
  if (ignorable && !ignorable[1].split(/\\s+/).includes('uap')) {
    manifest = manifest.replace(ignorable[0], `IgnorableNamespaces="${ignorable[1]} uap"`);
  } else if (!ignorable) {
    manifest = manifest.replace(/<Package\\b([^>]*)>/, '<Package$1 IgnorableNamespaces="uap">');
  }

  if (!manifest.includes('Name="userNotificationListener"')) {
    if (!/<Capabilities\\b[^>]*>/.test(manifest)) {
      throw new Error('Generated AppX manifest has no Capabilities element.');
    }
    manifest = manifest.replace(
      /<\\/Capabilities>/,
      '    <uap:Capability Name="userNotificationListener" />\\n  </Capabilities>',
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
};
