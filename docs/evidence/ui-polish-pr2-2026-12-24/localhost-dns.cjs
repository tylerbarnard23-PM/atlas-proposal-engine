// Resolves *.localhost to 127.0.0.1 for the scripted connector client (Chromium already does this).
const dns = require("node:dns");
const orig = dns.lookup;
dns.lookup = function (host, opts, cb) {
  if (typeof opts === "function") { cb = opts; opts = {}; }
  if (/\.localhost$/i.test(host)) return opts && opts.all ? cb(null, [{ address: "127.0.0.1", family: 4 }]) : cb(null, "127.0.0.1", 4);
  return orig.call(this, host, opts, cb);
};
