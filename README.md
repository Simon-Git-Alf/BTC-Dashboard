# Bitcoin Marktlage

Tägliches Dashboard zur Lage am Bitcoin-Markt: technische Indikatoren, Fear & Greed, gleitende Durchschnitte, Zyklus-Kennzahlen, Derivate, Sentiment aus News und Foren sowie ein Gesamtbild mit Einschätzung.

## Was das Dashboard zeigt

| Bereich | Inhalt |
|---|---|
| Gesamtbild | Überhitzungs-Score 0 bis 100 (überverkauft bis überkauft), Trend-Check, regelbasierte Einschätzung, aufschlüsselbare Score-Bausteine |
| Marktstimmung in Kürze | Kurz-Statement zum Sentiment (KI-Statement, wenn API-Key hinterlegt, sonst regelbasiert) |
| Oszillatoren | Fear & Greed, RSI 14 Tag und Woche, Stoch RSI, Bollinger %B, MACD, Volatilität |
| Charts | Kurs mit SMA 50, SMA 200, 200-Wochen-Linie; RSI-Verlauf; Fear-&-Greed-Verlauf |
| Durchschnitte | SMA 20/50/100/200, EMA 21/50/200, SMA 200 Wochen, Golden/Death Cross |
| Bewertung & Zyklus | Mayer Multiple, Kurs/200W, Pi Cycle, Abstand zum Allzeithoch, Dominanz |
| Signale & Marken | Kauf- und Verkaufssignale, Unterstützungen und Widerstände |
| Derivate | Funding Rate, Open Interest, Long/Short-Verhältnis (Binance Futures) |
| Stimmen | Schlagzeilen (CoinDesk, Cointelegraph, Bitcoin Magazine, Decrypt, Google News), Hacker News, Stocktwits, optional Reddit |
| Kurzfrist-Kompass | 4-Stunden-Signale (EMA 9/21, MACD, RSI), Tagestrend, Funding, Wettmarkt-Median, statistische Kursspannen 24 Std./7 Tage |
| Eilmeldungen | Watcher Guru (öffentlicher Telegram-Kanal), alle 2 Stunden aktualisiert |
| Kaufplan & Forecast | Festes Budget bis zu einem Enddatum: Tagesrate = Restbudget ÷ Resttage × Faktor (0,5 bis 2) nach Bodenbildungs-Signal und Bewertung, die sich bis zum Mindestkauf (Standard 5 % des Budgets) ansammelt; Käufe eintragen per Button; Regressionstests (`node scripts/test-plan.mjs`); Crash-Reserve mit Limits und Freigabe-Regeln (verpasste Tranche nachholen, ein Drittel frei bei sehr günstiger Bewertung); Steuer-Stichtag mit wählbarem Vorziehen; Quanten-Vorbehalt bei Alarm im Risiko-Radar; Speicherung im Browser und im Plan-Link; historischer Test (`node scripts/backtest-strategies.mjs`); Tiefpunkt-Simulation mit Phasenwechseln; Crash-Checkliste |
| Makro & Risiko-Radar | Ampel mit Eskalationspfaden (Auslöser, Messgröße, Folgen für BTC) aus USD/JPY, VIX, Anleihe-Risikoaufschlägen, Finanzstress-Indizes, Renditen (USA, Deutschland, Japan), Stablecoin-Bindung, Strategy, Nasdaq, Nvidia |
| Angst-Themen | Erscheinen im Risiko-Radar nur bei plötzlich hoher Aufmerksamkeit (Quellen in 24 Std. gegenüber dem 7-Tage-Normalwert, Watcher Guru, große Medien): Kryptografie/Quanten, Hacks, Verbote, Stablecoins, Zwangsverkäufe, Protokoll-Fehler; mit Kursreaktion, Schlagzeilen und KI-Einstufung |
| KI-Blasen-Monitor | Einbruch-Risiko (Fallhöhe, Trendbruch, Kreditstress, Schlagzeilen), Phase, Ansteckung für BTC (Korrelation zum Nasdaq), Abstand vom Hoch der Leitwerte |
| Strategy (MSTR) | Aktie, Entwicklung relativ zu BTC, Bitcoin-Bestand, Einstandspreis, Buchgewinn |
| Akkumulation & Börsenbestände | BTC auf Börsen (CoinMetrics Community) über 7/30/90 Tage, Netto-Zufluss, Einordnung im Jahresvergleich; Meldungen über Akkumulation großer Adressen mit Abgleich gegen die Messdaten. Wal-Kennzahlen (Glassnode) sind kostenpflichtig und nicht enthalten |
| Kredit & Verschuldung | US-Staatsschulden, Schuldenquote, Zinsausgaben, Renditen, Fed-Bilanz, Risikoaufschläge (FRED) |
| Wettmärkte | Wahrscheinlichkeiten für BTC-Kursmarken (Polymarket, Kalshi), Vergleich mit Volatilitätsmodell und technische Einordnung |
| Chip-Konflikt USA/China | Halbleiter, ASML, China-Aktien, Meldungen, Eskalationspfad |
| Medien-Kontrast | Etablierte Medien vs. alternative Quellen (ZeroHedge, Wolf Street, Naked Capitalism, Lyn Alden, Arthur Hayes, Blocktrainer, Mises DE): Tonalität, Themen, KI-Gegenüberstellung |
| Makro-Nachrichten | KI, Strategy, Kredit/CDS, Verschuldung, Black Swan |

