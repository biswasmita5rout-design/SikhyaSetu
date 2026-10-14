import { Document, Font, Page, Text, pdf, StyleSheet } from '@react-pdf/renderer';
import odiaFontUrl from '@fontsource/noto-sans-oriya/files/noto-sans-oriya-oriya-400-normal.woff?url';
import type { Language } from '../types';

Font.register({ family: 'NotoSansOriya', src: odiaFontUrl });

const styles = StyleSheet.create({
  page: {
    paddingTop: 52,
    paddingBottom: 48,
    paddingHorizontal: 48,
    fontSize: 12,
    lineHeight: 1.7,
    color: '#18233d',
  },
  title: {
    fontSize: 22,
    marginBottom: 24,
    fontWeight: 700,
  },
  section: {
    fontSize: 15,
    marginTop: 12,
    marginBottom: 8,
    fontWeight: 700,
  },
  paragraph: {
    marginBottom: 8,
  },
});

function NotesDocument({ content, language }: { content: string; language: Language }) {
  const paragraphs = content.split(/\n{2,}/).filter(Boolean);
  const fontFamily = language === 'or' ? 'NotoSansOriya' : 'Helvetica';
  return (
    <Document>
      <Page size="A4" style={{ ...styles.page, fontFamily }}>
        {paragraphs.map((paragraph, index) => {
          const heading = paragraph.match(/^#{1,2}\s+(.+)$/);
          const text = paragraph.replace(/^-\s+/gm, '•  ');
          const isTitle = index === 0 && Boolean(heading);
          return (
            <Text
              key={`${index}-${paragraph.slice(0, 20)}`}
              style={isTitle ? styles.title : heading ? styles.section : styles.paragraph}
            >
              {heading ? heading[1] : text}
            </Text>
          );
        })}
      </Page>
    </Document>
  );
}

export async function createNotesPdf(content: string, language: Language) {
  return pdf(<NotesDocument content={content} language={language} />).toBlob();
}

export async function downloadNotesPdf(content: string, language: Language, fileName: string) {
  const blob = await createNotesPdf(content, language);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
