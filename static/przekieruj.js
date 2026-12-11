// Telefon działa na serwerze bota Kraków RP. Link z Discorda (#t=...) loguje od razu do własnego telefonu.
(() => {
  const BOT = "http://n13.tosthost.pl:5003";
  const m = location.hash.match(/^#t=([A-Za-z0-9_-]{20,64})$/);
  const url = m ? `${BOT}/login/${m[1]}` : `${BOT}/`;
  document.getElementById("go").href = url;
  location.replace(url);
})();
