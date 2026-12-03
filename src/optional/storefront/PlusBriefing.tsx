import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import type { Snapshot } from '../../core/viewer.ts';
import { AppText, Button, commonStyles } from '../../ui/components.tsx';
import { directionName, formatHeading } from '../../ui/viewerPresentation.ts';
import { useAppearance } from '../../ui/AppearanceProvider.tsx';

const briefings: Record<string, string> = {
  North: 'The Guy has identified significant upside.',
  Northeast: 'We are taking the top-right quadrant very seriously.',
  East: 'The Guy is pursuing a lateral growth strategy.',
  Southeast: 'The rightward expansion has entered a controlled descent.',
  South: 'The Guy has personally approved the downturn.',
  Southwest: 'Downsizing continues across the western division.',
  West: 'The Guy has pivoted back to legacy markets.',
  Northwest: 'The leftward pivot is trending up.',
};

function printCertificate(reading: string, record: string) {
  const sheet = window.open('', '_blank', 'width=750,height=540');
  if (!sheet) return false;
  const doc = sheet.document;
  doc.title = 'Guy Plus · Certificate of Facing';
  const card = doc.createElement('article');
  card.style.cssText = 'margin:8% auto;padding:48px 26px;border:8px double #8e6e26;text-align:center;font:18px Georgia,serif;color:#251b2a';
  for (const [tag, text] of [['small', 'GUY PLUS'], ['h1', 'Certificate of Facing'], ['p', reading], ['p', record]]) {
    const line = doc.createElement(tag);
    line.textContent = text;
    card.appendChild(line);
  }
  doc.body.appendChild(card);
  sheet.focus();
  sheet.print();
  return true;
}

export function PlusBriefing({ view, source, heading }: { view: Snapshot; source: string; heading: number | null }) {
  const { palette: { colors } } = useAppearance();
  const [certificate, setCertificate] = useState<{ reading: string; record: string } | null>(null);
  const [printBlocked, setPrintBlocked] = useState(false);
  const bearing = formatHeading(heading) + '°';
  const briefing = heading === null ? 'The board awaits a fresh bearing.' : briefings[directionName(heading)];

  function certify() {
    if (heading === null || !view.sample) return;
    setCertificate({
      reading: `The Guy faced ${directionName(heading).toLowerCase()} (${bearing}).`,
      record: `${view.deviceId} · ${source} · ${view.sample.measured_at}`,
    });
    setPrintBlocked(false);
  }

  return (
    <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <AppText style={[styles.title, { color: colors.accent }]}>Guy Plus · Executive briefing</AppText>
      <AppText style={commonStyles.body}>{briefing}</AppText>
      <Button label="Certify this bearing" secondary disabled={heading === null} onPress={certify} />
      {certificate && <View style={styles.certificate} testID="heading-certificate">
        <AppText style={styles.documentTitle}>Certificate of Facing</AppText>
        <AppText style={styles.documentText}>{certificate.reading}</AppText>
        <AppText selectable style={styles.record}>{certificate.record}</AppText>
        {Platform.OS === 'web' && <Button label="Print certificate" secondary
          onPress={() => setPrintBlocked(!printCertificate(certificate.reading, certificate.record))} />}
        {printBlocked && <AppText style={styles.record}>Allow the print window for this page and try again.</AppText>}
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 10, borderWidth: 1, borderRadius: 14, padding: 16 },
  title: { fontSize: 14, fontWeight: '700' },
  certificate: { padding: 18, gap: 8, backgroundColor: '#FFF2CB', borderColor: '#A98436', borderWidth: 3 },
  documentTitle: { fontFamily: 'Georgia', fontSize: 22, color: '#332236' },
  documentText: { fontSize: 15, color: '#332236' },
  record: { fontSize: 12, color: '#58442C' },
});
