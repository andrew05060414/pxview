// One pattern checks the whole address, and allows only characters that OkHttp
// and NSURL read the same way, so that they connect to the host checked here.
// Do not use the URL class of React Native for this: it takes 192.168.1.5 for
// the host of http://example.com/@192.168.1.5.
const OCTET = '(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const GROUP = '[\\da-f]{1,4}';
const LOCAL_HOSTS = [
  // localhost, nas: no dot, and not a number, which would be an IPv4 address
  '(?!0x|\\d+([:/]|$))[\\w-]+',
  '([\\w-]+\\.)+(local|lan|internal|home\\.arpa)',
  `(10|127)(\\.${OCTET}){3}`,
  `(192\\.168|169\\.254|172\\.(1[6-9]|2\\d|3[01]))(\\.${OCTET}){2}`,
  // 100.64.0.0/10, for example Tailscale
  `100\\.(6[4-9]|[7-9]\\d|1[01]\\d|12[0-7])(\\.${OCTET}){2}`,
  '\\[::1\\]',
  // fc00::/7 and fe80::/10
  `\\[(f[cd][\\da-f]|fe[89ab])[\\da-f]((:${GROUP}){7}|(:${GROUP}){0,5}:(:${GROUP}){1,6})\\]`,
];
// up to 65535
const PORT =
  '([1-5]?\\d{1,4}|6([0-4]\\d{3}|5([0-4]\\d\\d|5([0-2]\\d|3[0-5]))))';
const LOCAL_HTTP_URL = new RegExp(
  `^http://(${LOCAL_HOSTS.join('|')})(:${PORT})?(/[\\w/.~!$&'()*+,;=:@%-]*)?$`,
  'i',
);

// Whether a key or token may be sent to an address the user entered. http://
// sends it unencrypted, so that is only for a server in the local network. The
// system does not ensure it: Android cannot allow http for address ranges only,
// and iOS allows it for every IP address.
export const isBackendUrlAllowed = (url) =>
  /^https:\/\/[^\s/?#]/i.test(url) || LOCAL_HTTP_URL.test(url);
