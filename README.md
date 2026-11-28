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
| Stimmen | Schlagzeilen (CoinDesk, Cointelegraph, Bitcoin Magazine, Decrypt, Google News), Reddit (r/Bitcoin, r/BitcoinMarkets, r/CryptoCurrency), Stocktwits |

## Wie es funktioniert

* **Live im Browser:** Kurs (Binance, Fallback Kraken), Fear & Greed (alternative.me), Derivate (Binance Futures) und Community-Daten (CoinGecko) werden beim Öffnen der Seite frisch geladen.
* **Täglich per GitHub Action** (`.github/workflows/daily.yml`, 04:43 UTC): `scripts/update-data.mjs` sammelt Schlagzeilen und Foren-Beiträge, bewertet die Tonalität und speichert `data/sentiment.json`. Zusätzlich wird `data/market.json` als Fallback für die Kursdaten abgelegt. Danach wird die Seite über GitHub Pages veröffentlicht.

## Einrichtung

1. Branch nach `main` mergen (geplante Actions laufen nur auf dem Standard-Branch).
2. In GitHub unter **Settings → Pages → Build and deployment** als Quelle **GitHub Actions** wählen.
3. Optional für das KI-Statement: unter **Settings → Secrets and variables → Actions** ein Secret `ANTHROPIC_API_KEY` anlegen. Ohne Key läuft alles, das Statement ist dann regelbasiert.
4. Unter **Actions → Tägliches Daten-Update und Veröffentlichung → Run workflow** einmal manuell starten.

Lokal testen: `python3 -m http.server` im Projektordner und `http://localhost:8000` öffnen (direktes Öffnen der Datei funktioniert wegen ES-Modulen nicht).

## Hinweise

* Die Schwellenwerte (z. B. Mayer Multiple über 2,4, Wochen-RSI über 80) beruhen auf früheren Zyklen und müssen sich nicht wiederholen.
* Die Sentiment-Bewertung per Wortlexikon ist grob und erkennt keine Ironie.
* Reddit und Stocktwits blockieren teilweise Anfragen aus Rechenzentren. Der Status jeder Quelle steht unten im Dashboard.
* Keine Anlageberatung.
