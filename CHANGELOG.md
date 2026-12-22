# Änderungen am Dashboard

Technische Änderungen am Tool (im Dashboard eingeklappt unter „Methodik & Quellen“). Einträge mit ⚠️ ändern die Kauflogik.

## Version 1.12 (22.12.2026): Kaufplan: zuverlässig speichern, Steuer-Stichtag, Reserve-Regeln ⚠️

* Plan-Werte werden zusätzlich in der Adresse gespeichert (nur im Browser, nicht auf dem Server); Button „Plan-Link kopieren“ für Lesezeichen und andere Browser
* Anzeige, ob und wann gespeichert wurde, mit Warnung, wenn der Browser nicht dauerhaft speichert oder nur Standardwerte vorliegen
* Neues Feld „Letzter Kauf aus dem Kernbudget am“; fehlt das Datum, wird höchstens eine Woche Rate angesammelt statt ab Planstart nachzukaufen
* Ansammeln bis zum Mindestkauf auf höchstens zwei Wochen Rate begrenzt (oder so lange, wie der Mindestkauf braucht)
* Ist das Budget aufgebraucht, steht dort „Budget vollständig investiert“ statt einer Kaufstufe
* Verpasste Reserve-Tranche: Wurde ein Limit seit Planstart berührt (Tagestief) und liegt der Kurs höchstens 5 % darüber, wird die Tranche nachgeholt
* Ist die Bewertung mindestens 21 Tage am Stück sehr günstig, wandert ein Drittel der Reserve ins Kernbudget
* Steuer-Stichtag (Standard 31.12.2026): planmäßige Käufe des halben oder ganzen Januars lassen sich davor ziehen, in Tranchen etwa alle 3 Tage bis zum Vortag
* Quanten-Vorbehalt: Ist das Angst-Thema Kryptografie/Quantenrechner im Alarm, gibt es keine erhöhte Rate, kein Vorziehen, kein Nachholen und keine Freigabe
* Sind Kern- und Reservekauf zugleich fällig, zeigt die Empfehlung beide Beträge

## Version 1.11 (03.12.2026): Akkumulation & Börsenbestände

* Neuer Bereich: BTC-Bestand auf Börsen (CoinMetrics) mit Veränderung über 7, 30 und 90 Tage, Netto-Zufluss und Jahresverlauf
* Einordnung: Abfluss von Börsen spricht für Akkumulation, Zufluss für Verkaufsbereitschaft
* Meldungen über Akkumulation großer Adressen werden gezählt und mit den Messdaten abgeglichen; Widersprüche werden angezeigt
* Verlauf meldet, wenn das Signal der Börsenbestände wechselt; die KI berücksichtigt die Daten
* Workflow: gleichzeitige Läufe führen nicht mehr zu Fehlschlägen

## Version 1.10 (30.11.2026): Angst-Themen automatisch erkennen

* Risiko-Radar erkennt selbstständig, wenn ein Sorgen-Thema plötzlich viel Aufmerksamkeit bekommt (Kryptografie/Quantenrechner, Hacks, Verbote, Stablecoins, Zwangsverkäufe, Protokoll-Fehler)
* Gewichtung nach Aufmerksamkeit: Zahl der Quellen in 24 Stunden im Vergleich zum Normalwert, Reichweite über Watcher Guru und große Wirtschaftsmedien
* Das Thema erscheint nur, solange es aktiv ist, mit Kursreaktion seit Beginn, auslösenden Schlagzeilen und KI-Einstufung (berechtigt, übertrieben, unklar)
* Springt ein Thema neu auf Alarm, gibt es sofort eine neue KI-Einschätzung
* Verlauf zeigt neue und abgeklungene Angst-Themen

## Version 1.9 (30.11.2026): Veränderungen klar sichtbar

* Oben: Kurzfazit der KI, Top 9 Meldungen nach Relevanz (mit „neu“ und Bedeutung für Bitcoin) und Verlauf seit dem letzten Besuch
* Neue Sätze in den KI-Einschätzungen sind markiert, weggefallene einklappbar
* „geändert“-Markierung an Bereichen mit Veränderungen
* KI-Einschätzung etwa dreimal täglich statt einmal

## Version 1.8 (29.11.2026): Veränderungen an Markt und Kaufplan statt Tool-Neuigkeiten

* Oben: was sich seit dem letzten Besuch an Bitcoin, Markt, Risiken und Kaufplan verändert hat
* Technische Änderungen am Dashboard eingeklappt unter „Methodik & Quellen“
* Veröffentlichung mit automatischem zweitem Versuch bei vorübergehenden GitHub-Störungen

## Version 1.7 (28.11.2026): Hinweis auf neue Versionen

* Beim Laden und bei „Jetzt aktualisieren“ prüft die Seite, ob eine neuere Version veröffentlicht wurde
* Wenn ja: Hinweis „Neue Version verfügbar“ mit Button zum Neuladen

## Version 1.6 (28.11.2026): Was ist neu

* Neuer Bereich „Was ist neu“ mit allen Versionen
* Hinweis oben, wenn sich seit deinem letzten Besuch etwas geändert hat

## Version 1.5 (28.11.2026): Mindestkauf ⚠️

* Gekauft wird erst ab einem Mindestbetrag (Standard 5 % des Budgets, einstellbar)
* Die tägliche Rate sammelt sich bis dahin an; Anzeige des voraussichtlich nächsten Kaufs
* Kleine Reste am Planende wandern in den Nachlauf

## Version 1.4 (28.11.2026): Kaufplan mit Crash-Reserve, KI-Blasen-Risiko ⚠️

* Kaufplan für ein festes Budget bis zu einem Enddatum mit Bodenbildungs-Faktor (0,5 bis 2)
* Crash-Reserve mit zwei Limits und Freigabe-Regeln
* Button „Als gekauft eintragen“
* Historischer Test der Logik im Dashboard
* KI-Blasen-Monitor neu: Einbruch-Risiko, Phasen, Ansteckung für Bitcoin
* Simulation mit Phasenwechseln; zahlreiche Fehler nach unabhängiger Prüfung behoben

## Version 1.3 (28.11.2026): Eilmeldungen und Kauf-Forecast

* Eilmeldungen von Watcher Guru (Telegram)
* Datenupdate alle 2 Stunden, KI-Statement morgens
* Tiefpunkt-Simulation und Crash-Checkliste
* Browser lädt nach Updates keine veralteten Dateien mehr

## Version 1.2 (28.11.2026): Kurzfrist-Kompass, Chip-Konflikt, Medien-Kontrast

* Kurzfrist-Kompass auf 4-Stunden-Basis
* Wettmärkte im Gesamtbild (Vergleich mit Volatilitätsmodell)
* Chip-Konflikt USA/China, USD/JPY im Radar
* „Was müsste passieren?“ zu jedem Radar-Signal
* Medien-Kontrast: etablierte vs. alternative Quellen

## Version 1.1 (28.11.2026): Makro und Risiken

* Makro- und Risiko-Radar
* KI-Blasen-Monitor, Strategy (MSTR), Kreditmärkte und Verschuldung
* Wettmärkte (Polymarket, Kalshi), Makro-News
* Button „Jetzt aktualisieren“, Hacker News als Forenquelle

## Version 1.0 (28.11.2026): Erste Version

* Technische Indikatoren, Fear & Greed, Durchschnitte, Zyklus-Kennzahlen, Derivate
* Gesamtbild mit Überhitzungs-Score und Einschätzung
* Sentiment aus News und Foren mit KI-Statement
* Tägliches Update und Veröffentlichung über GitHub
