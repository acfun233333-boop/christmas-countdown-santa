const fs = require('fs'), path = require('path');
const HOST = 'acfun233333-boop.github.io', KEY = 'f4c8a9e2b7d14036958e2a1c6f3b0d94';
const loadSitemapUrls = (p = path.join(__dirname, '..', 'sitemap.xml')) =>
  Array.from(fs.readFileSync(p, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g), m => m[1].trim());

if (require.main === module) {
  fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/christmas-countdown-santa/${KEY}.txt`, urlList: loadSitemapUrls() })
  }).then(r => console.log('christmas-countdown-santa IndexNow HTTP', r.status));
}
module.exports = { loadSitemapUrls, HOST, KEY };
