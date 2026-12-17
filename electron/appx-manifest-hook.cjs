const fs = require('node:fs');

module.exports = async function addUserNotificationListenerCapability(manifestPath) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  // Add the UAP namespace to the package root if electron-builder omitted it.
  const packageStart = manifest.indexOf('<Package');
  const packageEnd = manifest.indexOf('>', packageStart);
  if (packageStart < 0 || packageEnd < 0) {
    throw new Error('Generated AppX manifest has no Package root element.');
  }

  let packageTag = manifest.slice(packageStart, packageEnd + 1);
  if (!packageTag.includes('xmlns:uap=')) {
    packageTag = packageTag.slice(0, -1) +
      ' xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10">';
  }

  const ignorableMatch = packageTag.match(/IgnorableNamespaces="([^"]*)"/);
  if (ignorableMatch) {
    const prefixes = ignorableMatch[1].split(/\s+/).filter(Boolean);
    if (!prefixes.includes('uap')) {
      packageTag = packageTag.replace(
        ignorableMatch[0],
        `IgnorableNamespaces="${[...prefixes, 'uap'].join(' ')}"`,
      );
    }
  } else {
    packageTag = packageTag.slice(0, -1) + ' IgnorableNamespaces="uap">';
  }

  manifest = manifest.slice(0, packageStart) + packageTag + manifest.slice(packageEnd + 1);

  if (!manifest.includes('Name="userNotificationListener"')) {
    const capabilitiesStart = manifest.indexOf('<Capabilities');
    const capabilitiesEnd = manifest.indexOf('</Capabilities>', capabilitiesStart);
    if (capabilitiesStart < 0 || capabilitiesEnd < 0) {
      throw new Error('Generated AppX manifest has no Capabilities element.');
    }
    manifest = manifest.slice(0, capabilitiesEnd) +
      '    <uap:Capability Name="userNotificationListener" />\n  ' +
      manifest.slice(capabilitiesEnd);
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
};
