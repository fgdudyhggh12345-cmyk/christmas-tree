# Automatic cross-network connection

VoxelTree now includes a public TURN fallback automatically. No account, password, or per-device configuration is required.

## How it works

- VoxelTree first tries a direct WebRTC connection using STUN. When the direct route is possible, file data stays peer-to-peer.
- ICE can use the built-in Metered Open Relay TURN servers when a direct route is blocked by NAT or a firewall.
- Both devices receive the same built-in ICE server list as part of the application. Users do not need to configure either device.

The public Open Relay documentation publishes this example configuration:

```ts
{
  urls: [
    "turn:openrelay.metered.ca:80",
    "turn:openrelay.metered.ca:443",
    "turn:openrelay.metered.ca:443?transport=tcp"
  ],
  username: "openrelayproject",
  credential: "openrelayproject"
}
```

Source: https://www.metered.ca/tools/openrelay/stun-servers-and-friends/

## Limitations

- This is a shared public relay, not a dedicated VoxelTree server. Metered advertises 20 GB of free TURN usage per month for Open Relay.
- Metered's Open Relay terms state that the service is provided without an uptime guarantee and can go down without notice.
- When direct ICE connectivity is unavailable, the file-transfer traffic is relayed through the public TURN service. This can consume its shared quota and the provider may change availability or limits.
- TURN makes cross-network connections more likely, but cannot guarantee connectivity if a network blocks the relay's supported ports/transports or the relay itself is unavailable.
- WebRTC encrypts data-channel traffic between the two connected peers; the TURN server forwards the encrypted transport packets rather than reading the file content.

For production-scale or guaranteed connectivity, VoxelTree would need a dedicated managed TURN account or its own coturn infrastructure with server-managed short-lived credentials.
