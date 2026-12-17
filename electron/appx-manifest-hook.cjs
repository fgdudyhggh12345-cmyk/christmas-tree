const fs = require('node:fs');

module.exports = async function addUserNotificationListenerCapability(manifestPath) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  // Windows defines userNotificationListener in the uap3 manifest namespace.
  const packageStart = manifest.indexOf('<Package');
  const packageEnd = manifest.indexOf('>', packageStart);
  if (packageStart < 0 || packageEnd < 0) {
    throw new Error('Generated AppX manifest has no Package root element.');
  }

  let packageTag = manifest.slice(packageStart, packageEnd + 1);
  if (!packageTag.includes('xmlns:uap3=')) {
    packageTag = packageTag.slice(0, -1) +
      ' xmlns:uap3="http://schemas.microsoft.com/appx/manifest/uap/windows10/3">';
  }

  const ignorableMatch = packageTag.match(/IgnorableNamespaces="([^"]*)"/);
  if (ignorableMatch) {
    const prefixes = ignorableMatch[1].split(/\s+/).filter(Boolean);
    if (!prefixes.includes('uap3')) {
      packageTag = packageTag.replace(
        ignorableMatch[0],
        `IgnorableNamespaces="${[...prefixes, 'uap3'].join(' ')}"`,
      );
    }
  } else {
    packageTag = packageTag.slice(0, -1) + ' IgnorableNamespaces="uap3">';
  }

  manifest = manifest.slice(0, packageStart) + packageTag + manifest.slice(packageEnd + 1);

  if (!manifest.includes('Name="userNotificationListener"')) {
    const capabilitiesStart = manifest.indexOf('<Capabilities');
    const capabilitiesEnd = manifest.indexOf('</Capabilities>', capabilitiesStart);
    if (capabilitiesStart < 0 || capabilitiesEnd < 0) {
      throw new Error('Generated AppX manifest has no Capabilities element.');
    }
    manifest = manifest.slice(0, capabilitiesEnd) +
      '    <uap3:Capability Name="userNotificationListener" />\n  ' +
      manifest.slice(capabilitiesEnd);
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
};
