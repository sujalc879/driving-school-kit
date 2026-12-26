import { BlockList, isIPv6 } from "node:net";

const internal = new BlockList();
internal.addSubnet("127.0.0.0", 8);
internal.addSubnet("10.0.0.0", 8);
internal.addSubnet("172.16.0.0", 12);
internal.addSubnet("192.168.0.0", 16);
internal.addAddress("::1", "ipv6");
internal.addSubnet("fc00::", 7, "ipv6");

/**
 * Let only our direct neighbour in the private Docker network name the visitor. That is Caddy,
 * the only way in from outside. It puts the visitor's address last in X-Forwarded-For, and
 * anything before that was sent by the visitor. Without this, everybody would share Caddy's
 * address, and one person's wrong passwords would lock a login for all.
 */
export function fromCaddy(address: string, hop: number) {
  return hop === 0 && internal.check(address, isIPv6(address) ? "ipv6" : "ipv4");
}