## Wie es funktioniert

* **Live im Browser:** Kurs (Binance, Fallback Kraken), Fear & Greed (alternative.me), Derivate (Binance Futures) und Community-Daten (CoinGecko) werden beim Öffnen der Seite frisch geladen.
* **Alle 2 Stunden per GitHub Action** (`.github/workflows/daily.yml`; KI-Einschätzung etwa dreimal täglich, bei manuellen Läufen und sofort, wenn ein Angst-Thema neu auf Alarm springt): `scripts/update-data.mjs` sammelt Schlagzeilen und Foren-Beiträge, bewertet die Tonalität und speichert `data/sentiment.json`. Zusätzlich wird `data/market.json` als Fallback für die Kursdaten abgelegt. Danach wird die Seite über GitHub Pages veröffentlicht.

## Einrichtung

1. Branch nach `main` mergen (geplante Actions laufen nur auf dem Standard-Branch).
2. In GitHub unter **Settings → Pages → Build and deployment** als Quelle **GitHub Actions** wählen.
3. Optional für das KI-Statement: unter **Settings → Secrets and variables → Actions** ein Secret `ANTHROPIC_API_KEY` anlegen. Ohne Key läuft alles, das Statement ist dann regelbasiert.
4. Optional für Reddit: Reddit blockiert anonyme Anfragen von GitHub-Servern. Mit einer eigenen Reddit-App (Typ „script“) die Secrets `REDDIT_CLIENT_ID` und `REDDIT_CLIENT_SECRET` anlegen.
5. Unter **Actions → Tägliches Daten-Update und Veröffentlichung → Run workflow** einmal manuell starten.

Lokal testen: `python3 -m http.server` im Projektordner und `http://localhost:8000` öffnen (direktes Öffnen der Datei funktioniert wegen ES-Modulen nicht).

## Hinweise

* Die Schwellenwerte (z. B. Mayer Multiple über 2,4, Wochen-RSI über 80) beruhen auf früheren Zyklen und müssen sich nicht wiederholen.
* Die Sentiment-Bewertung per Wortlexikon ist grob und erkennt keine Ironie.
* Der Button „Jetzt aktualisieren“ lädt die Live-Daten neu. „News & Makro neu sammeln“ öffnet die Action auf GitHub, dort mit „Run workflow“ starten.
* CDS-Preise einzelner Konzerne und das mNAV von Strategy sind nicht frei verfügbar und daher nicht enthalten.
* Reddit und Stocktwits blockieren teilweise Anfragen aus Rechenzentren. Der Status jeder Quelle steht unten im Dashboard.
* Keine Anlageberatung.
* Änderungen: siehe `CHANGELOG.md` bzw. „Was ist neu“ im Dashboard (Daten in `assets/changelog.js`).
