const urls = [
  "https://acfun233333-boop.github.io/christmas-countdown-santa/",
  "https://acfun233333-boop.github.io/christmas-countdown-santa/es/",
  "https://acfun233333-boop.github.io/christmas-countdown-santa/pt/",
  "https://acfun233333-boop.github.io/christmas-countdown-santa/zh/",
  "https://acfun233333-boop.github.io/christmas-countdown-santa/how-many-sleeps-until-christmas.html",
  "https://acfun233333-boop.github.io/christmas-countdown-santa/secret-santa-generator-no-email.html",
  "https://acfun233333-boop.github.io/christmas-countdown-santa/christmas-trivia-questions-2026.html",
  "https://acfun233333-boop.github.io/christmas-countdown-santa/about.html",
  "https://acfun233333-boop.github.io/christmas-countdown-santa/privacy.html"
];
fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({
    host: "acfun233333-boop.github.io",
    key: "f4c8a9e2b7d14036958e2a1c6f3b0d94",
    keyLocation: "https://acfun233333-boop.github.io/christmas-countdown-santa/f4c8a9e2b7d14036958e2a1c6f3b0d94.txt",
    urlList: urls
  })
}).then(r => console.log("christmas-countdown-santa IndexNow HTTP", r.status));
