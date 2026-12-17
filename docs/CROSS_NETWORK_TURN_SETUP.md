# Cross-network connection setup (TURN)

VoxelTree uses PeerJS for signalling and WebRTC for file transfer. STUN-only ICE can establish many direct connections, but it cannot guarantee connectivity through every NAT or firewall. A TURN relay provides a fallback path when a direct route is unavailable.

## Configure a TURN provider

The pairing panel accepts standard TURN URLs, a TURN username, and a TURN credential. The same provider should be configured on both devices.

One available managed option is [Metered TURN](https://www.metered.ca/stun-turn). Its current Free trial lists 500 MB of monthly TURN traffic (ingress + egress) and says no credit card is required. The Free plan uses the `standard.relay.metered.ca` endpoint; other regional endpoints are plan-dependent. Check the provider's current quota and terms before relying on it.

1. Create a Metered account and open **TURN Server & SFU → Credentials**.
2. Create a TURN credential and open its **ICE Servers Array**.
3. Copy the URLs, username, and credential/password from that array. Do **not** copy your account password or Developer Secret/API key.
4. On each VoxelTree device, open **Pair → Cross-network relay (TURN) → Configure**.
5. Paste each `turn:` or `turns:` URL on its own line, then paste the TURN username and credential.
6. Select **Save and reconnect** on both devices. A newly created Metered credential can take up to two minutes to propagate.

Example URL list for the Metered Standard endpoint (the actual username and credential must come from your provider):

```text
turn:standard.relay.metered.ca:80
turn:standard.relay.metered.ca:80?transport=tcp
turn:standard.relay.metered.ca:443
turns:standard.relay.metered.ca:443?transport=tcp
```

You can use another TURN provider or a self-hosted coturn server; enter the URLs and credentials that provider supplies.

## Security and limitations

- TURN credentials are stored locally in the app's local storage on each device. Use TURN credentials, not your provider's master API secret.
- TURN relays may carry the full file-transfer traffic and consume your provider's quota. WebRTC still encrypts the peer connection, but the relay provider can observe connection metadata and traffic volume.
- TURN improves connectivity across different networks; it cannot guarantee success where a network blocks all configured TURN transports or the relay service is unavailable.
- Without TURN credentials, VoxelTree continues trying direct STUN/WebRTC connections. Two devices on different networks may connect directly, but restrictive NATs/firewalls can prevent it.
