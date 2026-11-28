// Eskalationspfade für das Risiko-Radar: Was müsste passieren, damit aus einem Warnsignal ein echtes
// Ereignis wird, woran man das misst und was es für Bitcoin bedeuten könnte.
// Die Texte sind Szenarien und Faustregeln, keine Prognosen.

const n = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? 'k. A.' : v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }));
const s = (v, d = 1) => (v === null || v === undefined ? 'k. A.' : `${v > 0 ? '+' : ''}${n(v, d)} %`);

export function scenarioFor(key, m) {
  const f = m.fred || {};
  const jpy = m.usdjpy;
  const soxx = m.chips && m.chips.rows.find((r) => r.symbol === 'SOXX');
  const st = m.strategy || {};
  switch (key) {
    case 'jp10':
    case 'usdjpy':
      return {
        trigger: 'Die Bank of Japan erhöht die Zinsen schneller als erwartet oder zieht sich weiter aus dem Anleihemarkt zurück. Japanische Renditen steigen, der Yen wertet kräftig auf. Wer sich billig in Yen verschuldet hat, um höher rentierende Anlagen (US-Aktien, Anleihen, Krypto) zu kaufen, muss Positionen schließen.',
        watch: `USD/JPY fällt binnen eines Monats um mehr als 5 % (aktuell ${s(jpy && jpy.m1)}), Japan-Rendite 10 Jahre über 3 % (aktuell ${n(f.jp10 && f.jp10.value, 2)} %), gleichzeitig steigender VIX.`,
        impact: 'Erzwungene Verkäufe quer über alle Risiko-Assets, Bitcoin wird als liquides Asset früh verkauft. Im August 2024 fiel Bitcoin in einer solchen Carry-Trade-Auflösung innerhalb weniger Tage deutlich. Solche Schocks waren bisher eher kurz, wenn Notenbanken beruhigend eingriffen.',
      };
    case 'vix':
      return {
        trigger: 'Ein Schock (schwache Konjunkturdaten, Kreditereignis, geopolitische Eskalation) treibt den VIX über 30 und hält ihn dort.',
        watch: `VIX schließt mehrere Tage über 30 (aktuell ${n(m.vix && m.vix.last, 1)}).`,
        impact: 'Volatilitätsgesteuerte Fonds bauen automatisch Risiko ab, Hebel wird reduziert, Bitcoin läuft dann meist im Gleichschritt mit Aktien nach unten. Ein Boden bildet sich oft erst, wenn der VIX wieder fällt.',
      };
    case 'hy':
    case 'bbb':
      return {
        trigger: 'Ausfälle bei hoch verschuldeten Unternehmen häufen sich (z. B. schuldenfinanzierte KI-Rechenzentren, Gewerbeimmobilien) oder große Firmen werden von BBB auf Ramschniveau herabgestuft und Fonds müssen verkaufen.',
        watch: `High-Yield-Spread über 5,5 % oder Anstieg um mehr als 1 Prozentpunkt in 30 Tagen (aktuell ${n(f.hyOas && f.hyOas.value, 2)} %), BBB-Spread über 2,3 % (aktuell ${n(f.bbbOas && f.bbbOas.value, 2)} %).`,
        impact: 'Kreditklemme und Risk-off belasten Bitcoin zunächst. Reagieren die Notenbanken mit Zinssenkungen und Liquidität, kann das später Rückenwind geben.',
      };
    case 'stress':
    case 'nfci':
      return {
        trigger: 'Eine Banken-, Fonds- oder Geldmarktkrise verknappt die Finanzierung; Interbanken- und Repo-Sätze springen.',
        watch: `St.-Louis-Stressindex über 1,5 (aktuell ${n(f.stress && f.stress.value, 2)}), Chicago-NFCI über 0,5 (aktuell ${n(f.nfci && f.nfci.value, 2)}).`,
        impact: 'In der akuten Phase meist Verkäufe. Im März 2023 (US-Regionalbanken) stieg Bitcoin danach jedoch, als Anleger Alternativen zum Bankensystem suchten.',
      };
    case 'y10':
      return {
        trigger: 'Der Anleihemarkt verlangt wegen hoher Defizite mehr Risikoprämie: schwache Staatsanleihe-Auktionen, Rendite steigt über 5,25 %.',
        watch: `US-Rendite 10 Jahre über 5,25 % (aktuell ${n(f.y10 && f.y10.value, 2)} %), Zinsausgaben des Bundes steigen weiter (aktuell ca. ${n(f.interest && f.interest.value / 1000, 2)} Bio. $ pro Jahr).`,
        impact: 'Kurzfristig belastend, weil sichere Renditen ertraglose Anlagen unattraktiver machen. Langfristig kann eine Schuldenkrise das Knappheitsargument für Bitcoin stärken, wenn Notenbanken eingreifen.',
      };
    case 'mstr-dd':
    case 'mstr-btc':
    case 'mstr-cost':
      return {
        trigger: 'Strategy finanziert Bitcoin-Käufe über neue Aktien, Wandelanleihen und Vorzugsaktien. Kritisch wird es, wenn die Aktie unter den Wert der Bitcoin-Bestände fällt (keine Prämie mehr), neue Finanzierung nur noch zu schlechten Bedingungen möglich ist und laufende Zahlungen (Zinsen, Dividenden auf Vorzugsaktien) nicht mehr ohne Verkäufe bedient werden können.',
        watch: `Meldungen über BTC-Verkäufe oder ausgesetzte Dividenden, weiterer Kursverfall der Aktie (aktuell ${s(st.price && st.price.drawdown, 0)} vom Hoch), BTC dauerhaft unter dem Einstandspreis (ca. ${n(st.holdings && st.holdings.avgCost, 0)} $).`,
        impact: `Strategy hält rund ${n(st.holdings && st.holdings.supplyPct, 1)} % aller Bitcoin. Schon Teilverkäufe oder Gerüchte darüber würden das Vertrauen stark belasten. Ob und wann Zahlungsdruck entsteht, hängt von Fälligkeiten ab, die das Dashboard nicht abbildet.`,
      };
    case 'qqq':
    case 'nvda':
    case 'bubble':
      return {
        trigger: 'Die großen Tech-Konzerne kürzen ihre KI-Investitionen oder die Gewinne enttäuschen; Anleger zweifeln an der Rendite der Rechenzentren.',
        watch: 'Sinkende Capex-Prognosen von Microsoft, Alphabet, Amazon, Meta; Nasdaq 100 mehr als 20 % unter dem Hoch.',
        impact: 'Bitcoin handelt in Stressphasen oft im Gleichlauf mit Technologieaktien. Ein Platzen der KI-Euphorie würde Risiko-Assets breit belasten.',
      };
    case 'chips':
      return {
        trigger: 'Die USA verschärfen Exportkontrollen für Chips und Fertigungsanlagen, China antwortet mit Gegenmaßnahmen (etwa Exportbeschränkungen für seltene Erden), im Extremfall Eskalation um Taiwan und TSMC.',
        watch: `Halbleiter-ETF SOXX fällt binnen eines Monats um mehr als 20 % (aktuell ${s(soxx && soxx.m1, 1)}), Schlagzeilen zu neuen Exportverboten oder Gegenmaßnahmen.`,
        impact: 'Risk-off bei Tech und KI. Lieferengpässe wirken preistreibend und können die Zinsen länger hoch halten. Beides ist kurzfristig Gegenwind für Bitcoin; als staatenloses Asset kann Bitcoin bei geopolitischer Unsicherheit mittelfristig aber auch gesucht sein.',
      };
    default:
      if (key.startsWith('peg-')) {
        return {
          trigger: 'Zweifel an den Reserven, Probleme bei einer Verwahrbank (wie bei USDC im März 2023) oder ein regulatorischer Eingriff lösen massenhafte Rückgaben aus.',
          watch: 'Kurs dauerhaft unter 0,99 $, stark sinkende Marktkapitalisierung des Stablecoins.',
          impact: 'Stablecoins sind die wichtigste Liquidität im Kryptomarkt. Eine Entkopplung würde Panikverkäufe und Liquiditätsengpässe an den Börsen auslösen.',
        };
      }
      return null;
  }
}
