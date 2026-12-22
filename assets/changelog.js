// Versionshistorie des Dashboards (neueste zuerst). Bei jeder Änderung oben einen Eintrag ergänzen.
// important: true markiert Änderungen an der Kauflogik oder an Empfehlungen.
export const CHANGELOG = [
  {
    version: '1.12', date: '2026-12-22', title: 'Kaufplan: zuverlässig speichern, Steuer-Stichtag, Reserve-Regeln', important: true,
    items: ['Plan-Werte werden zusätzlich in der Adresse gespeichert (nur im Browser, nicht auf dem Server); Button „Plan-Link kopieren“ für Lesezeichen und andere Browser', 'Anzeige, ob und wann gespeichert wurde, mit Warnung, wenn der Browser nicht dauerhaft speichert oder nur Standardwerte vorliegen', 'Neues Feld „Letzter Kauf aus dem Kernbudget am“; fehlt das Datum, wird höchstens eine Woche Rate angesammelt statt ab Planstart nachzukaufen', 'Ansammeln bis zum Mindestkauf auf höchstens zwei Wochen Rate begrenzt (oder so lange, wie der Mindestkauf braucht)', 'Ist das Budget aufgebraucht, steht dort „Budget vollständig investiert“ statt einer Kaufstufe', 'Verpasste Reserve-Tranche: Wurde ein Limit seit Planstart berührt (Tagestief) und liegt der Kurs höchstens 5 % darüber, wird die Tranche nachgeholt', 'Ist die Bewertung mindestens 21 Tage am Stück sehr günstig, wandert ein Drittel der Reserve ins Kernbudget', 'Steuer-Stichtag (Standard 31.12.2026): planmäßige Käufe des halben oder ganzen Januars lassen sich davor ziehen, in Tranchen etwa alle 3 Tage bis zum Vortag', 'Quanten-Vorbehalt: Ist das Angst-Thema Kryptografie/Quantenrechner im Alarm, gibt es keine erhöhte Rate, kein Vorziehen, kein Nachholen und keine Freigabe', 'Sind Kern- und Reservekauf zugleich fällig, zeigt die Empfehlung beide Beträge'],
  },
  {
    version: '1.11', date: '2026-12-03', title: 'Akkumulation & Börsenbestände',
    items: ['Neuer Bereich: BTC-Bestand auf Börsen (CoinMetrics) mit Veränderung über 7, 30 und 90 Tage, Netto-Zufluss und Jahresverlauf', 'Einordnung: Abfluss von Börsen spricht für Akkumulation, Zufluss für Verkaufsbereitschaft', 'Meldungen über Akkumulation großer Adressen werden gezählt und mit den Messdaten abgeglichen; Widersprüche werden angezeigt', 'Verlauf meldet, wenn das Signal der Börsenbestände wechselt; die KI berücksichtigt die Daten', 'Workflow: gleichzeitige Läufe führen nicht mehr zu Fehlschlägen'],
  },
  {
    version: '1.10', date: '2026-11-30', title: 'Angst-Themen automatisch erkennen',
    items: ['Risiko-Radar erkennt selbstständig, wenn ein Sorgen-Thema plötzlich viel Aufmerksamkeit bekommt (Kryptografie/Quantenrechner, Hacks, Verbote, Stablecoins, Zwangsverkäufe, Protokoll-Fehler)', 'Gewichtung nach Aufmerksamkeit: Zahl der Quellen in 24 Stunden im Vergleich zum Normalwert, Reichweite über Watcher Guru und große Wirtschaftsmedien', 'Das Thema erscheint nur, solange es aktiv ist, mit Kursreaktion seit Beginn, auslösenden Schlagzeilen und KI-Einstufung (berechtigt, übertrieben, unklar)', 'Springt ein Thema neu auf Alarm, gibt es sofort eine neue KI-Einschätzung', 'Verlauf zeigt neue und abgeklungene Angst-Themen'],
  },
  {
    version: '1.9', date: '2026-11-30', title: 'Veränderungen klar sichtbar',
    items: ['Oben: Kurzfazit der KI, Top 9 Meldungen nach Relevanz (mit „neu“ und Bedeutung für Bitcoin) und Verlauf seit dem letzten Besuch', 'Neue Sätze in den KI-Einschätzungen sind markiert, weggefallene einklappbar', '„geändert“-Markierung an Bereichen mit Veränderungen', 'KI-Einschätzung etwa dreimal täglich statt einmal'],
  },
  {
    version: '1.8', date: '2026-11-29', title: 'Veränderungen an Markt und Kaufplan statt Tool-Neuigkeiten',
    items: ['Oben: was sich seit dem letzten Besuch an Bitcoin, Markt, Risiken und Kaufplan verändert hat', 'Technische Änderungen am Dashboard eingeklappt unter „Methodik & Quellen“', 'Veröffentlichung mit automatischem zweitem Versuch bei vorübergehenden GitHub-Störungen'],
  },
  {
    version: '1.7', date: '2026-11-28', title: 'Hinweis auf neue Versionen',
    items: ['Beim Laden und bei „Jetzt aktualisieren“ prüft die Seite, ob eine neuere Version veröffentlicht wurde', 'Wenn ja: Hinweis „Neue Version verfügbar“ mit Button zum Neuladen'],
  },
  {
    version: '1.6', date: '2026-11-28', title: 'Was ist neu',
    items: ['Neuer Bereich „Was ist neu“ mit allen Versionen', 'Hinweis oben, wenn sich seit deinem letzten Besuch etwas geändert hat'],
  },
  {
    version: '1.5', date: '2026-11-28', title: 'Mindestkauf', important: true,
    items: ['Gekauft wird erst ab einem Mindestbetrag (Standard 5 % des Budgets, einstellbar)', 'Die tägliche Rate sammelt sich bis dahin an; Anzeige des voraussichtlich nächsten Kaufs', 'Kleine Reste am Planende wandern in den Nachlauf'],
  },
  {
    version: '1.4', date: '2026-11-28', title: 'Kaufplan mit Crash-Reserve, KI-Blasen-Risiko', important: true,
    items: ['Kaufplan für ein festes Budget bis zu einem Enddatum mit Bodenbildungs-Faktor (0,5 bis 2)', 'Crash-Reserve mit zwei Limits und Freigabe-Regeln', 'Button „Als gekauft eintragen“', 'Historischer Test der Logik im Dashboard', 'KI-Blasen-Monitor neu: Einbruch-Risiko, Phasen, Ansteckung für Bitcoin', 'Simulation mit Phasenwechseln; zahlreiche Fehler nach unabhängiger Prüfung behoben'],
  },
  {
    version: '1.3', date: '2026-11-28', title: 'Eilmeldungen und Kauf-Forecast',
    items: ['Eilmeldungen von Watcher Guru (Telegram)', 'Datenupdate alle 2 Stunden, KI-Statement morgens', 'Tiefpunkt-Simulation und Crash-Checkliste', 'Browser lädt nach Updates keine veralteten Dateien mehr'],
  },
  {
    version: '1.2', date: '2026-11-28', title: 'Kurzfrist-Kompass, Chip-Konflikt, Medien-Kontrast',
    items: ['Kurzfrist-Kompass auf 4-Stunden-Basis', 'Wettmärkte im Gesamtbild (Vergleich mit Volatilitätsmodell)', 'Chip-Konflikt USA/China, USD/JPY im Radar', '„Was müsste passieren?“ zu jedem Radar-Signal', 'Medien-Kontrast: etablierte vs. alternative Quellen'],
  },
  {
    version: '1.1', date: '2026-11-28', title: 'Makro und Risiken',
    items: ['Makro- und Risiko-Radar', 'KI-Blasen-Monitor, Strategy (MSTR), Kreditmärkte und Verschuldung', 'Wettmärkte (Polymarket, Kalshi), Makro-News', 'Button „Jetzt aktualisieren“, Hacker News als Forenquelle'],
  },
  {
    version: '1.0', date: '2026-11-28', title: 'Erste Version',
    items: ['Technische Indikatoren, Fear & Greed, Durchschnitte, Zyklus-Kennzahlen, Derivate', 'Gesamtbild mit Überhitzungs-Score und Einschätzung', 'Sentiment aus News und Foren mit KI-Statement', 'Tägliches Update und Veröffentlichung über GitHub'],
  },
];
export const CURRENT_VERSION = CHANGELOG[0].version;
