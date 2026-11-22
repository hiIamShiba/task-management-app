import "server-only";
import { lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";

const supportedHosts = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
]);

export function pushEndpoint(value: string) {
  const url = URL.parse(value);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    url.pathname === "/" ||
    !(
      supportedHosts.has(url.hostname) ||
      url.hostname.endsWith(".notify.windows.com") ||
      url.hostname.endsWith(".push.apple.com")
    )
  )
    return null;
  return url;
}

const blocked = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(network, bits);
for (const [network, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  blocked.addSubnet(network, bits, "ipv6");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

export function isPublicPushAddress(address: string) {
  const version = isIP(address);
  if (version === 4) return !blocked.check(address);
  return (
    version === 6 &&
    !address.includes("%") &&
    globalV6.check(address, "ipv6") &&
    !blocked.check(address, "ipv6")
  );
}

// Resolve once at socket creation and hand Node only the checked addresses.
export const publicPushLookup: LookupFunction = (host, options, callback) => {
  lookup(host, { all: true, family: options.family }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    if (
      !addresses.length ||
      addresses.some(({ address }) => !isPublicPushAddress(address))
    )
      return callback(
        Object.assign(
          new Error("Push host resolved outside the public network"),
          {
            code: "PUSH_ADDRESS_REJECTED",
          },
        ),
        "",
        0,
      );
    if (options.all) return callback(null, addresses);
    const [address] = addresses;
    callback(null, address.address, address.family);
  });
};
